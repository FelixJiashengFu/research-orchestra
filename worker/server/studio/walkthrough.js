// An isolated exercise: only hand off to the real editor on explicit request.
// Use the shipped assay and the same analysis and audit as the full workbench.
import { locale, onLanguageChange, t, ui } from "./i18n.js";
import { caseLine } from "./cases.js";

export function bindWalkthrough(
  { $, api, button, text, icon, sample, previewPaper, loadTable },
) {
  const modal = $("walkthrough"),
    body = $("walk-body"),
    heading = $("walk-heading");
  const actions = $("walk-actions"), note = $("walk-note");
  let controller, table, round, rows, example;
  const decimals = (value) => Number(value.toFixed(3)).toString();
  function stage(number, title) {
    $("walk-step").textContent = t("模拟质控实验", "Sample QC study") +
      "   ·   " + number + " / 3";
    heading.textContent = title;
    body.replaceChildren();
    actions.replaceChildren();
    note.textContent = "";
    modal.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }
  function nav(title, action, primary = true) {
    const el = button(title, action, primary ? "primary" : "quiet");
    if (primary) el.append(icon("arrow"));
    actions.append(el);
    return el;
  }
  function identify() {
    stage(
      1,
      t(
        "平均误差降低了，哪一组却变差了？",
        "Average error fell. Which sample got worse?",
      ),
    );
    body.append(text(
      "p",
      t(
        "加权拟合让平均绝对误差降低了约 " + decimals(round.improvement) +
          " mg/L。误差越低越好，试着点出误差反而升高的样本。",
        "Weighted fitting reduced mean absolute error by about " +
          decimals(round.improvement) +
          " mg/L. Lower is better. Select the sample whose error increased.",
      ),
    ));
    const list = text("div", "", "walk-samples");
    for (const row of rows) {
      const pick = button("", () => {
        if (row === example) return inspect();
        note.textContent = row.caseId + t(
          " 的误差降低了 " + decimals(row.baseline - row.candidate) +
            " mg/L。再找找右边数字更大的一组。",
          " improved by " + decimals(row.baseline - row.candidate) +
            " mg/L. Look for a higher value on the right.",
        );
        for (const el of list.children) el.classList.remove("tried");
        pick.classList.add("tried");
      });
      pick.dataset.sample = row.caseId;
      pick.append(
        text("strong", row.caseId),
        text("span", row.baseline + " → " + row.candidate),
      );
      list.append(pick);
    }
    body.append(list);
    note.textContent = t(
      "左侧是基线，右侧是加权拟合。单位均为 mg/L。",
      "Baseline → weighted fit, in mg/L.",
    );
    nav(t("提示", "Hint"), () => {
      note.textContent = t("对照 ", "Compare the values for ") +
        example.caseId +
        t(" 的两个读数，右边更大。", ". The second is higher.");
      list.children[rows.indexOf(example)].focus();
    }, false);
  }
  function inspect() {
    stage(
      2,
      t(
        "找到了！把这组反例写进稿件",
        "Found it! Include this exception in the draft",
      ),
    );
    const { caseId, baseline, candidate } = example;
    const diff = decimals(candidate - baseline);
    body.append(
      text(
        "p",
        t(
          round.pairs + " 组中有 " + round.wins + " 组改善，但 " + caseId +
            " 的误差升高了 " + diff + " mg/L。仅报告平均值会漏掉这个细节。",
          round.wins + " of " + round.pairs +
            " pairs improved, but error rose by " + diff +
            " mg/L for " + caseId + ". The mean alone hides this exception.",
        ),
      ),
    );
    const facts = text("div", "", "walk-facts");
    for (
      const [label, value] of [
        [ui("基线"), baseline],
        [round.method, candidate],
        [t("改善值", "Gain"), "−" + diff],
      ]
    ) {
      const item = text("div");
      item.append(text("small", label), text("strong", value + " mg/L"));
      facts.append(item);
    }
    body.append(
      facts,
      text(
        "p",
        t(
          "[R2] 指向第二轮实验。下面这行保留样本编号、两次读数和单位，核稿时会逐项对照原表。",
          "[R2] points to the second round. The checker compares this ID, both values and the unit against the original table.",
        ),
      ),
      text("code", caseLine(2, example, table.unit)),
    );
    note.textContent = t(
      "只在本机核对模拟数据，不改动你手上的稿件。",
      "Checked locally with sample data. Your current draft stays intact.",
    );
    nav(t("返回样本", "Back to samples"), identify, false);
    nav(t("生成并核对示例稿", "Build and check sample"), () => check());
  }
  async function check() {
    const { signal } = controller;
    actions.querySelectorAll("button").forEach((el) => el.disabled = true);
    note.textContent = t(
      "正在复算样本并核对稿件…",
      "Recomputing the sample and checking the draft…",
    );
    try {
      const request = {
        source: "table",
        table,
        language: locale(),
        goal: t(
          "模拟质控实验中的配对误差",
          "Paired errors in a simulated QC study",
        ),
      };
      const draft = [
        "# " + request.goal,
        t(
          "使用同一批模拟样本 [S1]，分别把线性拟合 [R1] 和加权拟合 [R2] 的绝对误差与基线比较。误差越低越好。",
          "For the same simulated samples [S1], we compared absolute error under the linear [R1] and weighted [R2] fits with the baseline. Lower values are better.",
        ),
        t(
          "加权拟合下，" + round.pairs + " 组样本中有 " + round.wins +
            " 组误差减小，但 " + example.caseId +
            " 的误差增大。以下是这组样本的原始读数。",
          "With the weighted fit, error fell in " + round.wins + " of " +
            round.pairs +
            " pairs but rose for " + example.caseId +
            ". Its original readings are shown below.",
        ),
        caseLine(2, example, table.unit),
      ].join("\n\n") + "\n";
      const checked = { ...request, draft };
      const result = await api("paper", checked, signal);
      if (signal.aborted) return;
      if (result.issues.some((issue) => issue.severity === "error")) {
        throw new Error(
          t(
            "示例稿未通过核对，请查看原始数据。",
            "Sample check failed. Inspect the original data.",
          ),
        );
      }
      stage(
        3,
        t("这条记录与原表一致", "The record matches the original table"),
      );
      body.append(
        text(
          "p",
          t(
            "工作台已复算两轮实验，并核对了稿件末尾的样本记录。到论文工作室后，选择「阅读预览」，点 [R2] 就能回查原始读数。",
            "Both rounds were recomputed. Open the sample in Paper studio, choose Preview and select [R2] to inspect the original observations.",
          ),
        ),
        text("code", caseLine(2, example, table.unit)),
        text(
          "p",
          t(
            "想试试纠错？把末尾的候选值改成 0.26，按 ⌘ Enter 或 Ctrl Enter，再点「对照并修正」。",
            "Try changing the last candidate value to 0.26. Press ⌘ Enter or Ctrl Enter, then choose Compare & fix.",
          ),
        ),
      );
      note.textContent = t(
        "模拟数据仅用于练习。核稿不能替代独立复核。",
        "These data are simulated. A draft check does not replace independent review.",
      );
      nav(t("查看原表", "View table"), () => {
        modal.close();
        loadTable(table, 1);
      }, false);
      nav(t("打开示例稿", "Open sample draft"), () => {
        modal.close();
        previewPaper(checked);
      });
    } catch (e) {
      if (signal.aborted) return;
      note.textContent = e.message;
      actions.querySelectorAll("button").forEach((el) => el.disabled = false);
    }
  }
  async function start() {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    if (!modal.open) modal.showModal();
    stage(1, t("正在加载模拟数据…", "Loading the sample…"));
    try {
      const data = await sample("assay");
      if (signal.aborted) return;
      const result = await api(
        "analyze",
        { ...data, language: locale() },
        signal,
      );
      if (signal.aborted) return;
      table = data;
      round = result.summary.rounds[1];
      rows = result.evidence.rounds[1].observations;
      example = rows.find((row) => row.candidate > row.baseline);
      identify();
    } catch (e) {
      if (signal.aborted) return;
      heading.textContent = t("暂时无法加载示例", "Could not load the sample");
      note.textContent = e.message;
      nav(t("重试", "Retry"), start);
    }
  }
  $("walk-start").onclick = start;
  modal.onclose = () => controller?.abort();
  onLanguageChange(() => {
    if (modal.open) start();
  });
}
