// Local Markdown tools. Search strings and replacement text are literal, even
// when the manuscript contains regular expressions, dollar signs or HTML.
import { onLanguageChange, t } from "./i18n.js";
import { revealRange } from "./review-guide.js";

function positions(body, query, exact) {
  if (!query) return [];
  // Offsets must stay relative to the original UTF-16 string. Lowercasing the
  // entire draft can change its length before the first match (e.g. İ).
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), exact ? "gu" : "giu");
  const starts = [];
  for (let hit; (hit = pattern.exec(body));) starts.push(hit.index);
  return starts;
}

function excerpt(node, body, start, size, text) {
  const from = Math.max(0, start - 28), end = start + size;
  const left = body.slice(from, start).split("\n").pop();
  const right = body.slice(end, end + 28).split("\n")[0];
  const match = node.id === "writing-context" && size > 100
    ? body.slice(start, start + 100) + "…"
    : body.slice(start, end);
  node.replaceChildren(
    (left.length === 28 && from ? "…" : "") + left,
    text("mark", match || t("（删除）", "(deleted)")),
    right + (right.length === 28 && end + 28 < body.length ? "…" : ""),
  );
}

function preview(before, after, start, size, replacement, text) {
  const fragment = document.createDocumentFragment();
  const line = before.slice(0, start).split("\n").length;
  const old = text("code", "", "change before writing-change");
  const next = text("code", "", "change after writing-change");
  excerpt(old, before, start, size, text);
  excerpt(next, after, start, replacement.length, text);
  fragment.append(
    text("strong", t("原文 · 第 " + line + " 行", "Before · Line " + line)),
    old,
    text("strong", t("替换后", "After")),
    next,
    t(
      "修改后请重新核稿。继续编辑前可撤销本次替换。",
      "Check the draft again after replacing. You can undo this change before editing further.",
    ),
  );
  return fragment;
}

function outline({ $, text, button }, jump) {
  const list = $("writing-headings"), filter = $("writing-filter");
  function render() {
    const needle = filter.value.trim().toLowerCase();
    const fragment = document.createDocumentFragment();
    let line = 0, total = 0, shown = 0, offset = 0, fence;
    for (const source of $("paper-draft").value.split("\n")) {
      line++;
      const start = offset;
      offset += source.length + 1;
      const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(source);
      if (fence) {
        if (opening && opening[1].startsWith(fence) && !opening[2].trim()) fence = null;
        continue;
      }
      if (opening) {
        fence = opening[1];
        continue;
      }
      const heading = /^ {0,3}(#{1,6})[ \t]+(.+)/.exec(source);
      if (!heading) continue;
      const title = heading[2].trim();
      if (!title || !title.toLowerCase().includes(needle)) continue;
      total++;
      // Bound DOM size on very large imports. Filtering always searches the full text.
      if (shown >= 80) continue;
      shown++;
      const row = button("", () => jump(start, start + source.length), "quiet");
      row.append(
        text("strong", "H" + heading[1].length),
        text("span", title),
        text("small", t("第 " + line + " 行", "Line " + line)),
      );
      fragment.append(row);
    }
    list.replaceChildren(fragment);
    $("writing-heading-count").textContent = !total
      ? needle ? t("没有匹配的标题", "No matching headings") : t(
        "在行首输入 # 和空格即可添加标题。",
        "Start a line with # and a space to add a heading.",
      )
      : total > shown
      ? t(
        "显示前 80 个标题，输入关键词缩小范围",
        "First 80 headings shown. Type to narrow the list.",
      )
      : t(
        total + " 个标题 · 选择后跳转到正文",
        total + (total === 1 ? " heading" : " headings") + " · Select to jump",
      );
  }
  filter.oninput = render;
  filter.onkeydown = (event) => {
    if (event.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    list.firstElementChild?.click();
  };
  return render;
}

export function writingTools(helpers, draft) {
  const { $, text, toast, confirmAction } = helpers;
  const editor = $("paper-draft"), panel = $("writing-tools"), find = $("writing-search");
  const query = $("writing-query"),
    replacement = $("writing-replacement"),
    filter = $("writing-filter");
  const context = $("writing-context"), exact = $("writing-case");
  const outlineView = outline(helpers, (start, end) => {
    close();
    revealRange(editor, start, end);
  });
  let body, hits = [], index = 0;
  const sensitive = () => exact.getAttribute("aria-pressed") === "true";
  function paint() {
    const found = hits.length > 0, start = hits[index];
    const line = found ? body.slice(0, start).split("\n").length : 0;
    $("writing-results").textContent = !query.value
      ? t("输入要查找的文字，可先在正文中选中。", "Type a phrase or select it in the draft first.")
      : !found
      ? t("未找到匹配项", "No matches")
      : (index + 1) + " / " + hits.length + " · " +
        t("第 " + line + " 行", "Line " + line);
    $("writing-prev").disabled = $("writing-next").disabled = !found;
    $("writing-one").disabled = $("writing-all").disabled = !found || editor.readOnly;
    $("writing-undo").hidden = $("paper-undo").hidden;
    $("writing-undo").disabled = editor.readOnly;
    context.hidden = !found;
    if (found) excerpt(context, body, start, query.value.length, text);
    else context.replaceChildren();
  }
  function scan(from = editor.selectionStart) {
    body = editor.value;
    hits = positions(body, query.value, sensitive());
    index = Math.max(0, hits.findIndex((start) => start >= from));
    paint();
  }
  function move(step, focus = false) {
    if (body !== editor.value) scan();
    if (!hits.length) return;
    index = (index + hits.length + step) % hits.length;
    paint();
    if (focus || editor.hidden) draft.edit();
    revealRange(editor, hits[index], hits[index] + query.value.length);
    if (!focus) panel.scrollIntoView({ block: "nearest" });
  }
  function show(search) {
    if (editor.hidden) draft.edit();
    panel.hidden = false;
    find.hidden = !search;
    $("writing-sections").hidden = search;
    $("writing-find").setAttribute("aria-expanded", String(search));
    $("writing-outline").setAttribute("aria-expanded", String(!search));
    if (search) {
      const selection = editor.value.slice(editor.selectionStart, editor.selectionEnd);
      if (selection && !selection.includes("\n") && selection.length <= query.maxLength) {
        query.value = selection;
      }
      scan();
    } else outlineView();
    const input = search ? query : filter;
    input.focus();
    input.select();
    panel.scrollIntoView({ block: "nearest" });
  }
  function close(focus = true) {
    panel.hidden = find.hidden = $("writing-sections").hidden = true;
    $("writing-find").setAttribute("aria-expanded", "false");
    $("writing-outline").setAttribute("aria-expanded", "false");
    if (focus) draft.edit();
  }
  function change(all) {
    if (editor.readOnly || find.hidden || !hits.length) return;
    if (body !== editor.value) return scan();
    const before = body, needle = query.value, value = replacement.value, matchCase = sensitive();
    const targets = all ? hits : [hits[index]];
    if (before.length + targets.length * (value.length - needle.length) > editor.maxLength) {
      return toast(
        t(
          "替换后将超过 30 万字符。请缩小范围。",
          "This would exceed 300,000 characters. Narrow the search.",
        ),
      );
    }
    // Build from known offsets. Neither $& nor $1 is interpreted as a token.
    let cursor = 0;
    const parts = [];
    for (const start of targets) {
      parts.push(before.slice(cursor, start), value);
      cursor = start + needle.length;
    }
    const after = parts.join("") + before.slice(cursor);
    if (before === after) return toast(t("正文没有变化。", "The draft would stay unchanged."));
    const action = all
      ? t(
        "替换全部 " + targets.length + " 处匹配？",
        "Replace " + targets.length + (targets.length === 1 ? " match?" : " matches?"),
      )
      : t("替换当前匹配项？", "Replace this match?");
    const details = preview(before, after, targets[0], needle.length, value, text);
    if (all) {
      details.prepend(
        t(
          "全文匹配，包括表格、代码和引用。以下预览第一处。\n",
          "This includes tables, code and citations. Preview of the first match follows.\n",
        ),
      );
    }
    confirmAction(
      action,
      details,
      all ? t("全部替换", "Replace all") : t("替换", "Replace"),
      () => {
        if (
          editor.readOnly || editor.value !== before || find.hidden || query.value !== needle ||
          replacement.value !== value || matchCase !== sensitive()
        ) {
          return toast(
            t("正文或查找条件已变化，请重新预览。", "The draft or search changed. Preview again."),
          );
        }
        if (!draft.replaceDraft(after, targets[0], value.length)) return;
        scan(targets[0] + value.length);
        if (!all && hits.length) move(0, true);
        else revealRange(editor, targets[0], targets[0] + value.length);
        panel.scrollIntoView({ block: "nearest" });
      },
    );
  }

  $("writing-find").onclick = () => find.hidden ? show(true) : close();
  $("writing-outline").onclick = () => $("writing-sections").hidden ? show(false) : close();
  for (const btn of panel.querySelectorAll("[data-writing-close]")) btn.onclick = () => close();
  $("paper-read").addEventListener("click", () => close(false));
  $("writing-prev").onclick = () => move(-1);
  $("writing-next").onclick = () => move(1);
  context.onclick = () => move(0, true);
  query.oninput = () => {
    scan(0);
    move(0);
  };
  exact.onclick = () => {
    exact.setAttribute("aria-pressed", String(!sensitive()));
    scan();
    move(0);
  };
  $("writing-one").onclick = () => change(false);
  $("writing-all").onclick = () => change(true);
  $("writing-undo").onclick = () => $("paper-undo").click();
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented || $("paper").hidden || $("paper-work").hidden || event.isComposing ||
      event.altKey ||
      document.querySelector("dialog[open]") || $("sidebar").classList.contains("expanded")
    ) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key === "f" && !event.shiftKey) {
        event.preventDefault();
        show(true);
      } else if (key === "g" && !find.hidden) {
        event.preventDefault();
        move(event.shiftKey ? -1 : 1, event.target === editor);
      }
    } else if (key === "escape" && !panel.hidden) {
      event.preventDefault();
      close();
    } else if (key === "enter" && !find.hidden && [query, replacement].includes(event.target)) {
      event.preventDefault();
      if (event.target === query) move(event.shiftKey ? -1 : 1);
      else change(false);
    }
  });

  function label(id, title) {
    $(id).setAttribute("aria-label", title);
    $(id).title = title;
  }
  function translate() {
    $("writing-find").querySelector("span").textContent = t("查找替换", "Find & replace");
    $("writing-find").title = t("查找替换", "Find & replace") + " · " +
      (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ F" : "Ctrl F");
    $("writing-outline").querySelector("span").textContent = t("大纲", "Outline");
    query.labels[0].textContent = t("查找", "Find");
    replacement.labels[0].textContent = t("替换为", "Replace");
    query.placeholder = t("输入要查找的文字", "Find in draft");
    replacement.placeholder = t("留空则删除匹配项", "Leave blank to delete");
    label("writing-filter", filter.placeholder = t("按标题查找章节", "Find a section by heading"));
    label("writing-case", t("区分大小写", "Match case"));
    label("writing-prev", t("上一处", "Previous match") + " · Shift Enter");
    label("writing-next", t("下一处", "Next match") + " · Enter");
    context.title = t("在正文中选中这一处", "Select in the draft");
    $("writing-one").textContent = t("替换", "Replace");
    $("writing-all").textContent = t("全部替换", "Replace all");
    $("writing-undo").textContent = t("撤销替换", "Undo replacement");
    for (const btn of panel.querySelectorAll("[data-writing-close]")) {
      btn.title = t("收起", "Close") + " · Esc";
      btn.setAttribute("aria-label", btn.title);
    }
    if (!panel.hidden) find.hidden ? outlineView() : paint();
  }
  translate();
  onLanguageChange(translate);
  return {
    refresh() {
      if (panel.hidden) return;
      if (find.hidden) outlineView();
      else if (body !== editor.value) scan();
      else paint();
    },
    reset() {
      close(false);
      query.value = replacement.value = filter.value = "";
      body = undefined;
      hits = [];
      context.replaceChildren();
      $("writing-headings").replaceChildren();
      exact.setAttribute("aria-pressed", "false");
    },
  };
}
