import assert from "node:assert/strict";

export async function exerciseGuidance(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const tab = (id) => page.locator('nav [data-tab="' + id + '"]').click();
  const language = () => page.locator(".side-bottom [data-language]").click();
  const save = async (kind, name) => {
    await click("save-" + kind);
    await $("draft-name").fill(name);
    await click("save-copy");
    await $("draft-save").waitFor({ state: "hidden" });
    await page.locator("#drafts-count").waitFor();
  };
  const reload = async () => {
    await page.reload();
    await $("resume-latest").waitFor();
  };

  await tab("design");
  await click("design-next");
  assert(await $("study-goal").evaluate((e) => document.activeElement === e));
  await tab("home");
  await click("walk-start");
  await page.locator('[data-sample="QC-01"]').click();
  assert.match(await $("walk-note").textContent(), /QC-01/);
  await checkLayout(page, "walkthrough");
  await page.locator('[data-sample="QC-05"]').press("Enter");
  assert.match(await $("walk-body").textContent(), /candidate=0.62/);
  await checkLayout(page, "walkthrough");
  await page.locator("#walk-actions .primary").click();
  await page.locator("#walk-step").filter({ hasText: "3 / 3" }).waitFor();
  await page.locator("#walk-actions .primary").click();
  await $("review-export").waitFor();
  const original = await $("paper-draft").inputValue();
  assert.match(
    original,
    /\[R2\] case="QC-05" baseline=0.58 candidate=0.62 mg\/L/,
  );
  const edited = original.replace("candidate=0.62", "candidate=0.26");
  await $("paper-draft").fill(edited);
  await click("save-paper");
  await checkLayout(page, "draft-save");
  await page.keyboard.press("Escape");
  assert(await $("drafts-count").isHidden());
  const name = "草稿 <img src=x> " + "论文".repeat(27);
  await save("paper", name);
  await language();
  await reload();
  assert.equal(await $("resume-title").textContent(), name);
  assert.equal(await page.locator("#resume-draft img").count(), 0);
  await checkLayout(page, "home");
  await click("resume-latest");
  await $("review-finding").waitFor();
  assert.equal(await $("paper-draft").inputValue(), edited);
  assert.match(await $("save-paper").textContent(), /Draft saved/);
  await $("paper-draft").fill("another edit");
  assert.match(await $("save-paper").textContent(), /Save draft/);
  await click("drafts-open");
  await checkLayout(page, "draft-library");
  await page.locator(".draft-open").click();
  await $("confirm").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await $("paper-draft").inputValue(), "another edit");
  await $("paper-draft").fill("");
  await save("paper", "Blank");
  await reload();
  await click("resume-latest");
  await $("paper-draft").waitFor();
  assert.equal(await $("paper-draft").inputValue(), "");
  assert(await $("paper-bundle").isDisabled());
  await language();

  await tab("compare");
  await page.locator("#to-paper:enabled").waitFor();
  await $("unit").fill("s");
  assert.match(await $("table-label").textContent(), /模拟数据/);
  const table = "caseId,baseline,A\nfirst,3,2\nsecond,4,1";
  await $("csv").fill(table);
  await $("metric").fill("error");
  await save("compare", "实验记录");
  await reload();
  await click("resume-latest");
  await page.locator("#to-paper:enabled").waitFor();
  assert.equal(await $("csv").inputValue(), table);
  await click("to-study");
  await page.locator("#prepare:enabled").waitFor();
  const question = await $("study-goal").inputValue();
  await $("budget").fill("30000");
  await save("design", "实验记录");
  await reload();
  await click("resume-latest");
  await page.locator("#prepare:enabled").waitFor();
  assert.equal(await $("budget").inputValue(), "30000");
  assert.equal(await $("study-goal").inputValue(), question);
  assert.match(await $("source-list").textContent(), /comparison.csv/);
  assert(await $("workspace").isHidden());

  await click("drafts-open");
  await page.locator(".draft-row").first().waitFor();
  await $("draft-query").fill("not found");
  assert.equal(await page.locator(".draft-row").count(), 0);
  await $("draft-query").fill("实验记录");
  assert.equal(await page.locator(".draft-row").count(), 2);
  await $("draft-query").fill("数据分析");
  await page.locator(".draft-row .danger").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".draft-row").count(), 1);
  await page.locator(".draft-row .danger").click();
  await click("confirm-yes");
  await page.locator(".draft-row").waitFor({ state: "hidden" });
  await $("draft-query").fill("");
  assert.equal(await page.locator(".draft-row").count(), 3);
  await page.keyboard.press("Escape");
  assert.equal(await $("study-goal").inputValue(), question);
}
