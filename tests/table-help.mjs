// Exercises only the local parser and editor. Start from a fresh Chinese page.
import assert from "node:assert/strict";

export async function exerciseTableHelp(
  page,
  { checkLayout, expectRejection },
) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const language = () => page.locator(".side-bottom [data-language]").click();
  const selected = () =>
    $("csv").evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd));
  const fail = async () => {
    expectRejection("analyze");
    await click("compute");
    await $("table-locate").waitFor();
    assert(await $("to-paper").isDisabled());
  };

  await page.locator("nav [data-tab=compare]").click();
  await page.locator("#to-paper:enabled").waitFor();
  await page.locator("#table-guide summary").click();

  // Import a UTF-8 file with nonstandard labels, commas inside quoted fields
  // and a missing value. A preview or language change must never edit it.
  const csv = '"编号,ID",对照,"拟合,A"\n"QC,01",0.52,0.41\n"QC,""02""",0.38,"?"';
  await $("table-file").setInputFiles({
    name: "obs.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  const fix = page.locator("#table-fix button");
  await fix.waitFor();
  assert.equal(await $("csv").inputValue(), csv);
  await language();
  assert.match(await fix.textContent(), /Rename/);
  assert.match(await $("table-guide").textContent(), /unique ID/);
  await checkLayout(page, "table-preview");
  await fix.click();
  const renamed = csv.replace('"编号,ID",对照,', "caseId,baseline,");
  assert.equal(await $("csv").inputValue(), renamed);
  await click("table-undo");
  assert.equal(await $("csv").inputValue(), csv);
  await fix.click();
  await fail();
  await click("table-locate");
  assert(await $("metric").evaluate((el) => el === document.activeElement));
  await $("metric").fill("QC error");
  await $("unit").fill("mg/L");
  await fail();
  assert.match(await $("table-error").textContent(), /Row 3, column 3/);
  assert.equal(
    await page.locator("#table-preview .problem-cell").textContent(),
    "?",
  );
  await language();
  await click("table-locate");
  assert.equal(await selected(), '"?"');
  await page.keyboard.insertText("0.42");
  assert(await $("table-undo").isHidden());
  await $("csv").press("ControlOrMeta+Enter");
  await page.locator("#to-paper:enabled").waitFor();
  assert.equal(await $("csv").inputValue(), renamed.replace('"?"', "0.42"));
  assert(await $("table-preview").isHidden());

  // Some parser errors do not specify a line. Preserve the original text
  // and locate the malformed record instead of guessing column boundaries.
  const broken = 'b,4,"2';
  await $("csv").fill("caseId,baseline,A\na,2,1\n" + broken);
  await fail();
  await click("table-locate");
  assert.equal(await selected(), broken);

  // Insert the header after the BOM. Never trim an empty last TSV cell or
  // invent an observed value.
  const tsv = "\uFEFFa\t3\t2\nb\t4\t";
  await $("csv").fill(tsv);
  await fix.click();
  const withHeader = "\uFEFFcaseId\tbaseline\tmethod-A\n" + tsv.slice(1);
  assert.equal(await $("csv").inputValue(), withHeader);
  await page.locator("#table-preview thead button").first().press("Enter");
  assert.equal(await selected(), "caseId");
  await click("table-undo");
  assert.equal(await $("csv").inputValue(), tsv);
  await fix.click();
  await fail();
  await checkLayout(page, "table-preview");
  await click("table-locate");
  assert.equal(
    await $("csv").evaluate((el) => el.selectionStart),
    withHeader.length,
  );
  await page.keyboard.insertText("4");
  await click("compute");
  await page.locator("#to-paper:enabled").waitFor();
  assert.equal(await $("csv").inputValue(), withHeader + "4");
}
