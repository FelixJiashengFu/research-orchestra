// Optional. Install Playwright with Chromium separately, then run with Node 24:
// NODE_PATH="$(npm root -g)" node tests/ui-smoke.mjs
// Local node_modules also works without NODE_PATH. No provider login required.
import {
  exerciseEvidence,
  exerciseHistory,
  exercisePanel,
} from "./workbench-scenarios.mjs";
import { exerciseComparison } from "./comparison.mjs";
import { exerciseWritingTools } from "./writing-tools.mjs";
import { exerciseRunGuide } from "./run-guide.mjs";
import { exerciseDesignTools } from "./design-tools.mjs";
import { exerciseRecovery } from "./recovery-ui.mjs";
import { exerciseGuidance } from "./guidance.mjs";
import { exerciseReviewGuide } from "./review-guide.mjs";
import { exerciseTableHelp } from "./table-help.mjs";
import { exerciseCitations, exerciseInference } from "./rigor.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const checkAccessibility = process.env.RO_A11Y === "1";
const cwd = fileURLToPath(new URL("../", import.meta.url));
const desktop = { width: 1440, height: 980 };
const phone = { width: 375, height: 812 };

async function address(server) {
  const lines = createInterface({ input: server.stdout });
  try {
    const [line] = await once(lines, "line", {
      signal: AbortSignal.timeout(12_000),
    });
    const match = line.match(
      /http:\/\/127\.0\.0\.1:\d+\/studio#session=[\w-]+/,
    );
    assert(match, "The server did not report a private workbench URL");
    return new URL(match[0]);
  } finally {
    lines.close();
  }
}

async function checkLayout(page, id) {
  await page.locator("#" + id).waitFor();
  for (
    const size of [
      desktop,
      { width: 1024, height: 820 },
      { width: 768, height: 920 },
      phone,
      { width: 320, height: 720 },
    ]
  ) {
    await page.setViewportSize(size);
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      const images = [...document.images].filter((image) =>
        image.getClientRects().length
      );
      await Promise.all(images.map((image) => image.decode()));
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      return document.documentElement.scrollWidth - innerWidth;
    });
    if (overflow > 0) {
      const outside = await page.evaluate(() =>
        Array.from(document.querySelectorAll("*"))
          .filter((el) => el.getBoundingClientRect().right > innerWidth)
          .slice(0, 10)
          .map((el) => el.tagName + "#" + el.id + "." + el.classList[0])
      );
      console.warn("Elements outside viewport", outside);
    }
    assert(
      overflow <= 0,
      `${id} overflows by ${overflow}px at ${size.width}px`,
    );
  }
  await page.setViewportSize(desktop);
  if (checkAccessibility) {
    const violations = await page.evaluate(async () => {
      const result = await globalThis.axe.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
        },
      });
      return result.violations.map((item) => ({
        rule: item.id,
        elements: item.nodes.slice(0, 4).map((n) => n.target),
      }));
    });
    assert.deepEqual(
      violations,
      [],
      "Accessibility checks for " + id + " · " + JSON.stringify(violations),
    );
  }
}

async function checkWorkbench(page, url, dir, env, exercise) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const rejected = new Set();
  const expectRejection = (op) => rejected.add("/studio/api/" + op);
  page.on("response", (r) => {
    if (r.status() === 400 && rejected.delete(new URL(r.url()).pathname)) {
      return;
    }
    if (!r.ok()) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  // Only allow the local read/preview endpoints exercised here. A regression
  // must not turn a UI test into a dispatch, public search or writing job.
  const offline = new Set([
    "info",
    "preview",
    "source-check",
    "analyze",
    "sample-size",
    "paper",
    "paper-venues",
    "paper-bundle",
    "paper-reopen",
    "recovery-list",
    "recovery-read",
    "recovery-save",
    "recovery-settings",
    "recovery-delete",
    "draft-list",
    "draft-save",
    "draft-read",
    "draft-delete",
  ]);
  await page.route("**/*", (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    const op = pathname.replace(/^\/studio\/api\//, "");
    const mathInfo = op === "math" &&
      ["list", "doctor"].includes(req.postDataJSON()?.action);
    if (
      origin === url.origin &&
      (req.method() === "GET" || offline.has(op) || mathInfo)
    ) {
      return route.continue();
    }
    errors.push("Unexpected request " + pathname);
    return route.abort();
  });
  page.setDefaultTimeout(10_000);
  await page.goto(url.href);
  await page.locator("#recipe-paper:enabled").waitFor();
  if (exercise) {
    await exercise(page, { checkLayout, expectRejection });
    assert.deepEqual([...rejected], []);
    assert.deepEqual(errors, []);
    console.log("Passed " + exercise.name);
    return;
  }
  const click = (id) => page.locator("#" + id).click();
  const tab = (id) => page.locator(`nav button[data-tab="${id}"]`).click();
  await checkLayout(page, "home");

  const palette = page.locator("#command-palette");
  for (
    const launch of [
      () => click("command-open"),
      () => page.keyboard.press("ControlOrMeta+k"),
    ]
  ) {
    await launch();
    await palette.waitFor();
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
  }
  await page.setViewportSize(phone);
  await click("nav-open");
  await tab("compare");
  await page.locator("#to-paper:enabled").waitFor();
  await click("mobile-search");
  await page.fill("#command-input", "概览");
  await page.keyboard.press("Enter");
  await page.locator("#home").waitFor();
  await page.locator('[data-example="assay"]').click();
  await page.waitForFunction(() =>
    document.getElementById("sample-result").textContent.includes("mg/L")
  );
  await click("inspect");
  await page.locator("#to-paper:enabled").waitFor();
  assert.equal(await page.inputValue("#which"), "1");
  await page.setViewportSize(desktop);
  await tab("home");
  await click("browse-venues");
  await page.locator("#venue-list button").filter({ hasText: "PCCP" }).click();
  await page.locator("#paper-bundle:enabled").waitFor();
  assert.equal(await page.inputValue("#paper-venue"), "journal-rsc-pccp");
  await click("paper-reset");
  await tab("home");

  const theme = () => page.locator("html").getAttribute("data-theme");
  const initialTheme = await theme();
  assert.match(initialTheme, /^(light|dark)$/);
  await click("theme-toggle");
  // Cycling from Auto to Light can leave the effective color unchanged.
  if ((await theme()) === initialTheme) await click("theme-toggle");
  assert.equal(await theme(), initialTheme === "light" ? "dark" : "light");

  const question = "两种拟合方法能否降低误差？";
  await page.fill("#quick-goal", question);
  await click("quick-start");
  await checkLayout(page, "design");
  for (const key of ["lead", "reviewer"]) {
    assert.deepEqual(
      await page.locator("#" + key + " option").evaluateAll((els) =>
        els.map((e) => e.value)
      ),
      ["codex"],
    );
    assert.equal(await page.inputValue("#" + key), "codex");
  }
  await page.locator("#subscription-check").waitFor();
  assert.match(await page.textContent("#subscription-check"), /ChatGPT/);
  assert.equal(await page.inputValue("#study-goal"), question);
  for (const id of ["math", "compare", "history", "paper"]) {
    await tab(id);
    if (id === "math") await page.locator("#math-check dd").first().waitFor();
    if (id === "compare") await page.locator("#to-paper:enabled").waitFor();
    await checkLayout(page, id);
  }

  await click("paper-demo");
  await page.locator("#paper-bundle:enabled").waitFor();
  await click("paper-write");
  assert.match(await page.textContent("#confirm-text"), /OpenAI/);
  await page.keyboard.press("Escape");
  const draft = await page.inputValue("#paper-draft");
  assert.match(draft, /3000/);
  await page.fill("#paper-draft", draft.replace("3000", "300"));
  assert(
    await page.isDisabled("#paper-bundle"),
    "Edited drafts must invalidate the prior audit",
  );
  await click("paper-audit");
  await page.locator(".paper-issue").first().waitFor();
  assert.match(await page.textContent("#paper-issues"), /3000/);
  await checkLayout(page, "paper-work");

  await page.fill("#paper-draft", draft);
  await click("paper-audit");
  await page.locator("#paper-bundle:enabled").waitFor();
  assert.equal(await page.locator(".paper-issue").count(), 0);
  const pin = await page.textContent("#paper-sha");
  assert.match(pin, /^[a-f0-9]{64}$/);
  await click("paper-bundle");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click("confirm-yes"),
  ]);
  const zip = join(dir, "export.zip");
  await download.saveAs(zip);
  const verified = execFileSync("deno", [
    "run",
    "--no-config",
    "-A",
    "bridge/cli.ts",
    "verify",
    "--input",
    zip,
    "--manifest",
    pin,
  ], { cwd, env, encoding: "utf8", timeout: 20_000 });
  assert.equal(JSON.parse(verified).valid, true);
  await exerciseEvidence(page, { zip, pin, expectRejection, checkLayout });
  await exerciseHistory(page, checkLayout);
  await exercisePanel(page, url, checkLayout);
  assert.deepEqual([...rejected], []);
  assert.deepEqual(errors, []);
}

async function main() {
  const dir = await mkdtemp(join(tmpdir(), "research-orchestra-ui-"));
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    HOME: dir,
    USERPROFILE: dir,
    TEMP: dir,
    TMP: dir,
    TMPDIR: dir,
    DENO_NO_UPDATE_CHECK: "1",
    DENO_DIR: join(dir, "deno"),
    DS_WORKERS_HOME: dir,
    DS_WORKERS_HUB: "off",
    DS_WORKERS_NESTED: "off",
    PAPER_ORCHESTRA_DB: join(dir, "studio-test.db"),
    PAPER_ORCHESTRA_PLUGIN_DATA: dir,
  };
  const server = spawn("deno", [
    "run",
    "--no-config",
    "-A",
    "bridge/orchestra.ts",
    "--studio",
  ], { cwd, env, stdio: ["ignore", "pipe", "inherit"] });
  let browser;
  try {
    await once(server, "spawn");
    const url = await address(server);
    browser = await chromium.launch();
    const options = {
      viewport: desktop,
      colorScheme: "light",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    };
    // Name one or more exercises to run only those.
    const only = process.argv.slice(2);
    for (
      const exercise of [
        exerciseDesignTools,
        exerciseComparison,
        exerciseWritingTools,
        exerciseRunGuide,
        exerciseRecovery,
        exerciseTableHelp,
        exerciseReviewGuide,
        exerciseGuidance,
        exerciseInference,
        exerciseCitations,
        null,
      ]
    ) {
      if (only.length && !only.includes(exercise?.name)) continue;
      const context = await browser.newContext(options);
      if (checkAccessibility) {
        await context.addInitScript({
          path: require.resolve("axe-core/axe.min.js"),
        });
      }
      const page = await context.newPage();
      await checkWorkbench(page, url, dir, env, exercise);
      await context.close();
    }
    if (!only.length) console.log(
      "Passed bilingual navigation, layout, evidence, audit, corrections, verified ZIP reopen, filtered exports, run history and worker controls.",
    );
  } finally {
    await browser?.close().catch(() => {});
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, "exit");
      server.kill("SIGTERM");
      const fallback = setTimeout(() => server.kill("SIGKILL"), 5_000);
      await stopped;
      clearTimeout(fallback);
    }
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(
    String(e.stack ?? e).replace(/#session=[\w-]+/g, "#session=[redacted]"),
  );
  process.exitCode = 1;
});
