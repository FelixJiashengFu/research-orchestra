// Uncertainty, publication figures and reference checks. The registry is
// simulated here. A test must never look up a DOI on the network.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function exerciseInference(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const panel = page.locator(".inference");
  const language = () => page.locator(".side-bottom [data-language]").click();
  await page.locator("nav [data-tab=compare]").click();
  await $("to-paper").and(page.locator(":enabled")).waitFor();
  await panel.waitFor();

  // The bundled demo: a mean improvement whose interval includes zero.
  assert.match(await panel.textContent(), /0\.0638/);
  assert.match(await panel.textContent(), /251\.6/);
  await panel.locator("details summary").click();
  await panel.locator(".planner input").fill("1500");
  await page.waitForFunction(() => /36/.test(document.querySelector(".planner-result")?.textContent));
  await checkLayout(page, "compare");
  await language();
  assert.match(await panel.textContent(), /95% CI/);
  await checkLayout(page, "compare");
  await language();

  // Two methods share one Holm family, in the panel and in the figure.
  await $("csv").fill(await readFile(new URL("../examples/assay.csv", import.meta.url), "utf8"));
  await $("metric").fill("Error");
  await $("unit").fill("mg/L");
  await $("compute").click();
  await page.waitForFunction(() => document.querySelectorAll("button.forest-row").length === 2);
  assert.match(await panel.textContent(), /0\.0598/);

  await $("export-figure").click();
  await $("figure-preview").locator("svg").waitFor();
  assert.equal(
    await $("figure-preview").locator("text", { hasText: "p = 0.0598" }).count(),
    2,
  );
  await checkLayout(page, "figure-dialog");
  const save = async (id) => {
    const [file] = await Promise.all([page.waitForEvent("download"), $(id).click()]);
    return await readFile(await file.path());
  };
  await $("figure-width").selectOption("178");
  const svg = (await save("figure-svg")).toString("utf8");
  assert.match(svg, /^<svg[^>]+width="178mm"/m);
  assert(!/<script|<foreignObject|href=/i.test(svg));
  const png = await save("figure-png");
  // 178 mm at 600 dpi, with the resolution recorded in the file.
  assert.equal(png.readUInt32BE(16), Math.round(178 / 25.4 * 600));
  const density = png.indexOf("pHYs");
  assert(density > 0 && png.readUInt32BE(density + 4) === 23622);
  await $("figure-dialog").locator("[data-close]").click();

  // The computed sentence can enter the manuscript without retyping.
  await $("to-paper").click();
  await page.getByRole("button", { name: "插入统计句 R1" }).click();
  const draft = await $("paper-draft").inputValue();
  assert.match(draft, /95% CI/);
  assert.match(draft, /0\.0598/);
}

export async function exerciseCitations(page, { checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const sent = [];
  const record = {
    registry: "Crossref",
    byline: "Curie · Journal of Tests · 2020",
    key: "curie2020title",
    bibtex: "@article{curie2020title,\n  title = {Title}\n}",
    gbt: "CURIE M. Title[J]. Journal of Tests, 2020.",
  };
  const answers = {
    "10.1234/good": { ...record, status: "verified", title: "A good title", titleMatches: true },
    "10.1234/gone": {
      ...record,
      status: "retracted",
      title: "RETRACTED: <img src=x onerror=alert(1)>",
      updates: [{ type: "retraction", doi: "10.1234/notice", date: "2021-05-06" }],
    },
    "10.1234/fake": { status: "missing" },
  };
  await page.route("**/studio/api/citation-check", (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const rows = body.sources.map(({ ref }) => {
      const doi = ref.replace("https://doi.org/", "");
      return { ref, doi, ...answers[doi] };
    });
    return route.fulfill({ json: { rows, notice: "" } });
  });

  await page.locator("nav [data-tab=design]").click();
  assert(await $("source-verify").isHidden());
  await $("reference-paste").click();
  await $("batch-input").fill(
    "10.1234/good\tA good title\n10.1234/gone\n10.1234/fake\tInvented\nhttps://example.org/page",
  );
  await $("batch-check").click();
  await $("batch-commit").and(page.locator(":enabled")).click();

  await $("source-verify").click();
  await $("citation-start").waitFor();
  assert.equal(await page.locator(".citation-row").count(), 3);
  assert.deepEqual(sent, [], "Opening the dialog must not contact a registry");
  await $("citation-start").click();
  await $("citation-start").waitFor({ state: "hidden" });
  assert.equal(sent.length, 3);
  assert(sent.every((body) => body.allowNetwork === true && body.sources.length === 1));
  assert.match(await $("citation-status").textContent(), /^2 /);
  assert.equal(await page.locator(".citation-row img").count(), 0);
  await checkLayout(page, "citation-dialog");

  const [file] = await Promise.all([page.waitForEvent("download"), $("citation-bib").click()]);
  const bib = await readFile(await file.path(), "utf8");
  assert.deepEqual(bib.match(/\{curie2020title\w*,/g), ["{curie2020title,", "{curie2020titlea,"]);
  await $("citation-dialog").locator("[data-close]").click();
  assert.equal(await page.locator("#source-list .citation-state").count(), 3);
  await page.locator(".side-bottom [data-language]").click();
  assert.match(await page.locator("#source-list").textContent(), /Retracted/);
  await checkLayout(page, "source-list");
  await page.locator(".side-bottom [data-language]").click();

  // A DOI that appears only in the prose is offered for checking too.
  await page.locator("nav [data-tab=paper]").click();
  await $("paper-demo").click();
  await $("review-export").waitFor();
  const draft = await $("paper-draft").inputValue();
  await $("paper-draft").fill(draft + "\n参见 https://doi.org/10.1234/fake。\n");
  await $("paper-verify").click();
  assert.match(await $("citation-rows").textContent(), /10\.1234\/fake/);
  await $("citation-dialog").locator("[data-close]").click();
}
