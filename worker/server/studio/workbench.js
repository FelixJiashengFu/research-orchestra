// Local navigation only. Never put the session fragment or research inputs
// into links, browser history, command search, or theme preferences.
import { onLanguageChange, t, toggleLanguage, ui } from "./i18n.js";
import { bindWalkthrough } from "./walkthrough.js";
import { english } from "./strings.js";
import { venueName, venues } from "./paper.js";
const $ = (id) => document.getElementById(id);
const pages = [...document.querySelectorAll("nav button[data-tab]")];
const themeKey = "research-orchestra-appearance";
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const narrow = matchMedia("(max-width: 980px)");

function appearance() {
  let theme;
  try {
    theme = globalThis.orchestraTheme ?? localStorage.getItem(themeKey);
    if (theme !== "light" && theme !== "dark") theme = null;
  } catch { /* local storage may be disabled */ }
  function apply() {
    const dark = theme === "dark" || (theme !== "light" && systemDark.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const control = $("theme-toggle");
    control.title = dark ? t("切换浅色模式", "Use light mode") : t("切换深色模式", "Use dark mode");
    control.setAttribute("aria-label", control.title);
    control.querySelector("use").setAttribute(
      "href",
      dark ? "#i-sun" : "#i-moon",
    );
    $("theme-auto").textContent = theme
      ? t("恢复跟随系统", "Use system theme")
      : t("已跟随系统", "Using system theme");
    $("theme-auto").disabled = !theme;
  }
  function choose(value) {
    theme = value;
    globalThis.webkit?.messageHandlers?.orchestraTheme?.postMessage(value || "system");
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
  onLanguageChange(apply);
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
  // WebKit consumes Escape in native search boxes, even when already empty.
  // Handle only the focused modal, leaving IME composition and other fields alone.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented ||
      !event.target.matches?.('dialog[open] input[type="search"]')) return;
    event.preventDefault();
    event.target.closest("dialog").close();
  }, true);
  $("skip").onclick = (event) => {
    event.preventDefault();
    $("content").focus();
  };
  for (const el of document.querySelectorAll("[data-go]")) {
    el.onclick = () => go(el.dataset.go);
  }
}
function commands(go, text, icon, saveDraft) {
  const modal = $("command-palette"), input = $("command-input");
  const pageTitles = {
    home: "概览",
    design: "研究设计",
    compare: "数据分析",
    history: "运行与稿件",
    math: "数学研究",
    paper: "论文工作室",
  };
  function actions() {
    const items = pages.map((page) => [
      pageTitles[page.dataset.tab],
      page.dataset.tab,
      page.querySelector("use").getAttribute("href").slice(3),
      () => go(page.dataset.tab),
    ]);
    items.push(
      ["自动保存与恢复", "autosave recovery restore 找回 意外 退出", "recover", () => $("recovery-settings").click()],
      ["本机草稿", "open drafts resume 恢复 续写", "file", () => $("drafts-open").click()],
      ["存为草稿", "save draft 保存", "file", saveDraft],
      ["跟着示例做一遍", "tutorial guide 教程 新手", "play", () => $("walk-start").click()],
      ["快速开题", "question", "lab", () => {
        go("home");
        $("quick-goal").focus();
      }],
      ["检索文献与资料", "search DOI", "search", () => {
        go("design");
        $("search").click();
      }],
      ["检查与导出", "design plan Markdown 研究计划 检查 导出", "check", () => {
        go("design");
        $("design-review").click();
      }],
      ["批量导入引用", "paste DOI URL list 文献", "book", () => {
        go("design");
        $("reference-paste").click();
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
      [
        t("切换到 English", "切换到中文 · Chinese"),
        "language 语言 English 中文",
        "orbit",
        toggleLanguage,
      ],
      ["打开研究包 ZIP", "open archive study zip", "up", () => {
        go("paper");
        if (!$("paper-reopen").disabled) $("paper-reopen").click();
      }],
    );
    if (!$("paper-work").hidden) {
      for (const [id, panel, label, key] of [
        ["writing-find", "writing-query", "查找替换", "find replace search"],
        ["writing-outline", "writing-filter", "稿件大纲", "outline heading"],
      ]) {
        items.push([label, key, "paper", () => {
          go("paper");
          if ($(id).getAttribute("aria-expanded") !== "true") $(id).click();
          $(panel).focus();
        }]);
      }
    }
    if (!$("comparison-open").hidden) {
      items.push(["跨方案对照", "CSV compare observations 样本", "compare", () => {
        go("compare");
        $("comparison-open").click();
      }]);
    }
    return items;
  }
  let focusIndex = 0;
  const list = $("command-results");
  function highlight(index) {
    const rows = list.querySelectorAll("button");
    if (!rows.length) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    focusIndex = (index + rows.length) % rows.length;
    rows.forEach((el, i) => el.setAttribute("aria-selected", String(i === focusIndex)));
    input.setAttribute("aria-activedescendant", rows[focusIndex].id);
    rows[focusIndex].scrollIntoView({ block: "nearest" });
  }
  function render() {
    const term = input.value.trim().toLowerCase();
    const matches = actions().filter(([title, key]) =>
      ((english[title] ?? "") + " " + title + " " + key).toLowerCase().includes(term)
    );
    list.replaceChildren(...matches.map(([title, , symbol, action], i) => {
      const row = text("button", "");
      row.id = "jump-" + i;
      row.setAttribute("role", "option");
      row.tabIndex = -1;
      row.append(icon(symbol), text("span", ui(title)), icon("arrow"));
      row.onclick = () => {
        modal.close();
        action();
      };
      return row;
    }));
    if (!matches.length) {
      list.append(
        text(
          "p",
          t("没有匹配的命令，请尝试“数据”或“论文”。", "No matching commands. Try data or paper."),
          "hint",
        ),
      );
    }
    highlight(0);
  }
  onLanguageChange(() => {
    if (modal.open) render();
  });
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
  const unit = seconds ? t("秒", "s") : summary.unit;
  const scale = seconds ? 1000 : 1;
  const values = [
    evidence.rounds[0].observations.map((row) => row.baseline / scale),
    ...evidence.rounds.map((round) => round.observations.map((row) => row.candidate / scale)),
  ];
  const names = [
    t("基线", "Baseline"),
    ...summary.rounds.map((r, i) => t(r.method, seconds ? "Team" : ["Linear", "Weighted"][i])),
  ];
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
    "aria-label": t(
      summary.metric + "对比，单位为" + unit,
      (seconds ? "Task time" : "QC error") + " in " + unit,
    ),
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
    row.forEach((v, k) => group.append(svg("circle", { cx: x(k), cy: y(v), r: 4 })));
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
    text("small", t("单位 · ", "Unit · ") + unit),
  );
  const row = summary.rounds.at(-1);
  $("sample-result").textContent = seconds
    ? t(
      "协作组平均用时减少 " + row.improvement / scale + " 秒",
      "The team saved " + row.improvement / scale + " s on average",
    )
    : t("加权拟合平均误差降低 ", "Weighted fit reduced mean error by ") +
      row.improvement.toFixed(3) + " mg/L";
  $("sample-detail").textContent = t(
    row.pairs + " 组配对样本中，" + row.wins +
      " 组改善，" + row.losses + " 组变差。",
    row.pairs + " pairs · " + row.wins + " improved · " + row.losses + " worse",
  );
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
    previewPaper,
    saveDraft,
    run,
    toast,
  },
) {
  const compact = matchMedia("(max-width: 610px)");
  const fullHint = "输入研究问题，例如，哪种拟合方法能降低预测误差？";
  function hint() {
    $("quick-goal").placeholder = compact.matches
      ? t("输入研究问题", "Your question")
      : ui(fullHint);
  }
  compact.addEventListener("change", hint);
  hint();
  navigation(go);
  commands(go, text, icon, saveDraft);
  bindWalkthrough({ $, api, button, text, icon, sample, previewPaper, loadTable });
  $("hero-art").onclick = $("about-open").onclick = () => {
    drawer(false, narrow.matches);
    $("about").showModal();
  };
  document.addEventListener("keydown", (event) => {
    if (event.key !== "?" || event.isComposing || event.ctrlKey || event.altKey ||
      event.metaKey || event.defaultPrevented || event.target.isContentEditable ||
      event.target.closest("input, textarea, select") || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    $("shortcut-help").open = true;
    $("about-open").click();
    $("shortcut-help").querySelector("summary").focus();
  });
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
        csv: csvSample(),
        metric: ui("任务耗时"),
        unit: "ms",
        direction: "minimize",
      };
    }
    if (!assay) {
      const response = await fetch("/studio/assay.csv");
      if (!response.ok) throw new Error(t("未能加载质控示例。", "Could not load the QC dataset."));
      assay = await response.text();
    }
    return {
      csv: t(assay, assay.replace("线性拟合,加权拟合", "Linear fit,Weighted fit")),
      metric: t("绝对误差", "Absolute error"),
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
      $("sample-result").textContent = t("未能复算，请重试", "Recalculation failed. Try again.");
      $("sample-detail").textContent = "";
      $("sample-legend").replaceChildren();
    } finally {
      if (capture === version) $("sample-plot").removeAttribute("aria-busy");
    }
  }
  for (const btn of document.querySelectorAll("[data-example]")) {
    btn.onclick = () => switchExample(btn.dataset.example);
  }
  $("inspect").onclick = () => loadTable(selection, result.summary.rounds.length - 1);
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
  $("math-count").textContent = document.querySelectorAll('[name="math-mode"]').length;
  $("venue-count").textContent = Object.keys(venues).length;
  let latest;
  $("browse-venues").onclick = () => {
    $("venue-filter").value = "";
    listVenues();
    $("venue-browser").showModal();
    $("venue-filter").focus();
  };
  function listVenues() {
    const term = $("venue-filter").value.trim().toLowerCase();
    const ids = Object.keys(venues).filter((id) =>
      [id, venues[id], venueName(id)].join(" ").toLowerCase().includes(term)
    );
    $("venue-list").replaceChildren(
      ...ids.map((id) => {
        const pick = button(venueName(id), () => {
          $("venue-browser").close();
          openPaper(id);
        });
        pick.disabled = !latest?.launch;
        return pick;
      }),
    );
    $("venue-matches").textContent = ids.length
      ? ids.length + " / " + Object.keys(venues).length
      : t(
        "没有匹配的模板，请尝试 ACS、PCCP 或 MCM。",
        "No matching templates. Try ACS, PCCP or MCM.",
      );
  }
  $("venue-filter").oninput = listVenues;
  $("venue-filter").onkeydown = (event) => {
    if (!event.isComposing && event.key === "Enter") {
      $("venue-list").querySelector("button:enabled")?.click();
    }
  };
  listVenues();
  onLanguageChange(() => {
    hint();
    listVenues();
    if (latest) update(latest);
    const example = document.querySelector('[data-example][aria-pressed="true"]');
    if (example) switchExample(example.dataset.example);
  });
  function update(info) {
    latest = info;
    const auth = info.subscription;
    $("login-label").textContent = !info.launch
      ? t("仅预览", "Preview only")
      : auth?.loggedIn
      ? t("Codex 已登录", "Codex signed in")
      : t("未登录 · 点击检查", "Sign-in needed · Check");
    $("subscription-check").classList.toggle("linked", !!auth?.loggedIn);
    $("subscription-check").title = t(
      auth?.message ?? "请使用专用工作台链接",
      auth?.loggedIn ? "Check ChatGPT sign-in" : "Check your local Codex sign-in",
    );
    $("local-mode").textContent = info.launch ? t("本机运行", "Local") : t("仅本机预览", "Preview");
    $("local-mode").classList.add("connected");
    $("total-studies").textContent = info.studies.length === 40 ? "40+" : info.studies.length;
    const engines = info.engines.filter((e) => e.available).length;
    $("available-engines").textContent = engines;
    $("engine-label").textContent = t(
      "已检测引擎",
      engines === 1 ? "Engine detected" : "Engines detected",
    );
    $("study-count").hidden = !info.studies.length;
    $("study-count").textContent = $("total-studies").textContent;
    $("recent-list").hidden = !info.studies.length;
    $("shelf-heading").textContent = info.studies.length
      ? t("最近研究", "Recent studies")
      : ui("从示例开始");
    $("recent-list").replaceChildren(
      ...info.studies.slice(0, 3).map((study) => {
        const item = button("", () => run(study.id));
        item.append(
          icon("file"),
          text(
            "strong",
            study.rounds
              ? study.rounds + t(" 轮实验", study.rounds === 1 ? " round" : " rounds")
              : ui("开题报告"),
          ),
          text("span", study.id + " · " + study.completed + "/" + study.total),
          text(
            "small",
            study.ready ? t("可导出", "Ready") : study.active ? ui("执行中") : ui("需要检查"),
          ),
          icon("chevron"),
        );
        return item;
      }),
    );
    $("recipe-paper").disabled = $("guide-demo").disabled = !info.launch;
    $("venue-list").querySelectorAll("button").forEach((el) => el.disabled = !info.launch);
    $("venue-browser").querySelector(".hint").textContent = info.launch
      ? ui("选择模板即可用模拟数据预览写作要求。不会启动模型。")
      : t(
        "使用专用工作台链接可以导入模拟数据、选择模板预览。",
        "Use the private workbench link to preview a template with simulated data.",
      );
  }
  return { update, closeNav: (focus) => drawer(false, focus && narrow.matches) };
}
