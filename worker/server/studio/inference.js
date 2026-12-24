// How far the observed gain can be trusted. Every number comes from the same
// verified result as the summary table. Nothing here is a second calculation.
import { locale, t, ui } from "./i18n.js";
import { tickLabels, ticks } from "./figure.js";
import { pText, short, statLine } from "./stat-text.js";

const verdicts = {
  better: ["优于基线", "Better than baseline", "check"],
  worse: ["劣于基线", "Worse than baseline", "close"],
  uncertain: ["尚无定论", "Inconclusive", "info"],
  unavailable: ["无法检验", "Not testable", "info"],
};
const level = 0.05;
export const verdictText = (verdict) => t(verdicts[verdict][0], verdicts[verdict][1]);
const grouped = (value) =>
  Number(short(value)).toLocaleString(locale(), { maximumSignificantDigits: 4 });
export const interval = (test, unit) =>
  grouped(test.ciLow) + t(" 至 ", " to ") + grouped(test.ciHigh) + " " + unit;

export function verdictChip({ text, icon }, verdict) {
  const chip = text("span", "", "verdict " + verdict);
  chip.append(icon(verdicts[verdict][2]), text("span", verdictText(verdict)));
  return chip;
}

/** One plain sentence on what the interval does and does not show. */
export function explain(test, { unit, comparisons }) {
  if (test.p === null) {
    return test.reason === "too-few-pairs"
      ? t("至少需要 2 对样本才能估计波动。", "At least two pairs are needed to estimate variation.")
      : t(
        "所有样本的差值相同，t 检验不适用。请先核对数据来源。",
        "Every sample has the same difference, so a t test does not apply. Check the source data first.",
      );
  }
  const range = t("95% 置信区间 ", "95% CI ") + interval(test, unit);
  if (comparisons > 1 && test.p < level && test.holmP >= level) {
    return range + t(
      "。单独检验 p " + pText(test.p) + "，按 " + comparisons + " 个方案作 Holm 校正后 p " +
        pText(test.holmP) + "，还不能下结论。",
      ". Alone, p " + pText(test.p) + ". After Holm adjustment for " + comparisons +
        " methods, p " + pText(test.holmP) + ", which is not conclusive.",
    );
  }
  return range + (test.verdict === "uncertain"
    ? t("，包含 0。现有样本不能排除没有差异。", ", which includes 0. These samples cannot rule out no difference.")
    : t("，不含 0。", ", which excludes 0."));
}

function influenceText(test, adjusted) {
  const { caseId, flips } = test.influence;
  const p = (adjusted ? t("校正 p ", "adjusted p ") : "p ") +
    pText(adjusted ? test.influence.holmP : test.influence.p);
  const after = t("去掉 " + caseId + " 后" + (adjusted ? "" : " ") + p, "Without " + caseId + ", " + p);
  if (!flips) {
    return t(
      "逐一去掉任一样本，结论都不变。影响最大的是 " + caseId + "（去掉后" + (adjusted ? "" : " ") + p + "）。",
      "Removing any single sample leaves the conclusion unchanged. " + caseId +
        " matters most (" + p + " without it).",
    );
  }
  return after + t(
    flips > 1
      ? "，结论会改变。共有 " + flips + " 个样本能单独改变结论。"
      : "，结论会改变。请核对这个样本，不要据此直接删除。",
    flips > 1
      ? ", and the conclusion changes. " + flips + " samples can each change it."
      : ", and the conclusion changes. Check this sample, but do not drop it for that reason.",
  );
}

export function bindInference({ text, button, icon, svg, fmt, signed, api, toast, locate }) {
  let source, effect = "", timer, version = 0, open = false;

  function forest({ summary, inference }, selected, onSelect) {
    const { rounds } = inference;
    const several = rounds.length > 1, adjusted = inference.comparisons > 1;
    const values = [0, ...summary.rounds.map((r) => r.improvement)];
    for (const r of rounds) if (r.p !== null) values.push(r.ciLow, r.ciHigh);
    const marks = ticks(Math.min(...values), Math.max(...values), 3);
    const low = marks[0], high = marks.at(-1);
    const x = (v) => (v / 2 - low / 2) / (high / 2 - low / 2) * 100 + "%";
    const wrap = text("div", "", "forest");
    const head = text("div", "", "forest-row forest-head");
    const axis = svg("svg", { "aria-hidden": "true", class: "chart forest-axis" });
    tickLabels(marks).forEach((name, i) => {
      const label = svg("text", { x: x(marks[i]), y: 14, "text-anchor": "middle" });
      label.textContent = name.replaceAll("\u2212", "-");
      axis.append(label);
    });
    head.append(
      text("span", t("方案", "Method")),
      axis,
      text("span", adjusted ? t("Holm 校正 p", "Holm p") : "p"),
    );
    wrap.append(head);
    rounds.forEach((test, i) => {
      const gain = summary.rounds[i].improvement;
      const plot = svg("svg", { "aria-hidden": "true", class: "forest-plot" });
      for (const mark of marks) {
        if (mark) plot.append(svg("line", { x1: x(mark), x2: x(mark), y1: 0, y2: "100%", class: "grid" }));
      }
      plot.append(svg("line", { x1: x(0), x2: x(0), y1: 0, y2: "100%", class: "zero" }));
      if (test.p !== null) {
        plot.append(svg("line", { x1: x(test.ciLow), x2: x(test.ciHigh), y1: 17, y2: 17, class: "ci" }));
        for (const end of [test.ciLow, test.ciHigh]) {
          plot.append(svg("line", { x1: x(end), x2: x(end), y1: 12, y2: 22, class: "ci" }));
        }
      }
      plot.append(svg("circle", { cx: x(gain), cy: 17, r: 5, class: "mean" }));
      const row = several ? button("", () => onSelect(i), "forest-row") : text("div", "", "forest-row");
      const p = test.p === null ? "n/a" : pText(adjusted ? test.holmP : test.p).replace(/^= /, "");
      row.append(text("span", test.method), plot, text("span", p));
      const description = test.method + " · " + signed(gain) + " " + summary.unit +
        (test.p === null ? "" : " · 95% CI " + interval(test, summary.unit));
      row.title = description;
      if (several) {
        row.setAttribute("aria-pressed", String(i === selected));
        row.setAttribute("aria-description", description);
      }
      wrap.append(row);
    });
    return wrap;
  }

  function tests(test) {
    const rows = [
      [t("配对 t 检验（主分析）", "Paired t test (primary)"), test.pairs, test.p],
      test.wilcoxon && [
        t("Wilcoxon 符号秩", "Wilcoxon signed-rank") +
        (test.wilcoxon.exact ? t("（精确）", " (exact)") : t("（正态近似）", " (normal approx.)")),
        test.wilcoxon.pairs,
        test.wilcoxon.p,
      ],
      test.sign && [t("符号检验（精确）", "Sign test (exact)"), test.sign.pairs, test.sign.p],
    ].filter(Boolean);
    const table = document.createElement("table");
    const head = table.createTHead().insertRow();
    for (const name of [t("检验", "Test"), t("有效样本", "Pairs used"), "p"]) {
      const th = text("th", name);
      th.scope = "col";
      head.append(th);
    }
    const body = table.createTBody();
    for (const [name, pairs, p] of rows) {
      const tr = body.insertRow();
      for (const v of [name, pairs, p === null ? "n/a" : pText(p).replace(/^= /, "")]) {
        tr.insertCell().textContent = String(v);
      }
    }
    return table;
  }

  function planner(stats, unit) {
    const form = text("div", "", "planner");
    const label = text("label", t("想可靠检出的最小改善（" + unit + "）", "Smallest improvement worth detecting (" + unit + ")"));
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.id = "planner-effect";
    input.maxLength = 24;
    input.placeholder = t("例如 ", "e.g. ") + Number((stats.pairedSD / 2).toPrecision(1));
    input.value = effect;
    label.append(input);
    const output = text("p", "", "planner-result");
    output.setAttribute("role", "status");
    async function estimate() {
      const current = ++version;
      const value = Number(input.value.trim());
      if (!input.value.trim()) return output.replaceChildren();
      if (!(value > 0) || !Number.isFinite(value)) {
        output.textContent = t("请填写大于 0 的数。", "Enter a number above 0.");
        return;
      }
      try {
        const plan = await api("sample-size", { sd: stats.pairedSD, effect: value, pairs: stats.pairs });
        if (current !== version || !output.isConnected) return;
        const need = (n) => n === null ? t("超过 10 万对", "over 100,000 pairs") : t(fmt(n) + " 对", fmt(n) + " pairs");
        output.replaceChildren(
          text("strong", need(plan.pairs80)),
          text(
            "span",
            t(
              "可达到 80% 把握，90% 把握需要 " + need(plan.pairs90) + "。现有 " + stats.pairs +
                " 对的把握约 " + percent(plan.power) + "。",
              "for 80% power, " + need(plan.pairs90) + " for 90%. The current " + stats.pairs +
                " pairs give about " + percent(plan.power) + ".",
            ),
          ),
        );
      } catch (e) {
        if (current === version) output.textContent = e.message;
      }
    }
    input.oninput = () => {
      effect = input.value;
      clearTimeout(timer);
      timer = setTimeout(estimate, 220);
    };
    form.append(
      label,
      output,
      text(
        "p",
        t(
          "按现有差值 SD " + grouped(stats.pairedSD) + " " + unit +
            "、双侧 α = 0.05 估算。请填写有实际意义的改善，不要直接填本次观测到的均值。",
          "Uses the current paired SD of " + grouped(stats.pairedSD) + " " + unit +
            " and a two-sided α of 0.05. Enter an improvement that matters in practice, not the mean observed here.",
        ),
        "hint",
      ),
    );
    if (effect) queueMicrotask(estimate);
    return form;
  }

  function render(result, selected, onSelect) {
    if (source !== result.summary) {
      source = result.summary;
      effect = "";
      version++;
    }
    const { summary, inference } = result;
    const test = inference.rounds[selected], stats = summary.rounds[selected];
    const root = text("section", "", "inference");
    root.setAttribute("aria-labelledby", "inference-title");
    const head = text("div", "", "line");
    const title = text("h3", t("差异是否可靠", "How reliable is the difference?"));
    title.id = "inference-title";
    head.append(title, verdictChip({ text, icon }, test.verdict));
    root.append(
      head,
      text("p", explain(test, { unit: summary.unit, comparisons: inference.comparisons }), "inference-lead"),
      forest(result, selected, (index) => {
        onSelect(index);
        document.querySelectorAll("button.forest-row")[index]?.focus();
      }),
    );
    if (test.p !== null) {
      const facts = [
        "t(" + test.df + ") = " + short(test.t),
        "p " + pText(test.p),
        inference.comparisons > 1 && t("Holm 校正 p ", "Holm p ") + pText(test.holmP),
        "dz = " + short(test.dz, 3),
      ].filter(Boolean);
      const line = text("div", "", "inference-facts");
      line.append(
        text("span", facts.join(" · ")),
        button(t("复制统计句", "Copy sentence"), async () => {
          const sentence = statLine(test, {
            improvement: stats.improvement,
            unit: summary.unit,
            en: locale() === "en",
            comparisons: inference.comparisons,
          }).replace(/^\[R\d\] /, "");
          try {
            await navigator.clipboard.writeText(sentence);
            toast(t("已复制：", "Copied: ") + sentence);
          } catch {
            toast(sentence);
          }
        }, "quiet"),
      );
      root.append(line);
    }
    if (test.influence) {
      const row = result.evidence.rounds[selected].observations
        .findIndex((o) => o.caseId === test.influence.caseId);
      const note = text("div", "", "influence" + (test.influence.flips ? " flips" : ""));
      note.append(
        text("p", influenceText(test, inference.comparisons > 1)),
        button(ui("定位原始行"), () => locate(row + 2), "quiet"),
      );
      root.append(note);
    }
    const more = document.createElement("details");
    more.open = open;
    more.ontoggle = () => open = more.open;
    more.append(
      text("summary", t("其他检验与样本量估算", "Other tests and sample size")),
      tests(test),
      text(
        "p",
        t(
          "主分析在计算前固定为配对 t 检验。另外两项只用来检查结论是否依赖分布假设，不能从中挑选 p 值。",
          "The paired t test is fixed as the primary analysis in advance. The other two only check whether the conclusion depends on its assumptions. Do not pick among them by p value.",
        ),
        "hint",
      ),
    );
    if (test.p !== null) more.append(planner(stats, summary.unit));
    root.append(more);
    return root;
  }
  return { render };
}

function percent(value) {
  if (value > 0.99) return "> 99%";
  return Math.round(value * 100) + "%";
}
