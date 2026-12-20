import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";

const scratch = Deno.makeTempDirSync({ prefix: "orchestra-tests-" });
Deno.env.set("DS_WORKERS_HOME", scratch);
Deno.env.set("PAPER_ORCHESTRA_PLUGIN_DATA", scratch);
Deno.env.set("PAPER_ORCHESTRA_DB", scratch + "/test.db");
Deno.env.set("DS_WORKERS_DEPTH", "0");
Deno.env.set("DS_WORKERS_NESTED", "off");
Deno.env.set(
  "DS_WORKERS_CUSTOM_ENGINES",
  JSON.stringify([{
    id: "fixture",
    label: "Offline study",
    bin: Deno.execPath(),
    kind: "generic",
    eventFormat: "plain",
    promptDelivery: "stdin",
    prefixArgs: [
      "run",
      "-A",
      "--no-config",
      fileURLToPath(new URL("../worker/test/study-worker.ts", import.meta.url)),
    ],
  }, {
    id: "offline-review",
    label: "Review fixture",
    bin: Deno.execPath(),
    kind: "generic",
    eventFormat: "plain",
    promptDelivery: "stdin",
    prefixArgs: [
      "run",
      "--allow-read",
      "--no-config",
      fileURLToPath(new URL("./review_fixture.ts", import.meta.url)),
    ],
  }]),
);
const {
  paperPreview,
  paperOperation,
  packagePaper,
  prepareReview,
  verifyPaper,
  paperVenues,
} = await import("../worker/server/paper.ts");
const H = await import("../worker/server/harness.ts");
const { core } = await import("../worker/server/core.ts");
const { createStudy } = await import("../worker/server/study.ts");
const { openStudio, shutdownPanel } = await import("../worker/server/panel.ts");
const demo = { source: "demo" };

Deno.test("Wasm → Studio → verified BagIt → real writing preflight, no models", async () => {
  const r = await paperPreview(demo);
  assert.equal(r.kind, "demo");
  assert.equal(r.summary.rounds[0].improvement, 3000);
  assert.deepEqual(r.issues, []);
  assert.equal(r.files.length, 9);
  assert.equal(paperVenues().venues.length, 19);
  const pinned = { ...demo, manifestSha256: r.manifestSha256, confirm: true };
  const bytes = await packagePaper(pinned);
  const input = scratch + "/demo.zip";
  await Deno.writeFile(input, bytes);
  const checked = await verifyPaper(input, r.manifestSha256);
  assert.equal(checked.valid, true);
  assert.equal(checked.fileCount, 9);
  const dest = scratch + "/staged draft";
  const launch = new Deno.Command(
    Deno.build.os === "windows" ? "python" : "python3",
    {
      args: [
        "-B",
        fileURLToPath(new URL("../bridge/launch.py", import.meta.url)),
        "--input",
        input,
        "--output",
        dest,
        "--manifest",
        r.manifestSha256,
      ],
    },
  );
  const { code, stdout, stderr } = await launch.output();
  assert.equal(code, 0, new TextDecoder().decode(stderr));
  assert.match(new TextDecoder().decode(stdout), /Input checks passed/);
  assert.equal(await Deno.readTextFile(dest + "/manuscript.md"), r.draft);
  assert.match(
    await Deno.readTextFile(dest + "/raw_materials/experimental_log.md"),
    /3000 ms/,
  );
  assert.notEqual((await launch.output()).code, 0);
  const raw = JSON.parse(await Deno.readTextFile(dest + "/evidence.json"));
  const imported = await paperPreview({ source: "evidence", evidence: raw });
  assert.equal(imported.kind, "evidence");
  assert.deepEqual(imported.issues, []);
  assert.deepEqual(imported.summary, r.summary);
  await assert.rejects(() =>
    packagePaper({ ...pinned, draft: "Changed [S1] [R1]" })
  );
  await assert.rejects(() => packagePaper({ ...pinned, venue: "acl" }));
  await assert.rejects(() => verifyPaper(input, "0".repeat(64)));
});

Deno.test("edit invalidates the snapshot, routes only needed reviewers and never dispatches", async () => {
  const table = {
    csv: "caseId,baseline,A,B\nx,4,2,5\ny,6,4,8",
    metric: "误差",
    unit: "mM",
    direction: "minimize",
  };
  const a = {
    source: "table",
    table,
    draft: "[S1] [R1]\n[R2] improvement=1.5 mM",
  };
  const r = await paperPreview(a);
  assert.equal(r.summary.rounds[1].improvement, -1.5);
  assert.equal(r.issues[0].code, "metric-mismatch");
  assert.equal(r.issues[0].line, 2);
  assert.deepEqual(r.review.plan.waves, [["metrics"], ["editor"]]);
  assert.equal(r.review.plan.risk.writers, 0);
  const pin = { ...a, confirm: true, manifestSha256: r.manifestSha256 };
  await assert.rejects(() =>
    prepareReview({ ...pin, table: { ...table, unit: "µM" } })
  );
  const job = await prepareReview(pin);
  assert.equal(job.batch.base, job.head);
  assert.equal(
    await Deno.readTextFile(job.repo + "/inputs/manuscript.md"),
    a.draft,
  );
  assert.equal(
    JSON.parse(await Deno.readTextFile(job.repo + "/inputs/review.json"))
      .manifestSha256,
    r.manifestSha256,
  );
  assert(
    job.batch.tasks.every((t) => t.role === "research" && t.sandbox === "on"),
  );
  assert.deepEqual(H.studyRuns(), []);
  const edited = await paperPreview({ ...a, draft: "[S8] [R1] [R2]" });
  assert.deepEqual(edited.review.plan.waves, [["citations"], ["editor"]]);
  assert.notEqual(edited.manifestSha256, r.manifestSha256);
  await assert.rejects(() => paperPreview({ ...a, kind: "reviewed" }));
  await assert.rejects(() => paperPreview({ ...a, venue: "../../studio" }));
});

Deno.test("authenticated workbench, single-purpose local exports and explicit review consent", async () => {
  const { url } = await openStudio(false);
  const origin = new URL(url).origin;
  const session = new URLSearchParams(new URL(url).hash.slice(1)).get(
    "session",
  )!;
  const send = (op: string, data: unknown, secret = session) =>
    fetch(origin + "/studio/api/" + op, {
      method: "POST",
      headers: {
        Origin: origin,
        "X-Study-Request": "1",
        "X-Study-Session": secret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  try {
    const assets = {
      "workbench.js": "text/javascript",
      "workbench.css": "text/css",
      "mark.png": "image/png",
      "glass-crane.png": "image/png",
      "assay.csv": "text/csv",
    };
    for (const [file, type] of Object.entries(assets)) {
      const res = await fetch(origin + "/studio/" + file);
      assert.equal(res.status, 200, file);
      assert.equal(res.headers.get("content-type")?.split(";")[0], type);
      const bytes = new Uint8Array(await res.arrayBuffer());
      assert(bytes.length > 0);
      if (type === "image/png") {
        assert.deepEqual([...bytes.slice(0, 4)], [137, 80, 78, 71]);
      }
    }
    const privatePath = await fetch(origin + "/studio/assets/mark.png");
    assert.equal(privatePath.status, 404);
    await privatePath.body?.cancel();

    for (
      const name of [
        "paper",
        "paper-venues",
        "paper-bundle",
        "paper-review",
        "paper-project",
      ]
    ) {
      const res = await send(name, demo, "invalid");
      assert.equal(res.status, 403);
      await res.body?.cancel();
    }
    const info = await (await send("paper", demo)).json();
    const preview = { ...demo, manifestSha256: info.manifestSha256 };
    const unconfirmed = await send("paper-project", preview);
    assert.equal(unconfirmed.status, 403);
    await unconfirmed.body?.cancel();
    const project =
      await (await send("paper-project", { ...preview, confirm: true })).json();
    assert(project.projectId, project.error);
    assert.equal(project.reused, false);
    const same =
      await (await send("paper-project", { ...preview, confirm: true })).json();
    assert.equal(same.projectId, project.projectId);
    assert.equal(same.reused, true);
    const blocked = await send("paper-review", preview);
    assert.equal(blocked.status, 403);
    await blocked.body?.cancel();
    const job =
      await (await send("paper-review", { ...preview, confirm: true })).json();
    assert(job.ticket && job.batch.base);
    const noConsent = await send("start", { ticket: job.ticket });
    assert.equal(noConsent.status, 403);
    await noConsent.body?.cancel();
    const zip = await send("paper-bundle", { ...preview, confirm: true });
    assert.equal(zip.headers.get("content-type"), "application/zip");
    assert.equal(
      new TextDecoder().decode((await zip.arrayBuffer()).slice(0, 2)),
      "PK",
    );
  } finally {
    await shutdownPanel();
  }
});

Deno.test("a reviewed two-round Git study imports the authored draft, then rejects retries and stale heads", async () => {
  const member = { engine: "fixture" };
  const goal = "Compare both rows";
  const { repo, sources } = await createStudy({
    goal,
    inputs: [{ name: "data.csv", kind: "dataset", text: "one,1,3\ntwo,2,1\n" }],
  });
  const spec = core<import("../worker/server/harness.ts").DispatchInput>(
    "compose",
    {
      pattern: "research",
      goal,
      workers: [member, member],
      lead: member,
      reviewers: [member],
      study: { rounds: 2, sources, hypothesis: "Lower error" },
    },
  );
  const runId = (await H.dispatch({ ...spec, repo })).match(/run (\S+);/)![1];
  try {
    await H.wait({ runId, timeoutSec: 60 });
    const { head } = await H.studyReport(runId);
    const a = { source: "run", runId, head };
    const r = await paperPreview(a);
    assert.equal(r.kind, "reviewed");
    assert.equal(r.ledger.head, head);
    assert.equal(r.summary.rounds.length, 2);
    assert.match(r.draft, /Paired study/);
    assert(!r.draft.includes("## Source catalog"));
    assert.deepEqual(r.issues, []);
    await assert.rejects(() => paperPreview({ ...a, head: "stale" }), /版本/);
    const confirmed = { ...a, manifestSha256: r.manifestSha256, confirm: true };
    const result = await paperOperation({ ...confirmed, action: "bundle" });
    assert("path" in result);
    assert.equal(
      (await verifyPaper(result.path, r.manifestSha256)).valid,
      true,
    );
    await H.retry({
      runId,
      taskId: "survey-1",
      feedback: "Review input again",
    });
    await H.wait({ runId, timeoutSec: 60 });
    await assert.rejects(() => packagePaper(confirmed), /stale/i);
  } finally {
    await H.cleanup({ runId, force: true, deleteLogs: true });
  }
});

Deno.test("import keeps normalized DOI numbering, full goals, and editable broken references", async () => {
  const raw = JSON.parse(
    await Deno.readTextFile(
      new URL("../worker/examples/research-evidence.json", import.meta.url),
    ),
  );
  raw.study = {
    sources: ["10.1234/AA", "https://doi.org/10.1234/aa", "10.1234/BBB"].map(
      (ref) => ({ kind: "paper", ref }),
    ),
  };
  raw.protocol.sources = ["S2"];
  raw.manuscript = "[S8] Wrong. [R1]";
  const goal = "研究问题".repeat(100);
  const a = { source: "evidence", evidence: raw, goal };
  const bad = await paperPreview(a);
  assert.equal(bad.sources.length, 2);
  assert.equal(bad.sources[1].ref, "https://doi.org/10.1234/bbb");
  assert.equal(bad.goal, goal);
  assert(bad.issues.some((item) => item.code === "missing-source"));
  const fixed = await paperPreview({ ...a, draft: "[S2] [R1]" });
  assert.deepEqual(fixed.issues, []);
  assert.equal(fixed.kind, "evidence");
});

Deno.test("prepared review fans out in separate worktrees and the editor gets both reports", async () => {
  const { manifestSha256 } = await paperPreview(demo);
  const { batch } = await prepareReview({
    ...demo,
    confirm: true,
    manifestSha256,
  });
  const engine = "offline-review";
  const runId = (await H.dispatch({
    ...batch,
    engine,
    tasks: batch.tasks.map((task) => ({ ...task, engine })),
  })).match(/run (\S+);/)![1];
  try {
    await H.wait({ runId, timeoutSec: 60 });
    const reports = await H.result({ runId });
    assert.match(reports, /combined-both-checks/);
  } finally {
    await H.cleanup({ runId, force: true, deleteLogs: true });
  }
});

Deno.test("clean temporary projects", async () => {
  await H.shutdown();
  await Deno.remove(scratch, { recursive: true });
});
