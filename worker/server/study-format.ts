import { statLine } from "./studio/stat-text.js";

export interface Summary {
  round: number;
  method: string;
  pairs: number;
  baselineMean: number;
  candidateMean: number;
  improvement: number;
  wins: number;
  ties: number;
  losses: number;
  pairedSD: number | null;
  minImprovement: number;
  maxImprovement: number;
}
export interface Assessment {
  metric: string;
  unit: string;
  direction: "minimize" | "maximize";
  rounds: Summary[];
  complete: boolean;
  manuscriptChecked: boolean;
}

/** Two-sided paired t analysis with rank and sign tests as sensitivity checks. */
export interface Inference {
  version: 1;
  test: "paired-t";
  adjust: "holm";
  alpha: number;
  level: number;
  comparisons: number;
  rounds: {
    round: number;
    method: string;
    pairs: number;
    df: number | null;
    t: number | null;
    p: number | null;
    holmP: number | null;
    ciLow: number | null;
    ciHigh: number | null;
    dz: number | null;
    wilcoxon: { pairs: number; statistic: number; p: number; exact: boolean } | null;
    sign: { pairs: number; p: number } | null;
    influence: {
      caseId: string;
      improvement: number;
      p: number;
      holmP: number;
      ciLow: number;
      ciHigh: number;
      flips: number;
    } | null;
    verdict: "better" | "worse" | "uncertain" | "unavailable";
    reason: "too-few-pairs" | "zero-variance" | null;
  }[];
}

/** Checkable sentences for a new draft. Undefined tests are left out. */
export function inferenceText(inference: Inference, summary: Assessment, en: boolean) {
  const lines = inference.rounds.map((stats, i) =>
    statLine(stats, {
      improvement: summary.rounds[i].improvement,
      unit: line(summary.unit),
      en,
      comparisons: inference.comparisons,
    })
  ).filter((text) => text !== null);
  if (!lines.length) return "";
  return [
    en ? "## Statistical inference" : "## 统计推断",
    ...lines,
    en
      ? "Two-sided paired t tests with 95% confidence intervals. Holm adjustment applies when several methods share the baseline."
      : "采用双侧配对 t 检验，置信水平 95%。多个方案共用基线时使用 Holm 校正。",
  ].join("\n\n");
}

// Keep user data in plain text. The browser renders these strings via
// textContent, never through an HTML interpreter.
export const line = (v: unknown) =>
  String(v).replace(/[\r\n|]/g, " ").replace(
    /[<>]/g,
    (c) => c === "<" ? "&lt;" : "&gt;",
  );
export function evidenceTable(summary: Assessment) {
  return [
    "## Paired measurements",
    "",
    line(summary.metric) + " (" + line(summary.unit) + ", " +
    summary.direction +
    "). Positive improvement favors the candidate. SD describes paired differences.",
    "",
    "| Round | Pairs | Baseline | Candidate | Improvement | Paired SD | Wins / ties / losses |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...summary.rounds.map((r) =>
      "| [R" + r.round + "] | " +
      [
        r.pairs,
        r.baselineMean,
        r.candidateMean,
        r.improvement,
        r.pairedSD ?? "n/a",
        r.wins + " / " + r.ties + " / " + r.losses,
      ].join(" | ") + " |"
    ),
  ].join("\n");
}
