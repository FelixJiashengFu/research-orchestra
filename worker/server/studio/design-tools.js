// Research design stays separate from launch. This module can normalize a
// list locally, inspect the preview and export a brief, never dispatch a job.
import { locale, onLanguageChange, t, ui } from "./i18n.js";

const bytes = (value) => new TextEncoder().encode(value).length;
const count = (n) => n.toLocaleString(locale());
const size = (n) => count(n) + t(" 字节", " bytes");

function importer({ $, api, text, button, toast, request, add }) {
  const dialog = $("reference-batch"),
    input = $("batch-input"),
    status = $("batch-state");
  const check = $("batch-check"),
    commit = $("batch-commit"),
    kind = $("batch-kind");
  let revision = 0, accepted = [], skipped = [];
  function reset() {
    revision++;
    accepted = [];
    skipped = [];
    commit.disabled = true;
    check.disabled = false;
    $("batch-rows").replaceChildren();
    status.textContent = "";
    commit.textContent = ui("添加引用");
  }
  $("reference-paste").onclick = () => {
    reset();
    dialog.showModal();
    input.focus();
  };
  input.oninput = kind.onchange = dialog.onclose = reset;
  check.onclick = async () => {
    reset();
    const version = revision;
    const lines = input.value.split("\n").map((value, i) => ({ value, i }))
      .filter(({ value }) => value.trim());
    if (!lines.length || lines.length > 24) {
      status.textContent = t(
        "请粘贴 1 至 24 条引用。",
        "Paste 1–24 references.",
      );
      input.focus();
      return;
    }
    const records = lines.map(({ value }) => {
      const [ref, ...columns] = value.split("\t");
      const title = columns.join(" ").trim();
      return { kind: kind.value, ref: ref.trim(), ...(title ? { title } : {}) };
    });
    status.textContent = t("正在本机检查…", "Checking locally…");
    check.disabled = true;
    try {
      const { rows } = await api("source-check", { records });
      if (revision !== version) return;
      const { inputs, sources } = request();
      const seen = new Set(sources.map((s) => s.ref));
      const available = 24 - sources.length - inputs.length;
      let invalid = 0, duplicate = 0;
      rows.forEach(({ entry, error }, i) => {
        const index = lines[i].i;
        const locate = button("", () => {
          const start = input.value.split("\n").slice(0, index).reduce(
            (at, line) => at + line.length + 1,
            0,
          );
          input.focus();
          input.setSelectionRange(start, start + lines[i].value.length);
          input.scrollTop = Math.max(
            0,
            parseFloat(getComputedStyle(input).lineHeight) * index - 24,
          );
        }, "batch-row");
        let verdict;
        if (!entry) {
          invalid++;
          skipped.push(lines[i].value);
          locate.classList.add("worse");
          verdict = error === "local"
            ? t("请用本地导入", "Attach locally")
            : t("检查格式", "Check format");
        } else if (seen.has(entry.ref)) {
          duplicate++;
          verdict = t("重复", "Duplicate");
        } else {
          seen.add(entry.ref);
          accepted.push(entry);
          verdict = t("新增", "New");
        }
        locate.append(
          text("span", String(index + 1)),
          text("span", entry?.ref ?? records[i].ref),
          text("strong", verdict),
        );
        $("batch-rows").append(locate);
      });
      const stats = t(
        "新增 " + accepted.length + " 条，重复 " + duplicate +
          " 条，格式问题 " + invalid + " 条。",
        accepted.length + " new · " + duplicate + " duplicates · " + invalid +
          " invalid. ",
      );
      const over = accepted.length > available;
      status.textContent = stats +
        (over
          ? t(
            "含附件最多 24 项，还能添加 " + available + " 条。",
            "Space left including attachments: " + available + ".",
          )
          : t(
            "点击某行返回原文，只添加标为新增的条目。",
            "Select a row to edit. Only new entries will be added.",
          ));
      commit.disabled = over || !accepted.length;
      commit.textContent = t(
        "添加 " + accepted.length + " 条",
        "Add " + accepted.length,
      );
    } catch (e) {
      if (version === revision) status.textContent = e.message;
    } finally {
      if (version === revision) check.disabled = false;
    }
  };
  commit.onclick = () => {
    const current = request();
    const fresh = accepted.filter((entry) =>
      !current.sources.some((s) => s.ref === entry.ref)
    );
    if (
      !fresh.length || fresh.length !== accepted.length ||
      fresh.length + current.inputs.length + current.sources.length > 24
    ) {
      reset();
      status.textContent = t(
        "资料清单有变化，请重新检查。",
        "Your sources changed. Check again.",
      );
      return;
    }
    add(fresh);
    // Leave rejected lines available for correction on the next open.
    input.value = skipped.join("\n");
    dialog.close();
    toast(
      t(
        "已添加 " + fresh.length + " 条引用。",
        "Added " + fresh.length + " references.",
      ),
    );
  };
  onLanguageChange(() => {
    if (dialog.open) reset();
  });
}

// Indent untrusted content as literal Markdown. Do not export source notes,
// attachment contents, worker prompts, file system paths or session material.
function brief(data, route, stageName) {
  const literal = (s) =>
    String(s).replace(/\r\n?/g, "\n").split("\n").map((line) => "    " + line)
      .join("\n");
  const lines = [
    "# " + t("研究计划", "Study plan"),
    t(
      "依据本机预览生成，尚未核实来源或执行实验。",
      "Local preview. Verify the sources and results independently.",
    ),
    "## " + ui("研究问题"),
    literal(data.goal),
  ];
  if (data.hypothesis) {
    lines.push("## " + ui("已有假设"), literal(data.hypothesis));
  }
  lines.push(
    "## " + ui("任务设置"),
    t("实验轮次 ", "Experiment rounds ") + data.rounds + " · " +
      t("任务预算 ", "Budget ") + count(data.maxTokens) + " tokens",
  );
  if (data.table) {
    lines.push(
      literal(
        [
          data.table.source,
          data.table.metric,
          data.table.unit,
          ui(data.table.direction === "minimize" ? "越低越好" : "越高越好"),
        ].join(" · "),
      ),
    );
  }
  const items = [...data.sources, ...data.inputs];
  if (items.length) {
    lines.push(
      "## " + ui("引用清单"),
      literal(
        items.map((s, i) =>
          "[S" + (i + 1) + "] " +
          [s.title, s.ref || s.name].filter(Boolean).join(" · ")
        ).join("\n"),
      ),
    );
  }
  lines.push(
    "## " + ui("执行路线"),
    route.plan.waves.map((wave, i) =>
      (i + 1) + ". " + wave.map(stageName).join(" + ")
    ).join("\n"),
  );
  return lines.join("\n\n") + "\n";
}

export function bindDesignTools(helpers) {
  const { $, text, icon, button, request, inspect, stageName, download } =
    helpers;
  const dialog = $("design-inspector");
  importer(helpers);

  function checkSize(id, target, limit) {
    const n = bytes($(id).value.trim());
    $(target).hidden = n < limit * 0.7;
    $(target).textContent = count(n) + " / " + size(limit);
    $(target).classList.toggle("worse", n > limit);
    $(id).setAttribute("aria-describedby", target);
    $(id).setAttribute("aria-invalid", String(n > limit));
  }
  function usage() {
    const { inputs, sources } = request();
    const n = inputs.reduce((sum, item) => sum + bytes(item.text), 0);
    $("source-usage").textContent = (inputs.length + sources.length) +
      " / 24 " +
      t("项资料", "sources") + "  ·  " + inputs.length + " / 12 " +
      t("个附件", "files") +
      "  ·  " + count(n) + " / 1,000,000 B";
  }
  function update() {
    checkSize("study-goal", "question-limit", 8192);
    checkSize("hypothesis", "hypothesis-limit", 2048);
    if (!dialog.open) return;
    const { route, info } = inspect();
    const data = request(), box = $("design-checks");
    box.replaceChildren();
    function row(label, detail, ok, field) {
      const control = button("", () => {
        dialog.close();
        if (field === "subscription-check" && $("sidebar").inert) $("nav-open").click();
        $(field).focus();
        $(field).scrollIntoView({ block: "center" });
      }, "design-check");
      const body = text("span");
      body.append(text("strong", label), text("small", detail));
      control.append(icon(ok ? "check" : "info"), body, icon("chevron"));
      box.append(control);
    }
    const question = !!data.goal && bytes(data.goal) <= 8192;
    const hyp = bytes(data.hypothesis || "") <= 2048;
    row(
      ui("研究问题"),
      !data.goal
        ? t("填写后才能生成计划。", "Enter a question to generate a plan.")
        : !hyp
        ? t(
          "已有假设超出 2,048 字节。",
          "Shorten the hypothesis to 2,048 bytes.",
        )
        : count(bytes(data.goal)) + " / " + size(8192),
      question && hyp,
      question && !hyp ? "hypothesis" : "study-goal",
    );
    const enough = !data.rounds || data.inputs.length + data.sources.length > 0;
    row(
      t("资料与附件", "Sources and files"),
      enough ? $("source-usage").textContent : t(
        "实验至少需要一项资料。",
        "Add at least one source before running an experiment.",
      ),
      enough,
      "attach",
    );
    const budget = Number.isSafeInteger(data.maxTokens) && data.maxTokens > 0;
    row(
      ui("任务设置"),
      budget
        ? $("rounds").selectedOptions[0].text +
          " · " + count(data.maxTokens) + " tokens"
        : t("预算应为正整数。", "Enter a positive token budget."),
      budget,
      budget ? "rounds" : "budget",
    );
    row(
      ui("执行路线"),
      route
        ? route.batch.tasks.length + t(" 个任务，分 ", " tasks in ") +
          route.plan.waves.length + t(" 批执行", " batches")
        : $("preview-error").textContent ||
          (data.goal
            ? t("正在检查…", "Checking…")
            : t("等待填写研究问题", "Waiting for your question")),
      !!route,
      data.goal ? "rounds" : "study-goal",
    );
    const auth = info.subscription?.loggedIn;
    row(
      t("Codex 派工", "Codex dispatch"),
      auth
        ? t(
          "已登录。启动任务时还需确认。",
          "Signed in. Starting work requires confirmation.",
        )
        : t(
          "派工需要登录，离线预览与下载不受影响。",
          "Sign-in is required for dispatch only. You can still preview and download.",
        ),
      auth,
      "subscription-check",
    );
    $("copy-brief").disabled = $("download-brief").disabled = !route;
    $("brief-details").hidden = !route;
    $("study-brief").textContent = route ? brief(data, route, stageName) : "";
    $("brief-note").textContent = route
      ? t(
        "包含问题、假设、来源名称和链接，不含附件正文及引用笔记。",
        "Includes the question, hypothesis, source names and URLs. Omits file contents and source notes.",
      )
      : t(
        "请先补全输入并通过本机预览。",
        "Complete the inputs and check the local preview first.",
      );
  }
  $("design-review").onclick = () => {
    $("brief-details").open = false;
    dialog.showModal();
    update();
  };
  $("download-brief").onclick = () =>
    download("study-plan.md", $("study-brief").textContent);
  $("copy-brief").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("study-brief").textContent);
      $("brief-note").textContent = t("已复制研究计划。", "Study plan copied.");
    } catch {
      $("brief-details").open = true;
      const range = document.createRange();
      range.selectNodeContents($("study-brief"));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      $("brief-note").textContent = t(
        "已选中计划，按 ⌘C 或 Ctrl+C 复制。",
        "Plan selected. Press ⌘C or Ctrl+C to copy.",
      );
    }
  };
  $("source-details").onclose = () => $("source-detail-text").textContent = "";
  function view(source, index) {
    const local = source.text !== undefined;
    const content = local
      ? source.text
      : [source.ref, source.note].filter(Boolean).join("\n\n");
    $("source-detail-name").textContent = source.title || source.name ||
      source.ref;
    $("source-detail-meta").textContent = "S" + index + " · " +
      size(bytes(content)) +
      (content.length > 24000
        ? t(" · 仅显示前 24,000 字符", " · First 24,000 characters shown")
        : "");
    $("source-detail-text").textContent = content.slice(0, 24000);
    $("source-details").showModal();
  }
  onLanguageChange(() => {
    usage();
    update();
  });
  return { view, usage, update };
}
