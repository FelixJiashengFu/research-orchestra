// Mathematics shares the workbench transport. Only an explicit action grants
// model turns, and an imported study stays editable before project creation.
import { locale, onLanguageChange, t, ui } from "./i18n.js";

export function bindMath(
  {
    $,
    api,
    button,
    text,
    download,
    confirmAction,
    setOptions,
    toast,
    attachNote,
    leaveForm,
  },
) {
  let visible = false,
    active = null,
    catalogOffset = null,
    ready = false,
    timer,
    busy = false;
  let environment, latestWorkers, projectList = [];
  let cursor = 0, journal = [], view = "report", revision = 0, pollVersion = 0;
  const issue = (e) => {
    $("math-notice").textContent = e.message || String(e);
  };
  const run = async (fn) => {
    if (busy) return;
    busy = true;
    $("math-notice").textContent = "";
    $("math").setAttribute("aria-busy", "true");
    try {
      await fn();
    } catch (e) {
      issue(e);
    } finally {
      busy = false;
      $("math").removeAttribute("aria-busy");
    }
  };
  const selected = () => document.querySelector('input[name="math-mode"]:checked').value;
  const send = (action, params = {}) =>
    api("math", { action, ...(active ? { id: active.id } : {}), ...params });
  async function invoke(action, params = {}) {
    const id = active?.id;
    let value = await send(action, params);
    while (value.pending && value.job) {
      $("math-message").textContent = t("操作正在执行，读取任务 ", "Waiting for task ") + value.job;
      value = await send("result", { id, job: value.job, waitMs: 15000 });
    }
    if (value.job && value.next != null) {
      throw new Error(
        t(
          "结果超过自动读取上限。请使用 math result 分页读取任务 ",
          "Result too large. Use math result to page through task ",
        ) + value.job,
      );
    }
    return value;
  }
  function checkRow(label, value) {
    $("math-check").append(text("dt", label), text("dd", value));
  }
  async function refreshProjects() {
    const { projects } = await send("list");
    projectList = projects;
    renderProjects();
  }
  function renderProjects() {
    const projects = projectList;
    const items = $("math-projects");
    items.replaceChildren();
    for (const p of projects) {
      const b = button(
        "",
        () => run(async () => activate(await invoke("open", { id: p.id }))),
        "math-project",
      );
      b.append(
        text("strong", p.problem),
        text(
          "small",
          p.preset.toUpperCase() + " · " +
            new Date(p.createdAt).toLocaleDateString(locale()) +
            (p.open ? t(" · 已打开", " · Open") : ""),
        ),
      );
      b.setAttribute("aria-current", String(active?.id === p.id));
      items.append(b);
    }
    if (!projects.length) {
      items.append(
        text(
          "p",
          t(
            "暂无课题。输入问题或选择一个证明示例。",
            "No projects yet. Enter a question or load a proof example.",
          ),
          "hint",
        ),
      );
    }
  }
  function renderEnvironment() {
    const d = environment;
    $("math-online").textContent = t("本机就绪", "Ready");
    const check = $("math-check");
    check.replaceChildren();
    checkRow(t("内核版本", "Kernel"), d.revision.slice(0, 8));
    checkRow("Node.js", d.node);
    checkRow("Codex CLI", d.codex ? t("已检测到", "Detected") : t("未检测到", "Not detected"));
    checkRow(
      t("外部计算", "Computation"),
      d.execMode === "sandbox" ? t("沙箱", "Sandbox") : t("已关闭", "Off"),
    );
    setOptions($("math-pack"), [
      ["v5r", "v5r"],
      ...d.packs.filter((p) => p !== "v5r").map((p) => [p, p]),
      ["", t("仅框架", "Framework only")],
    ]);
  }
  onLanguageChange(() => {
    if (!ready) return;
    renderEnvironment();
    renderProjects();
    if (!active) return;
    $("math-title").textContent = active.preset.toUpperCase() + " · " + active.tools +
      t(" 个工具", " tools");
    if (latestWorkers) updateCounts(latestWorkers);
    if (view === "events") drawEvents();
    $("math-download").textContent = view === "files"
      ? t("下载所选记录", "Download selection")
      : ui("下载研究记录");
  });
  async function show() {
    visible = true;
    await run(async () => {
      if (!ready) {
        const info = await api("info");
        if (!info.launch) {
          $("math-create").disabled = true;
          throw new Error(
            t(
              "请用 research 的 studio 操作或 deno task studio 打开专用工作台，以管理数学课题。",
              "Open the private workbench with the research studio action or deno task studio to manage math projects.",
            ),
          );
        }
        $("math-online").textContent = t("正在加载", "Loading");
        const d = await send("doctor");
        environment = d;
        renderEnvironment();
        ready = true;
      }
      await refreshProjects();
      if (active) await poll();
    });
  }
  function hide() {
    visible = false;
    clearTimeout(timer);
    pollVersion++;
  }
  function fresh(problem) {
    leaveForm();
    active = null;
    cursor = 0;
    journal = [];
    revision++;
    pollVersion++;
    clearTimeout(timer);
    $("math-active").hidden = true;
    $("math-form").hidden = false;
    $("math-question").value = problem;
    $("math-notice").textContent = "";
    for (const e of document.querySelectorAll(".math-project")) {
      e.setAttribute("aria-current", "false");
    }
  }
  function updateCounts(w) {
    latestWorkers = w;
    const labels = [[t("授权回合", "Granted"), w.budget], [t("已启动", "Started"), w.started], [
      t("运行中", "Running"),
      w.running,
    ], [t("剩余回合", "Available"), w.available]];
    $("math-counts").replaceChildren(...labels.map(([label, n]) => {
      const cell = document.createElement("div");
      cell.append(text("small", label), text("strong", String(n ?? 0)));
      return cell;
    }));
    for (const id of ["math-start", "math-resume", "math-step"]) {
      $(id).disabled = !w.available;
    }
  }
  const print = (v) => typeof v === "string" ? v : JSON.stringify(v, null, 2);
  function drawEvents() {
    $("math-output").textContent = journal.length
      ? journal.slice().reverse().map((e) => print(e)).join("\n\n")
      : t(
        "尚无事件。开启成员研究后可查看进度和报告。",
        "No events yet. Start research to see progress and reports.",
      );
  }
  async function poll() {
    clearTimeout(timer);
    if (!visible || !active) return;
    const version = ++pollVersion;
    const events = await invoke("events", { after: cursor, waitMs: 0 });
    if (version !== pollVersion || !visible || !active) return;
    journal = [...journal, ...(events.events || [])].slice(-128);
    cursor = events.cursor;
    updateCounts(events.workers || {});
    if (view === "events") drawEvents();
    if (events.workers?.running > 0 || events.workers?.available > 0) {
      timer = setTimeout(() => poll().catch(issue), 3000);
    }
  }
  function output(result) {
    $("math-output").textContent = print(result.report ?? result);
  }
  async function describe() {
    const tool = $("math-tools").value;
    $("math-schema").textContent = "";
    $("math-args").value = "{}";
    $("math-invoke").disabled = !tool;
    if (!tool) {
      $("math-output").textContent = t("没有匹配的工具。", "No matching tools.");
      return;
    }
    const spec = await invoke("catalog", { tool });
    $("math-schema").textContent = print(spec.parameters);
    $("math-output").textContent = spec.description;
  }
  async function catalog(more = false) {
    const r = await invoke("catalog", {
      query: $("math-filter").value.trim(),
      offset: more ? catalogOffset : 0,
    });
    if (!more) $("math-tools").replaceChildren();
    for (const item of r.tools) {
      $("math-tools").add(new Option(item.name, item.name));
    }
    catalogOffset = r.next;
    $("math-more").hidden = r.next == null;
    $("math-message").textContent = t("已显示 ", "Showing ") + $("math-tools").length + " / " +
      r.total + t(" 个工具。调用前先检查参数定义。", " tools. Check the parameter schema first.");
    if (!more) await describe();
  }
  async function display(next) {
    const current = ++revision;
    view = next;
    for (const b of document.querySelectorAll("[data-math-view]")) {
      b.setAttribute("aria-pressed", String(b.dataset.mathView === next));
    }
    $("math-output").textContent = "";
    $("math-message").textContent = "";
    $("math-catalog").hidden = next !== "catalog";
    $("artifact-label").hidden = next !== "files";
    $("math-download").textContent = next === "files"
      ? t("下载所选记录", "Download selection")
      : t("下载研究记录", "Download record");
    if (next === "files") {
      const result = await invoke("files");
      setOptions($("math-file"), result.files.map((f) => [f, f]));
      $("math-message").textContent = result.files.length
        ? t("已列出 ", "Found ") + result.files.length + t(" 个成果文件。", " output files.")
        : t("尚无可查看的成果文件。", "No output files to display.");
      if (result.files.length) await showFile();
      return;
    }
    if (next === "catalog") return await catalog();
    if (next === "events") {
      drawEvents();
      return;
    }
    const result = await invoke(next);
    if (current === revision) output(result);
  }
  async function activate(project) {
    leaveForm();
    active = project;
    cursor = 0;
    journal = [];
    pollVersion++;
    clearTimeout(timer);
    $("math-form").hidden = true;
    $("math-active").hidden = false;
    document.querySelector('[data-math-view="files"]').hidden = project.preset === "vmu-member";
    $("math-title").textContent = project.preset.toUpperCase() + " · " +
      project.tools + t(" 个工具", " tools");
    $("math-subject").textContent = project.problem;
    $("math-path").textContent = project.workspace + "\n" + project.session;
    $("math-control").hidden = project.preset === "vmu-member";
    $("math-step").hidden = project.preset !== "vmu";
    $("math-start").hidden = project.preset === "vmu" &&
      !project.packs?.includes("v5r");
    $("math-filter").value = "";
    $("math-tools").replaceChildren();
    updateCounts(project.workers);
    await refreshProjects();
    await poll();
    await display("report");
  }
  function newProblem(value) {
    if (busy) return;
    const apply = () => {
      fresh(value);
      $("math-question").focus();
    };
    if (!active && $("math-question").value.trim() && $("math-question").value !== value) {
      confirmAction(
        t("替换数学问题？", "Replace the problem?"),
        t("尚未创建课题，当前输入会丢失。", "This will discard the current unsaved problem."),
        t("替换", "Replace"),
        apply,
      );
    } else apply();
  }
  $("math-new").onclick = () => newProblem("");
  $("math-refresh").onclick = show;
  $("math-modes").onchange = () => {
    $("math-pack-label").hidden = !selected().startsWith("vmu");
    $("math-parallel").disabled = selected() === "vmu-member";
  };
  $("math-example").onclick = () =>
    newProblem(t(
      "证明对每个正整数 n，都有 1 + 3 + … + (2n − 1) = n²。分别给出归纳证明和几何解释，核对 n = 1 的情形。",
      "Prove that 1 + 3 + … + (2n − 1) = n² for each positive integer n. Give an induction proof and a geometric argument. Check n = 1.",
    ));
  $("math-create").onclick = () =>
    run(async () => {
      const preset = selected(),
        problem = $("math-question").value.trim(),
        model = $("math-model").value.trim();
      if (!$("math-parallel").checkValidity()) {
        $("math-parallel").reportValidity();
        return;
      }
      if (!problem) throw new Error(t("请填写数学问题。", "Enter a math problem."));
      const pack = $("math-pack").value;
      const project = await send("create", {
        problem,
        preset,
        parallel: Number($("math-parallel").value),
        confirm: true,
        ...(model ? { model } : {}),
        ...(preset.startsWith("vmu") ? { packs: pack ? [pack] : [] } : {}),
      });
      await activate(project);
    });
  for (const el of document.querySelectorAll("[data-math-view]")) {
    el.onclick = () => run(() => display(el.dataset.mathView));
  }
  $("math-search").onsubmit = (e) => {
    e.preventDefault();
    run(() => catalog());
  };
  $("math-more").onclick = () => run(() => catalog(true));
  $("math-tools").onchange = () => run(describe);
  async function showFile() {
    const result = await invoke("read", { file: $("math-file").value });
    $("math-output").textContent = result.text;
  }
  $("math-file").onchange = () => run(showFile);
  function selectedNote() {
    if (view === "files" && !$("math-file").value) {
      throw new Error(t("请选择一个已有的成果文件。", "Select an existing file."));
    }
    return invoke(
      "attach",
      view === "files" ? { file: $("math-file").value } : {},
    );
  }
  function mutation(action, label, description, params = {}) {
    const id = active.id;
    confirmAction(label, description, label, () =>
      run(async () => {
        if (id !== active?.id) {
          throw new Error(t("课题已切换，请重新确认。", "The project changed. Confirm again."));
        }
        const result = await invoke(action, { ...params, confirm: true });
        if (action === "close") {
          fresh("");
          await refreshProjects();
          toast(t("会话已关闭，课题已保留。", "Session closed. Project retained."));
          return;
        }
        await poll();
        if (action !== "call") await display("events");
        $("math-message").textContent = label + t("已完成。", " completed.");
        output(result);
      }));
  }
  $("math-budget").onclick = () => {
    const turns = Number($("math-turns").value);
    if (!Number.isInteger(turns) || turns < 1 || turns > 10000) {
      issue(new Error(t("请填写 1 至 10000 的整数。", "Enter a whole number from 1 to 10,000.")));
      return;
    }
    mutation(
      "budget",
      t("授权 ", "Grant ") + turns + t(" 个回合", " turns"),
      t(
        "已有任务可能立即使用新额度。成员会通过本机 Codex 处理课题内容，可能产生费用。回合数不等于费用上限。",
        "Existing tasks may use new turns immediately. Members use Codex with your ChatGPT plan. Turn counts do not cap usage.",
      ),
      { turns },
    );
  };
  for (
    const [action, label] of [
      ["start", "开始研究"],
      ["pause", "暂停"],
      ["resume", "继续研究"],
      ["step", "推进一步"],
      ["close", "关闭会话"],
    ]
  ) {
    $("math-" + action).onclick = () =>
      mutation(
        action,
        action === "resume" ? t("继续研究", "Resume research") : ui(label),
        action === "close"
          ? t(
            "将停止当前成员并保留研究文件，剩余回合不结转。",
            "Stop active members and keep project files. Unused turns do not carry over.",
          )
          : action === "pause"
          ? t(
            "暂停新的成员调度。请在事件记录中核对在途任务。",
            "Pause new assignments. Check Events for tasks still in progress.",
          )
          : t(
            "将使用已授权的 Codex 成员回合，课题内容会传给所选模型服务商。",
            "This uses your authorized Codex turns and sends project content to OpenAI.",
          ),
      );
  }
  $("math-invoke").onclick = () => {
    try {
      const tool = $("math-tools").value;
      const args = JSON.parse($("math-args").value);
      if (!args || Array.isArray(args) || typeof args !== "object") {
        throw new Error(t("请输入 JSON 对象。", "Enter a JSON object."));
      }
      mutation(
        "call",
        t("调用工具", "Run tool"),
        t("将执行 ", "Run ") + tool +
          t(
            "。请先核对参数。此操作可能修改当前课题、使用已授权回合或触发已启用的沙箱计算。",
            ". Check the parameters first. This may modify the project, use granted turns or run enabled sandbox computations.",
          ),
        { tool, args },
      );
    } catch (e) {
      issue(e);
    }
  };
  $("math-download").onclick = () =>
    run(async () => {
      const note = await selectedNote();
      download(note.name, note.text);
    });
  $("math-to-study").onclick = () =>
    run(async () => {
      const note = await selectedNote();
      await attachNote(note, active.problem);
    });
  function capture() {
    if (active) return null;
    return {
      question: $("math-question").value, mode: selected(),
      parallel: $("math-parallel").value, model: $("math-model").value,
      pack: $("math-pack").value,
    };
  }
  function restore(data, done) {
    if (busy) return toast(t("请等当前操作结束后再打开。", "Wait for the current task to finish."));
    const radio = Array.from(document.querySelectorAll('[name="math-mode"]'))
      .find((el) => el.value === data.mode);
    if (!radio) return toast(t("当前版本不支持此研究模式。", "This mode is unavailable."));
    const apply = () => {
      fresh(data.question);
      radio.checked = true;
      $("math-modes").onchange();
      $("math-parallel").value = data.parallel;
      $("math-model").value = data.model;
      // Doctor populates this select on first opening Mathematics. Give
      // setOptions a previous selection so the saved pack survives that load.
      if (!ready) $("math-pack").replaceChildren(new Option(data.pack, data.pack));
      $("math-pack").value = data.pack;
      done();
    };
    if (!active && !$("math-question").value && !$("math-model").value &&
      selected() === "v3" && $("math-parallel").value === "3") return apply();
    confirmAction(t("恢复数学问题？", "Restore this math problem?"),
      t("将切换到恢复的表单。已创建的课题会保留，不会启动或停止任务。",
        "Switch to the recovered form. Existing projects stay intact. No tasks start or stop."),
      t("恢复", "Restore"), apply);
  }
  return { show, hide, fresh, capture, restore };
}
