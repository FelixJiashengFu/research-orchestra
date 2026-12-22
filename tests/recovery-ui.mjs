// Keep recovery interactions separate from the unchanged manual-draft scenarios.
import assert from "node:assert/strict";

export async function exerciseRecovery(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const tab = (kind) => page.locator('nav [data-tab="' + kind + '"]').click();
  const escape = () => page.keyboard.press("Escape");
  const saved = (kind) =>
    page.locator("#" + kind + " [data-recovery-state=saved]").waitFor();
  const open = async () => {
    await click("recovery-settings");
    await $("recovery-query").waitFor();
    await page.locator("#autosave-toggle:enabled").waitFor();
  };
  const restore = async (kind) => {
    await page.locator('[data-recover="' + kind + '"]').first().click();
    await $("recovery").waitFor({ state: "hidden" });
  };
  const original = "Is the response linear? <img src=x>";
  const draft = "A revised argument based on the raw data.";
  const changed = "These edits should survive cancellation.";
  const edited = "caseId,baseline,test\nQC,12,10\ntwo,5,6";
  let writes = 0;
  const ids = new Set();
  page.on("request", (request) => {
    if (request.url().endsWith("/recovery-save")) {
      ids.add(request.postDataJSON().id);
      writes++;
    }
  });
  await open();
  assert(await $("recovery-query").evaluate((el) => document.activeElement === el));
  await escape();
  await $("recovery").waitFor({ state: "hidden" });
  await $("quick-goal").fill(original);
  await saved("home");
  await tab("math");
  await page.locator("#math-check dd").first().waitFor();
  await $("math-question").fill("Prove the triangular number formula");
  await page.locator("[name=math-mode][value=v4]").check();
  await $("math-parallel").fill("2");
  await $("math-model").fill("local-example");
  await saved("math");

  await tab("compare");
  await page.locator("#to-paper:enabled").waitFor();
  await $("csv").fill(edited);
  await $("unit").fill("");
  await saved("compare");
  await tab("paper");
  await click("paper-demo");
  await $("review-export").waitFor();
  await $("paper-draft").fill(draft);
  await saved("paper");
  assert.equal(ids.size, 4, "Each editor should reuse the same recovery ID");
  const beforeRestore = writes;
  await page.reload();
  await $("recovery-open").waitFor();
  await click("recovery-open");
  await $("recovery-query").fill("linear?");
  const row = page.locator(".recovery-row");
  await row.locator(".recovery-preview").click();
  assert.equal(await row.locator("pre").textContent(), original);
  assert.equal(await row.locator("img").count(), 0);
  await checkLayout(page, "recovery");
  await restore("quick");
  assert.equal(await $("quick-goal").inputValue(), original);

  await open();
  await restore("math");
  assert.equal(
    await $("math-question").inputValue(),
    "Prove the triangular number formula",
  );
  assert.equal(await $("math-model").inputValue(), "local-example");
  assert.equal(await $("math-parallel").inputValue(), "2");
  assert(await page.locator("[name=math-mode][value=v4]").isChecked());
  await open();
  await restore("compare");
  assert.equal(await $("csv").inputValue(), edited);
  assert.equal(await $("unit").inputValue(), "");
  assert(await $("to-paper").isDisabled());
  await open();
  await restore("paper");
  await $("paper-draft").waitFor();
  assert.equal(await $("paper-draft").inputValue(), draft);
  assert(await $("paper-ready").isHidden());
  assert.equal(
    writes,
    beforeRestore,
    "Opening a recovery copy must not duplicate it",
  );

  await $("paper-draft").fill(changed);
  await open();
  await $("recovery-query").fill("paper");
  await page.locator("[data-recover=paper]").nth(1).click();
  await $("confirm").waitFor();
  await escape();
  assert.equal(await $("paper-draft").inputValue(), changed);
  await page.locator(".side-bottom [data-language]").click();
  await open();
  await $("recovery-query").fill("linear?");
  await row.locator(".danger").click();
  await escape();
  assert.equal(await row.count(), 1);
  await row.locator(".danger").click();
  await click("confirm-yes");
  await row.waitFor({ state: "hidden" });
  await checkLayout(page, "recovery");

  async function toggle() {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/recovery-settings")),
      click("autosave-toggle"),
    ]);
    assert(response.ok());
    await page.locator("#autosave-toggle:enabled").waitFor();
  }
  await toggle();
  await escape();
  await page.reload();
  await page.locator("#design [data-recovery-state=off]").waitFor({
    state: "attached",
  });
  await tab("design");
  const count = writes;
  await $("study-goal").fill("Never save this question");
  assert(await page.evaluate(() => globalThis.orchestraFlushRecovery()));
  await open();
  await $("recovery-query").fill("Never save");
  assert.equal(await row.count(), 0);
  assert.equal(writes, count);
  await toggle();
  await escape();
  await page.locator(".side-bottom [data-language]").click();

  // Keep the last good copy and surface the retry action on a failed write.
  const failed = "**/studio/api/recovery-save";
  await page.route(failed, (route) => route.abort("failed"));
  await $("study-goal").fill("Retry this edit");
  await page.locator("#design [data-recovery-state=error]").waitFor();
  assert.equal(await $("study-goal").inputValue(), "Retry this edit");
  await open();
  await $("recovery-retry").waitFor();
  await page.unroute(failed);
  await click("recovery-retry");
  await $("recovery-query").fill("Retry this edit");
  await row.waitFor();
  await escape();
  await saved("design");
}
