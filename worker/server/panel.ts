// Local worker panel (调度与工人): a tiny loopback-only web page that pops open in the user's
// browser the first time a dispatch succeeds, then live-refreshes every second with each
// worker's working/resting state. Data comes from harness.panelSnapshot() (in-memory runs merged
// with the shared state folder, so one panel covers servers driven by other hosts too).
// Controlled by env: DS_WORKERS_PANEL=0 disables, DS_WORKERS_PANEL_OPEN=0 keeps it headless,
// DS_WORKERS_PANEL_PORT picks the port (default 37421; 0 = ephemeral, for tests).

import { allEngines, BUILTIN_ENGINES, type EngineSpec } from "./engines.ts";
import { panelSnapshot, setPanelWorkerSettings } from "./harness.ts";
import { clearStudio, enableStudio, studioHandler } from "./studio.ts";
import { cleanEnv, EFFORT_TIERS, log, MUSE_MODEL_ALIASES, resolveWorkerModel } from "./util.ts";

export interface PanelInfo {
  port: number;
  baseUrl: string;
  opened: boolean;
  existed: boolean;
}

const DEFAULT_PORT = 37421;
let server: Deno.HttpServer | null = null;
let starting: Promise<PanelInfo | null> | null = null;

export function panelEnabled(): boolean {
  return Deno.env.get("DS_WORKERS_PANEL") !== "0";
}

function envPort(): number {
  const value = Deno.env.get("DS_WORKERS_PANEL_PORT")?.trim();
  const n = value ? Number(value) : DEFAULT_PORT;
  return Number.isFinite(n) && n >= 0 && n <= 65535 ? Math.floor(n) : DEFAULT_PORT;
}

function openBrowser(url: string): boolean {
  try {
    const [cmd, args]: [string, string[]] = Deno.build.os === "windows"
      ? ["cmd", ["/c", "start", "", url]]
      : Deno.build.os === "darwin"
      ? ["open", [url]]
      : ["xdg-open", [url]];
    new Deno.Command(cmd, { args, env: cleanEnv(), clearEnv: true, stdout: "null", stderr: "null", stdin: "null" }).spawn();
    return true;
  } catch {
    return false;
  }
}

function settingsError(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

async function updateSettings(req: Request, url: URL, runId: string, taskId: string): Promise<Response> {
  if (req.method !== "PUT") return settingsError(405, "请使用 PUT 保存设置。");
  // The browser may only save from this loopback page. Reject other origins and DNS rebinding.
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || req.headers.get("Origin") !== url.origin) {
    return settingsError(403, "请从本机工人面板保存设置。");
  }
  if (req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return settingsError(415, "设置必须以 JSON 提交。");
  }
  let body: { model?: unknown; effort?: unknown; sandbox?: unknown } | null;
  try {
    const raw = await req.text();
    if (raw.length > 1024) return settingsError(413, "设置内容太长。");
    body = JSON.parse(raw);
  } catch {
    return settingsError(400, "设置格式无效。");
  }
  const model = typeof body?.model === "string" ? body.model.trim() : "";
  const effort = body?.effort;
  if (!model || model.length > 128 || typeof effort !== "string" || !(EFFORT_TIERS as readonly string[]).includes(effort)) {
    return settingsError(400, "请输入模型，并选择有效的推理档位。");
  }
  // Sandbox column: "on"/"off" set an override, "default" (or omitted) follows the permission mode.
  const sandboxRaw = body?.sandbox;
  if (sandboxRaw !== undefined && sandboxRaw !== "on" && sandboxRaw !== "off" && sandboxRaw !== "default" && sandboxRaw !== null) {
    return settingsError(400, "沙箱设置无效，请选择跟随默认、开启或关闭。");
  }
  const sandbox = sandboxRaw === "on" || sandboxRaw === "off" ? sandboxRaw : null;
  try {
    const result = setPanelWorkerSettings(runId, taskId, { model, effort, sandbox });
    return "error" in result ? settingsError(result.status, result.error) : Response.json(result);
  } catch (e) {
    log("panel settings save failed", String(e));
    return settingsError(500, "保存失败，请重试。");
  }
}

const ASSETS = new Map([
  ["/assets/panel.css", { path: "./panel.css", contentType: "text/css; charset=utf-8" }],
  ["/assets/liquid-glass.css", { path: "./panel-assets/liquid-glass.css", contentType: "text/css; charset=utf-8" }],
  ["/assets/liquid-glass.js", { path: "./panel-assets/liquid-glass.js", contentType: "text/javascript; charset=utf-8" }],
]);

async function serveAsset(asset: { path: string; contentType: string }): Promise<Response> {
  try {
    const file = await Deno.readFile(new URL(asset.path, import.meta.url));
    return new Response(file, { headers: { "content-type": asset.contentType, "cache-control": "no-cache" } });
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return new Response("not found", { status: 404 });
    throw e;
  }
}

function handler(req: Request, info: Deno.ServeHandlerInfo): Response | Promise<Response> {
  const url = new URL(req.url);
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return new Response("Forbidden", { status: 403 });
  if (url.pathname === "/studio" || url.pathname.startsWith("/studio/")) return studioHandler(req, url, info);
  const settings = /^\/api\/runs\/([a-z0-9][a-z0-9_-]{0,39})\/tasks\/([a-z0-9][a-z0-9_-]{0,39})\/settings$/i.exec(url.pathname);
  if (settings) return updateSettings(req, url, settings[1], settings[2]);
  if (req.method !== "GET") return new Response("method not allowed", { status: 405 });
  if (url.pathname === "/" || url.pathname === "/index.html") {
    return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (url.pathname === "/api/status") {
    return Response.json({ ...panelSnapshot(), hub: Deno.args[0] === "--hub" }, {
      headers: { "cache-control": "no-store", "cross-origin-resource-policy": "same-origin" },
    });
  }
  const asset = ASSETS.get(url.pathname);
  if (asset) return serveAsset(asset);
  return new Response("not found", { status: 404 });
}

/**
 * Start the panel server if needed. Returns null when disabled via DS_WORKERS_PANEL=0.
 * If another harness server already holds the port, that panel is serving the same state
 * folder, so we simply point at it instead of failing the dispatch.
 */
export function ensurePanel(opts: { port?: number; open?: boolean } = {}): Promise<PanelInfo | null> {
  if (!panelEnabled() && opts.port === undefined && opts.open === undefined) return Promise.resolve(null);
  if (server) {
    const port = (server.addr as Deno.NetAddr).port;
    return Promise.resolve({ port, baseUrl: `http://127.0.0.1:${port}/`, opened: false, existed: true });
  }
  starting ??= ((): Promise<PanelInfo | null> => {
    const wanted = opts.port ?? envPort();
    try {
      server = Deno.serve({ hostname: "127.0.0.1", port: wanted, onListen: () => {} }, handler);
    } catch (e) {
      log("panel: port", String(wanted), "unavailable, assuming another harness panel is serving:", String(e));
      return Promise.resolve(wanted ? { port: wanted, baseUrl: `http://127.0.0.1:${wanted}/`, opened: false, existed: true } : null);
    }
    const port = (server.addr as Deno.NetAddr).port;
    const baseUrl = `http://127.0.0.1:${port}/`;
    log(`panel: 调度与工人 board at ${baseUrl}`);
    const wantOpen = opts.open ?? Deno.env.get("DS_WORKERS_PANEL_OPEN") !== "0";
    const opened = wantOpen ? openBrowser(baseUrl) : false;
    return Promise.resolve({ port, baseUrl, opened, existed: false });
  })();
  return starting;
}

export async function openStudio(open=false, port=0) {
  let info=await ensurePanel({port,open:false});
  if (!server && port) {
    starting=null;
    info=await ensurePanel({port:0,open:false});
  }
  if (!info || !server) throw new Error("Start a dedicated workbench with deno task studio.");
  const url=info.baseUrl+"studio"+enableStudio();
  return {url,opened:open?openBrowser(url):false};
}

export async function shutdownPanel(): Promise<void> {
  clearStudio();
  starting = null;
  const s = server;
  server = null;
  if (s) {
    try {
      await s.shutdown();
    } catch { /* already closed */ }
  }
}

// Per-engine model suggestions for the settings dialog, keyed by engine id. Legacy
// engines keep their exact historical lists; every other engine offers its default
// model plus its alias targets (the dialog always unions in the task's current
// model, so engines with neither simply show that). Built once at startup.
function buildModelOptions(): Record<string, string[]> {
  const options: Record<string, string[]> = {
    muse: Object.values(MUSE_MODEL_ALIASES),
    dsh: ["flash", "pro"].map((m) => resolveWorkerModel("dsh", m)),
    claude: ["flash", "pro"].map((m) => resolveWorkerModel("claude", m)),
  };
  let specs: EngineSpec[];
  try {
    specs = allEngines();
  } catch {
    specs = BUILTIN_ENGINES; // a broken custom-engine env must not take the panel down
  }
  for (const spec of specs) {
    if (spec.id in options) continue;
    const seen = new Set<string>();
    const list: string[] = [];
    for (const model of [spec.defaultModel, ...Object.values(spec.modelAliases ?? {})]) {
      if (model && !seen.has(model)) {
        seen.add(model);
        list.push(model);
      }
    }
    options[spec.id] = list;
  }
  return options;
}

const MODEL_OPTIONS = buildModelOptions();

const HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Research Orchestra · 工人面板</title>
<meta name="description" content="调度与工人 · 查看任务进度、模型和复核记录">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/studio/mark.png">
<link rel="stylesheet" href="/assets/liquid-glass.css">
<link rel="stylesheet" href="/assets/panel.css">
<script type="module" src="/studio/i18n.js"></script>
<script defer src="/assets/liquid-glass.js"></script>
</head>
<body>
<header>
<div class="hrow">
<div class="brand">
  <img src="/studio/mark.png" alt="" width="60" height="60">
  <div><div class="brand-name">Research Orchestra</div><h1>工人面板</h1></div>
</div>
<div class="connection">
  <span id="connection-mode">本地会话</span>
  <span id="updated"><span class="conn" id="conn"></span>连接中…</span>
</div>
<button type="button" data-language lang="en" aria-label="EN · English">EN</button>
<a class="back" href="/studio">
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
  研究工作台
</a>
</div>
<div class="overview"><div id="summary"></div><div id="glass-stage"></div></div>
</header>
<section id="workflow" aria-labelledby="flow-title" hidden>
<div class="flow-top">
<h2 id="flow-title">复盘与验收</h2>
<select id="flow-picker" aria-label="查看运行记录"></select>
<span id="flow-level"></span>
<span id="flow-state" role="status"></span>
</div>
<div class="flow-body">
<dl id="flow-metrics"></dl>
<div class="flow-evidence">
<div id="flow-gates"></div>
<div id="flow-guidance"></div>
</div>
</div>
</section>
<main>
<div class="board-tools" id="board-tools" hidden>
  <h2>运行记录 <span id="run-count" role="status"></span></h2>
  <label class="search">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" id="run-search" aria-label="搜索运行编号、项目、任务或模型" placeholder="搜索任务" title="可按运行编号、项目、任务或模型搜索" maxlength="128" autocomplete="off">
  </label>
  <select id="phase-filter" aria-label="按工人状态筛选任务">
    <option value="">全部状态</option>
    <option value="working">工作中</option>
    <option value="resting">待命</option>
    <option value="done">已完工</option>
    <option value="failed">异常</option>
  </select>
</div>
<section class="empty" id="standby" hidden aria-labelledby="idle-title">
  <svg viewBox="0 0 260 122" width="260" height="122" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="blue" x1=".15" y1="0" x2=".7" y2="1"><stop stop-color="#b5efff"/><stop offset=".48" stop-color="#369cf9"/><stop offset="1" stop-color="#0054cf"/></linearGradient>
      <linearGradient id="teal" x1=".15" y1="0" x2=".7" y2="1"><stop stop-color="#c1ffff"/><stop offset=".5" stop-color="#32d7d7"/><stop offset="1" stop-color="#008697"/></linearGradient>
    </defs>
    <g stroke="currentColor" stroke-width="2">
      <path d="M35 61c54 0 44-34 91-34s37 34 95 34m-186 0c54 0 44 34 91 34s37-34 95-34"/>
      <path d="M35 61h186" stroke-dasharray="3 5"/>
    </g>
    <g stroke="white" stroke-width="2" fill="url(#blue)">
      <circle cx="34" cy="61" r="17"/><circle cx="128" cy="27" r="12"/><circle cx="128" cy="95" r="12"/>
      <circle cx="224" cy="61" r="20" fill="url(#teal)"/>
      <path d="m215 61 6 6 12-13" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </g>
  </svg>
  <h2 id="idle-title">等待第一组任务</h2>
  <p>派工后，可在这里跟踪各项任务的进度、检查结果和重试记录。</p>
</section>
<div class="empty" id="no-matches" hidden>
  <h2>没有匹配的任务</h2>
  <button id="clear-filter" type="button">清除筛选</button>
</div>
<div id="runs"></div>
<div id="glass-runs"></div>
</main>
<div id="glass-dialog"></div>
<footer>本机面板每秒刷新一次。关闭网页后，已启动的工人会继续运行。</footer>
<dialog id="settings" aria-labelledby="settings-title" aria-describedby="settings-note">
<form id="settings-form">
<h2 id="settings-title">更换模型和档位</h2>
<p id="settings-note">设置在工人下一次启动或重试时生效。</p>
<div class="settings-fields">
<label>模型<input name="model" list="worker-models" maxlength="128" required autofocus></label>
<datalist id="worker-models"></datalist>
<label>推理档位<select name="effort" required></select></label>
<label>沙箱<select name="sandbox"><option value="default">跟随默认（审批模式）</option><option value="on">开启</option><option value="off">关闭</option></select></label>
</div>
<div class="settings-error" id="settings-error" role="alert"></div>
<div class="settings-actions">
<button id="settings-cancel" type="button">取消</button>
<button id="settings-save" type="submit">保存设置</button>
</div>
</form>
</dialog>
<script>
function label(zh,en){return document.documentElement.lang==='en'?en:zh;}
function phaseName(task){
  return label(task.phaseLabel, ({
    preparing:'Preparing',running:'Working',finishing:'Finishing',queued:task.attempts?'Retry queued':'Queued',
    done:'Done',blocked:'Blocked',failed:'Failed',timeout:'Timed out',cancelled:'Cancelled',interrupted:'Interrupted'
  })[task.state]||task.phase);
}
var updated=document.getElementById('updated');
var runsEl=document.getElementById('runs');
var searchField=document.getElementById('run-search');
var phaseField=document.getElementById('phase-filter');
var dialog=document.getElementById('settings');
var form=document.getElementById('settings-form');
var modelField=form.elements.namedItem('model');
var effortField=form.elements.namedItem('effort');
var sandboxField=form.elements.namedItem('sandbox');
var saveButton=document.getElementById('settings-save');
var cancelButton=document.getElementById('settings-cancel');
var errorEl=document.getElementById('settings-error');
var latest, editor, previousMarkup, pollId=0;
var modelOptions=${JSON.stringify(MODEL_OPTIONS)};
var effortOptions=${JSON.stringify(EFFORT_TIERS)};
effortOptions.forEach(function(e){effortField.add(new Option(e,e));});
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function fmtMs(ms){if(!ms)return '0s';var s=Math.round(ms/1000);if(s<60)return s+'s';var m=Math.floor(s/60);if(m<60)return m+'m'+String(s%60).padStart(2,'0')+'s';return Math.floor(m/60)+'h'+String(m%60).padStart(2,'0')+'m';}
function verifyLabel(v){return v==='passed'?' <span class="vok">'+label('检查通过','Checks passed')+'</span>':v==='failed'?' <span class="vbad">'+label('检查失败','Check failed')+'</span>':v==='skipped'?' <span class="vskip">'+label('检查跳过','Check skipped')+'</span>':'';}
var picker=document.getElementById('flow-picker');
var flowSignature='',pickerSignature='';
function reasonNames(){return {security:label('权限与凭据','Access and credentials'),release:label('发布','Release'),contract:label('接口契约','Interface'),dependencies:label('依赖变更','Dependencies'),
  payments:label('支付','Payments'),data:label('数据变更','Data'),shared:label('文件重叠','Overlapping files'),unknownCause:label('原因未明','Unknown cause'),repeatedFailure:label('重复失败','Repeated failures'),
  projectHistory:label('历史问题','Prior issues'),broadScope:label('宽泛范围','Broad scope')};}
function renderWorkflow(snap){
  var rows=snap.runs.filter(function(r){return r.workflow;});
  document.getElementById('workflow').hidden=!rows.length;
  if(!rows.length)return;
  var options=rows.map(function(r){return r.id;}).join('|');
  if(options!==pickerSignature){
    var old=picker.value;
    picker.replaceChildren();
    rows.forEach(function(r){picker.add(new Option(r.id,r.id));});
    picker.value=rows.some(function(r){return r.id===old;})?old:rows[0].id;
    pickerSignature=options;
  }
  var r=rows.find(function(row){return row.id===picker.value;})||rows[0];
  var v=r.workflow;
  var signature=JSON.stringify([r.id,v,r.landed,document.documentElement.lang]);
  if(signature===flowSignature)return;
  flowSignature=signature;
  var level=document.getElementById('flow-level');
  level.textContent=({high:label('高风险','High risk'),normal:label('常规','Normal'),low:label('低风险','Low risk')})[v.level]||label('待评估','Pending');
  level.dataset.risk=v.level;
  var status=document.getElementById('flow-state');
  status.textContent=v.conflict?label('合并冲突','Merge conflict'):v.failedCheck?label('集成'+label('检查失败','Check failed')+'','Integration failed'):v.stale?label('证据已过期','Stale evidence'):
    !v.finished?label('执行中','Running'):v.missing.includes('integration')?label('待重新集成','Reintegration needed'):v.required&&v.missing.length?label('待验收','Pending acceptance'):r.landed?label('已写回','Applied'):v.required?label('三项通过','All checks passed'):label('本轮结束','Round complete');
  var metrics=document.getElementById('flow-metrics');
  metrics.replaceChildren();
  function metric(name,value){
    var item=document.createElement('div'),term=document.createElement('dt'),val=document.createElement('dd');
    term.textContent=name;val.textContent=value;
    item.append(term,val);metrics.append(item);
  }
  metric(label('返工率','Retry rate'),v.retryRate==null?'—':Math.round(v.retryRate*100)+'%');
  metric(label('已验证修复','Verified fixes'),v.recovered==null?'—':String(v.recovered));
  metric(label('累计等待','Queue time'),v.queueMs==null?'—':fmtMs(v.queueMs));
  metric(label('耗时最长','Slowest task'),v.slowest?v.slowest.taskId+' · '+fmtMs(v.slowest.workerMs):'—');
  var gates=document.getElementById('flow-gates');
  gates.replaceChildren();
  if(v.required){
    [['audit',label('代码复核','Audit')],['ci','CI'],['smoke',label('运行验证','Runtime')]].forEach(function(it){
      var item=document.createElement('span'),ok=!v.missing.includes(it[0]);
      item.textContent=(ok?'✓ ':'○ ')+it[1];
      item.className=ok?'passed':'pending';gates.append(item);
    });
  } else gates.textContent=label('按当前任务的检查要求验收','Follow the checks required for this task');
  var text=(v.reasons||[]).map(function(k){return reasonNames()[k]||k;});
  if(v.head)text.unshift(v.head);
  if(v.lessonCount)text.push(v.lessonCount+label(' 个任务匹配经验',' tasks matched prior notes'));
  if(v.blocked)text.push(v.blocked+label(' 个任务阻塞',' tasks blocked'));
  if(v.repeated&&v.repeated.length)text.push(label('需调整方案：','Replan · ')+v.repeated.join('、'));
  document.getElementById('flow-guidance').textContent=text.join(' · ')||label('暂无额外风险信号','No additional risks');
}
picker.addEventListener('change',function(){if(latest)renderWorkflow(latest);});
// Filtering only changes the board. Counts, acceptance and action targets
// always refer to the full current snapshot.
function visibleRuns(runs){
  var query=searchField.value.trim().toLowerCase(),phase=phaseField.value;
  if(!query&&!phase)return runs;
  function match(fields){return fields.some(function(value){return String(value||'').toLowerCase().includes(query);});}
  return runs.flatMap(function(run){
    var project=String(run.repo||'').split(String.fromCharCode(92)).join('/').split('/').filter(Boolean).pop();
    var whole=!query||match([run.id,project]);
    var tasks=run.tasks.filter(function(t){
      return (!phase||phase===t.phase)&&(whole||match([t.id,t.title,t.engine,t.engineLabel,t.model]));
    });
    if(tasks.length)return [{...run,tasks:tasks}];
    return whole&&!phase?[run]:[];
  });
}
function refreshBoard(){if(latest)render(latest);}
searchField.addEventListener('input',refreshBoard);
phaseField.addEventListener('change',refreshBoard);
document.getElementById('clear-filter').addEventListener('click',function(){
  searchField.value='';phaseField.value='';refreshBoard();searchField.focus();
});
function render(snap){
  latest=snap;
  renderWorkflow(snap);
  document.getElementById('connection-mode').textContent=snap.hub?label('共享 Hub','Shared hub'):label('本地会话','Local session');
  var totals={working:0,resting:0,done:0,failed:0};
  (snap.runs||[]).forEach(function(r){['working','resting','done','failed'].forEach(function(k){totals[k]+=r.counts[k]||0;});});
  document.getElementById('summary').innerHTML='<span class="chip work">'+label('工作中 ','Working ')+totals.working+'</span><span class="chip rest">'+label('休息待命 ','Idle ')+totals.resting+'</span><span class="chip done">'+label('已完工 ','Done ')+totals.done+'</span><span class="chip fail">'+label('异常 ','Issues ')+totals.failed+'</span>';
  document.dispatchEvent(new CustomEvent('worker-panel-summary',{detail:totals}));
  var visible=visibleRuns(snap.runs);
  var count=document.getElementById('run-count');
  var taskCount=visible.reduce(function(n,run){return n+run.tasks.length;},0);
  var countLabel=visible.length+label(' 组 · ',visible.length===1?' run · ':' runs · ')+taskCount+label(' 项任务',taskCount===1?' task':' tasks');
  if(count.textContent!==countLabel)count.textContent=countLabel;
  document.getElementById('board-tools').hidden=!snap.runs.length;
  document.getElementById('standby').hidden=!!snap.runs.length;
  document.getElementById('no-matches').hidden=!snap.runs.length||!!visible.length;
  document.dispatchEvent(new CustomEvent('worker-panel-snapshot',{detail:{...snap,runs:visible}}));
  if(dialog.open)return;
  var markup=visible.map(function(r){
    var repoBase=String(r.repo||'').replace(/\\\\/g,'/').replace(/\\/+$/,'').split('/').pop()||r.repo;
    var head='<div class="run-head"><span class="run-id">'+esc(r.id)+'</span><span class="tag">'+esc(r.engineLabel)+label(' 工人',' workers')+'</span><span class="repo">'+esc(repoBase)+'</span>'+(r.landed?'<span class="tag ok">'+label('已落地','Applied')+'</span>':'')+'<span class="rhs">'+label('墙钟 ','Wall time ')+fmtMs(r.wallMs)+label(' · 工人合计 ',' · Workers ')+fmtMs(r.workerMs)+(r.ratio?' · '+r.ratio.toFixed(1)+label('x 并行','x parallel'):'')+'</span></div>';
    var rows=r.tasks.map(function(t){
      var meta=[];
      if(t.attempts)meta.push(label('第 ','Attempt ')+t.attempts+label(' 次 · ',' · ')+fmtMs(t.elapsedMs));
      if(t.turns)meta.push(t.turns+label(' 步',' steps'));
      if(t.tools)meta.push(t.tools+label(' 次工具',' tools'));
      if(t.changed)meta.push(t.changed+label(' 文件',' files'));
      if(t.engineLabel||t.engine)meta.push(esc(t.engineLabel||t.engine));
      if(t.model)meta.push(esc(t.model));
      if(t.effort)meta.push(label('请求档位 ','Effort ')+esc(t.effort));
      if(t.sandbox&&t.sandbox!=='default')meta.push(label('沙箱','Sandbox ')+(t.sandbox==='on'?label('开','On'):label('关','Off')));
      var next=t.nextSettings;
      var pending=next?'<div class="next-settings">'+label('下次启动：','Next start · ')+esc(next.model)+' · '+esc(next.effort)+(next.sandbox?label(' · 沙箱',' · Sandbox ')+(next.sandbox==='on'?label('开','On'):next.sandbox==='off'?label('关','Off'):label('跟随默认','Default')):'')+'</div>':'';
      var edit='<button type="button" class="settings-open" data-run="'+esc(r.id)+'" data-task="'+esc(t.id)+'" aria-label="'+esc(t.id)+' '+label('更换模型和档位','Model & effort')+'">'+label('更换模型和档位','Model & effort')+'</button>';
      return '<div class="task phase-'+esc(t.phase)+'"><span class="dot"></span><div><div class="tline"><span class="pill">'+esc(phaseName(t))+'</span><b>'+esc(t.id)+'</b><span class="ttitle">'+esc(t.title)+'</span></div><div class="tnow">'+esc(t.now)+'</div>'+(t.lastText?'<div class="tlast">'+esc(t.lastText)+'</div>':'')+(t.error?'<div class="terr">'+esc(t.error)+'</div>':'')+'</div><div class="tmeta">'+meta.join(' · ')+verifyLabel(t.verify)+(t.outOfScope?' · <span class="vbad">'+t.outOfScope+label(' 越界文件',' out of scope')+'</span>':'')+pending+'<div>'+edit+'</div></div></div>';
    }).join('');
    return '<section class="run">'+head+rows+'</section>';
  }).join('');
  if(markup===previousMarkup)return;
  var active=document.activeElement?.closest('.settings-open');
  var focus=active&&active.dataset;
  runsEl.innerHTML=markup;
  previousMarkup=markup;
  if(focus)Array.from(runsEl.querySelectorAll('.settings-open')).find(function(b){
    return b.dataset.run===focus.run&&b.dataset.task===focus.task;
  })?.focus({preventScroll:true});
}
runsEl.addEventListener('click',function(event){
  var button=event.target.closest('.settings-open');
  if(!button||!latest)return;
  var run=latest.runs.find(function(item){return item.id===button.dataset.run;});
  var task=run?.tasks.find(function(item){return item.id===button.dataset.task;});
  if(!task)return;
  var values=task.nextSettings||task;
  editor={runId:run.id,taskId:task.id};
  document.getElementById('settings-title').textContent=task.id+label(' · 更换模型和档位',' · Model & effort');
  var engine=task.engine||run.engine||(task.model&&task.model.startsWith('muse-')?'muse':'dsh');
  var options=new Set([values.model].concat(modelOptions[engine]||[]));
  document.getElementById('worker-models').replaceChildren(...Array.from(options,function(model){
    return new Option(model,model);
  }));
  modelField.value=values.model;
  effortField.value=values.effort;
  sandboxField.value=values.sandbox||'default';
  errorEl.textContent='';
  dialog.showModal();
});
cancelButton.addEventListener('click',function(){dialog.close();});
dialog.addEventListener('cancel',function(event){if(saveButton.disabled)event.preventDefault();});
form.addEventListener('submit',async function(event){
  event.preventDefault();
  if(saveButton.disabled)return;
  saveButton.disabled=true;
  cancelButton.disabled=true;
  errorEl.textContent='';
  try{
    var url='/api/runs/'+encodeURIComponent(editor.runId)+'/tasks/'+encodeURIComponent(editor.taskId)+'/settings';
    var r=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      model:modelField.value,effort:effortField.value,sandbox:sandboxField.value
    })});
    var reply=await r.json();
    if(!r.ok){errorEl.textContent=label(reply.error,'Cannot save. Check the model, effort and sandbox options.');return;}
    dialog.close();
    await tick();
  }catch(e){errorEl.textContent=label('无法保存，请检查面板连接后重试。','Cannot save. Check the connection and try again.');}
  finally{saveButton.disabled=false;cancelButton.disabled=false;}
});
async function tick(){
  var poll=++pollId;
  try{
    var r=await fetch('/api/status');
    var s=await r.json();
    if(poll!==pollId)return;
    render(s);
    document.getElementById('conn').className='conn ok';
    updated.childNodes[1].textContent=label('更新于 ','Updated ')+new Date().toLocaleTimeString(document.documentElement.lang,{hour12:false});
  }catch(e){
    if(poll!==pollId)return;
    document.getElementById('conn').className='conn bad';
    updated.childNodes[1].textContent=label('连接中断，重试中…','Disconnected. Retrying…');
  }
}
document.addEventListener('worker-settings-open',function(event){
  var d=event.detail||{};
  if(!latest)return;
  var run=latest.runs.find(function(item){return item.id===d.runId;});
  var task=run?.tasks.find(function(item){return item.id===d.taskId;});
  if(!run||!task)return;
  var values=task.nextSettings||task;
  var engine=task.engine||run.engine||(task.model&&task.model.startsWith('muse-')?'muse':'dsh');
  var options=Array.from(new Set([values.model].concat(modelOptions[engine]||[])));
  document.dispatchEvent(new CustomEvent('worker-settings-dialog',{detail:{
    runId:run.id,taskId:task.id,title:task.id+label(' · 更换模型和档位',' · Model & effort'),
    model:values.model,effort:values.effort,sandbox:values.sandbox||'default',
    modelOptions:options,effortOptions:effortOptions
  }}));
});
document.addEventListener('worker-panel-refresh',function(){tick();});
function applyLocale(){
  sandboxField.querySelector('option[value="off"]').textContent=label('关闭','Off');
  if(editor)document.getElementById('settings-title').textContent=editor.taskId+' · '+label('更换模型和档位','Model & effort');
  refreshBoard();
}
document.addEventListener('orchestra-locale',applyLocale);
document.addEventListener('DOMContentLoaded',function(){
  applyLocale();tick();setInterval(tick,1000);
});
</script>
</body>
</html>
`;
