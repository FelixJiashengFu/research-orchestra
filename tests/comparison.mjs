// Exercise the cross-method view against the local analyzer and real downloads.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function exerciseComparison(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const language = () => page.locator(".side-bottom [data-language]").click();
  const trigger = () => page.locator("#comparison-open:visible").waitFor();
  const fields = page.locator("#comparison-grid tbody tr");
  const csv = async (which) => {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click("comparison-" + which),
    ]);
    const name = which === "all" ? "paired-details.csv" : "paired-filtered.csv";
    assert.equal(file.suggestedFilename(), name);
    const data = await readFile(await file.path(), "utf8");
    assert(data.startsWith("\uFEFFcaseId,sourceRow,round,method,"));
    assert(data.endsWith("\r\n"));
    return data.split("\r\n").slice(1, -1);
  };

  await click("recipe-assay");
  await trigger();
  const stats = await $("analysis-results").textContent();
  await click("comparison-open");
  await checkLayout(page, "comparison-dialog");
  assert.equal(await fields.count(), 6);
  assert.match(await fields.first().textContent(), /QC-03.*0\.56.*-0\.05.*0\.49.*\+0\.02/);
  assert.match(await $("comparison-highlight").textContent(), /QC-03.*线性拟合/);
  await $("comparison-filter").selectOption("mixed");
  assert.equal(await fields.count(), 2);
  await $("comparison-query").fill("qc-05");
  assert.match(await $("comparison-highlight").textContent(), /QC-05.*加权拟合.*-0\.04/);
  const one = await csv("filtered");
  assert.equal(one.length, 2);
  assert(one.every((line) => line.startsWith('"QC-05",6,') && line.endsWith(',"true"')));
  assert.equal((await csv("all")).length, 12);
  await fields.first().locator("button").press("Enter");
  assert.equal(
    await $("csv").evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    "QC-05,0.58,0.45,0.62",
  );
  assert.equal(await $("analysis-results").textContent(), stats);
  assert.equal(await $("which").inputValue(), "0");
  await language();
  await click("comparison-open");
  assert.equal(await $("comparison-title").textContent(), "Compare methods by sample");
  assert.equal(await $("comparison-query").inputValue(), "qc-05");
  await $("comparison-query").fill("unknown");
  assert.equal(await fields.count(), 0);
  assert(await $("comparison-filtered").isDisabled());
  await click("comparison-clear");
  assert.equal(await fields.count(), 6);
  await page.keyboard.press("Escape");
  assert(await $("comparison-open").evaluate((el) => document.activeElement === el));

  // Three methods, a larger-is-better metric, a tie, pagination, untrusted
  // formula prefixes, quotes, embedded commas and high-precision negatives.
  const measurements = [
    'caseId,baseline,"+Fit, ""A""",＝Test,@x',
    '"=QC, ""02""",-2.123456789123456,-2,-3,-2.123456789123456',
    "tie,1,1,1,1",
    ...Array.from({ length: 24 }, (_, i) => "s-" + i + ",10,11," + (9 - i) + ",10"),
  ].join("\n");
  await $("csv").fill(measurements);
  assert(await $("comparison-open").isHidden());
  await $("metric").fill("-score");
  await $("unit").fill("@unit");
  await $("direction").selectOption("maximize");
  await click("compute");
  await trigger();
  await click("comparison-open");
  assert.match(await $("comparison-metric").textContent(), /Higher is better/);
  assert.match(await $("comparison-highlight").textContent(), /s-23.*-24/);
  assert.equal(await $("comparison-filter").inputValue(), "all");
  assert.equal(await $("comparison-query").inputValue(), "");
  await checkLayout(page, "comparison-dialog");
  await $("comparison-filter").selectOption("worse");
  await click("comparison-next");
  assert.match(await $("comparison-count").textContent(), /11–20 of 25/);
  const filtered = await csv("filtered");
  assert.equal(filtered.length, 25 * 3);
  assert(filtered.every((line) => !line.startsWith('"tie"')));
  const all = await csv("all");
  assert.equal(all.length, 26 * 3);
  assert(
    all[0].startsWith(
      `"'=QC, ""02""",2,1,"'+Fit, ""A""","'-score","'@unit","maximize",-2.123456789123456,-2,`,
    ),
  );
  assert(all[0].endsWith(',"better","false"'));
  assert(all[1].includes(`,"'＝Test",`));
  assert(all[2].includes(`,"'@x",`));
  assert(all[2].endsWith(',-2.123456789123456,0,"same","false"'));
  await $("comparison-filter").selectOption("same");
  assert.equal(await fields.count(), 1);
  assert.match(await $("comparison-highlight").textContent(), /match the baseline/);
  await page.keyboard.press("Escape");
  const [download] = await Promise.all([page.waitForEvent("download"), click("export-json")]);
  const original = JSON.parse(await readFile(await download.path(), "utf8"));
  assert.equal(original.rounds[0].observations.length, 26);
  assert.equal(original.rounds[0].method, '+Fit, "A"');
  assert.equal(original.rounds[0].observations[0].caseId, '=QC, "02"');
  assert.equal(await $("csv").inputValue(), measurements);
}
