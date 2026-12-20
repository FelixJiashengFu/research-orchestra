// A local stand-in for report workers. Read the committed inputs in each
// worktree and verify that the editor actually receives both reports.
import { strict as assert } from "node:assert";
const prompt = await new Response(Deno.stdin.readable).text();
const task = prompt.match(/# Task ([\w-]+):/)?.[1];
const { manifestSha256: pin } = JSON.parse(
  await Deno.readTextFile("inputs/review.json"),
);
assert(prompt.includes(pin));
assert((await Deno.readTextFile("inputs/manuscript.md")).includes("[R1]"));
const evidence = JSON.parse(await Deno.readTextFile("inputs/evidence.json"));
if (task === "metrics") {
  assert.equal(evidence.rounds[0].observations.length, 6);
  console.log("checked-six-pairs");
} else if (task === "citations") {
  assert.deepEqual(evidence.protocol.sources, ["S1"]);
  console.log("checked-source-catalog");
} else {
  assert.equal(task, "editor");
  assert(
    prompt.includes("checked-six-pairs") &&
      prompt.includes("checked-source-catalog"),
  );
  console.log("combined-both-checks");
}
