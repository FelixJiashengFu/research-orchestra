// One scene for every output: the preview, SVG, PNG and the LaTeX manuscript
// draw the same primitives. Positions are millimetres, text sizes are points.
// Pure module, shared with the server. No browser APIs outside drawScene.
import { pText } from "./stat-text.js";

const pointsToMm = 25.4 / 72;
const palette = {
  color: {
    ink: "#1c2733",
    rule: "#5d6875",
    baseline: "#6b7685",
    methods: ["#257de0", "#f47230", "#00b894"],
    link: "#a9b4c2",
  },
  gray: {
    ink: "#1f1f1f",
    rule: "#616161",
    baseline: "#8c8c8c",
    methods: ["#262626", "#262626", "#262626"],
    link: "#bdbdbd",
  },
};
const fonts = "Arial, Helvetica, 'Noto Sans SC', 'Microsoft YaHei', 'PingFang SC', sans-serif";
// Individual marks stop being readable, and printable, beyond this many pairs.
export const markLimit = 200;

/** Round axis positions covering [low, high]. The step is 1, 2 or 5 × 10^k. */
export function ticks(low, high, count = 5) {
  // Halve before subtracting: two finite bounds can still overflow.
  let half = high / 2 - low / 2;
  if (!(half > 0)) {
    half = Math.abs(low) / 2 || 0.5;
    low -= half;
    high += half;
  }
  const raw = half / count * 2;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].find((m) => m * power >= raw * 0.999) * power;
  const first = Math.floor(low / step + 1e-9), last = Math.ceil(high / step - 1e-9);
  const values = [];
  // Multiply rather than accumulate, then drop the binary rounding noise.
  const limit = Number.MAX_VALUE;
  for (let i = first; i <= last; i++) {
    // Multiples of a step below 1 pick up binary noise such as 0.30000000000000004.
    const value = step < 1 ? Number((i * step).toPrecision(12)) : i * step;
    values.push(Math.max(-limit, Math.min(limit, value)));
  }
  return values;
}

/** Labels for one axis, so neighbouring ticks never mix two notations. */
export function tickLabels(marks) {
  const sizes = marks.map(Math.abs).filter(Boolean);
  const power = Math.max(...sizes) >= 1e7 || Math.min(...sizes) < 1e-3;
  return marks.map((value) =>
    (power && value
      ? value.toExponential().replace("e+", "e")
      : value.toLocaleString("en-US", { maximumFractionDigits: 10 })).replaceAll("-", "\u2212")
  );
}

const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/u;
const widthOf = (value, size) =>
  [...value].reduce((sum, c) => sum + (wide.test(c) ? 1 : c === c.toUpperCase() && c !== c.toLowerCase() ? 0.7 : 0.54), 0) *
  size * pointsToMm;

function clip(value, size, room) {
  if (widthOf(value, size) <= room) return value;
  let kept = [...value];
  while (kept.length > 1 && widthOf(kept.join("") + "…", size) > room) kept = kept.slice(0, -1);
  return kept.join("").trimEnd() + "…";
}

function quantile(sorted, q) {
  const at = (sorted.length - 1) * q, low = Math.floor(at);
  const next = sorted[Math.min(low + 1, sorted.length - 1)];
  return sorted[low] + (next - sorted[low]) * (at - low);
}

// Deterministic packing: the same data always gives the same figure.
function swarm(values, y, radius, room) {
  const placed = [];
  return values.map((v, index) => ({ y: y(v), index })).sort((a, b) => a.y - b.y || a.index - b.index)
    .map((dot) => {
      const near = placed.filter((p) => Math.abs(p.y - dot.y) < 2 * radius);
      let dx = 0;
      for (let step = 1; step < 400; step++) {
        if (near.every((p) => (p.dx - dx) ** 2 + (p.y - dot.y) ** 2 >= (2 * radius) ** 2 * 0.98)) break;
        dx = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * radius * 0.5;
      }
      // A full row spreads evenly instead of piling up at its two edges.
      if (Math.abs(dx) > room) dx = ((dot.index * 0.618034) % 1 * 2 - 1) * room;
      const item = { ...dot, dx };
      placed.push(item);
      return item;
    });
}

/**
 * The paired figure for one analysis.
 * @returns {{width:number,height:number,items:Mark[],caption:string}}
 * @typedef {{k:string,s?:string,x?:number,y?:number,x1?:number,y1?:number,x2?:number,y2?:number,[key:string]:unknown}} Mark
 */
export function pairedFigure({ summary, evidence, inference }, options = {}) {
  const { width = 85, gray = false, en = false, simulated = false } = options;
  const t = (zh, english) => en ? english : zh;
  const colors = gray ? palette.gray : palette.color;
  const { ink, rule } = colors;
  const minimize = summary.direction === "minimize";
  const rounds = evidence.rounds.map((round, i) => ({
    method: round.method,
    color: colors.methods[i],
    stats: summary.rounds[i],
    test: inference.rounds[i],
    observations: round.observations,
    gains: round.observations.map((o) =>
      minimize ? o.baseline - o.candidate : o.candidate - o.baseline
    ),
  }));
  const pairs = rounds[0].observations.length;
  const dense = pairs > markLimit;
  // Each round lists its own order; the baseline column joins them by ID.
  const lookup = rounds.map((r) => new Map(r.observations.map((o) => [o.caseId, o.candidate])));
  const series = rounds[0].observations.map((o) => [
    o.baseline,
    ...lookup.map((values) => values.get(o.caseId)),
  ]);
  const items = [];
  const line = (x1, y1, x2, y2, w, c, extra) =>
    items.push({ k: "line", x1, y1, x2, y2, w, c, ...extra });
  const dot = (x, y, r, fill, extra) => items.push({ k: "dot", x, y, r, fill, ...extra });
  const label = (x, y, s, size, anchor = "middle", extra) =>
    items.push({ k: "text", x, y, s, size, anchor, c: ink, ...extra });

  const stacked = width < 120 && rounds.length > 1;
  const plotHeight = 46, footer = 13, header = 7;
  const rowHeight = header + plotHeight + footer;
  const gap = 4;
  const panelWidth = stacked ? width : (width - gap) / 2;
  const height = stacked ? 2 * rowHeight : rowHeight;

  function panel(letter, left, top, values, title, columns, extra) {
    const marks = ticks(Math.min(...values), Math.max(...values));
    const low = marks[0], high = marks.at(-1);
    const names = tickLabels(marks);
    const inset = 5.5 + Math.max(...names.map((n) => widthOf(n, 7))) + 1.8;
    const x0 = left + inset, x1 = left + panelWidth - 1;
    const y0 = top + header, y1 = y0 + plotHeight;
    // Keep marks on the outermost ticks clear of the axis and the labels.
    const pad = 1.6;
    const y = (v) =>
      y1 - pad - (v / 2 - low / 2) / (high / 2 - low / 2) * (plotHeight - 2 * pad);
    label(left + 0.5, top + 4, letter, 9, "start", { bold: true });
    label(left + 3.2, (y0 + y1) / 2, clip(title, 8, plotHeight + 6), 8, "middle", { rotate: -90 });
    line(x0, y0, x0, y1, 0.2, rule);
    marks.forEach((v, i) => {
      line(x0 - 1, y(v), x0, y(v), 0.2, rule);
      label(x0 - 1.6, y(v) + 0.9, names[i], 7, "end");
    });
    const step = (x1 - x0) / columns.length;
    columns.forEach((name, i) => {
      const x = x0 + step * (i + 0.5);
      label(x, y1 + 4.4, clip(name, 8, step - 1), 8);
      if (extra?.[i]) label(x, y1 + 8.4, extra[i], 7, "middle", { c: rule });
    });
    return { x0, x1, y, step, at: (i) => x0 + step * (i + 0.5), low, high, y1 };
  }

  function spread(x, y, values, color) {
    const sorted = [...values].sort((a, b) => a - b);
    line(x, y(quantile(sorted, 0.05)), x, y(quantile(sorted, 0.95)), 0.25, color);
    line(x, y(quantile(sorted, 0.25)), x, y(quantile(sorted, 0.75)), 1.5, color, { o: 0.45 });
  }

  const unit = " (" + summary.unit + ")";
  const first = panel(
    "a", 0, 0, series.flat(), summary.metric + unit,
    [t("基线", "Baseline"), ...rounds.map((r) => r.method)],
  );
  line(first.x0, first.y1, first.x1, first.y1, 0.2, rule);
  const columnColor = (i) => i ? colors.methods[i - 1] : colors.baseline;
  if (dense) {
    for (let i = 0; i <= rounds.length; i++) {
      spread(first.at(i), first.y, series.map((row) => row[i]), columnColor(i));
    }
  } else {
    for (const row of series) {
      for (let i = 1; i < row.length; i++) {
        line(first.at(i - 1), first.y(row[i - 1]), first.at(i), first.y(row[i]), 0.2, colors.link);
      }
    }
    for (const row of series) {
      row.forEach((v, i) => {
        if (i) dot(first.at(i), first.y(v), 0.75, columnColor(i), { stroke: "#ffffff", w: 0.15 });
        else dot(first.at(i), first.y(v), 0.7, "#ffffff", { stroke: columnColor(i), w: 0.3 });
      });
    }
  }
  const means = [summary.rounds[0].baselineMean, ...summary.rounds.map((r) => r.candidateMean)];
  means.forEach((mean, i) => {
    const half = Math.min(4, first.step * 0.3);
    line(first.at(i) - half, first.y(mean), first.at(i) + half, first.y(mean), 0.5, ink);
  });

  const several = inference.comparisons > 1;
  const second = panel(
    "b",
    stacked ? 0 : panelWidth + gap,
    stacked ? rowHeight : 0,
    [0, ...rounds.flatMap((r) => [...r.gains, r.test.ciLow ?? 0, r.test.ciHigh ?? 0])],
    t("改善值", "Improvement") + unit,
    rounds.map((r) => r.method),
    rounds.map(({ test }) =>
      test.p === null ? t("无法检验", "Not testable") : "p " + pText(several ? test.holmP : test.p)
    ),
  );
  line(second.x0, second.y(0), second.x1, second.y(0), 0.25, rule, { dash: [1, 0.8] });
  rounds.forEach((round, i) => {
    const center = second.at(i), shift = Math.min(7, second.step * 0.2);
    if (dense) spread(center - shift, second.y, round.gains, round.color);
    else {
      const radius = pairs > 60 ? 0.5 : 0.75;
      for (const p of swarm(round.gains, second.y, radius, Math.max(1, second.step * 0.24))) {
        dot(center - shift + p.dx, p.y, radius, round.color, { o: 0.55 });
      }
    }
    const x = center + shift + 1;
    if (round.test.p !== null) {
      // Caps keep an interval narrower than the dot visible.
      const ends = [round.test.ciLow, round.test.ciHigh].map(second.y);
      line(x, ends[0], x, ends[1], 0.4, ink);
      for (const end of ends) line(x - 1.5, end, x + 1.5, end, 0.3, ink);
    }
    dot(x, second.y(round.stats.improvement), 0.95, ink);
  });

  return { width, height, items, caption: describe(summary, { pairs, dense, several, simulated, en }) };
}

function describe(summary, { pairs, dense, several, simulated, en }) {
  if (en) {
    return [
      `Paired comparison of ${summary.metric} (n = ${pairs}).`,
      dense
        ? "(a) Observed values: thin bars span the 5th to 95th percentile, thick bars the interquartile range, and short lines mark the means."
        : "(a) Gray lines join the observations of one sample. Short lines mark the means.",
      `(b) Improvement over the baseline${dense ? "" : " for each sample"}; positive values favor the method. Black dots show the mean improvement with its 95% confidence interval.`,
      `p values are from two-sided paired t tests${several ? ", Holm-adjusted for " + summary.rounds.length + " methods" : ""}.`,
      simulated && "Simulated data for demonstration only.",
    ].filter(Boolean).join(" ");
  }
  return [
    `${summary.metric}的配对比较（n = ${pairs}）。`,
    dense
      ? "(a) 观测值分布：细线为 5% 至 95% 分位，粗线为四分位距，短横线为均值。"
      : "(a) 灰线连接同一样本的观测值，短横线为均值。",
    `(b) ${dense ? "" : "逐例"}改善值，正值表示优于基线。黑点为平均改善，误差线为 95% 置信区间。`,
    `p 值来自双侧配对 t 检验${several ? `，已按 ${summary.rounds.length} 个方案作 Holm 校正` : ""}。`,
    simulated && "模拟数据，仅作演示。",
  ].filter(Boolean).join("");
}

const number = (v) => String(Number(v.toFixed(3)));
const xml = (value) =>
  // deno-lint-ignore no-control-regex
  value.toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "\ufffd")
    .replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

/** A standalone SVG file with physical dimensions and an accessible name. */
export function sceneSvg(scene) {
  const { width, height, items } = scene;
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${number(width)}mm" height="${number(height)}mm" ` +
    `viewBox="0 0 ${number(width)} ${number(height)}" role="img" font-family="${xml(fonts)}">`,
    `<title>${xml(scene.caption)}</title>`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
  ];
  for (const it of items) {
    const opacity = it.o === undefined ? "" : ` opacity="${it.o}"`;
    if (it.k === "line") {
      out.push(
        `<line x1="${number(it.x1)}" y1="${number(it.y1)}" x2="${number(it.x2)}" y2="${number(it.y2)}" ` +
          `stroke="${it.c}" stroke-width="${it.w}"` +
          (it.dash ? ` stroke-dasharray="${it.dash.join(" ")}"` : "") + opacity + "/>",
      );
    } else if (it.k === "dot") {
      out.push(
        `<circle cx="${number(it.x)}" cy="${number(it.y)}" r="${it.r}" fill="${it.fill}"` +
          (it.stroke ? ` stroke="${it.stroke}" stroke-width="${it.w}"` : "") + opacity + "/>",
      );
    } else {
      out.push(
        `<text x="${number(it.x)}" y="${number(it.y)}" font-size="${number(it.size * pointsToMm)}" ` +
          `text-anchor="${it.anchor}" fill="${it.c}"` + (it.bold ? ' font-weight="700"' : "") +
          (it.rotate ? ` transform="rotate(${it.rotate} ${number(it.x)} ${number(it.y)})"` : "") +
          `>${xml(it.s)}</text>`,
      );
    }
  }
  return out.join("\n") + "\n</svg>\n";
}

/** Draw the scene on a 2D canvas context already sized for `scale` px/mm. */
export function drawScene(context, scene, scale) {
  context.save();
  context.scale(scale, scale);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, scene.width, scene.height);
  for (const it of scene.items) {
    context.globalAlpha = it.o ?? 1;
    if (it.k === "line") {
      context.beginPath();
      context.setLineDash(it.dash ?? []);
      context.lineWidth = it.w;
      context.strokeStyle = it.c;
      context.moveTo(it.x1, it.y1);
      context.lineTo(it.x2, it.y2);
      context.stroke();
    } else if (it.k === "dot") {
      context.beginPath();
      context.arc(it.x, it.y, it.r, 0, 2 * Math.PI);
      context.fillStyle = it.fill;
      context.fill();
      if (it.stroke) {
        context.setLineDash([]);
        context.lineWidth = it.w;
        context.strokeStyle = it.stroke;
        context.stroke();
      }
    } else {
      context.save();
      context.translate(it.x, it.y);
      context.rotate((it.rotate ?? 0) * Math.PI / 180);
      // Browsers clamp very small font sizes, so scale the text instead.
      const unit = it.size * pointsToMm / 100;
      context.scale(unit, unit);
      context.font = (it.bold ? "700 " : "") + "100px " + fonts;
      context.textAlign = { start: "left", middle: "center", end: "right" }[it.anchor];
      context.fillStyle = it.c;
      context.fillText(it.s, 0, 0);
      context.restore();
    }
  }
  context.restore();
}

let table;
function crc(bytes) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  let c = 0xffffffff;
  for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Record the physical resolution, which canvas encoders leave out. */
export function withDpi(png, dpi) {
  const chunk = new Uint8Array(21), view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  const density = Math.round(dpi / 0.0254);
  view.setUint32(8, density);
  view.setUint32(12, density);
  chunk[16] = 1;
  view.setUint32(17, crc(chunk.subarray(4, 17)));
  // The signature and the fixed-size IHDR chunk take the first 33 bytes.
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, 33));
  out.set(chunk, 33);
  out.set(png.subarray(33), 54);
  return out;
}
