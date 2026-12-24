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
  editorPreview,
  paperPreview,
  paperOperation,
  packagePaper,
  reopenPaper,
  prepareReview,
  verifyPaper,
  paperVenues,
} = await import("../worker/server/paper.ts");
const H = await import("../worker/server/harness.ts");
const { core } = await import("../worker/server/core.ts");
const { createStudy } = await import("../worker/server/study.ts");
const { openStudio, shutdownPanel } = await import("../worker/server/panel.ts");
const { findPython } = await import("../worker/server/python.ts");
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
    await findPython(),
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
  await assert.rejects(() => packagePaper({ ...pinned, draft: "Changed [S1] [R1]" }));
  await assert.rejects(() => packagePaper({ ...pinned, venue: "acl" }));
  await assert.rejects(() => verifyPaper(input, "0".repeat(64)));
});

Deno.test("English text, local observations and reopening a checked snapshot", async () => {
  const request = { ...demo, language: "en", venue: "journal-rsc-pccp" };
  const preview = await paperPreview(request);
  assert.match(preview.draft, /Six paired task timings/);
  assert.match(preview.draft, /Data sources \[S1\]/);
  assert(!("observations" in preview));
  const local = await editorPreview(request);
  assert.equal(local.observations[0].length, 6);
  // The measurement row and the statistical sentence.
  assert.equal(local.citations.R1.length, 2);
  assert.match(preview.draft, /95% CI -251\.6 to 6252 ms, t\(5\) = 2\.372, p = 0\.0638/);
  assert.equal(preview.inference.rounds[0].influence?.caseId, "demo-3");
  const subject = "双语稿 · Example";
  const draft = preview.draft + '\n[R1] case="demo-3" baseline=12000 candidate=14000 ms';
  const edited = { ...request, draft, goal: subject };
  const current = await paperPreview(edited);
  assert.deepEqual(current.issues, []);
  const bytes = await packagePaper({
    ...edited,
    manifestSha256: current.manifestSha256,
    confirm: true,
  });
  const file = scratch + "/en.zip";
  await Deno.writeFile(file, bytes);
  const data = await reopenPaper(file, current.manifestSha256);
  assert.equal(data.request.source, "evidence");
  assert.equal(data.request.goal, subject);
  assert.equal(data.originalManifestSha256, current.manifestSha256);
  const imported = await paperPreview(data.request);
  assert.equal(imported.draft, draft);
  assert.equal(imported.venue, request.venue);
  assert.deepEqual(imported.issues, []);
  assert.notEqual(imported.manifestSha256, current.manifestSha256);
  await assert.rejects(() => reopenPaper(file, "0".repeat(64)));
  await assert.rejects(() => paperPreview({ ...request, language: "auto" }));
});

Deno.test("valid archive checksums cannot substitute for recomputed measurements", async () => {
  const snapshot = await paperPreview(demo);
  const original = scratch + "/recompute-original.zip";
  const inconsistent = scratch + "/recompute-edited.zip";
  await Deno.writeFile(
    original,
    await packagePaper({
      ...demo,
      confirm: true,
      manifestSha256: snapshot.manifestSha256,
    }),
  );
  const kit = fileURLToPath(new URL("../studio/plugins/shared/mcp_server/", import.meta.url));
  const repack = new Deno.Command(await findPython(), {
    args: [
      "-I",
      "-B",
      "-c",
      `import json, pathlib, sys, tempfile, zipfile
sys.path.insert(0, sys.argv[1])
import po_research_bundle as bagit
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(sys.argv[2]) as source:
    root = pathlib.Path(tmp)
    for name in source.namelist():
        if name.startswith("data/"):
            (root / pathlib.Path(name).name).write_bytes(source.read(name))
    ledger = root / "ledger.json"
    data = json.loads(ledger.read_bytes())
    data["rounds"][0]["improvement"] = 42
    ledger.write_text(json.dumps(data), encoding="utf-8")
    bagit.run(dict(action="create", run_dir=tmp, files=[p.name for p in root.iterdir()], bundle_path=sys.argv[3]))`,
      kit,
      original,
      inconsistent,
    ],
  });
  const result = await repack.output();
  assert.equal(result.code, 0, new TextDecoder().decode(result.stderr));
  assert.equal((await verifyPaper(inconsistent)).valid, true);
  await assert.rejects(() => reopenPaper(inconsistent), /证据索引/);
});

Deno.test("statistics in prose are recomputed and older archives still open", async () => {
  const draft = "[S1]\n[R1] 平均改善 3000 ms，95% CI 252 至 6252 ms，t(5) = 2.372，p = 0.014。\n[R1] 协作显著缩短了耗时。";
  const wrong = await paperPreview({ ...demo, draft });
  assert.deepEqual(wrong.issues.map((i) => [i.code, i.line, i.severity]), [
    ["metric-statistic", 2, "error"],
    ["metric-significance", 3, "warning"],
  ]);
  assert.deepEqual(wrong.review.plan.waves, [["metrics"], ["editor"]]);
  const lines = draft.split("\n");
  lines[1] = wrong.issues[0].replacement!;
  lines[2] = "[R1] 现有数据不足以判断差异是否显著。";
  assert.deepEqual((await paperPreview({ ...demo, draft: lines.join("\n") })).issues, []);

  const snapshot = await paperPreview(demo);
  const current = scratch + "/statistics.zip";
  await Deno.writeFile(
    current,
    await packagePaper({ ...demo, confirm: true, manifestSha256: snapshot.manifestSha256 }),
  );
  await reopenPaper(current);
  // Repack the ledger as v0.6 wrote it, then with an altered conclusion.
  const edit = async (output: string, change: string) => {
    const result = await new Deno.Command(await findPython(), {
      args: [
        "-I",
        "-B",
        "-c",
        `import json, pathlib, sys, tempfile, zipfile
sys.path.insert(0, sys.argv[1])
import po_research_bundle as bagit
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(sys.argv[2]) as source:
    root = pathlib.Path(tmp)
    for name in source.namelist():
        if name.startswith("data/"):
            (root / pathlib.Path(name).name).write_bytes(source.read(name))
    data = json.loads((root / "ledger.json").read_bytes())
    exec(sys.argv[4])
    (root / "ledger.json").write_text(json.dumps(data), encoding="utf-8")
    bagit.run(dict(action="create", run_dir=tmp, files=[p.name for p in root.iterdir()], bundle_path=sys.argv[3]))`,
        fileURLToPath(new URL("../studio/plugins/shared/mcp_server/", import.meta.url)),
        current,
        output,
        change,
      ],
    }).output();
    assert.equal(result.code, 0, new TextDecoder().decode(result.stderr));
    return output;
  };
  await reopenPaper(await edit(scratch + "/v06.zip", "del data['inference']"));
  await assert.rejects(
    async () =>
      reopenPaper(
        await edit(scratch + "/altered.zip", "data['inference']['rounds'][0]['p'] = 0.01"),
      ),
    /证据索引/,
  );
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
  await assert.rejects(() => prepareReview({ ...pin, table: { ...table, unit: "µM" } }));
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
      "run-guide.css": "text/css",
      "run-guide.js": "text/javascript",
      "writing-tools.css": "text/css",
      "writing-tools.js": "text/javascript",
      "comparison.css": "text/css",
      "comparison.js": "text/javascript",
      "design-tools.css": "text/css",
      "design-tools.js": "text/javascript",
      "table-help.css": "text/css",
      "table-help.js": "text/javascript",
      "review-guide.css": "text/css",
      "review-guide.js": "text/javascript",
      "guidance.css": "text/css",
      "walkthrough.js": "text/javascript",
      "recovery.js": "text/javascript",
      "autosave.js": "text/javascript",
      "recovery.css": "text/css",
      "drafts.js": "text/javascript",
      "workbench.js": "text/javascript",
      "cases.js": "text/javascript",
      "reader.js": "text/javascript",
      "i18n.js": "text/javascript",
      "strings.js": "text/javascript",
      "stat-text.js": "text/javascript",
      "inference.js": "text/javascript",
      "inference.css": "text/css",
      "figure.js": "text/javascript",
      "figure-export.js": "text/javascript",
      "doi.js": "text/javascript",
      "citation-check.js": "text/javascript",
      "citation-check.css": "text/css",
      "evidence.css": "text/css",
      "workflow.js": "text/javascript",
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
    const project = await (await send("paper-project", { ...preview, confirm: true })).json();
    assert(project.projectId, project.error);
    assert.equal(project.reused, false);
    const same = await (await send("paper-project", { ...preview, confirm: true })).json();
    assert.equal(same.projectId, project.projectId);
    assert.equal(same.reused, true);
    const blocked = await send("paper-review", preview);
    assert.equal(blocked.status, 403);
    await blocked.body?.cancel();
    const job = await (await send("paper-review", { ...preview, confirm: true })).json();
    assert(job.ticket && job.batch.base);
    assert(job.expiresAt > Date.now() && job.expiresAt <= Date.now() + 15 * 60_000);
    const noConsent = await send("start", { ticket: job.ticket });
    assert.equal(noConsent.status, 403);
    await noConsent.body?.cancel();
    const zip = await send("paper-bundle", { ...preview, confirm: true });
    assert.equal(zip.headers.get("content-type"), "application/zip");
    const archive = await zip.arrayBuffer();
    assert.equal(new TextDecoder().decode(archive.slice(0, 2)), "PK");
    const upload = (body: ArrayBuffer, secret = session, pin = info.manifestSha256, ref = origin) =>
      fetch(origin + "/studio/api/paper-reopen", {
        method: "POST",
        body,
        headers: {
          Origin: ref,
          "X-Study-Request": "1",
          "X-Study-Session": secret,
          "X-Study-Manifest": pin,
          "Content-Type": "application/zip",
        },
      });
    for (
      const [response, code] of [
        [await upload(archive, "invalid"), 403],
        [await upload(archive, session, info.manifestSha256, "https://example.com"), 403],
        [await upload(archive, session, "0".repeat(64)), 400],
        [await upload(archive.slice(0, 200)), 400],
        [await send("paper-reopen", { path: scratch }), 415],
      ] as const
    ) {
      assert.equal(response.status, code);
      await response.body?.cancel();
    }
    const reopened = await (await upload(archive)).json();
    assert.equal(reopened.originalManifestSha256, info.manifestSha256);
    assert.equal(reopened.request.source, "evidence");
    assert.equal(reopened.request.draft, info.draft);
    assert(!("review" in reopened.request));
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
    const imported = await reopenPaper(result.path, r.manifestSha256);
    const detached = await paperPreview(imported.request);
    assert.equal(detached.kind, "evidence");
    assert(!("head" in detached.ledger || "runId" in detached.ledger));
    assert.deepEqual(detached.summary.rounds, r.summary.rounds);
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
