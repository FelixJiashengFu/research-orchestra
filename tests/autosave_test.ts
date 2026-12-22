import { strict as assert } from "node:assert";
import { autosave } from "../worker/server/studio/autosave.js";

type Request = {
  id: string;
  kind: string;
  revision: number;
  data: { draft: string };
};

function createQueue(write: (entry: Request) => Promise<Request>) {
  const states: string[] = [];
  const queue = autosave({
    write,
    update(kind?: string) {
      if (kind) states.push(queue.state(kind));
    },
    failed() {},
    committed() {},
  });
  queue.configure(true);
  return { queue, states };
}

Deno.test("an old acknowledgement cannot mark a newer edit as saved", async () => {
  const writes: Request[] = [];
  const first = Promise.withResolvers<void>();
  const { queue, states } = createQueue(async (entry) => {
    writes.push(entry);
    if (writes.length === 1) await first.promise;
    return entry;
  });
  queue.edit("paper", "copy", { draft: "one" });
  const flush = queue.flush();
  queue.edit("paper", "copy", { draft: "two" });
  queue.edit("paper", "copy", { draft: "three" });
  assert.equal(queue.state("paper"), "pending");
  assert.equal(writes.length, 1);
  first.resolve();
  assert(await flush);
  assert.deepEqual(writes.map((w) => w.data.draft), ["one", "three"]);
  assert.equal(writes[0].id, writes[1].id);
  assert(writes[1].revision > writes[0].revision);
  assert.equal(states.filter((s) => s === "saved").length, 1);
  assert.equal(queue.state("paper"), "saved");
  assert(!queue.dirty);
});

Deno.test("failed autosaves retain the input and retry with a newer revision", async () => {
  const writes: Request[] = [];
  const { queue } = createQueue((entry) => {
    writes.push(entry);
    if (writes.length === 1) return Promise.reject(new Error("offline"));
    return Promise.resolve(entry);
  });
  queue.edit("paper", "copy", { draft: "unfinished" });
  assert.equal(await queue.flush(), false);
  assert.equal(queue.state("paper"), "error");
  assert.equal(queue.errors.length, 1);
  assert(queue.dirty);
  assert(await queue.flush());
  assert.equal(writes[1].data.draft, "unfinished");
  assert(writes[1].revision > writes[0].revision);
  assert.equal(queue.errors.length, 0);
  assert.equal(queue.state("paper"), "saved");
  queue.forget(writes[1].id);
  assert.equal(queue.state("paper"), "idle");
});

Deno.test("switching documents preserves pending input and opt-out cancels timers", async () => {
  const writes: Request[] = [];
  const { queue } = createQueue((entry) => {
    writes.push(entry);
    return Promise.resolve(entry);
  });
  queue.edit("paper", "one", { draft: "first" });
  queue.separate("paper");
  queue.edit("paper", "two", { draft: "second" });
  assert(await queue.flush());
  assert.deepEqual(writes.map((w) => w.data.draft), ["first", "second"]);
  assert.notEqual(writes[0].id, writes[1].id);
  queue.edit("paper", "three", { draft: "cancelled" });
  queue.configure(false);
  queue.edit("paper", "four", { draft: "private" });
  assert(await queue.flush());
  queue.configure(true);
  assert(await queue.flush());
  assert.equal(writes.length, 2);
});
