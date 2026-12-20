// No user login, tokens or real model calls. Simulate Codex status and
// inspect the exact launches in a private profile and disposable repository.
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const home = Deno.makeTempDirSync({ prefix: "ro-chatgpt-" });
const binary = join(home, "fake-codex.sh");
const log = join(home, "requests.jsonl");
const mode = join(home, "login-mode");
const env = {
  RO_CHATGPT_ONLY: "1",
  DS_WORKERS_HOME: home,
  CODEX_HOME: home,
  DS_WORKERS_CODEX: binary,
  DS_WORKERS_ENGINE: "muse",
  DS_WORKERS_MODEL: "muse-ember-1.1",
  DS_WORKERS_EFFORT: "ultra",
  DS_WORKERS_CUSTOM_ENGINES: "[invalid legacy config",
  DS_WORKERS_NESTED: "on",
  DS_WORKERS_DEPTH: "0",
  DS_WORKERS_CLOUD: "on",
  DS_WORKERS_QUOTA_COMMANDS: "[invalid legacy config",
  OPENAI_API_KEY: "fixture",
  OPENAI_BASE_URL: "https://invalid.example",
  CODEX_API_KEY: "fixture",
  GEMINI_API_KEY: "fixture",
  ANTHROPIC_API_KEY: "fixture",
  MUSE_TOKEN: "fixture",
  FOO_API_KEY: "fixture",
};
// Deno test modules share a process environment. Restore our overrides before
// upstream multi-engine tests run in the same process.
const baseline = new Map(
  Object.keys(env).map((key) => [key, Deno.env.get(key)]),
);
for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
Deno.writeTextFileSync(
  binary,
  '#!/bin/sh\nexec node "$(dirname "$0")/fake-cli.mjs" "$@"\n',
  { mode: 0o700 },
);
Deno.writeTextFileSync(
  join(home, "fake-cli.mjs"),
  `
import fs from "node:fs";
import path from "node:path";
import {createInterface} from "node:readline";
const dir=path.dirname(process.argv[1]);
const mode=fs.readFileSync(path.join(dir,"login-mode"),"utf8");
const args=process.argv.slice(2);
const record=(input)=>fs.appendFileSync(path.join(dir,"requests.jsonl"),JSON.stringify({args,input,env:Object.keys(process.env)})+"\\n");
const send=(msg)=>console.log(JSON.stringify(msg));
if(args[0]==="login"&&args[1]==="status"){
  record("");
  if(mode==="ambiguous") console.error("Logged in using ChatGPT");
  if(mode==="auth") console.error("Logged in using ChatGPT");
  else console.error("Logged in using an API key - fixture-not-to-echo");
} else if(args[0]==="app-server"){
  record("");
  for await(const line of createInterface({input:process.stdin})){
    const {id,method}=JSON.parse(line);
    if(id===undefined)continue;
    if(method==="initialize")send({id,result:{userAgent:"fixture"}});
    else if(method==="account/rateLimits/read")send({id,result:{rateLimits:{primary:{usedPercent:40}}}});
    else send({id,error:{code:-32601,message:"unexpected"}});
  }
} else if(args.includes("exec")){
  const input=fs.readFileSync(0,"utf8");
  record(input);
  send({type:"thread.started",thread_id:"test-session"});
  send({type:"item.completed",item:{type:"agent_message",text:"subscription fixture received"}});
  send({type:"turn.completed",usage:{input_tokens:1,output_tokens:1}});
} else process.exit(2);
`,
);
Deno.writeTextFileSync(mode, "key");
const S = await import("../server/subscription.ts");
const E = await import("../server/engines.ts");
const H = await import("../server/harness.ts");
const M = await import("../server/mathematics.ts");
const { quotaFor } = await import("../server/quota.ts");
const { cloud } = await import("../server/cloud.ts");
const { createStudy } = await import("../server/study.ts");
const { restrictMathClient } = await import("../server/math-engine.ts");
const tasks = [{
  id: "audit",
  prompt: "private task body",
  role: "research" as const,
}];

Deno.test("ChatGPT-only mode blocks alternative engines even with legacy defaults and explicit cloud authorization", async () => {
  assert.equal(E.pickDefaultEngine(), "codex");
  assert.deepEqual(E.knownEngineIds(), ["codex"]);
  assert(!E.nestedAllowed());
  assert.equal(
    E.resolveEngineModel("codex", "openai:gpt-6.3-astra"),
    "gpt-6.3-astra",
  );
  assert.equal(E.resolveEngineModel("codex", "codex:default"), "");
  assert.equal(H.plan({ tasks }).risk.writers, 0);
  for (
    const engine of [
      "muse",
      "dsh",
      "claude",
      "muse-acp",
      "devin-cloud",
      "my-remote",
    ]
  ) {
    assert.throws(() => H.plan({ tasks, engine }), /ChatGPT/);
    await assert.rejects(
      () => H.dispatch({ repo: home, tasks: [{ ...tasks[0], engine }] }),
      /ChatGPT/,
    );
  }
  assert.throws(() => H.plan({ tasks, model: "muse-ember-1.1" }), /OpenAI/);
  await assert.rejects(
    () => cloud({ action: "start", provider: "cursor", allowCloud: true }),
    /ChatGPT/,
  );
  await assert.rejects(() => quotaFor("dsh"), /Unknown engine/);
  await assert.rejects(
    () =>
      M.math({ action: "create", problem: "offline", provider: "third-party" }),
    /ChatGPT/,
  );
  await assert.rejects(
    () => M.math({ action: "create", problem: "offline", model: "muse-ember" }),
    /OpenAI/,
  );
  assert.throws(() => Deno.statSync(log), Deno.errors.NotFound);
});

Deno.test("the pinned math client enforces both login and per-thread provider, rejecting unknown adapter changes", () => {
  const raw = gunzipSync(
    Deno.readFileSync(
      new URL("../server/math-engine/runtime.json.gz", import.meta.url),
    ),
  );
  const source = JSON.parse(
    new TextDecoder().decode(raw),
  )["codex/app-server.mjs"] as string;
  const code = restrictMathClient(source);
  assert.match(code, /forced_login_method/);
  assert.match(code, /account\/read/);
  assert.match(code, /modelProvider: 'openai'/);
  assert(!code.includes("modelProvider: provider"));
  assert.throws(() => restrictMathClient("different adapter"), /Unsupported/);
});

Deno.test("API-only login stops before dispatch, Codex receives no keys, retries cannot switch away", async () => {
  const { repo } = await createStudy({ goal: "offline" });
  const status = await S.subscriptionStatus();
  assert(!status.loggedIn);
  assert(!status.message.includes("fixture-not-to-echo"));
  await assert.rejects(() => H.dispatch({ repo, tasks }), /ChatGPT/);
  Deno.writeTextFileSync(mode, "ambiguous");
  assert(!(await S.subscriptionStatus()).loggedIn);
  Deno.writeTextFileSync(mode, "auth");
  assert((await S.subscriptionStatus()).loggedIn);
  const q = await quotaFor("codex", "", true);
  assert.equal(q.status, "ok");
  const runId = (await H.dispatch({ repo, tasks })).match(/run (\S+);/)![1];
  try {
    await H.wait({ runId, timeoutSec: 30 });
    assert.match(await H.result({ runId }), /subscription fixture received/);
    const retry = { runId, taskId: "audit", feedback: "repeat" };
    await assert.rejects(
      () => H.retry({ ...retry, engine: "muse" }),
      /ChatGPT/,
    );
    await assert.rejects(
      () => H.retry({ ...retry, model: "deepseek-v4" }),
      /OpenAI/,
    );
    const rejection = H.setPanelWorkerSettings(runId, "audit", {
      model: "muse-ember",
      effort: "medium",
    });
    assert("status" in rejection && rejection.status === 400);
    Deno.writeTextFileSync(mode, "key");
    await assert.rejects(() => H.retry(retry), /ChatGPT/);
    const records = Deno.readTextFileSync(log).trim().split("\n").map((line) =>
      JSON.parse(line) as { args: string[]; env: string[]; input: string }
    );
    const launches = records.filter((row) => row.args.includes("exec"));
    assert.equal(launches.length, 1);
    const [job] = launches;
    assert(job.input.includes("private task body"));
    assert(!job.args.join(" ").includes("private task body"));
    assert.equal(job.args.at(-1), "-");
    assert(job.args.includes("--ignore-user-config"));
    assert(job.args.includes("read-only"));
    assert(
      !job.args.some((arg) =>
        arg.includes("muse") || arg.includes("mcp_servers.harness") ||
        arg.includes("xhigh")
      ),
    );
    for (const record of records) {
      assert(record.env.includes("CODEX_HOME"));
      assert(
        !record.env.some((k) =>
          /(API_KEY|BASE_URL|MUSE_TOKEN|DS_WORKERS_ENGINE|DS_WORKERS_MODEL|DS_WORKERS_EFFORT)/
            .test(k)
        ),
      );
      if (record.args[0] === "login") continue;
      assert(record.args.includes('forced_login_method="chatgpt"'));
      assert(record.args.includes('model_provider="openai"'));
      assert(record.args.includes("features.plugins=false"));
    }
  } finally {
    await H.cleanup({ runId, force: true, deleteLogs: true });
  }
});
Deno.test("remove disposable subscription profile", async () => {
  try {
    await H.shutdown();
    await Deno.remove(home, { recursive: true });
  } finally {
    for (const [key, value] of baseline) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
