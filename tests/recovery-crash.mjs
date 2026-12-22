// NODE_PATH="$(npm root -g)" node tests/recovery-crash.mjs
// Destroy the renderer and its server without running any unload handlers.
// Start a fresh browser on a different port with the same private data folder.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const original = "线性拟合能否降低低浓度样本的定量误差？";
const revised =
  "加权拟合能否降低低浓度样本的定量误差？\n按样本编号进行配对比较，保留异常值。";

async function address(server) {
  const lines = createInterface({ input: server.stdout });
  const timer = setTimeout(() => lines.close(), 12_000);
  try {
    for await (const line of lines) {
      const match = line.match(
        /http:\/\/127\.0\.0\.1:\d+\/studio#session=[\w-]+/,
      );
      if (match) return new URL(match[0]);
    }
    throw new Error("The server did not report a private workbench URL");
  } finally {
    clearTimeout(timer);
    lines.close();
  }
}

async function stop(server, signal) {
  if (!server.pid || server.exitCode !== null || server.signalCode !== null) {
    return;
  }
  const stopped = once(server, "exit");
  server.kill(signal);
  const fallback = setTimeout(() => server.kill("SIGKILL"), 5000);
  try {
    await stopped;
  } finally {
    clearTimeout(fallback);
  }
}

async function openWorkbench(browser, url, errors) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  // Block even the manual draft-save API. A passing test must rely on recovery.
  const offline = new Set([
    "info",
    "analyze",
    "preview",
    "paper-venues",
    "draft-list",
    "recovery-list",
    "recovery-save",
    "recovery-read",
  ]);
  await context.route("**/*", (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    const op = /^\/studio\/api\/([\w-]+)$/.exec(pathname)?.[1];
    const asset = req.method() === "GET" &&
      !pathname.startsWith("/studio/api/") &&
      /^\/studio(?:\/|$)/.test(pathname);
    const allowed = req.method() === "POST" && offline.has(op);
    if (origin === url.origin && (asset || allowed)) return route.continue();
    errors.push("Blocked unexpected request " + pathname);
    return route.abort();
  });
  await context.routeWebSocket("**/*", (socket) => {
    errors.push("Blocked unexpected WebSocket");
    return socket.close();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (response) => {
    if (!response.ok()) {
      errors.push(response.status() + " " + new URL(response.url()).pathname);
    }
  });
  const [info] = await Promise.all([
    page.waitForResponse((r) =>
      new URL(r.url()).pathname === "/studio/api/info"
    ),
    page.goto(url.href),
  ]);
  const { subscription, studies } = await info.json();
  assert.equal(subscription.loggedIn, false);
  assert.deepEqual(studies, []);
  await page.locator("#recipe-paper:enabled").waitFor();
  return page;
}

async function writeThenCrash(page) {
  await page.locator("nav [data-tab=design]").click();
  let previous;
  for (const goal of [original, revised]) {
    // Match each edit's own response. A stale 'saved' badge for the first
    // revision must never let the test skip the second automatic write.
    const [response] = await Promise.all([
      page.waitForResponse((r) =>
        new URL(r.url()).pathname === "/studio/api/recovery-save" &&
        r.request().postDataJSON()?.data?.goal === goal
      ),
      page.locator("#study-goal").fill(goal),
    ]);
    assert.equal(response.status(), 200, "Design autosave failed");
    const receipt = await response.json();
    assert.equal(receipt.kind, "design");
    if (previous) {
      assert.equal(receipt.id, previous.id);
      assert(receipt.revision > previous.revision);
    }
    previous = receipt;
    await page.locator("#design [data-recovery-state=saved]").waitFor();
  }
  const cdp = await page.context().newCDPSession(page);
  const crashed = page.waitForEvent("crash");
  // The crashed renderer cannot reliably reply to this command.
  void cdp.send("Page.crash").catch(() => {});
  await crashed;
}

async function recover(page) {
  assert.equal(await page.inputValue("#study-goal"), "");
  await page.locator("#home #recovery-open").click();
  const [read] = await Promise.all([
    page.waitForResponse((r) =>
      new URL(r.url()).pathname === "/studio/api/recovery-read"
    ),
    page.locator("#recovery-list [data-recover=design]").click(),
  ]);
  assert.equal((await read.json()).data.goal, revised);
  await page.locator("#design #flow .node").first().waitFor();
  assert.equal(await page.inputValue("#study-goal"), revised);
  assert(await page.locator("#workspace").isHidden());
  assert(await page.locator("#launch").isHidden());
  assert.equal(await page.locator("dialog[open]").count(), 0);
}

async function session(dir, priorPort) {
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
    DS_WORKERS_HOME: join(dir, "state"),
    DS_WORKERS_HUB: "off",
    DS_WORKERS_NESTED: "off",
    DS_WORKERS_CODEX: join(dir, "no-codex"),
    PAPER_ORCHESTRA_DB: join(dir, "studio-test.db"),
    PAPER_ORCHESTRA_PLUGIN_DATA: dir,
  };
  // Deno can bind loopback port 0 but cannot call a provider or spawn a CLI. Each
  // Chromium launch creates a fresh profile as well as a fresh context.
  for (let attempt = 0; attempt < 3; attempt++) {
    const server = spawn("deno", [
      "run",
      "--no-config",
      "--no-prompt",
      "--cached-only",
      "--allow-env",
      "--allow-sys=uid",
      "--allow-net=127.0.0.1:0",
      "--allow-read=.," + dir,
      "--allow-write=" + dir,
      "bridge/orchestra.ts",
      "--studio",
    ], { cwd, env, stdio: ["ignore", "pipe", "ignore"] });
    let browser;
    const errors = [];
    try {
      await once(server, "spawn");
      const url = await address(server);
      if (url.port === priorPort) continue;
      browser = await chromium.launch({
        env,
        args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
      });
      const page = await openWorkbench(browser, url, errors);
      if (priorPort) {
        await recover(page);
      } else {
        await writeThenCrash(page);
        await stop(server, "SIGKILL");
        assert.equal(server.signalCode, "SIGKILL");
      }
      return url.port;
    } finally {
      try {
        await browser?.close();
      } finally {
        await stop(server, "SIGTERM");
      }
      assert.deepEqual(errors, []);
    }
  }
  throw new Error("Could not restart on a different local port");
}

async function main() {
  const dir = await mkdtemp(join(tmpdir(), "research-orchestra-crash-"));
  try {
    const port = await session(dir);
    await session(dir, port);
    console.log(
      "Recovered the latest unsaved design after a Chromium renderer crash and server SIGKILL.",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(
    String(e.stack ?? e).replace(/#session=[\w-]+/g, "#session=[redacted]"),
  );
  process.exitCode = 1;
});
