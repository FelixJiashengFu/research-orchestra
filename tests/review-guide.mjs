import assert from "node:assert/strict";

export async function exerciseReviewGuide(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const edit = $("paper-draft");
  const selected = () => edit.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd));
  const language = () => page.locator(".side-bottom [data-language]").click();
  const check = async (draft) => {
    await edit.fill(draft);
    assert(await $("review-finding").isHidden());
    assert(await $("review-export").isHidden());
    await edit.press("ControlOrMeta+Enter");
    await page.locator("#paper-bundle:enabled").waitFor();
  };

  await page.locator('nav button[data-tab="paper"]').click();
  await $("paper-demo").click();
  await $("review-export").waitFor();
  const original = await edit.inputValue();
  await $("review-export").click();
  await $("confirm").waitFor();
  await page.keyboard.press("Escape");
  await edit.fill("");
  assert(await $("paper-audit").isDisabled());
  assert.match(await $("paper-state").textContent(), /正文/);

  // The last line is far outside the initial viewport. Setting a textarea's
  // selection range alone does not guarantee the selected text is visible.
  const first = "[R1] improvement=12 ms";
  const last = "[S9876]";
  const long = [first, original, "一些很长的实验描述与样本记录。".repeat(750), last].join("\n");
  await check(long);
  await $("review-finding").waitFor();
  assert.match(await $("review-index").textContent(), /1 \/ 2/);
  assert(await $("review-export").isHidden());
  await $("review-fix").click();
  assert.match(await $("confirm-text").textContent(), /3000/);
  await page.keyboard.press("Escape");
  assert.equal(await edit.inputValue(), long);
  await $("paper-audit").click();
  await $("review-finding").waitFor();
  await page.keyboard.press("F8");
  assert.equal(await selected(), last);
  await $("review-previous").click();
  assert.equal(await selected(), first);
  await $("paper-read").click();
  await $("review-next").click();
  assert.equal(await selected(), last);
  assert(await edit.evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 5));
  assert.match(await page.locator('.paper-issue[aria-current="true"]').textContent(), /S9876/);
  assert(await $("review-fix").isHidden());

  await language();
  assert.match(await $("review-message").textContent(), /unknown ID/);
  await checkLayout(page, "review-finding");
  await edit.press("Shift+F8");
  assert.equal(await selected(), first);
  assert.equal(await edit.evaluate((e) => e.scrollTop), 0);
  await edit.press("F8");
  assert.equal(await selected(), last);
  await $("review-next").click();
  assert.equal(await selected(), first);
  await page.locator(".paper-issue button.quiet").last().click();
  assert.match(await $("review-index").textContent(), /2 \/ 2/);

  await $("review-previous").click();
  await $("review-fix").click();
  await $("confirm-yes").click();
  await page.locator("#paper-bundle:enabled").waitFor();
  assert.equal(await edit.inputValue(), long.replace("=12 ms", "=3000 ms"));
  assert.match(await $("review-message").textContent(), /S9876/);
  assert(await $("review-next").isHidden());
  await $("paper-undo").click();
  await $("review-next").waitFor();
  assert.equal(await edit.inputValue(), long);

  await check("[R1] improvement=3000 ms");
  assert(await $("review-next").isHidden());
  await $("review-locate").click();
  assert(await $("paper-source-heading").evaluate((e) => document.activeElement === e));
  await check("[S1]");
  await $("review-locate").click();
  await $("case-dialog").waitFor();
  await page.keyboard.press("Escape");
  await check(original + "\nTODO");
  assert(await $("review-export").isVisible());
  await $("review-export").click();
  assert.match(await $("confirm-text").textContent(), /outstanding/);
  await page.keyboard.press("Escape");
  await language();
  await check(original);
  assert(await $("review-finding").isHidden());
  assert(await $("review-export").isVisible());
}
