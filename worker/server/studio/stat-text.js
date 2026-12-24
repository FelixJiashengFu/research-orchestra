// One wording for reported statistics, shared by the server, the editor and
// the checker's test fixtures. No browser APIs and no translation state here.

/** Four significant digits, never in exponent form for ordinary magnitudes. */
export function short(value, digits = 4) {
  if (value === null || !Number.isFinite(value)) return "n/a";
  if (value === 0) return "0";
  const size = Math.abs(value);
  if (size >= 1e7 || size < 1e-4) return String(Number(value.toExponential(digits - 1)));
  const places = Math.max(0, digits - 1 - Math.floor(Math.log10(size)));
  return String(Number(value.toFixed(places)));
}

/** Journals ask for exact p values and an inequality below 0.001. */
export function pText(p) {
  if (p < 0.001) return "< 0.001";
  return "= " + (p < 0.1 ? Number(p.toPrecision(3)) : Number(p.toFixed(3)));
}

/**
 * A sentence that the manuscript check can recompute, or null when the data
 * do not support a t test.
 */
export function statLine(stats, { improvement, unit, en, comparisons }) {
  if (stats.p === null) return null;
  const range = short(stats.ciLow) + (en ? " to " : " 至 ") + short(stats.ciHigh) + " " + unit;
  const parts = [
    (en ? "Mean improvement " : "平均改善 ") + short(improvement) + " " + unit,
    "95% CI " + range,
    "t(" + stats.df + ") = " + short(stats.t),
    "p " + pText(stats.p),
  ];
  if (comparisons > 1) {
    parts.push((en ? "Holm-adjusted p " : "Holm 校正 p ") + pText(stats.holmP));
  }
  parts.push("dz = " + short(stats.dz, 3));
  return "[R" + stats.round + "] " + parts.join(en ? ", " : "，") + (en ? "." : "。");
}
