import assert from "node:assert/strict";

export async function exerciseWritingTools(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const editor = $("paper-draft"), find = $("writing-query"), sub = $("writing-replacement");
  const selection = () => editor.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd));
  const language = () => page.locator(".side-bottom [data-language]").click();
  const checked = () => page.locator("#paper-bundle:enabled").waitFor();
  await click("recipe-paper");
  await checked();
  const original = await editor.inputValue();
  const pin = await $("paper-sha").textContent();
  await click("paper-read");
  await page.keyboard.press("ControlOrMeta+f");
  await find.fill("[R1]");
  assert.equal(await selection(), "[R1]");
  assert(await $("paper-bundle").isEnabled());
  await sub.fill("[R2]");
  await click("writing-one");
  assert.match(await $("confirm-text").textContent(), /\[R2\]/);
  await page.keyboard.press("Escape");
  assert.equal(await editor.inputValue(), original);
  assert.equal(await $("paper-sha").textContent(), pin);
  await click("writing-one");
  await click("confirm-yes");
  assert.equal(await editor.inputValue(), original.replace("[R1]", "[R2]"));
  assert(await $("paper-bundle").isDisabled());
  await page.locator("#paper [data-recovery-state=saved]").waitFor();
  await click("writing-undo");
  await checked();
  assert.equal(await editor.inputValue(), original);
  assert.equal(await $("paper-sha").textContent(), pin);

  // Match in UTF-16 coordinates, even after characters with expanding case folds.
  const content = [
    "# 研究记录",
    "İ 🔎 Mg/L (a+b)*",
    "```md",
    "# Ignore this fenced heading",
    "```",
    "## 范围",
    "mg/L (a+b)* <img src=x>",
    "~~~",
    "# Example",
    "~~~",
    "一组记录\n".repeat(120),
    "### 后续实验",
    "mg/L (a+b)*",
  ].join("\n");
  await editor.fill(content);
  await find.fill("mg/L");
  assert.equal(await selection(), "Mg/L");
  await find.press("Enter");
  assert.match(await $("writing-results").textContent(), /2 \/ 3/);
  await find.press("Shift+Enter");
  assert.match(await $("writing-results").textContent(), /1 \/ 3/);
  await click("writing-case");
  assert.match(await $("writing-results").textContent(), /1 \/ 2/);
  await page.keyboard.press("ControlOrMeta+g");
  assert.match(await $("writing-results").textContent(), /2 \/ 2/);
  assert(await editor.evaluate((e) => e.scrollTop > 0));
  await language();
  assert.equal(await find.inputValue(), "mg/L");
  assert.match(await $("writing-results").textContent(), /2 \/ 2 · Line/);
  await checkLayout(page, "writing-search");
  await find.fill("(a+b)*");
  await sub.fill("$& <img src=x>");
  await click("writing-all");
  assert.match(await $("confirm-heading").textContent(), /3/);
  assert.equal(await page.locator("#confirm-text img").count(), 0);
  await checkLayout(page, "confirm");
  await click("confirm-yes");
  assert.equal(await editor.inputValue(), content.replaceAll("(a+b)*", () => "$& <img src=x>"));
  await click("writing-undo");
  await checked();
  assert.equal(await editor.inputValue(), content);

  await find.fill("nothing here");
  assert(await $("writing-all").isDisabled());
  await find.fill("mg/L");
  await sub.fill("");
  await click("writing-all");
  assert.match(await $("confirm-text").textContent(), /deleted/);
  await click("confirm-yes");
  assert.equal(await editor.inputValue(), content.replaceAll("mg/L", ""));
  await page.keyboard.press("Escape");
  assert(await $("writing-tools").isHidden());
  await click("theme-toggle");
  await click("writing-outline");
  assert.equal(await page.locator("#writing-headings button").count(), 3);
  await checkLayout(page, "writing-sections");
  await $("writing-filter").fill("后续");
  await $("writing-filter").press("Enter");
  assert.equal(await selection(), "### 后续实验");
  assert(await $("writing-tools").isHidden());
  await editor.press("ControlOrMeta+f");
  assert.equal(await find.inputValue(), "### 后续实验");
  await checkLayout(page, "writing-search");

  // A permitted replacement must refer to the same draft the author previewed.
  await sub.fill("### Follow-up");
  await click("writing-one");
  await $("confirm").waitFor();
  await editor.evaluate((el) => {
    el.value = "Changed while the comparison was open";
    el.dispatchEvent(new Event("input"));
  });
  await click("confirm-yes");
  assert.equal(await editor.inputValue(), "Changed while the comparison was open");

  // Reject unbounded expansion before constructing its output.
  const repeated = "sample ".repeat(200);
  await editor.fill(repeated);
  await find.fill("sample");
  await sub.fill("x".repeat(2000));
  await click("writing-all");
  assert(await $("confirm").isHidden());
  assert.equal(await editor.inputValue(), repeated);
  assert.match(await $("toast").textContent(), /300,000/);
  await language();
  await click("paper-reset");
  await click("confirm-yes");
  await click("paper-demo");
  await checked();
  assert(await $("writing-tools").isHidden());
  assert.equal(await find.inputValue(), "");
  assert.equal(await sub.inputValue(), "");
}
