// Auxiliary views only. Join the verified observations by ID and retain the
// original row number even when the user changes the sort or the filter.
import { locale, t, ui } from "./i18n.js";

const pageSize = 10;

function compare({ evidence, summary }) {
  const methods = evidence.rounds.map((round) => round.method);
  const columns = evidence.rounds.map((round) =>
    new Map(round.observations.map((o) => [o.caseId, o.candidate]))
  );
  const lower = summary.direction === "minimize";
  let scale = 0;
  const rows = evidence.rounds[0].observations.map(({ caseId, baseline }, index) => {
    const pairs = columns.map((values) => {
      const value = values.get(caseId);
      const gain = lower ? baseline - value : value - baseline;
      scale = Math.max(scale, Math.abs(gain));
      return { value, gain };
    });
    const gains = pairs.map((p) => p.gain);
    return {
      caseId,
      line: index + 2,
      baseline,
      pairs,
      min: Math.min(...gains),
      max: Math.max(...gains),
    };
  });
  return { methods, rows, scale, lower, summary };
}

const filters = {
  all: () => true,
  worse: (row) => row.min < 0,
  mixed: (row) => row.min < 0 && row.max > 0,
  better: (row) => row.min > 0,
  same: (row) => row.min === 0 && row.max === 0,
};

function csvCell(value) {
  // Preserve each machine number's full round-trip representation. Only
  // untrusted text needs a formula guard, including full-width operators.
  if (typeof value === "number") return String(value);
  const raw = String(value);
  const guard = /^[\s\p{Cf}\p{Cc}]*[=+@−-]/u.test(raw.normalize("NFKC")) || /^[\t\r\n]/.test(raw);
  return '"' + (guard ? "'" : "") + raw.replaceAll('"', '""') + '"';
}

function detailCsv(rows, { methods, summary }, simulated) {
  const lines = [
    "caseId,sourceRow,round,method,metric,unit,direction,baseline,candidate,improvement,outcome,simulated",
  ];
  for (const row of rows) {
    row.pairs.forEach(({ value, gain }, index) => {
      lines.push(
        [
          row.caseId,
          row.line,
          index + 1,
          methods[index],
          summary.metric,
          summary.unit,
          summary.direction,
          row.baseline,
          value,
          gain,
          gain < 0 ? "worse" : gain > 0 ? "better" : "same",
          simulated,
        ].map(csvCell).join(","),
      );
    });
  }
  return new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], { type: "text/csv;charset=utf-8" });
}

function gainBar(svg, gain, scale) {
  const plot = svg("svg", { "aria-hidden": "true", viewBox: "0 0 100 12", class: "gain-bar" });
  const width = scale ? 49 * (Math.abs(gain) / scale) : 0;
  plot.append(
    svg("line", { x1: 0, y1: 6, x2: 100, y2: 6 }),
    svg("line", { x1: 50, y1: 0, x2: 50, y2: 12 }),
    svg("rect", { x: gain < 0 ? 50 - width : 50, y: 3, width, height: 6, rx: 2 }),
  );
  return plot;
}

export function bindComparison(
  { $, text, button, icon, svg, signed, trend, download, setOptions, locate },
) {
  const dialog = $("comparison-dialog"), open = $("comparison-open");
  const query = $("comparison-query"), filter = $("comparison-filter"), sort = $("comparison-sort");
  const prev = $("comparison-prev"), next = $("comparison-next"), grid = $("comparison-grid");
  const clear = $("comparison-clear");
  const all = $("comparison-all"), filtered = $("comparison-filtered");
  let data, selected, page = 0, simulated;

  function source(row) {
    dialog.close();
    locate(row.line);
  }

  function buildTable(rows) {
    const table = document.createElement("table");
    const head = table.createTHead().insertRow();
    const columns = [t("样本编号", "Sample ID"), t("基线", "Baseline"), ...data.methods];
    for (const [index, name] of columns.entries()) {
      const th = text("th", "");
      if (index < 2) th.textContent = name;
      else {
        const group = text("div", "", "comparison-pair");
        group.append(text("span", name), text("span", t("改善值", "Gain")));
        th.append(group);
      }
      th.scope = "col";
      head.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      const name = text("th", "");
      name.scope = "row";
      const jump = button(row.caseId, () => source(row), "quiet");
      jump.append(icon("external"));
      jump.title = ui("定位原始行") + " · " + row.line;
      jump.setAttribute("aria-label", row.caseId + " · " + jump.title);
      name.append(jump);
      tr.append(name);
      const baseline = tr.insertCell();
      baseline.dataset.label = columns[1];
      baseline.textContent = String(row.baseline);
      row.pairs.forEach(({ value, gain }, index) => {
        const cell = tr.insertCell();
        cell.dataset.label = columns[index + 2];
        const group = text("div", "", "comparison-pair");
        const delta = text("span", "", "comparison-gain " + trend(gain));
        delta.append(
          gainBar(svg, gain, data.scale),
          text("span", gain ? signed(gain) : ui("持平")),
        );
        delta.title = String(gain) + " " + data.summary.unit;
        group.append(text("span", String(value)), delta);
        cell.append(group);
      });
    }
    grid.replaceChildren(table);
  }

  function highlight() {
    const target = $("comparison-highlight");
    target.replaceChildren();
    if (!selected.length) {
      target.textContent = t("没有匹配的样本。", "No matching samples.");
      return;
    }
    const lowest = Math.min(...selected.map((row) => row.min));
    const loss = lowest < 0;
    const gain = loss ? lowest : Math.max(...selected.map((row) => row.max));
    if (!gain) {
      target.textContent = t(
        "当前样本的所有方案均与基线持平。",
        "All methods match the baseline for these samples.",
      );
      return;
    }
    const row = selected.find((row) => (loss ? row.min : row.max) === gain);
    const col = row.pairs.findIndex((pair) => pair.gain === gain);
    const tag = loss ? t("退步最多", "Largest loss") : t("改善最多", "Largest gain");
    target.append(
      text("strong", tag, trend(gain)),
      text("span", row.caseId + " · " + data.methods[col]),
      text("span", row.baseline + " → " + row.pairs[col].value + " " + data.summary.unit),
      text("strong", signed(gain), trend(gain)),
      button(ui("定位原始行"), () => source(row), "quiet"),
    );
  }

  function render() {
    const { rows, methods } = data;
    const term = query.value.trim().toLowerCase();
    selected = rows.filter((row) =>
      filters[filter.value](row) && row.caseId.toLowerCase().includes(term)
    );
    if (sort.value === "id") {
      const collator = new Intl.Collator(locale(), { numeric: true });
      selected.sort((a, b) => collator.compare(a.caseId, b.caseId));
    } else if (sort.value === "worst") selected.sort((a, b) => a.min - b.min);
    else if (sort.value === "best") selected.sort((a, b) => b.max - a.max);

    const count = selected.length;
    const start = page * pageSize;
    const end = Math.min(start + pageSize, count);
    highlight();
    if (count) buildTable(selected.slice(start, end));
    else grid.replaceChildren();
    grid.scrollTop = 0;
    $("comparison-pages").hidden = count <= pageSize;
    prev.disabled = !page;
    next.disabled = end >= count;
    const range = count ? (start + 1) + "–" + end : "0";
    $("comparison-count").textContent = t(
      "显示 " + range + " / " + count + " 个样本",
      "Showing " + range + " of " + count + (count === 1 ? " sample" : " samples"),
    );
    const total = rows.length * methods.length;
    const matches = count * methods.length;
    clear.hidden = filtered.hidden = !term && filter.value === "all";
    clear.textContent = t("清除筛选", "Reset filters");
    filtered.disabled = !count;
    all.replaceChildren(
      icon("down"),
      t("全部 CSV · " + total + " 行", "All CSV · " + total + (total === 1 ? " row" : " rows")),
    );
    filtered.replaceChildren(
      icon("down"),
      t(
        "筛选 CSV · " + matches + " 行",
        "Filtered CSV · " + matches + (matches === 1 ? " row" : " rows"),
      ),
    );
  }

  function reset() {
    page = 0;
    render();
  }
  query.oninput = filter.onchange = sort.onchange = reset;
  clear.onclick = () => {
    query.value = "";
    filter.value = "all";
    reset();
    query.focus();
  };
  for (const control of [prev, next]) {
    control.onclick = () => {
      page += control === prev ? -1 : 1;
      render();
      if (control.disabled) (control === prev ? next : prev).focus();
      grid.scrollIntoView({ block: "nearest" });
    };
  }
  all.onclick = () => download("paired-details.csv", detailCsv(data.rows, data, simulated));
  filtered.onclick = () => download("paired-filtered.csv", detailCsv(selected, data, simulated));
  open.onclick = () => {
    render();
    dialog.showModal();
    dialog.scrollTop = 0;
  };

  function update(result, sample) {
    open.hidden = !result;
    if (!result) {
      if (dialog.open) dialog.close();
      data = selected = null;
      query.value = "";
      sort.value = "worst";
      filter.value = "all";
      page = 0;
      grid.replaceChildren();
      $("comparison-highlight").replaceChildren();
      return;
    }
    if (data?.summary !== result.summary) data = compare(result);
    simulated = sample;
    const multi = data.methods.length > 1;
    const title = multi
      ? t("跨方案逐例对照", "Compare methods by sample")
      : t("逐例明细", "Sample details");
    open.replaceChildren(
      icon("data"),
      multi ? t("跨方案对照与 CSV", "Compare & CSV") : t("逐例明细与 CSV", "Details & CSV"),
    );
    $("comparison-title").textContent = title;
    const direction = data.lower ? ui("越低越好") : ui("越高越好");
    const formula = data.lower
      ? t("基线 − 方案值", "baseline − method")
      : t("方案值 − 基线", "method − baseline");
    $("comparison-metric").textContent = [
      simulated && ui("模拟数据"),
      data.summary.metric,
      data.summary.unit,
      direction,
      t("改善值 = ", "Gain = ") + formula,
    ].filter(Boolean).join("  ·  ");
    $("comparison-hint").textContent = t(
      "每个样本按方案分行。CSV 包含所有分页，筛选不改变原始统计。",
      "One row per sample and method, across all pages. Filters leave the statistics unchanged.",
    );
    const labels = {
      all: t("全部样本", "All samples"),
      worse: multi ? t("有方案退步", "Any loss") : ui("变差"),
      mixed: t("有升有降", "Mixed results"),
      better: multi ? t("所有方案改善", "All improved") : ui("改善"),
      same: multi ? t("全部持平", "All tied") : ui("持平"),
    };
    setOptions(
      filter,
      Object.entries(labels).filter(([key]) => multi || key !== "mixed")
        .map(([key, label]) => [key, label + " · " + data.rows.filter(filters[key]).length]),
    );
    if (dialog.open) render();
  }
  return { update };
}
