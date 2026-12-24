// A loopback interface for structured study inputs. It never accepts a repo
// path, CLI arguments, model flags, worker prompts or verification commands.
import { draftWithCodex } from "./codex-draft.ts";
import { chatGPTOnly, requireChatGPT, subscriptionStatus } from "./subscription.ts";
import { core } from "./core.ts";
import { draftBytes, DraftError, draftOperation, draftTooLarge } from "./drafts.ts";
import { math } from "./mathematics.ts";
import { presentEngines, workerDepth } from "./engines.ts";
import * as H from "./harness.ts";
import { readJson } from "./http.ts";
import {
  editorPreview,
  packagePaper,
  paperVenues,
  prepareReview,
  reopenPaper,
  saveProject,
} from "./paper.ts";
import { join } from "./util.ts";
import { analyzeTable } from "./measurements.ts";
import { object, type Row } from "./rpc.ts";
import { checkCitations } from "./citations.ts";
import { findSources, type Source } from "./sources.ts";
import { createStudy, studyInputs } from "./study.ts";

const headers = {
  "content-security-policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const json = (value: unknown, status = 200) => Response.json(value, { status, headers });
const error = (message: string, status: number) => json({ error: message }, status);
const assets = new Map([
  ["/studio/citation-check.css", ["./studio/citation-check.css", "text/css"]],
  ["/studio/citation-check.js", ["./studio/citation-check.js", "text/javascript"]],
  ["/studio/doi.js", ["./studio/doi.js", "text/javascript"]],
  ["/studio/inference.css", ["./studio/inference.css", "text/css"]],
  ["/studio/inference.js", ["./studio/inference.js", "text/javascript"]],
  ["/studio/figure.js", ["./studio/figure.js", "text/javascript"]],
  ["/studio/figure-export.js", ["./studio/figure-export.js", "text/javascript"]],
  ["/studio/stat-text.js", ["./studio/stat-text.js", "text/javascript"]],
  ["/studio/run-guide.css", ["./studio/run-guide.css", "text/css"]],
  ["/studio/run-guide.js", ["./studio/run-guide.js", "text/javascript"]],
  ["/studio/writing-tools.css", ["./studio/writing-tools.css", "text/css"]],
  ["/studio/writing-tools.js", ["./studio/writing-tools.js", "text/javascript"]],
  ["/studio/comparison.css", ["./studio/comparison.css", "text/css"]],
  ["/studio/comparison.js", ["./studio/comparison.js", "text/javascript"]],
  ["/studio/design-tools.css", ["./studio/design-tools.css", "text/css"]],
  ["/studio/design-tools.js", ["./studio/design-tools.js", "text/javascript"]],
  ["/studio/table-help.css", ["./studio/table-help.css", "text/css"]],
  ["/studio/table-help.js", ["./studio/table-help.js", "text/javascript"]],
  ["/studio/review-guide.css", ["./studio/review-guide.css", "text/css"]],
  ["/studio/review-guide.js", ["./studio/review-guide.js", "text/javascript"]],
  ["/studio/guidance.css", ["./studio/guidance.css", "text/css"]],
  ["/studio/walkthrough.js", ["./studio/walkthrough.js", "text/javascript"]],
  ["/studio/recovery.js", ["./studio/recovery.js", "text/javascript"]],
  ["/studio/autosave.js", ["./studio/autosave.js", "text/javascript"]],
  ["/studio/recovery.css", ["./studio/recovery.css", "text/css"]],
  ["/studio/drafts.js", ["./studio/drafts.js", "text/javascript"]],
  ["/studio", ["./studio/index.html", "text/html"]],
  ["/studio/app.js", ["./studio/app.js", "text/javascript"]],
  ["/studio/paper.js", ["./studio/paper.js", "text/javascript"]],
  ["/studio/cases.js", ["./studio/cases.js", "text/javascript"]],
  ["/studio/reader.js", ["./studio/reader.js", "text/javascript"]],
  ["/studio/evidence.css", ["./studio/evidence.css", "text/css"]],
  ["/studio/i18n.js", ["./studio/i18n.js", "text/javascript"]],
  ["/studio/strings.js", ["./studio/strings.js", "text/javascript"]],
  ["/studio/math.js", ["./studio/math.js", "text/javascript"]],
  ["/studio/studio.css", ["./studio/studio.css", "text/css"]],
  ["/studio/mark.png", ["./studio/assets/mark.png", "image/png"]],
  ["/studio/glass-crane.png", ["./studio/assets/glass-crane.png", "image/png"]],
  ["/studio/workbench.css", ["./studio/workbench.css", "text/css"]],
  ["/studio/workflow.js", ["./studio/workflow.js", "text/javascript"]],
  ["/studio/workbench.js", ["./studio/workbench.js", "text/javascript"]],
  ["/studio/assay.csv", ["../../examples/assay.csv", "text/csv"]],
  ["/studio/icon.svg", ["../icon.svg", "image/svg+xml"]],
]);

const engines = chatGPTOnly() ? ["codex"] : ["codex", "muse", "dsh"];
const cleanFields = [
  "goal",
  "hypothesis",
  "rounds",
  "lead",
  "reviewer",
  "maxTokens",
  "sources",
  "inputs",
  "table",
  "confirm",
];
const tickets = new Map<string, { batch: H.DispatchInput; expires: number }>();
const controlled = new Set<string>();
let launchSecret = "";
export function enableStudio() {
  if (workerDepth()) {
    throw new Error("Only the coordinator can open the workbench");
  }
  launchSecret ||= crypto.randomUUID();
  return "#session=" + launchSecret;
}
export function clearStudio() {
  launchSecret = "";
  controlled.clear();
  tickets.clear();
}

function preview(a: Row) {
  if (Object.keys(a).some((k) => !cleanFields.includes(k))) {
    throw new Error("Unsupported studio option");
  }
  const { goal, sources, files } = studyInputs(a);
  const lead = a.lead ?? "codex";
  const reviewer = a.reviewer ?? (chatGPTOnly() ? "codex" : "muse");
  const rounds = a.rounds ?? 0;
  if (
    typeof lead !== "string" || typeof reviewer !== "string" ||
    !engines.includes(lead) || !engines.includes(reviewer)
  ) {
    throw new Error("请选择当前可用的研究引擎。订阅模式仅允许 Codex。");
  }
  if (
    typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 0 ||
    rounds > 3
  ) throw new Error("请选择开题或 1 至 3 轮实验。");
  if (rounds > 0 && !sources.length) {
    throw new Error("先选择一项资料或导入数据，再预览实验计划。");
  }
  const recipe = {
    pattern: "research",
    goal,
    workers: [{ engine: lead }, { engine: reviewer }],
    lead: { engine: lead },
    reviewers: rounds ? [{ engine: reviewer }] : [],
    study: { hypothesis: a.hypothesis, rounds, sources, table: a.table },
    maxTokens: a.maxTokens ?? 120000,
  };
  const batch = core<Omit<H.DispatchInput, "repo">>("compose", recipe);
  if (batch.study?.table) {
    const table = batch.study.table;
    const ref = sources[Number(table.source.slice(1)) - 1].ref;
    const csv = files.find((f) => ref === "repo:inputs/" + f.name)?.text;
    const benchmark = analyzeTable({ ...table, csv });
    if (benchmark.summary.rounds.length !== rounds) {
      throw new Error("请按导入表格的方案列数选择实验轮次。");
    }
  }
  return { batch, plan: H.plan(batch) };
}

const permitted = (req: Request) =>
  !!launchSecret && req.headers.get("X-Study-Session") === launchSecret;
const fresh = (secret: string) => secret && secret === launchSecret;

// The browser never controls a dispatch body. Both study and review tickets
// are single-use, expire after 15 minutes and carry the exact Git input SHA.
function authorize(batch: H.DispatchInput) {
  for (const [id, t] of tickets) {
    if (t.expires < Date.now()) tickets.delete(id);
  }
  if (tickets.size >= 32) tickets.delete(tickets.keys().next().value!);
  const id = crypto.randomUUID();
  const expiresAt = Date.now() + 15 * 60_000;
  tickets.set(id, { batch, expires: expiresAt });
  return { ticket: id, expiresAt };
}

async function action(
  req: Request,
  name: string,
  a: Row,
  info: Deno.ServeHandlerInfo,
) {
  const privileged = permitted(req);
  if (
    [
      "paper",
      "paper-bundle",
      "paper-venues",
      "paper-review",
      "paper-project",
      "paper-draft",
    ]
      .includes(name)
  ) {
    if (!privileged) return error("请使用专用工作台链接。", 403);
    if (name === "paper-venues") return json(paperVenues());
    if (name === "paper") return json(await editorPreview(a));
    if (a.confirm !== true) return error("请先确认本次操作。", 403);
    if (name === "paper-draft") return json(await draftWithCodex(a));
    if (name === "paper-project") return json(await saveProject(a));
    if (name === "paper-review") {
      const secret = launchSecret;
      const review = await prepareReview(a);
      if (!fresh(secret)) return error("请重新打开工作台。", 403);
      return json({ ...review, ...authorize(review.batch) });
    }
    const zip = await packagePaper(a);
    return new Response(new Uint8Array(zip), {
      headers: {
        ...headers,
        "content-type": "application/zip",
        "content-disposition": "attachment; filename=research-orchestra.zip",
      },
    });
  }
  if (name === "math") {
    if (
      !privileged || a.action === "command" ||
      (a.action === "create" && a.confirm !== true)
    ) {
      return error("请使用专用工作台链接，并确认新建数学课题。", 403);
    }
    return json(await math(a));
  }
  if (name === "info") {
    const choices = presentEngines().filter((e) => engines.includes(e.id)).map((
      { id, label, available },
    ) => ({ id, label, available }));
    return json({
      launch: privileged,
      subscription: privileged && chatGPTOnly() ? await subscriptionStatus() : undefined,
      engines: choices,
      studies: H.studyRuns().map((r) => ({
        ...r,
        controlled: privileged && controlled.has(r.id),
      })),
    });
  }
  if (name === "preview") return json(preview(a));
  if (name === "analyze") return json(analyzeTable(a));
  if (name === "sample-size") return json(core("design", a));
  if (name === "source-check") {
    // Local normalization only, with one verdict per input row. There is
    // deliberately no search, file resolution or network fallback here.
    if (Object.keys(a).length !== 1 || !Array.isArray(a.records) || a.records.length > 24) {
      return error("Expected at most 24 references", 400);
    }
    return json({ rows: a.records.map((record) => {
      try {
        const [entry] = core<Source[]>("sources", { sources: [record] });
        if (entry.ref.startsWith("repo:")) return { error: "local" };
        return { entry };
      } catch {
        return { error: "invalid" };
      }
    }) });
  }
  if (name === "sources") {
    const disconnect = new AbortController();
    info.completed.catch(() => disconnect.abort());
    return json(await findSources(a, disconnect.signal));
  }
  if (name === "citation-check") {
    const disconnect = new AbortController();
    info.completed.catch(() => disconnect.abort());
    return json(await checkCitations(a, disconnect.signal));
  }
  if (name === "create") {
    if (a.confirm !== true) throw new Error("请确认创建本机研究目录。");
    const { batch, plan } = preview(a);
    const secret = launchSecret;
    const workspace = await createStudy(a);
    const request = { ...batch, repo: workspace.repo, base: workspace.head! };
    const access = privileged && fresh(secret) ? authorize(request) : {};
    return json({ ...workspace, batch: request, plan, ...access });
  }
  if (name === "start") {
    if (!privileged || a.confirm !== true) {
      return error("需要从研究工作台启动，并明确同意调用模型。", 403);
    }
    if (chatGPTOnly()) await requireChatGPT();
    const id = String(a.ticket);
    const prepared = tickets.get(id);
    tickets.delete(id);
    if (!prepared || prepared.expires < Date.now()) {
      throw new Error("本次计划已使用或已过期，请重新创建研究。");
    }
    const result = await H.dispatch(prepared.batch);
    const runId = result.match(/run (\S+);/)![1];
    controlled.add(runId);
    return json({ runId });
  }
  const runId = typeof a.runId === "string" ? a.runId : "";
  if (name === "status") return json(await H.studyStatus(runId));
  if (name === "report") return json(await H.studyReport(runId));
  if (name === "archive") {
    if (!privileged || typeof a.head !== "string" || a.confirm !== true) {
      return error("请在专用工作台确认导出原始资料。", 403);
    }
    const bytes = await H.studyArchive(runId, a.head);
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...headers,
        "content-type": "application/zip",
        "content-disposition": "attachment; filename=study-" + runId + ".zip",
      },
    });
  }
  if (name === "cancel" || name === "retry" || name === "resume") {
    if (!privileged || !controlled.has(runId) || a.confirm !== true) {
      return error("只能在启动研究的工作台内确认此操作。", 403);
    }
    if (name === "cancel") return json({ message: await H.cancel({ runId }) });
    if (name === "resume") return json(await H.resumeStudy(runId, true));
    const status = await H.studyStatus(runId);
    const task = status.stages.find((t) => t.id === a.taskId);
    if (
      !task || typeof a.feedback !== "string" || a.feedback.length > 2000 ||
      !a.feedback.trim()
    ) throw new Error("请选择要重试的阶段，并说明修改要求。");
    const recovery = typeof a.evidence === "string" && a.evidence.trim()
      ? { evidence: a.evidence, change: a.feedback }
      : undefined;
    return json({
      message: await H.retry({
        runId,
        taskId: task.id,
        feedback: a.feedback,
        recovery,
        refreshInputs: status.stale.includes(task.id),
      }),
    });
  }
  return error("Unknown studio operation", 404);
}

const paperBytes = 8 * 1024 * 1024;

async function openArchive(req: Request) {
  if (!permitted(req)) return error("请使用专用工作台链接。", 403);
  if (req.headers.get("content-type") !== "application/zip" || !req.body) {
    return error("请提供研究工作台导出的 ZIP。", 415);
  }
  const pin = req.headers.get("X-Study-Manifest") ?? undefined;
  if (pin !== undefined && !/^[a-fA-F0-9]{64}$/.test(pin)) {
    return error("请填写完整的 64 位清单摘要。", 400);
  }
  const folder = await Deno.makeTempDir({ prefix: "orchestra-read-" });
  try {
    const path = join(folder, "research.zip");
    let size = 0;
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > paperBytes) throw new Error("研究包不能超过 8 MiB。");
        controller.enqueue(chunk);
      },
    });
    await Deno.writeFile(path, req.body.pipeThrough(limit), {
      mode: 0o600,
      createNew: true,
    });
    const result = await reopenPaper(path, pin);
    if (new TextEncoder().encode(JSON.stringify(result.request)).length > paperBytes - 1024) {
      return error("研究资料过大，请从命令行使用 paper reopen。", 413);
    }
    return json(result);
  } finally {
    await Deno.remove(folder, { recursive: true });
  }
}

export async function studioHandler(
  req: Request,
  url: URL,
  info: Deno.ServeHandlerInfo,
) {
  if (workerDepth()) return error("Unavailable to worker processes", 403);
  const asset = assets.get(url.pathname);
  if (req.method === "GET" && asset) {
    const [path, type] = asset;
    return new Response(await Deno.readFile(new URL(path, import.meta.url)), {
      headers: {
        ...headers,
        "content-type": type.startsWith("text/") ? type + "; charset=utf-8" : type,
      },
    });
  }
  if (req.method !== "POST" || !url.pathname.startsWith("/studio/api/")) {
    return error("Not found", 404);
  }
  if (
    req.headers.get("origin") !== url.origin ||
    req.headers.get("X-Study-Request") !== "1" ||
    req.headers.get("host") !== url.host
  ) return error("Use the local study page", 403);
  if (url.pathname === "/studio/api/paper-reopen") {
    try {
      return await openArchive(req);
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("expected_manifest_sha256")) {
        return error("清单摘要与指定版本不符，请核对原包和完整摘要。", 400);
      }
      return error(
        /[\u4e00-\u9fff]/.test(message)
          ? message.slice(0, 400)
          : "无法校验研究包。请选用工作台导出的完整 ZIP，确认文件没有损坏。",
        400,
      );
    }
  }
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/json"
  ) return error("Expected JSON", 415);
  const op = url.pathname.slice("/studio/api/".length);
  if (/^(?:draft|recovery)-(?:list|save|read|delete)$/.test(op) || op === "recovery-settings") {
    if (!permitted(req)) return error("请使用专用工作台链接。", 403);
    const secret = launchSecret;
    try {
      const data = await readJson(req.body, op.endsWith("-save") ? draftBytes : 1024);
      if (!fresh(secret)) return error("请使用专用工作台链接。", 403);
      const a = object(data);
      if (a !== data) return error("草稿格式无效，请检查输入。", 400);
      if (
        (op === "draft-save" || op.endsWith("-delete") || op === "recovery-settings") &&
        a.confirm !== true
      ) {
        return error("请先确认本次操作。", 403);
      }
      return json(await draftOperation(op, a));
    } catch (e) {
      if (e instanceof Error && (e.message === "Body too large" || e.message === draftTooLarge)) {
        return error(draftTooLarge, 413);
      }
      return e instanceof DraftError
        ? error(e.message, e.status)
        : error("草稿格式无效，请检查输入。", 400);
    }
  }
  try {
    const paper = /^\/studio\/api\/paper(?:$|-)/.test(url.pathname);
    const data = await readJson(req.body, paper && permitted(req) ? paperBytes : 2_500_000);
    if (object(data) !== data) throw new Error("Expected an object");
    return await action(req, op, object(data), info);
  } catch (e) {
    return error(
      e instanceof Error ? e.message.slice(0, 600) : "检查输入后重试。",
      400,
    );
  }
}
