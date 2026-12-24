// The figure scene, its file formats and the sample-size estimate. No browser.
import assert from "node:assert/strict";
import { core } from "../worker/server/core.ts";
import { analyzeTable } from "../worker/server/measurements.ts";
import {
  markLimit,
  pairedFigure,
  sceneSvg,
  tickLabels,
  ticks,
  withDpi,
} from "../worker/server/studio/figure.js";

const assay = await Deno.readTextFile(new URL("../examples/assay.csv", import.meta.url));
const table = (csv: string, extra = {}) =>
  analyzeTable({ csv, metric: "Error", unit: "mg/L", direction: "minimize", language: "en", ...extra });
const texts = (scene: ReturnType<typeof pairedFigure>) =>
  scene.items.filter((i) => i.k === "text").map((i) => i.s);

Deno.test("axis ticks cover the data in round steps", () => {
  assert.deepEqual(ticks(0.38, 0.93), [0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(ticks(-2000, 7000), [-2000, 0, 2000, 4000, 6000, 8000]);
  for (const [low, high] of [[3, 3], [0, 0], [-1e-9, 2e-9], [-1.7e308, 1.7e308], [1e15, 1e15 + 8]]) {
    const marks = ticks(low, high);
    assert.ok(marks.length > 1 && marks.length < 15, String(marks));
    assert.ok(marks[0] <= low && marks.at(-1)! >= high, String([low, high, marks]));
    assert.ok(marks.every((v, i) => Number.isFinite(v) && (!i || v > marks[i - 1])), String(marks));
  }
  // One notation per axis.
  assert.deepEqual(tickLabels([-0.00005, 0, 0.0001]), ["\u22125e\u22125", "0", "1e\u22124"]);
  assert.deepEqual(tickLabels([5000, 25000]), ["5,000", "25,000"]);
});

Deno.test("the figure reports adjusted p values, all pairs and stays on the page", () => {
  const analysis = table(assay);
  for (const width of [85, 160, 178]) {
    const scene = pairedFigure(analysis, { width, en: true });
    assert.equal(scene.width, width);
    assert.equal(texts(scene).filter((s) => s === "p = 0.0598").length, 2);
    assert.match(scene.caption, /n = 6.*95% confidence interval.*Holm-adjusted for 2 methods/);
    // Six baselines, twelve observations, twelve differences and two means.
    assert.equal(scene.items.filter((i) => i.k === "dot").length, 32);
    for (const item of scene.items) {
      for (const [key, limit] of [["x", width], ["x1", width], ["x2", width], ["y", scene.height], ["y1", scene.height], ["y2", scene.height]] as const) {
        const at = item[key];
        if (at !== undefined) assert.ok(at >= 0 && at <= limit, JSON.stringify(item));
      }
    }
  }
  assert.equal(sceneSvg(pairedFigure(analysis)), sceneSvg(pairedFigure(table(assay))));
  const gray = sceneSvg(pairedFigure(analysis, { gray: true }));
  for (const hex of gray.match(/#[0-9a-f]{6}/g)!) {
    const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(Math.max(...channels) - Math.min(...channels) < 24, hex);
  }
});

Deno.test("many or untestable pairs are summarized honestly", () => {
  const rows = Array.from({ length: markLimit + 1 }, (_, i) => `c${i},${10 + i % 7},${9 + i % 5}`);
  const dense = pairedFigure(table("caseId,baseline,A\n" + rows.join("\n")), { en: true });
  assert.ok(dense.items.length < 60);
  assert.match(dense.caption, /5th to 95th percentile/);
  const single = pairedFigure(table("caseId,baseline,A\nonly,2,1"), { en: true });
  assert.ok(texts(single).includes("Not testable"));
  assert.ok(sceneSvg(single).indexOf("NaN") < 0);
});

Deno.test("SVG escapes labels and long names stay inside their column", () => {
  const name = '<img src=x onerror="a">&\u{1f9ea}方法' + "长".repeat(20);
  const scene = pairedFigure(table(`caseId,baseline,"${name.replaceAll('"', '""')}"\na,3,1\nb,4,1\nc,5,3`));
  const file = sceneSvg(scene);
  assert.ok(!file.includes("<img") && !/ on\w+="/.test(file));
  assert.match(file, /&#60;img/);
  assert.match(file, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="85mm"/);
  assert.ok(texts(scene).some((s) => s!.startsWith("<") && s!.endsWith("…")));
});

Deno.test("PNG files carry their print resolution", async () => {
  // A 1 × 1 image is enough: only the chunk layout matters here.
  const png = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
    (c) => c.charCodeAt(0),
  );
  const out = withDpi(png, 600);
  const view = new DataView(out.buffer);
  assert.equal(new TextDecoder().decode(out.subarray(37, 41)), "pHYs");
  assert.equal(view.getUint32(41), 23622);
  assert.equal(out[49], 1);
  const { crc32 } = await import("node:zlib");
  assert.equal(view.getUint32(50), crc32(out.subarray(37, 50)));
  assert.deepEqual(out.subarray(54), png.subarray(33));
});

Deno.test("sample size answers the registered question only", () => {
  // Reference values from the noncentral t distribution (dz 0.5).
  assert.deepEqual(core("design", { sd: 2, effect: 1, pairs: 34 }), {
    alpha: 0.05,
    dz: 0.5,
    pairs80: 34,
    pairs90: 44,
    power: core<{ power: number }>("design", { sd: 2, effect: 1, pairs: 34 }).power,
  });
  assert.throws(() => core("design", { sd: 1, effect: 0 }), /positive/);
  assert.throws(() => core("design", { sd: 1, effect: 1, alpha: 0.2 }), /Invalid design/);
});
