// Replay the status contract only. No dispatch, retry or report fetch leaves Playwright.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function exerciseRunGuide(page, { checkLayout, expectRejection }) {
  const $ = (id) => page.locator("#" + id);
  const click = (id) => $(id).click();
  const all = [
    "survey-1",
    "survey-2",
    "hypothesis",
    "protocol",
    "experiment-1",
    "check-1",
    "experiment-2",
    "check-2",
    "analysis",
    "manuscript",
    "peer-1",
  ];
  const phases = (state) =>
    all.map((id, i) => ({
      id,
      state,
      engine: "codex",
      attempt: state === "blocked" ? 0 : 1,
      head: state === "done" ? "123a7fe64" + i : undefined,
    }));
  const run = {
    id: "simulated-qc",
    active: false,
    ready: false,
    controlled: true,
    rounds: 2,
    total: all.length,
    completed: 5,
    createdAt: 1700000000000,
  };
  const status = {
    runId: run.id,
    ready: false,
    sourceCount: 3,
    plannedRounds: 2,
    rounds: [{
      round: 1,
      method: "线性拟合",
      pairs: 6,
      baselineMean: 0.63,
      candidateMean: 0.58,
      improvement: 0.05,
      pairedSD: 0.08,
      wins: 5,
      ties: 0,
      losses: 1,
    }],
    stale: ["experiment-2"],
    stages: [...phases("done").slice(0, 7), ...phases("blocked").slice(7)],
  };
  Object.assign(status.stages[5], {
    verdict: "REVISE",
    attempt: 2,
    review: "请核对模拟样本 QC-03 的原始读数，再复算误差。",
  });
  let rejectReport = true;
  const routes = ["info", "status", "report"].map((name) => "**/studio/api/" + name);
  await page.route(routes[0], (r) =>
    r.fulfill({
      json: {
        launch: true,
        studies: [run],
        engines: [{ id: "codex", available: true }],
        subscription: { loggedIn: false },
      },
    }));
  await page.route(routes[1], (r) => r.fulfill({ json: status }));
  await page.route(
    routes[2],
    (r) =>
      rejectReport
        ? r.fulfill({ status: 400, json: { error: "Simulated read failure" } })
        : r.fulfill({
          json: { kind: "manuscript", markdown: "Synthetic report", head: "abcd1234" },
        }),
  );
  try {
    await page.locator('nav [data-tab="history"]').click();
    await $("run-guide").waitFor();
    assert.equal(await $("run-meter").getAttribute("value"), "5");
    assert.match(await $("next-step").textContent(), /需修订/);
    assert.equal(
      await page.locator('#stage-legend [data-group="attention"] strong').textContent(),
      "2",
    );
    await page.locator('#stage-legend [data-group="attention"]').press("Enter");
    assert.equal(await $("stage-filter").inputValue(), "attention");
    assert.equal(await page.locator("#progress .stage:visible").count(), 2);
    await click("stage-jump");
    await page.locator("#progress details[open]").waitFor();
    assert(await page.locator(".stage:focus").count());
    await checkLayout(page, "run-guide");
    await page.locator("#progress .stage:visible button").first().click();
    await $("retry-feedback").waitFor();
    await page.keyboard.press("Escape");
    await click("next-issue");
    assert.match(await $("next-step").textContent(), /输入过期/);
    await click("refresh");
    await page.locator("#progress details[open]").waitFor();

    Object.assign(status.stages[4], {
      engine: "private-engine",
      head: "secret-sha",
      error: "/Users/secret/path",
    });
    status.stages[9].id = "private-task";
    await click("refresh");
    await page.locator("#progress .error").waitFor({ state: "attached" });
    const [file] = await Promise.all([page.waitForEvent("download"), click("download-status")]);
    assert.equal(file.suggestedFilename(), "stage-diagnostics.txt");
    const summary = await readFile(await file.path(), "utf8");
    assert.match(summary, /#06.*REVISE/);
    assert.match(summary, /#07.*stale/);
    assert.match(summary, /#11.*blocked/);
    assert.doesNotMatch(summary, /QC-03|private|secret|simulated-qc|线性拟合|Users|123a7fe64/);

    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator(".side-bottom [data-language]").click();
    await $("next-step").filter({ hasText: "Stale input" }).waitFor();
    assert.equal(await $("stage-filter").inputValue(), "attention");
    await checkLayout(page, "run-guide");
    run.controlled = false;
    run.active = true;
    status.stale = [];
    status.stages = phases("blocked");
    Object.assign(status.stages[0], { state: "running", attempt: 1 });
    await click("refresh");
    await $("run-advice").filter({ hasText: "Read-only" }).waitFor();
    assert(await $("run-controls").isHidden());
    assert.equal(await page.locator(".stage button").count(), 0);
    await click("stage-jump");
    assert.equal(await $("stage-filter").inputValue(), "active");
    assert.equal(await page.locator(".stage:visible").count(), 1);

    run.controlled = true;
    run.active = false;
    status.stages = phases("blocked");
    await click("refresh");
    await $("resume").waitFor();
    await click("stage-jump");
    assert(await page.locator("#resume:focus").count());
    status.stages = phases("done");
    run.ready = status.ready = true;
    expectRejection("report");
    await click("refresh");
    await $("report-note").filter({ hasText: "Simulated read failure" }).waitFor();
    assert(await $("run-guide").isVisible());
    rejectReport = false;
    await page.locator("#report-note button").click();
    await $("manuscript").waitFor();
    assert.equal(await $("manuscript").textContent(), "Synthetic report");
    assert(await $("report-paper").isVisible());
    assert(await $("run-controls").isHidden());
    await click("stage-jump");
    assert(await page.locator("#manuscript:focus").count());
  } finally {
    await page.locator('nav [data-tab="design"]').click();
    for (const path of routes) await page.unroute(path);
  }
}
