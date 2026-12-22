// These tests use isolated, local data. Negative cases opt in to exactly one
// HTTP rejection so unrelated server errors still fail the overall suite.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function exerciseEvidence(page, { zip, pin, expectRejection, checkLayout }) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const tab = (id) => page.locator('nav [data-tab="' + id + '"]').click();
  const language = () => page.locator(".side-bottom [data-language]").click();
  const checked = () => page.locator("#paper-bundle:enabled").waitFor();
  const draft = await $("paper-draft").inputValue();
  await language();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  assert.equal(await $("paper-heading").textContent(), "Paper studio");
  assert.equal(await $("paper-draft").inputValue(), draft);
  assert.equal(await $("paper-sha").textContent(), pin);
  // Jump into the table first. Inserting a claim must not split this row.
  await page.locator("#paper-rounds .paper-mark").first().click();
  await click("paper-read");
  await page.locator("#paper-reader .reader-ref").first().click();
  await $("case-dialog").waitFor();
  await page.locator('#case-dialog [data-filter="worse"]').click();
  assert.equal(await page.locator("#case-dialog [data-case]").count(), 1);
  await page.locator('#case-dialog [data-case="demo-3"]').click();
  assert.match(await page.locator("#case-dialog .case-fields").textContent(), /14000 ms/);
  await checkLayout(page, "case-dialog");
  await page.locator("#case-dialog .case-detail button").click();
  const original = await $("paper-draft").inputValue();
  assert(original.includes(draft.split("\n").find((line) => line.startsWith("| [R1]"))));
  assert.match(original, /\[R1\] case="demo-3" baseline=12000 candidate=14000 ms/);
  assert(await $("paper-bundle").isDisabled());
  await $("paper-draft").fill(original.replace("candidate=14000", "candidate=1400"));
  await $("paper-draft").press("ControlOrMeta+Enter");
  await page.locator(".fix-claim").waitFor();
  assert.match(await $("paper-issues").textContent(), /14000/);
  await page.locator(".fix-claim").click();
  assert.match(await $("confirm-text").textContent(), /candidate=1400 ms/);
  await click("confirm-yes");
  await checked();
  assert.equal(await $("paper-draft").inputValue(), original);
  assert.equal(await page.locator(".paper-issue").count(), 0);
  await click("paper-undo");
  await page.locator(".fix-claim").waitFor();
  assert.match(await $("paper-draft").inputValue(), /candidate=1400 ms/);
  // Neither raw HTML nor remote Markdown images are interpreted in the reader.
  const untrusted = original +
    '\n\n<img src="https://example.invalid/no">\n![图](https://example.invalid/image)';
  await $("paper-draft").fill(untrusted);
  await click("paper-read");
  assert.equal(await page.locator("#paper-reader img, #paper-reader a").count(), 0);
  await language();
  assert.equal(await $("paper-draft").inputValue(), untrusted);
  assert(await $("paper-bundle").isDisabled());
  await language();

  async function upload(hash, file) {
    await tab("history");
    await click("history-archive");
    await $("archive-picker").waitFor();
    await $("archive-pin").fill(hash);
    await $("archive-file").setInputFiles(file);
    await $("confirm").waitFor();
    await click("confirm-yes");
  }
  expectRejection("paper-reopen");
  await upload("0".repeat(64), zip);
  await page.locator("#paper-error:not(:empty)").waitFor();
  assert.match(await $("paper-error").textContent(), /hash does not match/);
  assert.equal(await $("paper-draft").inputValue(), untrusted);

  expectRejection("paper-reopen");
  await upload("", {
    name: "damaged.zip",
    mimeType: "application/zip",
    buffer: (await readFile(zip)).subarray(0, 100),
  });
  await page.locator("#paper-error:not(:empty)").waitFor();
  assert.match(await $("paper-error").textContent(), /Verification failed/);
  assert.equal(await $("paper-draft").inputValue(), untrusted);

  await upload(pin.toUpperCase(), zip);
  await checked();
  await $("paper-receipt").waitFor();
  assert.equal(await $("paper-original-sha").textContent(), pin);
  assert.notEqual(await $("paper-sha").textContent(), pin);
  assert.equal(await $("paper-draft").inputValue(), draft);
  assert.match(await $("paper-origin").textContent(), /Imported archive/);
  await checkLayout(page, "paper-work");

  // A saved ZIP reference is historical metadata, never a fresh ZIP verification.
  await click("save-paper");
  await $("draft-name").fill("Archived paper");
  await click("save-copy");
  await $("draft-save").waitFor({ state: "hidden" });
  await click("paper-reset");
  await click("drafts-open");
  await page.locator(".draft-open").filter({ hasText: "Archived paper" }).click();
  await checked();
  assert.equal(await $("paper-original-sha").textContent(), pin);
  assert.match(await $("paper-receipt").textContent(), /not reverified/);
  assert.equal(await $("paper-draft").inputValue(), draft);

  // The template browser filters locally and never discards an edited draft.
  await tab("home");
  await click("browse-venues");
  await $("venue-filter").fill("not-found-123");
  assert.equal(await page.locator("#venue-list button").count(), 0);
  await $("venue-filter").fill("JCTC");
  await $("venue-filter").press("Enter");
  await checked();
  assert.equal(await $("paper-venue").inputValue(), "journal-acs-jctc-jpc-jcim");
  assert.match(await $("paper-draft").inputValue(), /Six paired task timings/);
  const version = await $("paper-sha").textContent();
  await language();
  assert.equal(await $("paper-sha").textContent(), version);
  await click("paper-reset");

  await tab("compare");
  const ids = Array.from({ length: 25 }, (_, i) => "case-" + (i + 1));
  const table = [
    "caseId,baseline,A",
    ...ids.map((id, i) => id + ",10," + (i === 24 ? -11 : i === 12 ? 10 : 12)),
  ].join("\n");
  await $("csv").fill(table);
  await $("direction").selectOption("maximize");
  await $("csv").press("ControlOrMeta+Enter");
  await page.locator("#to-paper:enabled").waitFor();
  const all = await page.locator("#analysis-results table").textContent();
  assert.match(all, /23 \/ 1 \/ 1/);
  assert.equal(await page.locator("#case-panel [data-case]").count(), 12);
  await page.locator('#case-panel [data-page="1"]').click();
  await page.locator('#case-panel [data-case="case-13"]').waitFor();
  await page.locator('#case-panel [data-filter="worse"]').click();
  const last = page.locator('#case-panel [data-case="case-25"]');
  await last.click();
  assert.match(await page.locator("#case-panel .case-detail").textContent(), /-21/);
  assert.equal(await page.locator("#analysis-results table").textContent(), all);
  await language();
  assert.equal(await $("csv").inputValue(), table);
  assert.equal(await page.locator("#case-panel [data-case]").count(), 1);
  await page.locator("#case-panel .case-detail button").click();
  assert.equal(
    await $("csv").evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    "case-25,10,-11",
  );
  await page.locator('#case-panel [data-filter="all"]').click();
  await page.locator("#case-panel [data-sort]").selectOption("worst");
  assert.equal(
    await page.locator("#case-panel [data-case]").first().getAttribute("data-case"),
    "case-25",
  );
  await page.locator("#case-panel input").fill("case-13");
  await page.locator('#case-panel [data-mode="table"]').click();
  assert.equal(await page.locator("#case-panel tbody tr").count(), 1);
  await checkLayout(page, "case-panel");
  const [exported] = await Promise.all([page.waitForEvent("download"), click("export-json")]);
  const raw = JSON.parse(await readFile(await exported.path(), "utf8"));
  assert.equal(raw.rounds[0].observations.length, 25);
  assert.equal(raw.protocol.direction, "maximize");
  await click("sample-table");
  await page.keyboard.press("Escape");
  assert.equal(await $("csv").inputValue(), table);
  const bad = table + "\ncase-1,2,2";
  await $("csv").fill(bad);
  expectRejection("analyze");
  await click("compute");
  await $("table-locate").waitFor();
  assert.match(await $("table-error").textContent(), /Row 27.*duplicate/);
  await click("table-locate");
  assert.equal(
    await $("csv").evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    "case-1,2,2",
  );
  await language();
  assert.match(await $("table-error").textContent(), /第 27 行/);
  await tab("design");
  await page.locator("#flow .node").first().click();
  await $("stage-dialog").waitFor();
  assert.match(await $("stage-meta").textContent(), /codex/);
  assert((await $("stage-prompt").textContent()).length > 20);
  await page.keyboard.press("Escape");
  const question = await $("study-goal").inputValue();
  await language();
  assert.equal(await $("study-goal").inputValue(), question);
  await tab("compare");
  assert.equal(await $("csv").inputValue(), bad);
  assert(await $("to-paper").isDisabled());
}

// Replay representative local server responses. No commands or real project
// identifiers are needed to cover active, interrupted and empty states.
export async function exerciseHistory(page, checkLayout) {
  const make = (id, active) => ({
    id,
    active,
    rounds: 1,
    total: 2,
    completed: 1,
    controlled: false,
    ready: false,
    createdAt: 1700000000000,
  });
  const studies = [make("paired-live", true), make("paired-stopped", false)];
  const info = "**/studio/api/info", status = "**/studio/api/status";
  await page.route(info, (r) =>
    r.fulfill({
      json: {
        launch: true,
        subscription: { loggedIn: false },
        studies,
        engines: [{ id: "codex", available: false }],
      },
    }));
  await page.route(status, (r) => {
    const run = studies.find((s) => s.id === r.request().postDataJSON().runId);
    return r.fulfill({
      json: {
        runId: run.id,
        ready: false,
        stale: [],
        rounds: [],
        sourceCount: 1,
        stages: [
          {
            id: "survey-1",
            engine: "codex",
            attempt: 1,
            state: "done",
            review: "Review note · 原文",
          },
          {
            id: "analysis",
            engine: "codex",
            attempt: 1,
            state: run.active ? "running" : "interrupted",
          },
        ],
      },
    });
  });
  await page.locator('nav [data-tab="history"]').click();
  await page.locator("#run-stats").waitFor();
  assert.equal(await page.inputValue("#runs"), "paired-live");
  assert.equal(await page.locator("#run-meter").getAttribute("value"), "1");
  await page.locator("#progress summary").click();
  await page.locator("#refresh").click();
  await page.locator("#progress details[open]").waitFor();
  await page.selectOption("#run-filter", "attention");
  await page.locator("#readiness").filter({ hasText: "Needs attention" }).waitFor();
  assert.equal(await page.inputValue("#runs"), "paired-stopped");
  await page.fill("#run-query", "live");
  await page.locator("#run-results button").click();
  assert.equal(await page.locator("#runs option").count(), 2);
  await checkLayout(page, "history");
  await page.locator('nav [data-tab="design"]').click();
  await page.unroute(info);
  await page.unroute(status);
}

export async function exercisePanel(page, url, checkLayout) {
  const panel = await page.context().newPage();
  const errors = [];
  const fixture = {
    hub: false,
    runs: [{
      id: "demo-review",
      repo: "/demo/quality-control",
      engine: "codex",
      engineLabel: "Codex",
      counts: { working: 1, done: 0, failed: 0, resting: 0 },
      wallMs: 12500,
      workerMs: 12500,
      workflow: { level: "normal", reasons: [], missing: [], required: false, finished: false },
      tasks: [{
        id: "survey",
        title: "检查原文 · local fixture",
        model: "gpt-test",
        engine: "codex",
        state: "running",
        phase: "working",
        phaseLabel: "工作中",
        effort: "high",
        attempts: 1,
        sandbox: "on",
      }],
    }],
  };
  panel.on("pageerror", (e) => errors.push(e.message));
  panel.setDefaultTimeout(15000);
  await panel.route("**/*", (route) => {
    const req = route.request(), dest = new URL(req.url());
    if (dest.origin !== url.origin || req.method() !== "GET") {
      errors.push(dest.pathname);
      return route.abort();
    }
    if (dest.pathname === "/api/status") return route.fulfill({ json: fixture });
    return route.continue();
  });
  try {
    await panel.goto(url.origin);
    await panel.locator("#glass-runs .lg-task").waitFor();
    assert.equal(await panel.textContent("h1"), "Worker panel");
    await panel.fill("#run-search", "nothing-matches");
    await panel.locator("#no-matches").waitFor();
    await panel.locator("#clear-filter").click();
    await panel.selectOption("#phase-filter", "working");
    await panel.locator("[data-language]").click();
    await page.locator("html[lang='zh-CN']").waitFor();
    assert.equal(await panel.inputValue("#phase-filter"), "working");
    await panel.locator("#glass-runs").getByRole("button", { name: /更换模型/ }).click();
    await panel.locator("#glass-settings-model").waitFor();
    assert.equal(await panel.inputValue("#glass-settings-model"), "gpt-test");
    await panel.keyboard.press("Escape");
    await panel.locator("#glass-settings-model").waitFor({ state: "hidden" });
    await panel.locator("[data-language]").click();
    await panel.locator("#glass-runs").getByRole("button", { name: /Model & effort/ }).waitFor();
    assert.match(await panel.textContent("#glass-runs"), /检查原文/);
    await checkLayout(panel, "glass-runs");
    assert.deepEqual(errors, []);
  } finally {
    await panel.close();
  }
}
