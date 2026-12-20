// A deliberately small Markdown reader. Untrusted text, HTML, images, URLs
// and formulas stay literal. Only buttons for known evidence IDs are active.
import { t } from "./i18n.js";

export function renderReader(target, draft, { text, button, activate, known }) {
  const lines = draft.split("\n");
  const fragment = document.createDocumentFragment();
  let list, fenced, table, width, headings;
  let budget = 4500;
  function inline(node, line) {
    let offset = 0;
    for (const match of line.matchAll(/\[([RS]\d{1,4})\]/g)) {
      if (offset && node.classList.contains("reader-claim")) break;
      if (--budget <= 0) break;
      node.append(line.slice(offset, match.index));
      const id = match[1];
      if (known.has(id)) {
        const control = button(match[0], () => activate(id), "reader-ref");
        control.title = t("查看证据 ", "View evidence ") + id;
        node.append(control);
      } else node.append(text("span", match[0], "worse"));
      offset = match.index + match[0].length;
    }
    node.append(line.slice(offset));
    return node;
  }
  const split = (line) =>
    line?.startsWith("|") && line.endsWith("|")
      ? line.slice(1, -1).split("|").map((v) => v.trim())
      : [];
  for (let i = 0; i < lines.length; i++) {
    // Keep the DOM bounded for very long imported texts. Never drop the tail.
    if (--budget <= 0) {
      fragment.append(text("pre", lines.slice(i).join("\n")));
      break;
    }
    const line = lines[i].trim();
    if (line.startsWith("```")) {
      if (fenced) fenced = null;
      else {
        fenced = text("pre");
        fragment.append(fenced);
      }
      list = table = null;
      continue;
    }
    if (fenced) {
      fenced.append(lines[i] + "\n");
      continue;
    }
    const cells = split(line);
    if (table && cells.length === width) {
      const row = table.insertRow();
      cells.forEach((value, index) => {
        const cell = row.insertCell();
        if (headings) cell.dataset.label = headings[index];
        inline(cell, value);
      });
      budget -= width;
      continue;
    }
    table = null;
    if (/^[-*+]\s+/.test(line)) {
      if (!list) {
        list = text("ul");
        fragment.append(list);
      }
      list.append(inline(text("li"), line.slice(2)));
      continue;
    }
    list = null;
    if (!line) continue;
    if (cells.length >= 2 && cells.length <= 16) {
      const divider = split(lines[i + 1]?.trim());
      if (divider.length === cells.length && divider.every((v) => /^:?-+:?$/.test(v))) {
        const wrap = text("div", "", "scroll reader-table");
        const paired = cells.join("|") ===
          "Round|Pairs|Baseline|Candidate|Improvement|Paired SD|Wins / ties / losses";
        headings = paired
          ? t(
            ["轮次", "样本数", "基线均值", "方案均值", "平均改善值", "差值 SD", "胜 / 平 / 负"],
            [
              "Round",
              "Pairs",
              "Baseline mean",
              "Method mean",
              "Mean gain",
              "Paired SD",
              "Wins / ties / losses",
            ],
          )
          : null;
        if (paired) wrap.classList.add("reader-rounds");
        else wrap.tabIndex = 0;
        wrap.setAttribute("role", "region");
        wrap.setAttribute("aria-label", t("稿件表格", "Manuscript table"));
        const el = text("table");
        const header = el.createTHead().insertRow();
        for (const value of headings ?? cells) {
          const th = text("th", value);
          th.scope = "col";
          header.append(th);
        }
        table = el.createTBody();
        width = cells.length;
        wrap.append(el);
        fragment.append(wrap);
        i++;
        continue;
      }
    }
    const title = /^(#{1,6})\s+(.+)/.exec(line);
    const node = title ? text(title[1].length === 1 ? "h3" : "h4") : text("p");
    if (/^\[R\d+\]\s+(case|improvement)\s*=/.test(line)) node.className = "reader-claim";
    fragment.append(inline(node, title?.[2] ?? line));
  }
  if (!draft.trim()) fragment.append(text("p", t("暂无正文。", "Your draft is empty."), "hint"));
  target.replaceChildren(fragment);
}

export function editorPosition(editor) {
  const before = editor.value.slice(0, editor.selectionStart);
  const line = before.split("\n").length;
  const column = Array.from(before.slice(before.lastIndexOf("\n") + 1)).length + 1;
  return t("第 " + line + " 行 · 第 " + column + " 列", "Line " + line + " · Column " + column);
}

function correctionPreview(before, after, text) {
  // Compare code points so a highlighted range cannot split a surrogate pair.
  const old = Array.from(before), next = Array.from(after);
  const limit = Math.min(old.length, next.length);
  let start = 0, suffix = 0;
  while (start < limit && old[start] === next[start]) start++;
  while (suffix < limit - start && old.at(-1 - suffix) === next.at(-1 - suffix)) suffix++;
  const fragment = document.createDocumentFragment();
  for (
    const [value, label, style] of [
      [old, t("当前记录", "Current line"), "before"],
      [next, t("复算结果", "Recomputed line"), "after"],
    ]
  ) {
    const line = text("code", "", "change " + style);
    const end = value.length - suffix;
    line.append(value.slice(0, start).join(""));
    if (end > start) line.append(text("mark", value.slice(start, end).join("")));
    line.append(value.slice(end).join(""));
    fragment.append(text("strong", label), line);
  }
  fragment.append(
    t("只替换这一行，然后重新核稿。", "Replace this line only and check the draft again."),
  );
  return fragment;
}

export function draftView({ $, button, text, confirmAction, toast }, state) {
  const editor = $("paper-draft"), reader = $("paper-reader");
  let undo, known = new Set(), activate;
  function position() {
    $("paper-position").textContent = editor.hidden
      ? t("预览 · 标记可点选", "Preview · Select a marker to inspect it")
      : editorPosition(editor);
  }
  function mode(reading, focus = true) {
    editor.hidden = reading;
    reader.hidden = !reading;
    $("paper-edit").setAttribute("aria-pressed", String(!reading));
    $("paper-read").setAttribute("aria-pressed", String(reading));
    if (reading) {
      renderReader(reader, editor.value, { text, button, activate, known });
    }
    if (focus) (reading ? reader : editor).focus();
    position();
  }
  $("paper-edit").onclick = () => mode(false);
  $("paper-read").onclick = () => mode(true);
  for (const event of ["input", "select", "keyup", "click", "focus"]) {
    editor.addEventListener(event, position);
  }
  editor.addEventListener("input", () => {
    if (undo && editor.value !== undo.after) {
      undo = null;
      $("paper-undo").hidden = true;
    }
    if (editor.hidden) mode(false, false);
  });
  function replaceDraft(next, start = 0, length = 0) {
    if (next.length > editor.maxLength) {
      toast(t("替换后将超过 30 万字符。", "This would exceed 300,000 characters."));
      return false;
    }
    mode(false);
    const before = editor.value;
    editor.value = next;
    undo = { before, after: editor.value };
    $("paper-undo").hidden = false;
    editor.setSelectionRange(start, start + length);
    editor.dispatchEvent(new Event("input"));
    return true;
  }
  $("paper-undo").onclick = () => {
    if (editor.readOnly || !undo || editor.value !== undo.after) return;
    mode(false);
    editor.value = undo.before;
    undo = null;
    $("paper-undo").hidden = true;
    editor.dispatchEvent(new Event("input"));
    $("paper-audit").click();
  };
  function repair(issue) {
    const snapshot = state.preview;
    if (!snapshot || editor.readOnly) return;
    const original = editor.value, lines = original.split("\n"), index = issue.line - 1;
    if (index < 0 || index >= lines.length) return;
    const before = lines[index];
    const after = (before.match(/^\s*/)?.[0] ?? "") + issue.replacement;
    const start = index ? lines.slice(0, index).join("\n").length + 1 : 0;
    confirmAction(
      t("修正第 " + issue.line + " 行？", "Correct line " + issue.line + "?"),
      correctionPreview(before, after, text),
      t("修正并核稿", "Apply and check"),
      () => {
        if (state.preview !== snapshot || original !== editor.value || editor.readOnly) return;
        lines[index] = after;
        if (replaceDraft(lines.join("\n"), start, after.length)) $("paper-audit").click();
      },
    );
  }
  return {
    edit: () => mode(false),
    repair,
    replaceDraft,
    position,
    bind(snapshot, open) {
      known = new Set(Object.keys(snapshot.citations));
      activate = open;
      if (!reader.hidden) mode(true, false);
    },
    reset() {
      undo = null;
      $("paper-undo").hidden = true;
      mode(false, false);
      reader.replaceChildren();
      reader.scrollTop = editor.scrollTop = 0;
    },
  };
}

export function archivePicker($, open) {
  const modal = $("archive-picker");
  const pick = $("archive-choose");
  $("paper-reopen").onclick = () => {
    $("archive-pin").value = $("archive-error").textContent = "";
    modal.showModal();
    pick.focus();
  };
  function choose(files) {
    const file = files[0], pin = $("archive-pin").value.trim();
    let issue;
    if (files.length !== 1 || !/\.zip$/i.test(file.name) || !file.size) {
      issue = t("请选择一个研究包 ZIP。", "Choose one study ZIP file.");
    } else if (file.size > 8 * 1024 * 1024) {
      issue = t("研究包不能超过 8 MiB。", "Choose a ZIP no larger than 8 MiB.");
    } else if (pin && !/^[0-9a-f]{64}$/i.test(pin)) {
      issue = t(
        "清单摘要应为 64 位十六进制字符。",
        "Use the complete 64-digit SHA-256 manifest hash.",
      );
      $("archive-pin").focus();
    }
    if (issue) {
      $("archive-error").textContent = issue;
      return;
    }
    modal.close();
    open(null, file, { pin });
  }
  pick.onclick = () => $("archive-file").click();
  $("archive-file").onchange = ({ target }) => {
    if (target.files.length) choose(target.files);
    target.value = "";
  };
  modal.ondragover = (e) => {
    e.preventDefault();
    pick.classList.add("drag");
  };
  modal.ondragleave = () => pick.classList.remove("drag");
  modal.ondrop = (e) => {
    e.preventDefault();
    pick.classList.remove("drag");
    choose(e.dataTransfer.files);
  };
}
