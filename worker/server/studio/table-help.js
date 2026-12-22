// Preview a few lines for orientation only. measurements.ts always validates
// and analyzes the complete original table, including any rows not shown here.
import { onLanguageChange, t, ui } from "./i18n.js";

// Source offsets include quotes and preserve empty trailing TSV cells. On a
// malformed line, fall back to whole-line selection instead of guessing.
function fields(line, delimiter) {
  const result = [];
  let start = 0, quoted = false, closed = false;
  for (let i = 0; i <= line.length; i++) {
    if (quoted) {
      if (line[i] !== '"') continue;
      if (line[i + 1] === '"') i++;
      else {
        quoted = false;
        closed = true;
      }
    } else if (i === line.length || line[i] === delimiter) {
      if (result.length === 5) return null;
      const raw = line.slice(start, i);
      const value = closed ? raw.slice(1, -1).replaceAll('""', '"') : raw;
      result.push({ start, end: i, value: value.trim() });
      start = i + 1;
      closed = false;
    } else if (closed) return null;
    else if (line[i] === '"') {
      if (i !== start) return null;
      quoted = true;
    }
  }
  return quoted ? null : result;
}

// Bound the preview even for invalid input. Strip only final newlines,
// so the last empty cell of a spreadsheet paste remains selectable.
export function inputLines(csv) {
  let end = csv.length;
  while (end > 0 && csv[end - 1] === "\n") end--;
  return csv.slice(0, end).replace(/^\uFEFF/, "").split("\n", 1002);
}

function problemLocation(issue, lines, delimiter) {
  const match = /第 (\d+) 行(?:、第 (\d+) 列)?/.exec(issue);
  if (match) return { row: Number(match[1]), column: Number(match[2]) };
  if (issue.startsWith("首行需要")) return { row: 1 };
  if (issue.startsWith("最多比较")) return { row: 1002 };
  if (issue.includes("引号") || issue.startsWith("基线后可添加")) {
    return { row: lines.findIndex((line) => !fields(line, delimiter)) + 1 };
  }
  return {};
}

function headerEdit(header, delimiter, hasRows) {
  if (header.length < 3 || header.some((cell) => !cell.value)) return;
  const names = header.map((cell) => cell.value.toLowerCase());
  if (names[0] === "caseid" && names[1] === "baseline") return;
  if (names.slice(1).every((name) => Number.isFinite(Number(name)))) {
    const methods = ["method-A", "method-B", "method-C"].slice(
      0,
      names.length - 2,
    );
    return {
      title: t("在首行前添加表头", "Insert a header above row 1"),
      note: t(
        "首行像一条观测。保留全部行，在上方添加",
        "Row 1 looks like data. Keep all rows and add",
      ),
      replacement: ["caseId", "baseline", ...methods].join(delimiter) + "\n",
      end: 0,
    };
  }
  // A mixed numeric/text row could be a damaged observation. Never propose
  // replacing its values. Also avoid creating duplicate or reserved names.
  if (
    !hasRows || names.slice(1).some((name) => Number.isFinite(Number(name))) ||
    names.slice(2).some((name) => ["caseid", "baseline"].includes(name)) ||
    names[0] === "baseline" || names[1] === "caseid" ||
    new Set(names).size !== names.length
  ) return;
  return {
    title: t("重命名前两列表头", "Rename the first two headers"),
    note: t(
      "若首行是表头，前两列依次为样本编号和基线，可将它们改为",
      "If row 1 labels the sample ID and baseline, rename just these two headers to",
    ),
    replacement: "caseId" + delimiter + "baseline",
    end: header[1].end,
  };
}

export function bindTableHelp({ $, text, button, toast }) {
  const editor = $("csv"),
    undo = $("table-undo"),
    fix = $("table-fix"),
    jump = $("table-locate");
  let lastEdit, state;

  function locate(row, column) {
    const csv = editor.value;
    const lines = csv.split("\n", Math.max(1, row));
    const raw = lines[row - 1] ?? "";
    const line = row === 1 ? raw.replace(/^\uFEFF/, "") : raw;
    const offset = lines.join("\n").length - line.length;
    const cell = column &&
      fields(line, lines[0].includes("\t") ? "\t" : ",")?.[column - 1];
    editor.focus();
    editor.setSelectionRange(
      offset + (cell?.start ?? 0),
      offset + (cell?.end ?? line.length),
    );
    const height = parseFloat(getComputedStyle(editor).lineHeight);
    editor.scrollTop = Math.max(
      0,
      (row - 1) * height - editor.clientHeight / 3,
    );
  }

  function replaceHeader(prefix, length) {
    const start = editor.value.startsWith("\uFEFF") ? 1 : 0;
    editor.setRangeText(prefix, start, start + length, "select");
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    locate(1);
  }

  function offerEdit(edit) {
    const change = button(edit.title, () => {
      const original = editor.value.replace(/^\uFEFF/, "").slice(0, edit.end);
      replaceHeader(edit.replacement, edit.end);
      lastEdit = {
        original,
        updated: editor.value,
        length: edit.replacement.length,
      };
      undo.hidden = false;
      toast(
        t(
          "表头已更新。请确认指标、单位和评价方向。",
          "Header updated. Check metric, unit and direction.",
        ),
      );
    });
    const explanation = text("p", edit.note + " ");
    explanation.append(
      text("code", edit.replacement.trimEnd().replaceAll("\t", " ⇥ ")),
    );
    fix.replaceChildren(explanation, change);
    fix.hidden = false;
  }

  undo.onclick = () => {
    if (!lastEdit || editor.value !== lastEdit.updated) return;
    const { original, length } = lastEdit;
    lastEdit = null;
    replaceHeader(original, length);
    toast(t("已恢复原始首行。", "Original first row restored."));
  };

  function show({ issue = "", pending = false } = {}) {
    state = { issue, pending };
    const csv = editor.value;
    if (lastEdit?.updated !== csv) lastEdit = null;
    undo.hidden = !lastEdit;
    fix.hidden = jump.hidden = true;
    fix.replaceChildren();
    for (const id of ["csv", "metric", "unit"]) {
      $(id).removeAttribute("aria-invalid");
    }

    const preview = text("div", "");
    preview.id = "table-preview";
    $("plot").replaceChildren(preview);
    if (pending) {
      preview.append(
        text("p", t("正在核对配对数据…", "Checking the paired data…"), "hint"),
      );
      return;
    }
    const lines = inputLines(csv);
    const delimiter = lines[0].includes("\t") ? "\t" : ",";
    const { row = 0, column } = problemLocation(issue, lines, delimiter);
    const missing = ["metric", "unit"].filter((id) => !$(id).value.trim());
    if (issue === "请填写指标和单位。" && missing.length) {
      for (const id of missing) $(id).setAttribute("aria-invalid", "true");
      jump.textContent = missing[0] === "metric"
        ? t("填写指标", "Enter metric")
        : t("填写单位", "Enter unit");
      jump.onclick = () => $(missing[0]).focus();
      jump.hidden = false;
    } else if (row || issue === "请提供 1 MB 以内的 CSV 或 TSV 数据。") {
      editor.setAttribute("aria-invalid", "true");
      jump.textContent = column ? t("定位出错单元格", "Go to this cell") : ui("定位原始行");
      jump.onclick = () => locate(row || 1, column);
      jump.hidden = false;
    }

    const header = fields(lines[0], delimiter);
    if (!header || header.length < 3) {
      preview.append(text(
        "p",
        t(
          "每行应有 3 至 5 列。用英文逗号或制表符分隔，检查引号是否成对。",
          "Use three to five columns. Separate cells with commas or tabs and check for unclosed quotes.",
        ),
        "hint",
      ));
      preview.append(text("code", "caseId,baseline,method-A\nQC-01,0.52,0.41"));
      return;
    }

    const edit = headerEdit(header, delimiter, lines.length > 1);
    if (edit) offerEdit(edit);
    preview.append(previewTable(lines, delimiter, header, row, column));
    const hint = lines.length === 1 && !edit
      ? t("在表头下方添加至少一行观测值。", "Add at least one observation below the header.")
      : missing.length
      ? t(
        "请填写指标和单位，并确认评价方向。",
        "Enter a metric and unit, then check the direction.",
      )
      : t(
        "请核对指标、单位与方向。在表格中按 ⌘ Enter 或 Ctrl Enter 计算。",
        "Check metric, unit and direction. Press ⌘ Enter or Ctrl Enter in the editor to compute.",
      );
    preview.append(text("p", hint, "hint"));
  }

  function previewTable(lines, delimiter, header, row, column) {
    const format = delimiter === "\t" ? "TSV" : "CSV";
    const table = document.createElement("table");
    table.append(
      text(
        "caption",
        format +
          t(
            " 预览 · 点单元格定位原文",
            " preview · Select a cell to edit the source",
          ),
      ),
    );
    const start = Math.max(2, row - 1);
    const rows = [
      1,
      ...[start, start + 1, start + 2].filter((n) => n <= lines.length),
    ];
    const head = table.createTHead(), body = table.createTBody();
    for (const n of rows) {
      const cells = n === 1 ? header : fields(lines[n - 1], delimiter);
      const tr = (n === 1 ? head : body).insertRow();
      tr.append(text("th", String(n)));
      if (n === row) tr.className = "problem-row";
      if (!cells) {
        const td = tr.insertCell();
        td.colSpan = header.length;
        td.append(button(ui("定位原始行"), () => locate(n), "quiet"));
        continue;
      }
      cells.forEach(({ value }, i) => {
        const cell = n === 1 ? text("th", "") : text("td", "");
        const label = value.length > 64 ? value.slice(0, 64) + "…" : value || t("空白", "Empty");
        const loc = t(
          "第 " + n + " 行，第 " + (i + 1) + " 列",
          "Row " + n + ", column " + (i + 1),
        );
        const link = button(label, () => locate(n, i + 1), "quiet");
        link.setAttribute("aria-label", loc + " · " + label);
        if (n === row && column === i + 1) link.classList.add("problem-cell");
        cell.append(link);
        tr.append(cell);
      });
    }
    const scroll = text("div", "", "scroll");
    scroll.append(table);
    return scroll;
  }

  function labels() {
    $("table-guide").querySelector("summary").textContent = t(
      "表格示例与填写说明",
      "Example and formatting tips",
    );
    $("table-guide").querySelector("p").textContent = t(
      "每行一个样本，编号不能重复。第二列填对照值，后面每列是一种方案。数值不带单位，缺失值请回查原记录。示例为质控误差，单位 mg/L，越低越好。",
      "Use a unique ID per row. Put the reference value second, then one value per method. Enter units separately. Check missing values against the source. This example measures QC error in mg/L, where lower is better.",
    );
    $("metric").placeholder = t("例如，质控误差", "e.g. QC error");
    $("unit").placeholder = "mg/L";
    undo.textContent = t("撤销表头修改", "Undo header edit");
  }
  labels();
  onLanguageChange(() => {
    labels();
    if ($("table-preview")) show(state);
  });
  function resetUndo() {
    lastEdit = null;
    undo.hidden = true;
  }
  return { locate, show, resetUndo };
}
