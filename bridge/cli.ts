// The CLI is the only adapter that accepts local input/output paths.
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import {
  packagePaper,
  paperPreview,
  paperVenues,
  reopenPaper,
  saveProject,
  verifyPaper,
} from "../worker/server/paper.ts";
import { checkCitations } from "../worker/server/citations.ts";
import type { Row } from "../worker/server/rpc.ts";
import { bibliography, doisIn } from "../worker/server/studio/doi.js";

const help = `Research Orchestra · local paper tools

deno task paper demo [--venue cvpr2025] [--output study.zip]
deno task paper table --input pairs.csv --metric time --unit ms --direction minimize
deno task paper evidence --input worker/examples/research-evidence.json
deno task paper reopen --input study.zip [--source-manifest SHA256]
deno task paper run --run-id RUN_ID --head MANUSCRIPT_SHA
deno task paper venues
deno task verify --input study.zip [--manifest SHA256]
deno task paper cite --input manuscript.md --allow-network [--bib NEW.bib]

For any paper source, add --draft manuscript.md, --goal "Question", --language en,
--venue TEMPLATE, --json for the full preview or --output NEW.zip to
export a verified snapshot. Add --manifest SHA256 to require a prior preview.
Use --save-project --manifest SHA256 to store checked inputs in Studio.
Reopening verifies the original ZIP, recomputes each round, and treats the
draft as imported evidence. --manifest always pins the new preview.
cite looks up every DOI and arXiv link in a text file at Crossref, DataCite or
doi.org. It sends only the DOIs and exits with status 1 for missing or
retracted works. Everything else stays offline, without writing models or
worker dispatch.`;

function required(value: string | undefined, option: string) {
  if (!value?.trim()) throw new Error("Missing --" + option);
  return value;
}

async function read(path: string, bytes: number) {
  const stat = await Deno.lstat(path);
  if (!stat.isFile || stat.size > bytes) {
    throw new Error("Expected a regular file up to " + bytes + " bytes");
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    await Deno.readFile(path),
  );
}
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

const verdicts = {
  verified: "OK",
  found: "FOUND",
  mismatch: "TITLE DIFFERS",
  corrected: "OK, CORRECTED",
  concern: "EXPRESSION OF CONCERN",
  retracted: "RETRACTED",
  missing: "DOES NOT EXIST",
  registered: "REGISTERED, NO METADATA",
  unchecked: "NOT CHECKED",
  skipped: "NOT A DOI",
};

async function cite(v: { input?: string; bib?: string; json?: boolean; "allow-network"?: boolean }) {
  const dois = doisIn(await read(required(v.input, "input"), 1_048_576));
  if (!dois.length) throw new Error("No DOI or arXiv link found in this file");
  if (!v["allow-network"]) {
    throw new Error(`Found ${dois.length} DOIs. Add --allow-network to send them to Crossref, DataCite and doi.org`);
  }
  const rows = [];
  for (let i = 0; i < dois.length; i += 60) {
    const sources = dois.slice(i, i + 60).map((ref: string) => ({ ref }));
    rows.push(...(await checkCitations({ sources, allowNetwork: true })).rows);
  }
  if (v.bib) await Deno.writeTextFile(v.bib, bibliography(rows), { createNew: true });
  if (v.json) print(rows);
  else {
    for (const row of rows) {
      console.log([verdicts[row.status], row.doi, row.title, row.byline, row.detail].filter(Boolean).join(" | "));
    }
  }
  if (rows.some((row) => ["missing", "retracted"].includes(row.status))) Deno.exitCode = 1;
}

async function main() {
  const str = { type: "string" } as const;
  const { values: v, positionals } = parseArgs({
    args: Deno.args,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      input: str,
      output: str,
      manifest: str,
      "source-manifest": str,
      metric: str,
      unit: str,
      direction: str,
      venue: str,
      draft: str,
      language: str,
      goal: str,
      "run-id": str,
      "save-project": { type: "boolean" },
      head: str,
      "allow-network": { type: "boolean" },
      bib: str,
    },
  });
  if (v.help || !positionals.length) return console.log(help);
  if (positionals.length !== 1) throw new Error(help);
  const [source] = positionals;
  if (source !== "reopen" && v["source-manifest"] !== undefined) {
    throw new Error("--source-manifest requires reopen");
  }
  if (source === "verify") {
    return print(
      await verifyPaper(resolve(required(v.input, "input")), v.manifest),
    );
  }
  if (source === "venues") return print(paperVenues());
  if (source === "cite") return await cite(v);
  if (v["allow-network"] || v.bib) throw new Error("--allow-network and --bib require cite");
  if (!["demo", "table", "evidence", "run", "reopen"].includes(source)) {
    throw new Error(help);
  }
  const data: Row = { source, venue: v.venue, goal: v.goal, language: v.language };
  if (v.input && !["table", "evidence", "reopen"].includes(source)) {
    throw new Error("This source does not take --input");
  }
  let originalManifestSha256: string | undefined;
  if (source === "reopen") {
    const opened = await reopenPaper(
      resolve(required(v.input, "input")),
      v["source-manifest"],
    );
    originalManifestSha256 = opened.originalManifestSha256;
    Object.assign(data, opened.request, {
      venue: v.venue ?? opened.request.venue,
      goal: v.goal ?? opened.request.goal,
    });
  }
  if (source === "table") {
    data.table = {
      csv: await read(required(v.input, "input"), 1_000_000),
      metric: required(v.metric, "metric"),
      unit: required(v.unit, "unit"),
      direction: required(v.direction, "direction"),
    };
  }
  if (source === "evidence") {
    data.evidence = JSON.parse(
      await read(required(v.input, "input"), 4_194_304),
    );
  }
  if (source === "run") {
    Object.assign(data, {
      runId: required(v["run-id"], "run-id"),
      head: required(v.head, "head"),
    });
  }
  if (v.draft) data.draft = await read(v.draft, 1_048_576);
  if (v["save-project"]) {
    if (v.output) throw new Error("Use --output or --save-project separately");
    return print(
      await saveProject({
        ...data,
        manifestSha256: required(v.manifest, "manifest"),
        confirm: true,
      }),
    );
  }
  const report = await paperPreview(data);
  if (v.manifest && v.manifest !== report.manifestSha256) {
    throw new Error("Preview differs from the specified manifest");
  }
  if (v.output) {
    if (!v.output.toLowerCase().endsWith(".zip")) {
      throw new Error("--output expects a new .zip file");
    }
    const bytes = await packagePaper({
      ...data,
      manifestSha256: report.manifestSha256,
      confirm: true,
    });
    await Deno.writeFile(v.output, bytes, { createNew: true, mode: 0o600 });
  }
  if (v.json) return print({ ...report, originalManifestSha256 });
  console.log(report.draft);
  print({
    kind: report.kind,
    venue: report.venue,
    issues: report.issues,
    review: report.review.plan.waves,
    manifestSha256: report.manifestSha256,
    originalManifestSha256,
    verifiedBundle: v.output,
  });
}
try {
  await main();
} catch (e) {
  console.error(e instanceof Error ? e.message : "Research Orchestra failed");
  Deno.exitCode = 1;
}
