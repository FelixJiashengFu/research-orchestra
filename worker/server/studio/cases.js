// One view of a checked round, shared by the analysis page and the editor.
// Never send search terms or filtered rows to the assessment or export paths.
import { locale, t, ui } from "./i18n.js";

const pageSize = 12;
const filters = { all: "全部", better: "改善", same: "持平", worse: "变差" };

export function caseLine(round, row, unit) {
  const name = JSON.stringify(row.caseId).replaceAll("[", "\\u005b")
    .replaceAll("]", "\\u005d").replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
  return "[R" + round + "] case=" + name + " baseline=" + row.baseline +
    " candidate=" + row.candidate + " " + unit;
}

function axisFor(rows, fmt) {
  const values = rows.flatMap((row) => [row.baseline, row.candidate]);
  const low = Math.min(...values), high = Math.max(...values);
  const span = high - low;
  const position = (value) =>
    span === 0
      ? 50
      : !Number.isFinite(span)
      ? (value / 2 - low / 2) / (high / 2 - low / 2) * 100
      : (value - low) / span * 100;
  const tick = (value) => fmt(value).length <= 8 ? fmt(value) : value.toExponential(2);
  const ticks = span ? [low, low / 2 + high / 2, high] : [low];
  return { position, ticks: ticks.map(tick) };
}

function pairGraphic(svg, row, position) {
  const start = position(row.baseline), end = position(row.candidate);
  const plot = svg("svg", { "aria-hidden": true, class: "case-pair" });
  const x = (value) => Math.max(0, Math.min(100, value)) + "%";
  plot.append(
    svg("line", { x1: x(start), x2: x(end), y1: 14, y2: 14, class: "pair" }),
    svg("circle", { cx: x(start), cy: 14, r: 5, class: "base" }),
    svg("circle", {
      cx: x(end),
      cy: 14,
      r: row.delta === 0 ? 2.5 : 4.5,
      class: "candidate",
    }),
  );
  return plot;
}

export function caseBrowser(root, helpers, options, previous) {
  const { text, svg, fmt, signed, trend, button } = helpers;
  const { observations, stats, unit, direction, onSelect, actionLabel } = options;
  const rows = observations.map((r, i) => {
    const delta = direction === "minimize" ? r.baseline - r.candidate : r.candidate - r.baseline;
    return { ...r, index: i, delta, outcome: trend(delta) || "same" };
  });
  const state = previous ?? {
    term: "",
    filter: "all",
    page: 0,
    mode: "plot",
    sort: "original",
    id: null,
  };
  const axis = axisFor(rows, fmt);
  const template = document.getElementById("case-template");
  root.replaceChildren(template.content.cloneNode(true));
  const find = (selector) => root.querySelector(selector);
  const data = find(".case-data"), detail = find(".case-detail");
  const search = find("input"), sort = find("select");
  search.value = state.term;
  sort.value = state.sort;
  const counts = { all: rows.length, better: stats.wins, same: stats.ties, worse: stats.losses };
  const choice = [...root.querySelectorAll("[data-filter]")];
  const modes = [...root.querySelectorAll("[data-mode]")];
  for (const el of choice) {
    const key = el.dataset.filter;
    el.textContent = ui(filters[key]) + " " + counts[key];
    el.onclick = () => reset({ filter: key });
  }
  for (const el of modes) {
    el.onclick = () => {
      state.mode = el.dataset.mode;
      render();
    };
  }
  search.oninput = () => reset({ term: search.value });
  sort.onchange = () => reset({ sort: sort.value });
  function reset(changes) {
    Object.assign(state, { page: 0, id: null }, changes);
    render();
  }
  const previousPage = find('[data-page="-1"]'), nextPage = find('[data-page="1"]');
  for (const el of [previousPage, nextPage]) {
    el.onclick = () => {
      state.page += Number(el.dataset.page);
      state.id = null;
      render();
      if (el.disabled) (el === nextPage ? previousPage : nextPage).focus();
      find(".case-choice").scrollIntoView({ block: "nearest" });
    };
  }
  function select(row) {
    state.id = state.id === row.caseId ? null : row.caseId;
    for (const el of data.querySelectorAll("[data-case]")) {
      el.setAttribute("aria-expanded", String(el.dataset.case === state.id));
    }
    showDetail(state.id === null ? null : row);
    if (state.id !== null) detail.scrollIntoView({ block: "nearest" });
  }
  function showDetail(row) {
    detail.replaceChildren();
    detail.hidden = !row;
    if (!row) return;
    const description = text("div");
    const fields = text("dl", "", "case-fields");
    for (
      const [name, value] of [
        [t("基线", "Baseline"), row.baseline],
        [t("方案", "Method"), row.candidate],
        [t("改善值", "Gain"), signed(row.delta)],
      ]
    ) {
      const pair = text("div");
      pair.append(text("dt", name), text("dd", String(value) + " " + unit));
      fields.append(pair);
    }
    description.append(text("strong", row.caseId + " · " + ui(filters[row.outcome])), fields);
    detail.append(description, button(actionLabel, () => onSelect(row)));
  }
  function chart(fragment, subset) {
    const header = text("div", "", "case-plot-row case-axis");
    const ticks = text("div");
    for (const mark of axis.ticks) ticks.append(text("span", mark));
    header.append(text("span", t("样本", "Sample")), ticks, text("span", t("改善值", "Gain")));
    fragment.append(header);
    for (const row of subset) {
      const el = button("", () => select(row), "case-plot-row chart");
      el.dataset.case = row.caseId;
      el.setAttribute("aria-expanded", String(state.id === row.caseId));
      el.title = row.caseId + " · " + row.baseline + " → " + row.candidate + " " + unit;
      el.setAttribute("aria-description", el.title + " · " + ui(filters[row.outcome]));
      const delta = signed(row.delta);
      el.append(
        text("span", row.caseId),
        pairGraphic(svg, row, axis.position),
        text(
          "span",
          delta.length > 10 ? (row.delta > 0 ? "+" : "") + row.delta.toExponential(2) : delta,
          trend(row.delta),
        ),
      );
      fragment.append(el);
    }
  }
  function table(fragment, subset) {
    const wrap = text("div", "", "scroll case-table");
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    const columns = [
      t("样本", "Sample"),
      t("基线", "Baseline"),
      t("方案", "Method"),
      t("改善值", "Gain"),
    ];
    for (const name of columns) {
      const th = text("th", name);
      th.scope = "col";
      header.append(th);
    }
    const body = table.createTBody();
    for (const row of subset) {
      const tr = body.insertRow();
      const el = button(row.caseId, () => select(row), "quiet");
      el.dataset.case = row.caseId;
      el.setAttribute("aria-expanded", String(state.id === row.caseId));
      tr.insertCell().append(el);
      for (const v of [row.baseline, row.candidate, signed(row.delta)]) {
        const cell = tr.insertCell();
        cell.textContent = String(v);
        cell.dataset.label = columns[cell.cellIndex];
        if (cell.cellIndex === 3) cell.className = trend(row.delta);
      }
    }
    wrap.append(table);
    fragment.append(wrap);
  }
  function render() {
    const term = state.term.trim().toLowerCase();
    const selected = rows.filter((r) =>
      (state.filter === "all" || state.filter === r.outcome) &&
      r.caseId.toLowerCase().includes(term)
    );
    if (state.sort === "id") {
      const collator = new Intl.Collator(locale(), { numeric: true });
      selected.sort((a, b) => collator.compare(a.caseId, b.caseId));
    } else if (state.sort !== "original") {
      const sign = state.sort === "worst" ? 1 : -1;
      selected.sort((a, b) => sign * (a.delta - b.delta));
    }
    for (const el of choice) {
      el.setAttribute("aria-pressed", String(el.dataset.filter === state.filter));
    }
    for (const el of modes) el.setAttribute("aria-pressed", String(el.dataset.mode === state.mode));
    const pages = Math.max(1, Math.ceil(selected.length / pageSize));
    state.page = Math.max(0, Math.min(pages - 1, state.page));
    const start = state.page * pageSize;
    const subset = selected.slice(start, start + pageSize);
    const count = selected.length;
    find("[data-status]").textContent = count
      ? (start + 1) + "–" + (start + subset.length) + " / " + count
      : t("没有匹配", "No results");
    find(".case-pages").hidden = pages === 1;
    find("[data-page-label]").textContent = (state.page + 1) + " / " + pages;
    previousPage.disabled = state.page === 0;
    nextPage.disabled = state.page + 1 === pages;
    const fragment = document.createDocumentFragment();
    if (!subset.length) {
      fragment.append(
        text("p", t("没有符合条件的样本。", "No samples match these filters."), "hint"),
        button(t("清除筛选", "Reset filters"), () => {
          search.value = "";
          reset({ term: "", filter: "all" });
          search.focus();
        }, "quiet"),
      );
    } else if (state.mode === "table") table(fragment, subset);
    else chart(fragment, subset);
    data.replaceChildren(fragment);
    showDetail(subset.find((r) => r.caseId === state.id));
  }
  render();
  return state;
}
