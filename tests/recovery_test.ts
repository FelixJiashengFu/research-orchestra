import { strict as assert } from "node:assert";
import { join } from "node:path";

const root = Deno.makeTempDirSync({ prefix: "orchestra-recovery-" });
const folder = join(root, "recovery");
Deno.env.set("DS_WORKERS_HOME", root);
Deno.env.set("DS_WORKERS_DEPTH", "0");
Deno.env.set("DS_WORKERS_NESTED", "off");
const { openStudio, shutdownPanel } = await import("../worker/server/panel.ts");

async function session() {
  const url = new URL((await openStudio(false)).url);
  const secret = new URLSearchParams(url.hash.slice(1)).get("session")!;
  return async function send(
    op: string,
    data: unknown = {},
    status: number | number[] = 200,
    overrides: Record<string, string> = {},
  ) {
    const response = await fetch(url.origin + "/studio/api/" + op, {
      method: "POST",
      headers: {
        Origin: url.origin,
        "X-Study-Session": secret,
        "X-Study-Request": "1",
        "Content-Type": "application/json",
        ...overrides,
      },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert([status].flat().includes(response.status), op + " " + response.status + " " + result.error);
    if (!response.ok) assert(!JSON.stringify(result).includes(root));
    return result;
  };
}

const quick = { kind: "quick", name: "Question", data: { goal: "Private study" } };
const math = {
  kind: "math",
  name: "Problem",
  data: { question: "未创建课题", mode: "v3", parallel: "3", model: "", pack: "" },
};
const paper = {
  kind: "paper",
  name: "Draft",
  data: { source: "demo", language: "en", goal: "Goal", draft: "My paper", venue: "acl" },
};

Deno.test("autosave isolates recoverable inputs, orders writes and persists opt-out across launches", async () => {
  try {
    const send = await session();
    for (const op of ["list", "read", "save", "delete", "settings"]) {
      await send("recovery-" + op, {}, 403, { "X-Study-Session": "bad" });
      await send("recovery-" + op, {}, 403, { Origin: "https://example.org" });
    }
    await send("recovery-settings", { enabled: false }, 403);
    assert.deepEqual(await send("recovery-list"), { drafts: [], enabled: true });
    assert.throws(() => Deno.lstatSync(folder), Deno.errors.NotFound);

    for (const entry of [quick, math]) await send("draft-save", { ...entry, confirm: true }, 400);
    const { id } = await send("draft-save", { ...paper, confirm: true });
    // Deliberately use the same UUID in each namespace.
    const version = (revision: number) => ({
      ...quick,
      id,
      revision,
      data: { goal: "Private " + revision },
    });
    const first = await send("recovery-save", version(3));
    assert.equal(first.id, id);
    assert.equal(first.revision, 3);
    assert.equal((await send("draft-read", { id })).data.draft, paper.data.draft);
    assert.deepEqual(await send("recovery-list"), { enabled: true, drafts: [first] });
    assert(!("data" in first));
    for (
      const bad of [
        { ...version(4), id: "../drafts" },
        { ...version(4), name: " " },
        { ...version(4), ticket: "test" },
        { ...version(4), data: { ...quick.data, confirm: true } },
        { ...version(4), ...math, data: { ...math.data, projectId: "no" } },
        version(-1),
        version(0),
        version(1.1),
        version(Number.MAX_SAFE_INTEGER + 1),
      ]
    ) await send("recovery-save", bad, 400);
    await send("recovery-save", { ...version(4), ...paper }, 409);
    await send("recovery-save", version(3), 409);
    await send("recovery-save", version(2), 409);
    await send("recovery-save", { ...version(4), data: { goal: "x".repeat(8 * 1024 * 1024) } }, 413);
    assert.deepEqual(await send("recovery-read", { id }), { ...first, data: version(3).data });

    await Promise.all([6, 4, 8, 5, 7, 8].map((n) => send("recovery-save", version(n), [200, 409])));
    const latest = await send("recovery-read", { id });
    assert.equal(latest.revision, 8);
    assert.deepEqual(latest.data, version(8).data);
    await send("recovery-delete", { id, revision: 8 }, 403);
    await send("recovery-delete", { id, confirm: true }, 400);
    await send("recovery-delete", { id, revision: 7, confirm: true }, 409);
    const problem = await send("recovery-save", { ...math, id: crypto.randomUUID(), revision: 1 });
    assert.deepEqual(await send("recovery-settings", { enabled: false, confirm: true }), {
      enabled: false,
    });
    await shutdownPanel();

    const reopen = await session();
    const list = await reopen("recovery-list");
    assert.equal(list.enabled, false);
    assert.equal(list.drafts.length, 2);
    assert(list.drafts[0].savedAt >= list.drafts[1].savedAt);
    assert(!JSON.stringify(list).includes("Private"));
    await reopen("recovery-save", version(9), 403);
    assert.deepEqual(await reopen("recovery-read", { id }), latest);
    assert.deepEqual(await reopen("recovery-read", { id: problem.id }), { ...problem, data: math.data });
    assert.deepEqual(await reopen("recovery-delete", { id, revision: 8, confirm: true }), {
      deleted: true,
    });
    assert.deepEqual((await reopen("draft-read", { id })).data, paper.data);
    await reopen("recovery-read", { id }, 400);

    const path = join(folder, problem.id + ".jsonl");
    if (Deno.build.os !== "windows") {
      assert.equal(Deno.statSync(folder).mode! & 0o777, 0o700);
      for (const file of [path, join(folder, ".disabled"), join(folder, ".lock")]) {
        assert.equal(Deno.statSync(file).mode! & 0o777, 0o600);
      }
    }
    await reopen("recovery-settings", { enabled: true, confirm: true });
    if (Deno.build.os !== "windows") {
      if (Deno.uid() !== 0) {
        // Real filesystem write failure must leave the prior revision recoverable.
        const before = Deno.readFileSync(path);
        Deno.chmodSync(folder, 0o500);
        try {
          await reopen("recovery-save", { ...math, id: problem.id, revision: 2 }, 400);
          assert.deepEqual(Deno.readFileSync(path), before);
        } finally {
          Deno.chmodSync(folder, 0o700);
        }
      }
      Deno.symlinkSync(path, join(folder, id + ".jsonl"));
      await reopen("recovery-save", version(10), 400);
      await reopen("recovery-delete", { id, revision: 1, confirm: true }, 400);
      assert.deepEqual((await reopen("recovery-read", { id: problem.id })).data, math.data);
    }
    // At capacity, newer revisions may replace their own entry. No other copy is evicted.
    const batch = await Promise.all(
      Array.from(
        { length: 30 },
        () => reopen("recovery-save", { ...paper, id: crypto.randomUUID(), revision: 1 }, [200, 400]),
      ),
    );
    assert.equal(batch.filter((result) => /30/.test(result.error)).length, 1);
    await reopen("recovery-save", { ...math, id: problem.id, revision: 2 });
    assert.equal((await reopen("recovery-list")).drafts.length, 30);
    assert.equal((await reopen("draft-list")).drafts.length, 1);
    await reopen("draft-save", { ...paper, confirm: true });
    assert.equal((await reopen("draft-list")).drafts.length, 2);
    assert(!(Array.from(Deno.readDirSync(folder)).some((item) => item.name.startsWith(".saving-"))));
  } finally {
    await shutdownPanel();
    Deno.removeSync(root, { recursive: true });
  }
});
