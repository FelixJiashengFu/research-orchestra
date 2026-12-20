// Local navigation only. Never put the session fragment or research inputs
// into links, browser history, command search, or theme preferences.
import { venues } from "./paper.js";
const $ = (id) => document.getElementById(id);
const pages = [...document.querySelectorAll("nav button[data-tab]")];
const themeKey = "research-orchestra-appearance";
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const narrow = matchMedia("(max-width: 980px)");

function appearance() {
  let theme;
  try {
    theme = localStorage.getItem(themeKey);
  } catch { /* local storage may be disabled */ }
  function apply() {
    const dark = theme === "dark" || (theme !== "light" && systemDark.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const control = $("theme-toggle");
    control.title = dark ? "切换浅色模式" : "切换深色模式";
    control.setAttribute("aria-label", control.title);
    control.querySelector("use").setAttribute(
      "href",
      dark ? "#i-sun" : "#i-moon",
    );
    $("theme-auto").textContent = theme ? "恢复跟随系统" : "已跟随系统";
    $("theme-auto").disabled = !theme;
  }
  function choose(value) {
    theme = value;
    try {
      if (value) localStorage.setItem(themeKey, value);
      else localStorage.removeItem(themeKey);
    } catch { /* keep the in-memory selection */ }
    apply();
  }
  $("theme-toggle").onclick = () =>
    choose(
      document.documentElement.dataset.theme === "dark" ? "light" : "dark",
    );
  $("theme-auto").onclick = () => choose(null);
  systemDark.addEventListener("change", apply);
  apply();
}
appearance();

function drawer(open, restoreFocus = false) {
  const active = narrow.matches && open;
  $("nav-shade").hidden = !active;
  $("sidebar").inert = narrow.matches && !active;
  $("sidebar").classList.toggle("expanded", active);
  $("content").inert = $("mobile-bar").inert = active;
  $("nav-open").setAttribute("aria-expanded", String(active));
  if (active) $("nav-close").focus();
  else if (restoreFocus) $("nav-open").focus();
}
function navigation(go) {
  drawer(false);
  narrow.addEventListener("change", () => drawer(false));
  $("nav-open").onclick = () => drawer(true);
  $("nav-shade").onclick = $("nav-close").onclick = () => drawer(false, true);
  $("sidebar").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && narrow.matches) drawer(false, true);
  });
  $("skip").onclick = (event) => {
    event.preventDefault();
    $("content").focus();
  };
  for (const el of document.querySelectorAll("[data-go]")) {
    el.onclick = () => go(el.dataset.go);
  }
}
function commands(go, text, icon) {
  const modal = $("command-palette"), input = $("command-input");
  const items = pages.map((page) => [
    page.textContent.trim(),
    page.dataset.tab,
    page.querySelector("use").getAttribute("href").slice(3),
    () => go(page.dataset.tab),
  ]);
  items.push(
    ["快速开题", "question", "lab", () => {
      go("home");
      $("quick-goal").focus();
    }],
    ["检索文献与资料", "search DOI", "search", () => {
      go("design");
      $("search").click();
    }],
    ["添加已有引用", "citation", "file", () => {
      go("design");
      $("manual").click();
    }],
    ["导入配对表格", "CSV TSV", "data", () => {
      go("compare");
      $("import-table").click();
    }],
    ["浏览投稿模板", "LaTeX", "book", () => $("browse-venues").click()],
    ["切换深浅色", "theme", "moon", () => $("theme-toggle").click()],
    ["使用指南与关于", "about", "info", () => $("about-open").click()],
  );
  let focusIndex = 0;
  const list = $("command-results");
  function highlight(index) {
    const rows = list.querySelectorAll("button");
    if (!rows.length) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    focusIndex = (index + rows.length) % rows.length;
    rows.forEach((el, i) =>
      el.setAttribute("aria-selected", String(i === focusIndex))
    );
    input.setAttribute("aria-activedescendant", rows[focusIndex].id);
    rows[focusIndex].scrollIntoView({ block: "nearest" });
  }
  function render() {
    const term = input.value.trim().toLowerCase();
    const matches = items.filter(([title, key]) =>
      (title + " " + key).toLowerCase().includes(term)
    );
    list.replaceChildren(...matches.map(([title, , symbol, action], i) => {
      const row = text("button", "");
      row.id = "jump-" + i;
      row.setAttribute("role", "option");
      row.tabIndex = -1;
      row.append(icon(symbol), text("span", title), icon("arrow"));
      row.onclick = () => {
        modal.close();
        action();
      };
      return row;
    }));
    if (!matches.length) {
      list.append(text("p", "没有匹配的命令，请尝试“数据”或“论文”。", "hint"));
    }
    highlight(0);
  }
  const open = () => {
    if (document.querySelector("dialog[open]")) return;
    drawer(false, narrow.matches);
    input.value = "";
    modal.showModal();
    input.focus();
    render();
  };
  $("command-open").onclick = $("mobile-search").onclick = open;
  if (/Mac|iPhone|iPad/.test(navigator.platform)) {
    $("key-hint").textContent = "⌘ K";
  }
  input.oninput = render;
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      list.querySelector('[aria-selected="true"]')?.click();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      highlight(focusIndex + (e.key === "ArrowDown" ? 1 : -1));
    } else return;
    e.preventDefault();
  };
  document.addEventListener("keydown", (e) => {
    if (
      (e.ctrlKey || e.metaKey) && !e.altKey && !e.isComposing &&
      e.key.toLowerCase() === "k"
    ) {
      e.preventDefault();
      if (modal.open) modal.close();
      else open();
    }
  });
}

// All curves and summaries come from the same Wasm assessment as Data Analysis.
// The plot renders only the included synthetic examples.
function drawExample(result, svg, text) {
  const { summary, evidence } = result;
  const seconds = summary.unit === "ms";
  const unit = seconds ? "秒" : summary.unit;
  const scale = seconds ? 1000 : 1;
  const values = [
    evidence.rounds[0].observations.map((row) => row.baseline / scale),
    ...evidence.rounds.map((round) =>
      round.observations.map((row) => row.candidate / scale)
    ),
  ];
  const names = ["基线", ...summary.rounds.map((r) => r.method)];
  const plot = $("sample-plot");
  const width = Math.max(215, plot.clientWidth);
  const height = 154, bottom = height - 24;
  const left = 32, right = width - 19;
  const x = (i) => left + i * (right - left) / (values[0].length - 1);
  const max = seconds ? 24 : 1, min = seconds ? 0 : 0.2;
  const y = (value) => bottom - (value - min) / (max - min) * (bottom - 10);
  const graphic = svg("svg", {
    viewBox: "0 0 " + width + " " + height,
    role: "img",
    "aria-label": summary.metric + "对比，单位为" + unit,
  });
  function label(value, x, y, anchor = "middle") {
    const tag = svg("text", { x, y, "text-anchor": anchor });
    tag.textContent = value;
    graphic.append(tag);
  }
  const defs = svg("defs");
  graphic.append(defs);
  for (let i = 0; i <= 4; i++) {
    const v = min + (max - min) * i / 4;
    graphic.append(
      svg("path", {
        d: "M" + left + " " + y(v) + "H" + right,
        class: "grid-line",
      }),
    );
    label(Number(v.toFixed(2)), left - 8, y(v) + 4, "end");
  }
  values.forEach((row, i) => {
    const points = row.map((v, k) => x(k) + "," + y(v));
    const path = "M" + points.join(" L");
    const group = svg("g", { class: "series series-" + i });
    const fill = svg("linearGradient", {
      id: "wash" + i,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 1,
    });
    fill.append(
      svg("stop", { offset: "0%", "stop-opacity": 0.19 }),
      svg("stop", { offset: "100%", "stop-opacity": 0 }),
    );
    defs.append(fill);
    group.append(
      svg("path", {
        d: path + "V" + bottom + "H" + left + "Z",
        fill: "url(#wash" + i + ")",
        stroke: "none",
      }),
    );
    group.append(svg("path", { d: path, class: "trace" }));
    row.forEach((v, k) =>
      group.append(svg("circle", { cx: x(k), cy: y(v), r: 4 }))
    );
    graphic.append(group);
  });
  evidence.rounds[0].observations.forEach(({ caseId }, k) => {
    label(seconds ? "#" + (k + 1) : caseId, x(k), height - 4);
    const point = svg("rect", {
      x: Math.max(0, x(k) - 19),
      y: 0,
      width: 38,
      height: bottom,
      fill: "transparent",
      stroke: "none",
    });
    const tooltip = svg("title");
    tooltip.textContent = caseId + " · " +
      names.map((name, i) => name + " " + values[i][k] + " " + unit).join(
        " · ",
      );
    point.append(tooltip);
    graphic.append(point);
  });
  plot.replaceChildren(graphic);
  $("sample-legend").replaceChildren(
    ...names.map((name, i) => text("span", name, "series-" + i)),
    text("small", "单位 · " + unit),
  );
  const row = summary.rounds.at(-1);
  $("sample-result").textContent = seconds
    ? "协作组平均用时减少 " + row.improvement / scale + " 秒"
    : "加权拟合平均误差降低 " + row.improvement.toFixed(3) + " mg/L";
  $("sample-detail").textContent = row.pairs + " 组配对样本中，" + row.wins +
    " 组改善，" + row.losses + " 组变差。";
}

export function bindWorkbench(
  {
    api,
    go,
    text,
    icon,
    svg,
    button,
    csvSample,
    quick,
    loadTable,
    openPaper,
    run,
    toast,
  },
) {
  const compact = matchMedia("(max-width: 610px)");
  const fullHint = $("quick-goal").placeholder;
  function hint() {
    $("quick-goal").placeholder = compact.matches ? "输入研究问题" : fullHint;
  }
  compact.addEventListener("change", hint);
  hint();
  navigation(go);
  commands(go, text, icon);
  $("hero-art").onclick = $("about-open").onclick = () => {
    drawer(false, narrow.matches);
    $("about").showModal();
  };
  $("guide-demo").onclick = () => {
    $("about").close();
    openPaper();
  };
  $("recipe-paper").onclick = () => openPaper();
  $("recipe-study").onclick = () => $("sample").click();
  $("quick-form").onsubmit = (e) => {
    e.preventDefault();
    const goal = $("quick-goal").value.trim();
    if (!goal) {
      $("quick-goal").focus();
      return;
    }
    quick(goal);
  };
  let version = 0, selection, result, assay;
  async function sample(id) {
    if (id === "time") {
      return {
        csv: csvSample,
        metric: "任务耗时",
        unit: "ms",
        direction: "minimize",
      };
    }
    if (!assay) {
      const response = await fetch("/studio/assay.csv");
      if (!response.ok) throw new Error("未能加载质控示例。");
      assay = await response.text();
    }
    return {
      csv: assay,
      metric: "绝对误差",
      unit: "mg/L",
      direction: "minimize",
    };
  }
  async function switchExample(id) {
    const capture = ++version;
    result = selection = null;
    $("inspect").disabled = true;
    $("sample-plot").setAttribute("aria-busy", "true");
    for (const el of document.querySelectorAll("[data-example]")) {
      el.setAttribute("aria-pressed", String(el.dataset.example === id));
    }
    try {
      const data = await sample(id);
      if (capture !== version) return;
      const output = await api("analyze", data);
      if (capture !== version) return;
      result = output;
      selection = data;
      drawExample(result, svg, text);
      $("inspect").disabled = false;
    } catch (e) {
      if (capture !== version) return;
      $("sample-plot").replaceChildren(text("p", e.message, "error"));
      $("sample-result").textContent = "未能复算，请重试";
      $("sample-detail").textContent = "";
      $("sample-legend").replaceChildren();
    } finally {
      if (capture === version) $("sample-plot").removeAttribute("aria-busy");
    }
  }
  for (const btn of document.querySelectorAll("[data-example]")) {
    btn.onclick = () => switchExample(btn.dataset.example);
  }
  $("inspect").onclick = () =>
    loadTable(selection, result.summary.rounds.length - 1);
  $("recipe-assay").onclick = async () => {
    try {
      loadTable(await sample("assay"));
    } catch (e) {
      toast(e.message);
    }
  };
  new ResizeObserver(() => {
    if (result && $("sample-plot").clientWidth) drawExample(result, svg, text);
  }).observe($("sample-plot"));
  switchExample("time");
  $("math-count").textContent =
    document.querySelectorAll('[name="math-mode"]').length;
  $("venue-count").textContent = Object.keys(venues).length;
  $("browse-venues").onclick = () => $("venue-browser").showModal();
  $("venue-list").replaceChildren(
    ...Object.entries(venues).map(([id, title]) =>
      button(title, () => {
        $("venue-browser").close();
        openPaper(id);
      })
    ),
  );
  function update(info) {
    const auth = info.subscription;
    $("login-label").textContent = !info.launch
      ? "仅预览"
      : auth?.loggedIn
      ? "Codex 已登录"
      : "未登录 · 点击检查";
    $("subscription-check").classList.toggle("linked", !!auth?.loggedIn);
    $("subscription-check").title = auth?.message ?? "请使用专用工作台链接";
    $("local-mode").textContent = info.launch ? "本机运行" : "仅本机预览";
    $("local-mode").classList.add("connected");
    $("total-studies").textContent = info.studies.length === 40
      ? "40+"
      : info.studies.length;
    $("available-engines").textContent =
      info.engines.filter((e) => e.available).length;
    $("study-count").hidden = !info.studies.length;
    $("study-count").textContent = $("total-studies").textContent;
    $("recent-list").hidden = !info.studies.length;
    $("shelf-heading").textContent = info.studies.length
      ? "最近研究"
      : "从示例开始";
    $("recent-list").replaceChildren(
      ...info.studies.slice(0, 3).map((study) => {
        const item = button("", () => run(study.id));
        item.append(
          icon("file"),
          text("strong", study.rounds ? study.rounds + " 轮实验" : "开题报告"),
          text("span", study.id),
          text("small", study.ready ? "可导出" : "查看进度"),
          icon("chevron"),
        );
        return item;
      }),
    );
    $("recipe-paper").disabled = $("guide-demo").disabled = !info.launch;
    $("venue-list").querySelectorAll("button").forEach((el) =>
      el.disabled = !info.launch
    );
    $("venue-browser").querySelector(".hint").textContent = info.launch
      ? "选择模板即可用模拟数据预览写作要求。不会启动模型。"
      : "使用专用工作台链接可以导入模拟数据、选择模板预览。";
  }
  return { update, closeNav: () => drawer(false) };
}
