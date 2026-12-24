// This tab owns a snapshot. Nothing from study design, other reports or the
// clipboard is included unless the user explicitly transfers it.
import { locale, onLanguageChange, t, ui } from "./i18n.js";
import { dispatchAccess } from "./workflow.js";
import { caseBrowser, caseLine } from "./cases.js";
import { doisIn } from "./doi.js";
import { explain, interval, verdictChip } from "./inference.js";
import { pText, statLine } from "./stat-text.js";
import { archivePicker, draftView } from "./reader.js";
import { revealRange, reviewGuide } from "./review-guide.js";
import { writingTools } from "./writing-tools.js";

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

export function venueName(id) {
  const label = venues[id] ?? id;
  if (id === "journal-chinese-gb7714") return t(label, "Chinese journal · GB/T 7714");
  if (id.startsWith("math-modeling-")) return t(label, label.replace("数学建模", "Math modeling"));
  return label;
}

function ledgerView(helpers, edit, repair) {
  const { $, text, button, fmt, signed, trend, kindNames, toast, svg } = helpers;
  let snapshot, selectedRound, selectedCases;
  function browse(round, keep = false) {
    const stats = snapshot.summary.rounds[round - 1];
    const { unit, direction, metric } = snapshot.summary;
    const dialog = $("case-dialog");
    selectedRound = round;
    $("case-heading").textContent = "[R" + round + "] " + stats.method;
    $("case-description").textContent = metric + " · " + unit + " · " +
      (direction === "minimize" ? ui("越低越好") : ui("越高越好")) + " · " +
      t("平均改善值 ", "Mean gain ") + signed(stats.improvement) + " " + unit;
    selectedCases = caseBrowser($("case-content"), helpers, {
      observations: snapshot.observations[round - 1],
      stats,
      unit,
      direction,
      actionLabel: t("插入样本记录", "Insert sample"),
      onSelect(row) {
        dialog.close();
        insert(caseLine(round, row, unit), true);
      },
    }, keep ? selectedCases : undefined);
    if (!dialog.open) dialog.showModal();
  }
  function activate(id) {
    if (id.startsWith("R")) browse(Number(id.slice(1)));
    else {
      const ref = document.getElementById("source-" + id);
      ref?.focus();
      ref?.scrollIntoView({ block: "center" });
    }
  }
  const editor = $("paper-draft");
  function find(mark) {
    const id = "[" + mark + "]";
    let from = editor.value.indexOf(id, editor.selectionEnd);
    if (from < 0) from = editor.value.indexOf(id);
    edit();
    if (from < 0) return toast(t("当前正文没有 " + id + " 标记。", "No " + id + " in this draft."));
    revealRange(editor, from, from + id.length);
  }
  function insert(value, standalone = false) {
    if (editor.readOnly) return;
    // Never replace selected draft text when inserting an evidence reference.
    const draft = editor.value;
    let pos = editor.selectionEnd;
    const at = draft.lastIndexOf("\n", pos - 1) + 1;
    const inTable = /^[ \t]*\|/.test(draft.slice(at));
    const inClaim = /^\[R\d+\]\s+(case|improvement)\s*=/.test(draft.slice(at).trimStart());
    if (standalone || inTable || inClaim) {
      // Never split a paragraph, a paired table or another checkable line.
      if (inTable) {
        let end = draft.indexOf("\n", pos);
        while (end !== -1 && /^[ \t]*\|/.test(draft.slice(end + 1))) {
          end = draft.indexOf("\n", end + 1);
        }
        pos = end === -1 ? draft.length : end;
      } else if (at !== pos || inClaim) {
        const end = draft.indexOf("\n", pos);
        pos = end === -1 ? draft.length : end;
      }
      value = (pos && draft[pos - 1] !== "\n" ? "\n" : "") + value + "\n";
    }
    if (editor.value.length + value.length > editor.maxLength) {
      return toast(t("插入后将超过 30 万字符。", "This would exceed 300,000 characters."));
    }
    edit();
    editor.setRangeText(value, pos, pos, "end");
    editor.dispatchEvent(new Event("input"));
  }
  function jump(number) {
    const lines = editor.value.split("\n");
    const start = number === 1 ? 0 : lines.slice(0, number - 1).join("\n").length + 1;
    edit();
    revealRange(editor, start, start + (lines[number - 1]?.length || 0));
  }
  function marker(id) {
    const mark = button("[" + id + "]", () => find(id), "paper-mark");
    mark.setAttribute("aria-label", t("在正文中查找 ", "Find in draft ") + "[" + id + "]");
    const count = snapshot.citations?.[id]?.length;
    if (count) {
      mark.title = t("核稿时所在行 ", "Lines at last check ") + snapshot.citations[id].join(", ");
    }
    if (id.startsWith("S")) mark.id = "source-" + id;
    return mark;
  }
  function reliability(row, unit) {
    // Snapshots recovered from an earlier version have no inference.
    const inference = snapshot.inference;
    const test = inference?.rounds[row.round - 1];
    if (!test) return { nodes: [] };
    const several = inference.comparisons > 1;
    const line = text("div", "", "round-inference");
    line.append(verdictChip(helpers, test.verdict));
    if (test.p !== null) {
      line.append(
        text("small", "95% CI " + interval(test, unit)),
        text(
          "small",
          (several ? t("Holm 校正 p ", "Holm p ") : "p ") + pText(several ? test.holmP : test.p),
        ),
      );
    }
    line.title = explain(test, { unit, comparisons: inference.comparisons });
    const sentence = statLine(test, {
      improvement: row.improvement,
      unit,
      en: locale() === "en",
      comparisons: inference.comparisons,
    });
    return { nodes: [line], sentence };
  }
  function roundView(row, unit) {
    const id = "R" + row.round;
    const block = text("div", "", "paper-round");
    const head = text("div", "", "paper-record");
    head.append(marker(id), text("strong", row.method));
    const stat = text("div", "", "paper-value");
    stat.append(
      text("strong", signed(row.improvement), trend(row.improvement)),
      text("span", unit + t(" 平均改善值", " mean gain")),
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
        t("基线均值 ", "Baseline ") + fmt(row.baselineMean) + t(" → 方案均值 ", " → Mean ") +
          fmt(row.candidateMean),
      ),
      text(
        "small",
        t(
          row.pairs + " 对样本 · 改善 " + row.wins + " · 持平 " + row.ties + " · 变差 " +
            row.losses,
          row.pairs + " pairs · " + row.wins + " better · " + row.ties + " tied · " + row.losses +
            " worse",
        ),
      ),
    );
    const claim = "[" + id + "] improvement=" + row.improvement + " " + unit;
    const add = button(t("插入数值", "Insert gain"), () => insert(claim, true), "quiet");
    add.title = claim;
    add.setAttribute("aria-label", t("插入数值 ", "Insert gain ") + id);
    const inspect = button(t("逐例核对", "Inspect pairs"), () => browse(row.round), "case-open");
    inspect.setAttribute("aria-label", inspect.textContent + " " + id);
    inspect.prepend(helpers.icon("data"));
    tally.append(inspect, add);
    const { nodes, sentence } = reliability(row, unit);
    if (sentence) {
      const cite = button(
        t("插入统计句", "Insert statistics"),
        () => insert(sentence, true),
        "quiet",
      );
      cite.title = sentence;
      cite.setAttribute("aria-label", cite.textContent + " " + id);
      tally.append(cite);
    }
    block.append(head, stat, ...nodes, distribution, detail, tally);
    return block;
  }
  function sourceView(source, index) {
    const id = "S" + (index + 1);
    const block = text("div", "", "paper-record");
    const detail = text("div");
    detail.append(
      text("strong", source.title || ui(kindNames[source.kind] || source.kind)),
      text("small", source.ref),
    );
    const badge = helpers.citationCheck.badge(source);
    if (badge) detail.append(badge);
    const add = button(t("引用", "Cite"), () => insert("[" + id + "]"), "quiet");
    add.setAttribute("aria-label", t("插入引用 ", "Cite ") + id);
    block.append(marker(id), detail, add);
    return block;
  }
  // Include works cited only in the text, where invented DOIs usually hide.
  $("paper-verify").onclick = () => {
    const listed = snapshot.sources.map((s, i) => ({ ...s, label: "S" + (i + 1) }));
    const cited = doisIn(editor.value).map((ref) => ({ ref, label: t("正文", "Text") }));
    helpers.citationCheck.open([...listed, ...cited], () => {
      $("paper-sources").replaceChildren(...snapshot.sources.map(sourceView));
    });
  };
  const guide = reviewGuide(helpers, { jump, repair, activate });
  return {
    guide,
    activate,
    render(data) {
      snapshot = data;
      const { summary, sources } = data;
      $("paper-metric").textContent = summary.metric + " · " + summary.unit +
        " · " + (summary.direction === "minimize" ? ui("越低越好") : ui("越高越好"));
      $("paper-rounds").replaceChildren(
        ...summary.rounds.map((r) => roundView(r, summary.unit)),
      );
      if ($("case-dialog").open) browse(selectedRound, true);
      $("paper-source-heading").textContent = ui("来源") + " · " + sources.length;
      $("paper-sources").replaceChildren(...sources.map(sourceView));
    },
    findings(issues) {
      const errors = issues.filter((i) => i.severity === "error").length;
      $("paper-verdict").className = issues.length ? "worse" : "local";
      $("paper-verdict").textContent = issues.length
        ? t(
          errors + " 处错误 · " + (issues.length - errors) + " 条建议",
          errors + " errors · " + (issues.length - errors) + " suggestions",
        )
        : t("未发现问题", "No issues found");
      $("paper-issues").replaceChildren(
        ...(issues.length
          ? issues.map((i, index) => {
            const row = text("div", "", "paper-issue");
            const name = i.severity === "error" ? t("错误", "Error") : t("建议", "Note");
            row.append(
              text("strong", name, i.severity === "error" ? "worse" : ""),
            );
            row.append(
              button(t(i.message, i.messageEn ?? i.message), () => guide.select(index), "quiet"),
            );
            if (i.replacement) {
              row.append(button(t("对照并修正", "Compare & fix"), () => repair(i), "fix-claim"));
            }
            return row;
          })
          : [
            text(
              "p",
              t(
                "引用标记、结构化数值和措辞已检查。请另行核对论点与原始资料。",
                "Markers, structured data and wording checked. Verify claims against the original sources.",
              ),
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
              t("第 " + (index + 1) + " 批", "Batch " + (index + 1)) +
                (wave.length > 1 ? t(" · 并行", " · Parallel") : ""),
            ),
          );
          for (const id of wave) {
            const task = tasks.get(id);
            const details = text("details");
            details.append(
              text(
                "summary",
                t(
                  task.title || id,
                  {
                    metrics: "Check measurements and units",
                    citations: "Check sources and evidence",
                    language: "Review wording and claims",
                    editor: "Summarize revisions",
                  }[id] || id,
                ),
              ),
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
      toast(
        t("请先修复稿件中的错误并重新检查。", "Fix the draft errors and check it again first."),
      );
      return;
    }
    confirmAction(
      t("保存到 PaperOrchestra Studio？", "Save to PaperOrchestra Studio?"),
      t("将「", "Save “") + snapshot.title +
        t(
          "」的稿件、来源、实验记录和所选模板存入本机 Studio 项目库。相同版本会复用已有项目。不会覆盖旧稿，也不会启动模型。",
          "” with the draft, sources, experimental log and template in the local Studio library. Identical versions reuse a project. Existing edits stay intact and no model runs.",
        ),
      t("保存项目", "Save project"),
      () =>
        run(t("正在写入本机 Studio 项目库…", "Saving to the local Studio library…"), async () => {
          if (snapshot !== state.preview) return;
          const project = await api("paper-project", state.payload);
          const message = project.reused
            ? t("此版本已在项目库中", "This version is already in your library")
            : t("已保存到本机项目库", "Saved to your local library");
          $("paper-saved").textContent = message + " · " + project.title +
            " · " + project.projectId +
            t(
              "。在 Studio 的项目列表中按标题查找，或用 po_projects 读取这个编号。",
              ". Find the title in Studio or open the ID with po_projects.",
            );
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
      ? t(
        "仍有检查意见，继续写作前请先核对。\n",
        "Review outstanding findings before continuing.\n",
      )
      : "";
    confirmAction(
      t("导出研究包？", "Export study archive?"),
      warning +
        t(
          "将导出稿件、来源、实验数据和模板信息。请在分享前核实内容及授权。\n清单 ",
          "Includes your manuscript, sources, experimental data and template information. Check the content and permissions before sharing.\nManifest ",
        ) +
        snapshot.manifestSha256.slice(0, 12) + " · " + snapshot.files.length +
        t(" 个文件", " files"),
      t("下载 ZIP", "Download ZIP"),
      () =>
        run(t("正在校验并打包…", "Verifying and packaging…"), async (signal) => {
          if (snapshot !== state.preview) return;
          const zip = await api("paper-bundle", state.payload, signal);
          if (signal.aborted) return;
          download(
            "research-" + snapshot.manifestSha256.slice(0, 12) + ".zip",
            zip,
          );
          // A download request can still be cancelled in the native save panel.
        }),
    );
  };
  $("paper-prepare").onclick = () => {
    const snapshot = state.preview;
    if (!snapshot?.review) return;
    confirmAction(
      t("准备本机复核项目？", "Prepare a local review?"),
      t(
        "将稿件、来源和实验数据写入新的本机目录。请在派工前检查任务和资料。此步骤不调用模型。",
        "Write the draft, sources and observations to a new local directory. Check these materials and tasks before dispatch. No model will run.",
      ),
      t("创建本机项目", "Create local project"),
      () =>
        run(t("正在准备独立复核项目…", "Preparing a separate review project…"), async () => {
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
      t("现在派工复核？", "Start the review now?"),
      tasks.length + t(" 个只读报告任务 · ", " read-only reporting tasks · ") +
        engines.join(" / ") + " · " +
        (maxTokens ?? 50000).toLocaleString("zh-CN") + t(" Token 预算。\n", " tokens budgeted.\n") +
        t(
          "稿件和研究资料将交给 Codex，使用你的 ChatGPT 账号额度。在途任务可超出预算。确认你有权提供这些资料。",
          "Codex will receive the manuscript and study materials, using your ChatGPT allowance. Active tasks may exceed the budget. Confirm that you have permission to share the data.",
        ),
      t("启动复核", "Start review"),
      () =>
        run(t("正在派工…", "Dispatching…"), async () => {
          if (job !== state.prepared) return;
          state.prepared = null;
          $("paper-ready").hidden = true;
          const { runId } = await api("start", {
            ticket: job.ticket,
            confirm: true,
          });
          state.started = true;
          $("paper-dispatched").querySelector("span").textContent =
            t("已派工复核 · ", "Review started · ") + runId;
          $("paper-dispatched").hidden = false;
          toast(
            t(
              "已提交复核任务，请在工人面板中查看。",
              "Review submitted. See the worker panel for progress.",
            ),
          );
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
  const title = $("paper-title"),
    editor = $("paper-draft"),
    venue = $("paper-venue");
  const state = { modified: false };
  const draft = draftView(helpers, state);
  const tools = writingTools(helpers, draft);
  const ledger = ledgerView(helpers, draft.edit, draft.repair);
  let historicalPin = false;
  let source, pending, originalPin, lastSnapshot, auth, expiryTimer, allowed = false;
  archivePicker($, open);

  function controls() {
    const busy = !!pending;
    const ready = !!state.preview && !busy;
    $("paper-intro").hidden = !!source;
    $("paper-reopen").disabled = busy || !allowed;
    $("paper-work").hidden = $("paper-actions").hidden = !source;
    for (
      const id of ["paper-demo", "paper-reset", "paper-import", "paper-load"]
    ) {
      $(id).disabled = busy || !allowed;
    }
    for (
      const btn of $("paper-work").querySelectorAll(
        ".paper-record .quiet, .paper-tally button, .fix-claim, #paper-undo",
      )
    ) {
      btn.disabled = busy;
    }
    $("to-paper").disabled = !allowed || busy || !hasComparison();
    $("report-paper").disabled = !allowed || busy;
    $("paper-save").disabled = busy || !editor.value.trim();
    $("paper-write").disabled = !ready;
    $("paper-write").title = ready
      ? t("使用你的 ChatGPT 登录生成写作建议", "Use Codex with ChatGPT sign-in to suggest edits")
      : t("请先重新检查稿件", "Check the current draft first");
    $("paper-audit").disabled = busy || !title.value.trim() ||
      !editor.value.trim();
    title.readOnly = editor.readOnly = venue.disabled = busy;
    tools.refresh();
    $("paper-project").disabled = $("paper-bundle").disabled = !ready;
    $("paper-plan").disabled = $("paper-prepare").disabled = !ready;
    $("paper-prepare").hidden = !!state.prepared || !!state.started;
    clearTimeout(expiryTimer);
    const access = dispatchAccess(state.prepared, auth);
    $("paper-start").disabled = !ready || access.disabled;
    $("paper-start").hidden = !!access.expired;
    $("review-access").textContent = state.prepared ? access.note : "";
    if (state.prepared && access.expired) $("paper-prepare").hidden = false;
    else if (state.prepared?.expiresAt) {
      expiryTimer = setTimeout(controls, Math.max(1, state.prepared.expiresAt - Date.now() + 20));
    }
    $("paper-count").textContent = editor.value.length.toLocaleString(locale()) +
      t(" 字符", " chars");
    draft.position();
    $("paper-progress").textContent = pending?.label || "";
    ledger.guide.render(state.preview, pending?.label);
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

  function pendingText() {
    $("paper-verdict").textContent = "";
    $("paper-issues").replaceChildren(
      text(
        "p",
        t(
          "重新检查后可查看复核计划并导出研究包。",
          "Check the draft again to see the review plan and export the archive.",
        ),
        "hint",
      ),
    );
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
    pendingText();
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
    lastSnapshot = snapshot;
    $("paper-receipt").hidden = !originalPin;
    $("paper-original-sha").textContent = originalPin || "";
    title.value = snapshot.goal ?? request.goal ?? snapshot.title;
    if (editor.value !== snapshot.draft) editor.value = snapshot.draft;
    venue.value = snapshot.venue;
    $("paper-guide").hidden = !snapshot.venueNote;
    $("paper-note").textContent = snapshot.venueNote;
    $("paper-payload").hidden = false;
    $("paper-files").replaceChildren(
      ...snapshot.files.map((name) => text("li", name)),
    );
    $("paper-sha").textContent = snapshot.manifestSha256;
    renderLabels();
  }

  function renderLabels() {
    const snapshot = lastSnapshot;
    if (!snapshot) return;
    $("paper-receipt").querySelector("summary").textContent = historicalPin
      ? t("草稿记录的原包摘要 · 本次未校验原包", "Saved archive hash · Original ZIP not reverified")
      : ui("原研究包已校验");
    $("paper-origin").textContent = {
      table: t("数据分析 · 导入快照", "Analysis snapshot"),
      demo: t("示例 · 模拟数据", "Simulated example"),
      reviewed: t("复核记录 · ", "Reviewed · ") + source.head?.slice(0, 12),
      evidence: originalPin
        ? t("研究包 · 导入快照", "Imported archive")
        : t("证据 JSON · 导入快照", "Imported JSON"),
    }[snapshot.kind];
    $("paper-lineage").textContent = {
      table: t(
        "此副本保留导入时的数值，未独立复现。更新表格后请重新导入。",
        "This snapshot is not independently reproduced. Reimport it after changing the table.",
      ),
      demo: t(
        "模拟结果仅用于演示，不能据此判断真实表现。",
        "These simulated results do not measure real-world performance.",
      ),
      reviewed: t(
        "运行 " + source.runId + " 的复核仅适用于原始版本。修改后请另行复核。",
        "Review of " + source.runId + " applies to the original only. Review edits separately.",
      ),
      evidence: t(
        "已复算导入的数值。来源和复核记录仍需独立核实。",
        "Imported numbers recomputed. Check sources and review history independently.",
      ),
    }[snapshot.kind];
    ledger.render(snapshot);
    draft.bind(snapshot, ledger.activate);
    if (!state.preview) return pendingText();
    $("paper-files-heading").textContent = ui("包内文件") + " · " + snapshot.files.length;
    ledger.findings(snapshot.issues);
    ledger.plan(snapshot.review);
  }
  onLanguageChange(() => {
    for (const option of venue.options) option.textContent = venueName(option.value);
    renderLabels();
    controls();
  });
  $("copy-sha").onclick = async () => {
    if (!state.preview) return;
    try {
      await navigator.clipboard.writeText(state.preview.manifestSha256);
      toast(t("已复制清单摘要。", "Manifest hash copied."));
    } catch {
      const range = document.createRange();
      range.selectNodeContents($("paper-sha"));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      toast(
        t("已选中摘要，请按 ⌘ C 或 Ctrl C 复制。", "Hash selected. Press ⌘ C or Ctrl C to copy."),
      );
    }
  };

  function replace(action) {
    if (pending) return;
    if (state.modified) {
      confirmAction(
        t("替换编辑中的稿件？", "Replace your draft?"),
        t(
          "将替换当前编辑内容。需要保留独立版本时，请先存为草稿或导出研究包。",
          "This replaces the open text. To keep a separate version, save a draft or export a study ZIP first.",
        ),
        t("替换稿件", "Replace draft"),
        action,
      );
    } else action();
  }

  function open(input, file, archive, restored, savedPin) {
    replace(() => {
      selectTab("paper");
      $("paper-heading").focus();
      return run(
        t("正在复算数据并检查稿件…", "Recomputing data and checking the draft…"),
        async (signal) => {
          let pin;
          if (archive) {
            const result = await api("paper-reopen", file, signal, archive.pin);
            if (signal.aborted) return;
            input = result.request;
            pin = result.originalManifestSha256;
          } else if (file) {
            const contents = await readFile(file);
            if (signal.aborted) return;
            try {
              input = { source: "evidence", evidence: JSON.parse(contents) };
            } catch {
              throw new Error(
                t(
                  "请上传数据分析或研究包中的 evidence.json。",
                  "Select evidence.json from Data analysis or a study archive.",
                ),
              );
            }
          }
          const catalog = await api("paper-venues", {}, signal);
          if (signal.aborted) return;
          // Freeze generated text in its initial language. A UI change must
          // never change a checked version or silently translate a manuscript.
          input = { ...input, language: input.language ?? locale() };
          const request = {
            ...input,
            venue: input.venue ?? catalog.defaultVenue,
          };
          // Incomplete copies are editable too. Validate the underlying evidence
          // first, then restore any blank fields without marking them checked.
          if (restored) {
            if (!request.goal.trim()) delete request.goal;
            if (!request.draft.trim()) delete request.draft;
          }
          const snapshot = await api("paper", request, signal);
          if (signal.aborted) return;
          venue.replaceChildren(
            ...catalog.venues.map((v) => new Option(venueName(v), v)),
          );
          source = input;
          historicalPin = !!savedPin;
          originalPin = pin || savedPin;
          $("paper-receipt").open = false;
          tools.reset();
          draft.reset();
          state.modified = false;
          show(snapshot, request);
          helpers.onChange();
          if (restored) {
            if (input.goal !== title.value || input.draft !== editor.value) {
              title.value = input.goal;
              editor.value = input.draft;
              invalidate();
            }
            restored();
          }
        },
      );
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
      t("导入文稿？", "Import draft?"),
      t(
        "将用选定文件替换当前正文，保留实验记录和投稿模板。请重新检查引用和数值。",
        "Replace the current draft with the selected file. Your evidence and template stay unchanged. Check citations and numbers again.",
      ),
      t("替换正文", "Replace text"),
      () =>
        run(t("正在读取文稿…", "Reading draft…"), async (signal) => {
          const content = await readFile(file);
          if (signal.aborted) return;
          if (
            !content.trim() || content.includes("\0") || content.length > 300000
          ) {
            throw new Error(
              t(
                "请提供最多 30 万字符的非空 UTF-8 文稿。",
                "Choose a nonempty UTF-8 draft with up to 300,000 characters.",
              ),
            );
          }
          draft.replaceDraft(content);
        }),
    );
  };
  $("paper-compare").onclick = () => selectTab("compare");
  $("paper-history").onclick = () => selectTab("history");
  $("paper-reset").onclick = () =>
    replace(() => {
      helpers.onChange();
      originalPin = source = lastSnapshot = null;
      tools.reset();
      draft.reset();
      $("paper-original-sha").textContent = "";
      $("case-content").replaceChildren();
      state.modified = false;
      invalidate();
      title.value = editor.value = "";
      controls();
      $("paper-demo").focus();
    });
  title.maxLength = 2000;
  for (const element of [title, editor, venue]) {
    element.addEventListener("input", () => {
      helpers.onChange(true);
      state.modified = true;
      if (state.preview) invalidate();
      controls();
    });
  }
  $("paper-audit").onclick = () =>
    run(
      t("正在核对引用、数值和措辞…", "Checking citations, numbers and wording…"),
      async (signal) => {
        const request = {
          ...source,
          goal: title.value.trim(),
          draft: editor.value,
          venue: venue.value,
        };
        invalidate();
        const snapshot = await api("paper", request, signal);
        if (!signal.aborted) show(snapshot, request);
      },
    );
  $("paper-write").onclick = () => {
    const snapshot = state.preview;
    if (!snapshot) return;
    if (snapshot.issues.some((i) => i.severity === "error")) {
      toast(
        t(
          "请先修正核稿错误，再使用 Codex 写作。",
          "Resolve draft errors before using Codex writing.",
        ),
      );
      return;
    }
    confirmAction(
      t("用 ChatGPT 订阅生成写作建议？", "Use your ChatGPT plan for writing suggestions?"),
      t(
        "将主题、当前正文、模板要求、来源标题和汇总数据发给 OpenAI。会占用账号额度。原稿会保留，待你决定是否采用。",
        "Send the topic, draft, venue requirements, source titles and summary data to OpenAI. This uses your plan allowance. The original stays intact until you apply the suggestion.",
      ),
      t("生成建议", "Suggest edits"),
      () =>
        run(t("Codex 正在撰写建议…", "Codex is preparing suggestions…"), async () => {
          if (snapshot !== state.preview) return;
          const result = await api("paper-draft", state.payload);
          if (snapshot !== state.preview) return;
          $("writing-text").textContent = result.draft;
          $("writing-note").textContent = t("自动检查发现 ", "Automatic checks found ") +
            result.issues.length +
            t(
              " 条意见。请自行核对结论、数值和文献。",
              " findings. Verify the conclusions, numbers and references.",
            );
          $("writing-download").onclick = () => download("codex-draft.md", result.draft);
          $("writing-apply").onclick = () => {
            $("writing-result").close();
            if (snapshot !== state.preview) return;
            if (draft.replaceDraft(result.draft)) $("paper-audit").click();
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
    if (state.modified && !helpers.autosaved()) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  reviewActions(helpers, state, run);
  return {
    open,
    capture(automatic = false) {
      if (!source || (pending && !automatic)) return null;
      return {
        ...source, goal: title.value, draft: editor.value, venue: venue.value,
        ...(originalPin ? { archiveSha256: originalPin } : {}),
      };
    },
    markSaved() { state.modified = false; },
    markUnsaved() { state.modified = !!source; },
    downloadDraft: (content) => download("manuscript.md", content),
    restore(input, done) {
      if (pending) return toast(t("请等当前操作结束后再打开。", "Wait for the current task to finish."));
      // Historical metadata must never enter the verification request.
      const { archiveSha256, ...request } = input;
      open(request, null, null, done, archiveSha256);
    },
    setAccess(granted, subscription) {
      auth = subscription;
      allowed = granted;
      controls();
    },
    hide() {
      if (!pending?.cancellable) return;
      pending.aborter.abort();
      pending = null;
      controls();
    },
  };
}
