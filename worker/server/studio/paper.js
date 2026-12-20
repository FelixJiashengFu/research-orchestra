// This tab owns a snapshot. Nothing from study design, other reports or the
// clipboard is included unless the user explicitly transfers it.
export const venues = {
  cvpr2025: "CVPR 2025",
  iclr2025: "ICLR 2025",
  icml2026: "ICML 2026",
  neurips2026: "NeurIPS 2026",
  aaai2027: "AAAI 2027",
  acl: "ACL",
  "acm-sigconf": "ACM SIGCONF",
  "ieee-conference": "IEEE Conference",
  "journal-acs-jctc-jpc-jcim": "ACS · JCTC / JPC / JCIM",
  "journal-aip-jcp": "AIP · JCP",
  "journal-chinese-gb7714": "中文期刊 · GB/T 7714",
  "journal-elsevier-commatsci": "Computational Materials Science",
  "journal-nature": "Nature",
  "journal-nature-biotech": "Nature Biotechnology",
  "journal-nature-methods": "Nature Methods",
  "journal-npj-compmater": "npj Computational Materials",
  "journal-rsc-pccp": "RSC · PCCP",
  "math-modeling-cumcm": "数学建模 · CUMCM",
  "math-modeling-mcm": "数学建模 · MCM",
};

function ledgerView(
  { $, text, button, fmt, signed, trend, kindNames, toast, svg },
) {
  const editor = $("paper-draft");
  function find(mark) {
    const id = "[" + mark + "]";
    let from = editor.value.indexOf(id, editor.selectionEnd);
    if (from < 0) from = editor.value.indexOf(id);
    editor.focus();
    if (from < 0) return toast("当前正文没有 " + id + " 标记。");
    editor.setSelectionRange(from, from + id.length);
  }
  function insert(value) {
    if (editor.readOnly) return;
    // Never replace selected draft text when inserting an evidence reference.
    const pos = editor.selectionEnd;
    editor.focus();
    editor.setRangeText(value, pos, pos, "end");
    editor.dispatchEvent(new Event("input"));
  }
  function jump(number) {
    const lines = editor.value.split("\n");
    const start = number === 1
      ? 0
      : lines.slice(0, number - 1).join("\n").length + 1;
    editor.focus();
    editor.setSelectionRange(start, start + (lines[number - 1]?.length || 0));
  }
  function marker(id) {
    const mark = button("[" + id + "]", () => find(id), "paper-mark");
    mark.setAttribute("aria-label", "在正文中查找 " + id);
    return mark;
  }
  function roundView(row, unit) {
    const id = "R" + row.round;
    const block = text("div", "", "paper-round");
    const head = text("div", "", "paper-record");
    head.append(marker(id), text("strong", row.method));
    const stat = text("div", "", "paper-value");
    stat.append(
      text("strong", signed(row.improvement), trend(row.improvement)),
      text("span", unit + " 平均改善值"),
    );
    const tally = text("div", "", "paper-tally");
    const distribution = svg("svg", {
      viewBox: "0 0 100 4",
      preserveAspectRatio: "none",
      "aria-hidden": "true",
      class: "paper-distribution",
    });
    let offset = 0;
    for (
      const [n, color] of [[row.wins, "teal"], [row.ties, "border"], [
        row.losses,
        "red",
      ]]
    ) {
      const width = n * 100 / row.pairs;
      distribution.append(
        svg("rect", {
          x: offset,
          width,
          height: 4,
          fill: "var(--" + color + ")",
        }),
      );
      offset += width;
    }
    const detail = text("div");
    detail.append(
      text(
        "small",
        "基线均值 " + fmt(row.baselineMean) + " → 方案均值 " +
          fmt(row.candidateMean),
      ),
      text(
        "small",
        row.pairs + " 对样本 · 改善 " + row.wins + " · 持平 " + row.ties +
          " · 变差 " + row.losses,
      ),
    );
    const claim = "[" + id + "] improvement=" + row.improvement + " " + unit;
    const add = button("插入数值", () => insert("\n" + claim + "\n"), "quiet");
    add.title = claim;
    add.setAttribute("aria-label", "插入数值 " + id + " 的改善值");
    tally.append(detail, add);
    block.append(head, stat, distribution, tally);
    return block;
  }
  function sourceView(source, index) {
    const id = "S" + (index + 1);
    const block = text("div", "", "paper-record");
    const detail = text("div");
    detail.append(
      text("strong", source.title || kindNames[source.kind] || source.kind),
      text("small", source.ref),
    );
    const add = button("引用", () => insert("[" + id + "]"), "quiet");
    add.setAttribute("aria-label", "插入引用 " + id);
    block.append(marker(id), detail, add);
    return block;
  }
  return {
    render({ summary, sources }) {
      $("paper-metric").textContent = summary.metric + " · " + summary.unit +
        (summary.direction === "minimize" ? " · 越低越好" : " · 越高越好");
      $("paper-rounds").replaceChildren(
        ...summary.rounds.map((r) => roundView(r, summary.unit)),
      );
      $("paper-source-heading").textContent = "来源 · " + sources.length;
      $("paper-sources").replaceChildren(...sources.map(sourceView));
    },
    findings(issues) {
      const errors = issues.filter((i) => i.severity === "error").length;
      $("paper-verdict").className = issues.length ? "worse" : "local";
      $("paper-verdict").textContent = issues.length
        ? errors + " 处错误 · " + (issues.length - errors) + " 条建议"
        : "未发现问题";
      $("paper-issues").replaceChildren(
        ...(issues.length
          ? issues.map((i) => {
            const row = text("div", "", "paper-issue");
            const name = i.severity === "error" ? "错误" : "建议";
            row.append(
              text("strong", name, i.severity === "error" ? "worse" : ""),
            );
            row.append(
              i.line
                ? button(i.message, () => jump(i.line), "quiet")
                : text("p", i.message),
            );
            return row;
          })
          : [
            text(
              "p",
              "引用标记、结构化数值和措辞已检查。请另行核对论点与原始资料。",
              "hint",
            ),
          ]),
      );
    },
    plan(review) {
      $("paper-review").hidden = !review;
      if (!review) return;
      const tasks = new Map(review.batch.tasks.map((t) => [t.id, t]));
      $("paper-waves").replaceChildren(
        ...review.plan.waves.map((wave, index) => {
          const block = text("div", "", "paper-wave");
          block.append(
            text(
              "small",
              "第 " + (index + 1) + " 批" + (wave.length > 1 ? " · 并行" : ""),
            ),
          );
          for (const id of wave) {
            const task = tasks.get(id);
            const details = text("details");
            details.append(
              text("summary", task.title || id),
              text("p", task.prompt),
            );
            block.append(details);
          }
          return block;
        }),
      );
    },
  };
}

// Model calls are separate from local previews and local workspace creation.
// Each confirmation refers to one exact preview and one single-use ticket.
function reviewActions({ $, api, confirmAction, download, toast }, state, run) {
  $("paper-plan").onclick = () => {
    const snapshot = state.preview;
    if (snapshot?.review) download("paper-review.json", snapshot.review.batch);
  };
  $("paper-project").onclick = () => {
    const snapshot = state.preview;
    if (!snapshot) return;
    if (snapshot.issues.some((i) => i.severity === "error")) {
      toast("请先修复稿件中的错误并重新检查。");
      return;
    }
    confirmAction(
      "保存到 PaperOrchestra Studio？",
      "将「" + snapshot.title +
        "」的稿件、来源、实验记录和所选模板存入本机 Studio 项目库。相同版本会复用已有项目。不会覆盖旧稿，也不会启动模型。",
      "保存项目",
      () =>
        run("正在写入本机 Studio 项目库…", async () => {
          if (snapshot !== state.preview) return;
          const project = await api("paper-project", state.payload);
          const message = project.reused
            ? "此版本已在项目库中"
            : "已保存到本机项目库";
          $("paper-saved").textContent = message + " · " + project.title +
            " · " + project.projectId +
            "。在 Studio 的项目列表中按标题查找，或用 po_projects 读取这个编号。";
          $("paper-saved").hidden = false;
          state.modified = false;
          toast(message);
        }, false),
    );
  };
  $("paper-bundle").onclick = () => {
    const snapshot = state.preview;
    if (!snapshot) return;
    const warning = snapshot.issues.length
      ? "仍有检查意见，继续写作前请先核对。\n"
      : "";
    confirmAction(
      "导出研究包？",
      warning +
        "将导出稿件、来源、实验数据和模板信息。请在分享前核实内容及授权。\n清单 " +
        snapshot.manifestSha256.slice(0, 12) + " · " + snapshot.files.length +
        " 个文件",
      "下载 ZIP",
      () =>
        run("正在校验并打包…", async (signal) => {
          if (snapshot !== state.preview) return;
          const zip = await api("paper-bundle", state.payload, signal);
          if (signal.aborted) return;
          download(
            "research-" + snapshot.manifestSha256.slice(0, 12) + ".zip",
            zip,
          );
          state.modified = false;
        }),
    );
  };
  $("paper-prepare").onclick = () => {
    const snapshot = state.preview;
    if (!snapshot?.review) return;
    confirmAction(
      "准备本机复核项目？",
      "将稿件、来源和实验数据写入新的本机目录。请在派工前检查任务和资料。此步骤不调用模型。",
      "创建本机项目",
      () =>
        run("正在准备独立复核项目…", async () => {
          if (snapshot !== state.preview) return;
          state.prepared = await api("paper-review", state.payload);
          $("paper-repo").textContent = state.prepared.repo;
          $("paper-ready").hidden = false;
        }, false),
    );
  };
  $("paper-start").onclick = () => {
    const job = state.prepared;
    if (!job) return;
    const { tasks, maxTokens, engine } = job.batch;
    const engines = [
      ...new Set(tasks.map((t) => t.engine || engine || "codex")),
    ];
    confirmAction(
      "现在派工复核？",
      tasks.length + " 个只读报告任务 · " + engines.join(" / ") + " · " +
        (maxTokens ?? 50000).toLocaleString("zh-CN") + " Token 预算。\n" +
        "稿件和研究资料将交给 Codex，使用你的 ChatGPT 账号额度。在途任务可超出预算。确认你有权提供这些资料。",
      "启动复核",
      () =>
        run("正在派工…", async () => {
          if (job !== state.prepared) return;
          state.prepared = null;
          $("paper-ready").hidden = true;
          const { runId } = await api("start", {
            ticket: job.ticket,
            confirm: true,
          });
          state.started = true;
          $("paper-dispatched").querySelector("span").textContent =
            "已派工复核 · " + runId;
          $("paper-dispatched").hidden = false;
          toast("已提交复核任务，请在工人面板中查看。");
        }, false),
    );
  };
}

export function bindPaper(helpers) {
  const {
    $,
    api,
    confirmAction,
    download,
    selectTab,
    text,
    toast,
    readFile,
    hasComparison,
  } = helpers;
  const ledger = ledgerView(helpers);
  const title = $("paper-title"),
    editor = $("paper-draft"),
    venue = $("paper-venue");
  const state = { modified: false };
  let source, pending;

  function controls() {
    const busy = !!pending;
    const ready = !!state.preview && !busy;
    $("paper-intro").hidden = !!source;
    $("paper-work").hidden = $("paper-actions").hidden = !source;
    for (
      const id of ["paper-demo", "paper-reset", "paper-import", "paper-load"]
    ) {
      $(id).disabled = busy;
    }
    for (
      const btn of $("paper-work").querySelectorAll(
        ".paper-record .quiet, .paper-tally .quiet",
      )
    ) {
      btn.disabled = busy;
    }
    $("to-paper").disabled = busy || !hasComparison();
    $("report-paper").disabled = busy;
    $("paper-save").disabled = busy || !editor.value.trim();
    $("paper-write").disabled = !ready;
    $("paper-write").title = ready
      ? "使用你的 ChatGPT 登录生成写作建议"
      : "请先重新检查稿件";
    $("paper-audit").disabled = busy || !title.value.trim() ||
      !editor.value.trim();
    title.readOnly = editor.readOnly = venue.disabled = busy;
    $("paper-project").disabled = $("paper-bundle").disabled = !ready;
    $("paper-plan").disabled = $("paper-prepare").disabled = !ready;
    $("paper-prepare").hidden = !!state.prepared || !!state.started;
    $("paper-start").disabled = !ready || !state.prepared;
    $("paper-count").textContent = editor.value.length.toLocaleString("zh-CN") +
      " 字符";
    $("paper-progress").textContent = pending?.label || "";
  }

  async function run(label, action, cancellable = true) {
    if (pending) return;
    const job = { label, aborter: new AbortController(), cancellable };
    pending = job;
    $("paper-error").textContent = "";
    controls();
    try {
      await action(job.aborter.signal);
    } catch (e) {
      if (job.aborter.signal.aborted) return;
      $("paper-error").textContent = e.message;
      toast(e.message);
    } finally {
      if (pending === job) {
        pending = null;
        controls();
      }
    }
  }

  function invalidate() {
    state.preview = state.payload = state.prepared = null;
    state.started = false;
    $("paper-saved").hidden = true;
    $("paper-ready").hidden =
      $("paper-review").hidden =
      $("paper-guide").hidden =
      $("paper-payload").hidden =
      $("paper-dispatched").hidden =
        true;
    $("paper-verdict").className = "";
    $("paper-verdict").textContent = "";
    $("paper-issues").replaceChildren(
      text("p", "重新检查后可查看复核计划并导出研究包。", "hint"),
    );
    $("paper-state").className = "hint";
    $("paper-state").textContent = "内容已更改，等待检查";
    $("paper-error").textContent = "";
  }

  function show(snapshot, request) {
    invalidate();
    state.preview = snapshot;
    // Replay the exact checked inputs, including omitted defaults. The server
    // recomputes the manifest and checks the reviewed commit on every export.
    state.payload = {
      ...request,
      manifestSha256: snapshot.manifestSha256,
      confirm: true,
    };
    $("paper-origin").textContent = {
      table: "数据分析 · 导入快照",
      demo: "示例 · 模拟数据",
      reviewed: "复核记录 · " + source.head?.slice(0, 12),
      evidence: "证据 JSON · 导入快照",
    }[snapshot.kind];
    $("paper-lineage").textContent = {
      table: "此副本保留导入时的数值，未独立复现。更新表格后请重新导入。",
      demo: "模拟结果仅用于演示，不能据此判断真实表现。",
      reviewed: "运行 " + source.runId +
        " 的复核仅适用于原始版本。修改后请另行复核。",
      evidence: "已复算导入的数值。来源和复核记录仍需独立核实。",
    }[snapshot.kind];
    title.value = snapshot.goal ?? request.goal ?? snapshot.title;
    if (editor.value !== snapshot.draft) editor.value = snapshot.draft;
    venue.value = snapshot.venue;
    $("paper-guide").hidden = !snapshot.venueNote;
    $("paper-note").textContent = snapshot.venueNote;
    $("paper-payload").hidden = false;
    $("paper-files-heading").textContent = "包内文件 · " +
      snapshot.files.length;
    $("paper-files").replaceChildren(
      ...snapshot.files.map((name) => text("li", name)),
    );
    $("paper-sha").textContent = snapshot.manifestSha256;
    $("paper-state").className = snapshot.issues.length ? "worse" : "local";
    $("paper-state").textContent = snapshot.issues.length
      ? "请核对 " + snapshot.issues.length + " 条检查意见"
      : "当前版本已检查";
    ledger.render(snapshot);
    ledger.findings(snapshot.issues);
    ledger.plan(snapshot.review);
  }

  function replace(action) {
    if (pending) return;
    if (state.modified) {
      confirmAction(
        "替换编辑中的稿件？",
        "当前改动只保留在本页。请先保存稿件或导出研究包。",
        "替换稿件",
        action,
      );
    } else action();
  }

  function open(input, file) {
    replace(() => {
      selectTab("paper");
      $("paper-heading").focus();
      return run("正在复算数据并检查稿件…", async (signal) => {
        if (file) {
          const contents = await readFile(file);
          if (signal.aborted) return;
          try {
            input = { source: "evidence", evidence: JSON.parse(contents) };
          } catch {
            throw new Error("请上传数据分析或研究包中的 evidence.json。");
          }
        }
        const catalog = await api("paper-venues", {}, signal);
        if (signal.aborted) return;
        const request = {
          ...input,
          venue: input.venue ?? catalog.defaultVenue,
        };
        const snapshot = await api("paper", request, signal);
        if (signal.aborted) return;
        venue.replaceChildren(
          ...catalog.venues.map((v) => new Option(venues[v] ?? v, v)),
        );
        source = input;
        state.modified = false;
        show(snapshot, request);
      });
    });
  }

  $("paper-demo").onclick = () => open({ source: "demo" });
  $("paper-import").onclick = () => $("paper-evidence-file").click();
  $("paper-evidence-file").onchange = ({ target }) => {
    const file = target.files[0];
    target.value = "";
    if (file) open(null, file);
  };
  $("paper-load").onclick = () => $("paper-draft-file").click();
  $("paper-draft-file").onchange = ({ target }) => {
    const file = target.files[0];
    target.value = "";
    if (!file) return;
    confirmAction(
      "导入文稿？",
      "将用选定文件替换当前正文，保留实验记录和投稿模板。请重新检查引用和数值。",
      "替换正文",
      () =>
        run("正在读取文稿…", async (signal) => {
          const content = await readFile(file);
          if (signal.aborted) return;
          if (
            !content.trim() || content.includes("\0") || content.length > 300000
          ) {
            throw new Error("请提供最多 30 万字符的非空 UTF-8 文稿。");
          }
          editor.value = content;
          editor.dispatchEvent(new Event("input"));
          editor.focus();
        }),
    );
  };
  $("paper-compare").onclick = () => selectTab("compare");
  $("paper-history").onclick = () => selectTab("history");
  $("paper-reset").onclick = () =>
    replace(() => {
      source = null;
      state.modified = false;
      invalidate();
      title.value = editor.value = "";
      controls();
      $("paper-demo").focus();
    });
  title.maxLength = 2000;
  for (const element of [title, editor, venue]) {
    element.addEventListener("input", () => {
      state.modified = true;
      if (state.preview) invalidate();
      controls();
    });
  }
  $("paper-audit").onclick = () =>
    run("正在核对引用、数值和措辞…", async (signal) => {
      const request = {
        ...source,
        goal: title.value.trim(),
        draft: editor.value,
        venue: venue.value,
      };
      invalidate();
      const snapshot = await api("paper", request, signal);
      if (!signal.aborted) show(snapshot, request);
    });
  $("paper-write").onclick = () => {
    const snapshot = state.preview;
    if (!snapshot) return;
    if (snapshot.issues.some((i) => i.severity === "error")) {
      toast("请先修正核稿错误，再使用 Codex 写作。");
      return;
    }
    confirmAction(
      "用 ChatGPT 订阅生成写作建议？",
      "将主题、当前正文、模板要求、来源标题和汇总数据发给 OpenAI。会占用账号额度。原稿会保留，待你决定是否采用。",
      "生成建议",
      () =>
        run("Codex 正在撰写建议…", async () => {
          if (snapshot !== state.preview) return;
          const result = await api("paper-draft", state.payload);
          if (snapshot !== state.preview) return;
          $("writing-text").textContent = result.draft;
          $("writing-note").textContent = "自动检查发现 " +
            result.issues.length + " 条意见。请自行核对结论、数值和文献。";
          $("writing-download").onclick = () =>
            download("codex-draft.md", result.draft);
          $("writing-apply").onclick = () => {
            $("writing-result").close();
            if (snapshot !== state.preview) return;
            editor.value = result.draft;
            editor.dispatchEvent(new Event("input"));
            $("paper-audit").click();
          };
          $("writing-result").showModal();
        }, false),
    );
  };
  editor.onkeydown = (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) {
      e.preventDefault();
      $("paper-audit").click();
    }
  };
  $("paper-save").onclick = () => download("manuscript.md", editor.value);
  globalThis.addEventListener("beforeunload", (e) => {
    if (state.modified) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  reviewActions(helpers, state, run);
  return {
    open,
    hide() {
      if (!pending?.cancellable) return;
      pending.aborter.abort();
      pending = null;
      controls();
    },
  };
}
