import { strict as assert } from "node:assert";
import { join } from "node:path";

const root = Deno.makeTempDirSync({ prefix: "orchestra-drafts-" });
const folder = join(root, "drafts");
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
    code = 200,
    overrides: Record<string, string> = {},
  ) {
    const response = await fetch(url.origin + "/studio/api/draft-" + op, {
      method: "POST",
      headers: {
        "Origin": url.origin,
        "X-Study-Request": "1",
        "X-Study-Session": secret,
        "Content-Type": "application/json",
        ...overrides,
      },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, code, result.error ?? op);
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (code !== 200) assert(!JSON.stringify(result).includes(root));
    return result;
  };
}

const design = {
  kind: "design",
  name: "研究设计",
  data: {
    goal: "保留\n原文",
    hypothesis: "",
    rounds: "2",
    budget: "",
    sources: [{ kind: "paper", ref: "https://example.org" }],
    inputs: [{ name: "comparison.csv", kind: "dataset", text: "Private contents" }],
    table: { metric: "Quality" },
  },
  confirm: true,
};
const table = {
  kind: "compare",
  name: "Incomplete",
  data: { csv: "x,y\n1,", metric: "", unit: "", direction: "minimize", kind: "edited" },
  confirm: true,
};
const paper = {
  kind: "paper",
  name: "Original",
  data: { source: "demo", language: "en", goal: "", draft: "Text", venue: "acl" },
  confirm: true,
};

Deno.test("studio draft copies are explicit, private and survive a fresh launch", async () => {
  try {
    const send = await session();
    for (const op of ["list", "read", "save", "delete"]) {
      await send(op, design, 403, { "X-Study-Session": "not-the-secret" });
      await send(op, design, 403, { Origin: "https://example.org" });
    }
    await send("save", { ...design, confirm: false }, 403);
    assert.deepEqual(await send("list"), { drafts: [] });
    assert.throws(() => Deno.lstatSync(folder), Deno.errors.NotFound);
    for (
      const bad of [
        { ...design, name: " " },
        { ...design, name: "字".repeat(101) },
        { ...design, kind: "unknown" },
        { ...design, ticket: "test" },
        { ...design, data: { ...design.data, inputs: [null] } },
        { ...table, data: { ...table.data, metric: 0 } },
        ...["manifestSha256", "confirm", "ticket", "review", "prepared"].map((key) => ({
          ...paper,
          data: { ...paper.data, [key]: "test" },
        })),
      ]
    ) {
      await send("save", bad, 400);
    }
    await send("save", {
      ...table,
      data: { ...table.data, csv: "x".repeat(8 * 1024 * 1024) },
    }, 413);
    const first = await send("save", design);
    assert.deepEqual(Object.keys(first).sort(), ["id", "kind", "name", "savedAt"]);
    assert(Number.isSafeInteger(first.savedAt));
    assert.equal(first.name, design.name);
    assert.equal(first.kind, design.kind);
    const other = await send("save", { ...design, data: { ...design.data, goal: "New" } });
    assert.notEqual(first.id, other.id);
    const edited = await send("save", table);
    const text = await send("save", paper);
    const path = join(folder, first.id + ".jsonl");
    if (Deno.build.os !== "windows") {
      assert.equal(Deno.statSync(folder).mode! & 0o777, 0o700);
      assert.equal(Deno.statSync(path).mode! & 0o777, 0o600);
    }

    await shutdownPanel();
    const restart = await session();
    const { drafts } = await restart("list");
    assert.equal(drafts.length, 4);
    assert(!JSON.stringify(drafts).includes("Private contents"));
    for (let i = 1; i < drafts.length; ++i) assert(drafts[i - 1].savedAt >= drafts[i].savedAt);
    for (const [meta, input] of [[first, design], [edited, table], [text, paper]]) {
      assert.deepEqual(await restart("read", { id: meta.id }), { ...meta, data: input.data });
    }
    await restart("delete", { id: first.id }, 403);
    await restart("delete", { id: "../other", confirm: true }, 400);
    await restart("read", { id: path }, 400);
    assert.equal((await restart("read", { id: first.id })).data.goal, design.data.goal);
    if (Deno.build.os !== "windows") {
      const fake = crypto.randomUUID();
      Deno.symlinkSync(path, join(folder, fake + ".jsonl"));
      await restart("read", { id: fake }, 400);
      await restart("delete", { id: fake, confirm: true }, 400);
      assert.equal((await restart("list")).drafts.length, 4);
    }
    assert.deepEqual(await restart("delete", { id: first.id, confirm: true }), { deleted: true });
    await restart("read", { id: first.id }, 400);
    assert.equal((await restart("read", { id: other.id })).data.goal, "New");

    const papers = [
      { source: "run", runId: "example", head: "abc" },
      { source: "table", table: { csv: "An incomplete table" } },
      { source: "evidence", evidence: { rounds: [] } },
    ];
    for (const source of papers) {
      const data = { ...paper.data, ...source };
      const header = await restart("save", { ...paper, data });
      assert.deepEqual((await restart("read", { id: header.id })).data, data);
    }
    // Parallel saves must never reuse a file even with identical names.
    const copies = await Promise.all(Array.from({ length: 24 }, () => restart("save", table)));
    assert.equal(new Set(copies.map((copy) => copy.id)).size, 24);
    const limit = await restart("save", paper, 400);
    assert.match(limit.error, /30/);
    assert.equal((await restart("list")).drafts.length, 30);
    assert.equal((await restart("read", { id: other.id })).data.goal, "New");
    await restart("delete", { id: other.id, confirm: true });
    await restart("save", paper);
    assert.equal((await restart("list")).drafts.length, 30);
    if (Deno.build.os !== "windows") {
      Deno.renameSync(folder, join(root, "original"));
      Deno.symlinkSync(join(root, "original"), folder);
      await restart("list", {}, 400);
      await restart("save", paper, 400);
      await restart("read", { id: text.id }, 400);
    }
  } finally {
    await shutdownPanel();
    Deno.removeSync(root, { recursive: true });
  }
});
