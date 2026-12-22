import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function exerciseDesignTools(
  page,
  { checkLayout, expectRejection },
) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const language = () => page.locator(".side-bottom [data-language]").click();
  const close = () => page.keyboard.press("Escape");

  await page.keyboard.press("?");
  await $("about").waitFor();
  assert(await $("shortcut-help").evaluate((el) => el.open));
  await checkLayout(page, "about");
  await close();
  await page.keyboard.press("ControlOrMeta+k");
  await $("command-input").fill("paste DOI");
  await page.keyboard.press("Enter");
  await $("reference-batch").waitFor();
  await $("batch-input").fill([
    "10.1234/R1\tExample title",
    "https://doi.org/10.1234/r1",
    "http://example.org",
    "repo:my-file.dat",
    "https://example.org/datasets/file\t<img src=x>",
  ].join("\n"));
  await click("batch-check");
  await page.locator("#batch-commit:enabled").waitFor();
  assert.match(
    await $("batch-state").textContent(),
    /新增 2 条，重复 1 条，格式问题 2 条/,
  );
  await page.locator(".batch-row").nth(2).click();
  assert.equal(
    await $("batch-input").evaluate((e) =>
      e.value.slice(e.selectionStart, e.selectionEnd)
    ),
    "http://example.org",
  );
  await checkLayout(page, "reference-batch");
  await click("batch-commit");
  await click("reference-paste");
  assert.equal(
    await $("batch-input").inputValue(),
    "http://example.org\nrepo:my-file.dat",
  );
  await close();
  assert.equal(await $("source-count").textContent(), "2");
  assert.equal(await page.locator("#source-list img").count(), 0);
  await click("design-review");
  assert(await $("download-brief").isDisabled());
  await page.locator(".design-check").first().click();
  assert(await $("study-goal").evaluate((el) => el === document.activeElement));
  expectRejection("preview");
  await $("study-goal").fill("题".repeat(2731));
  await page.locator("#preview-error:not(:empty)").waitFor();
  assert.equal(await $("study-goal").getAttribute("aria-invalid"), "true");
  await $("study-goal").fill("Compare two calibrations");
  await $("rounds").selectOption("2");
  await page.locator("#prepare:enabled").waitFor();
  await $("files").setInputFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("private attachment body"),
  });
  await page.locator("#source-list .source-view").nth(2).click();
  assert.equal(
    await $("source-detail-text").textContent(),
    "private attachment body",
  );
  await close();
  await page.locator("#source-list .icon").first().click();
  assert.equal(await $("source-count").textContent(), "2");
  await click("undo-source");
  assert.equal(await $("source-count").textContent(), "3");
  await page.locator("#prepare:enabled").waitFor();
  await language();
  await click("design-review");
  await page.locator("#brief-details summary").click();
  await checkLayout(page, "design-inspector");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click("download-brief"),
  ]);
  const body = await readFile(await download.path(), "utf8");
  assert.equal(download.suggestedFilename(), "study-plan.md");
  assert.match(body, /\[S1\] Example title · https:\/\/doi.org\/10.1234\/r1/);
  assert.match(body, /\[S3\] sample.txt/);
  assert.match(body, /Experiment 2/);
  assert(!body.includes("private attachment body"));
  assert(!body.includes("#session="));
  await close();
  await language();
}
