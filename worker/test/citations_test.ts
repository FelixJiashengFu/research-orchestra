import { strict as assert } from "node:assert";
import { bibtex, checkCitations, gbt, sameTitle } from "../server/citations.ts";
import { bibliography, doiOf, doisIn } from "../server/studio/doi.js";

const work = (message: Record<string, unknown>) => ({
  message: {
    type: "journal-article",
    author: [{ family: "Curie", given: "Marie" }],
    "container-title": ["Journal of Tests"],
    published: { "date-parts": [[2020, 3, 1]] },
    volume: "7",
    issue: "2",
    page: "10-19",
    ...message,
  },
});
const crossref: Record<string, unknown> = {
  "10.1234/good": work({ title: ["A <i>careful</i> study of solvers &amp; caches"] }),
  "10.1234/pulled": work({
    title: ["RETRACTED: A bold claim about everything we measured"],
    "updated-by": [
      { DOI: "10.1234/notice", type: "retraction", updated: { "date-parts": [[2021, 5, 6]] }, source: "publisher" },
      { DOI: "10.1234/NOTICE", type: "retraction", updated: { "date-parts": [[2021, 5, 6]] }, source: "retraction-watch" },
    ],
  }),
  "10.1234/fixed": work({
    title: ["Corrected results"],
    "updated-by": [{ DOI: "10.1234/erratum", type: "erratum", updated: { "date-parts": [[2022]] } }],
  }),
  "10.1234/worry": work({
    title: ["Doubtful results"],
    "updated-by": [{ DOI: "10.1234/eoc", type: "expression_of_concern", updated: {} }],
  }),
  "10.1234/notice": work({
    title: ["Retraction: A bold claim about everything we measured"],
    "update-to": [{ DOI: "10.1234/pulled", type: "retraction" }],
  }),
  "10.1234/preprint": work({
    type: "posted-content",
    title: ["An early draft"],
    "container-title": [],
    institution: [{ name: "bioRxiv" }],
    relation: { "is-preprint-of": [{ "id-type": "doi", id: "10.1234/good" }] },
  }),
};
const datacite: Record<string, unknown> = {
  "10.5281/zenodo.1": {
    data: {
      attributes: {
        titles: [{ title: "Raw timings" }],
        creators: [{ name: "The Lab", nameType: "Organizational" }],
        publisher: "Zenodo",
        publicationYear: 2024,
        types: { resourceTypeGeneral: "Dataset" },
      },
    },
  },
};
const agencies: Record<string, unknown> = {
  "10.1234/elsewhere": [{ DOI: "10.1234/elsewhere", RA: "ISTIC" }],
};

const asked: string[] = [];
const registry: typeof fetch = (target, init) => {
  const url = new URL(String(target));
  asked.push(url.href);
  assert.equal(init?.redirect, "error");
  assert.equal(init?.credentials, "omit");
  const doi = decodeURIComponent(url.pathname.replace(/^\/(works|dois|ra)\//, ""));
  if (doi === "10.1234/down") return Promise.resolve(new Response("", { status: 500 }));
  const found = url.host === "api.crossref.org"
    ? crossref[doi]
    : url.host === "api.datacite.org"
    ? datacite[doi]
    : agencies[doi] ?? [{ DOI: doi, status: "DOI does not exist" }];
  return Promise.resolve(found ? Response.json(found) : new Response("", { status: 404 }));
};
const check = async (sources: unknown[]) =>
  (await checkCitations({ sources, allowNetwork: true }, undefined, registry, "2026-01-02")).rows;

Deno.test("each reference gets the verdict its registry supports", async () => {
  const rows = await check([
    { ref: "https://doi.org/10.1234/GOOD", title: "A careful study of solvers & caches", note: "secret note" },
    { ref: "10.1234/good", title: "An unrelated paper on birds" },
    { ref: "10.1234/pulled", title: "A bold claim about everything we measured" },
    { ref: "10.1234/fixed" },
    { ref: "10.1234/worry", title: "Doubtful results" },
    { ref: "10.1234/invented", title: "Sounds plausible" },
    { ref: "10.1234/elsewhere" },
    { ref: "10.1234/down" },
    { ref: "repo:data.csv" },
    { ref: "10.1234/preprint" },
    { ref: "10.5281/zenodo.1" },
    { ref: "10.1234/notice" },
  ]);
  assert.deepEqual(rows.map((r) => r.status), [
    "verified",
    "mismatch",
    "retracted",
    "corrected",
    "concern",
    "missing",
    "registered",
    "unchecked",
    "skipped",
    "found",
    "found",
    "found",
  ]);
  assert.deepEqual(rows[11].notice, { type: "retraction", doi: "10.1234/pulled" });
  // Two sources of one notice count once, and the title still matches.
  assert.deepEqual(rows[2].updates, [{ type: "retraction", doi: "10.1234/notice", date: "2021-05-06" }]);
  assert.equal(rows[2].titleMatches, true);
  assert.equal(rows[9].published, "10.1234/good");
  assert.match(rows[7].detail!, /HTTP 500/);
  const sent = asked.join("\n");
  assert.ok(!/secret|birds|plausible|data\.csv/i.test(decodeURIComponent(sent)), sent);
});

Deno.test("nothing is sent without consent or with a malformed request", async () => {
  const fail = () => {
    throw new Error("Unexpected request");
  };
  const sources = [{ ref: "10.1234/good" }];
  for (
    const bad of [
      { sources },
      { sources, allowNetwork: "true" },
      { sources: [], allowNetwork: true },
      { sources: [{}], allowNetwork: true },
      { sources: Array(61).fill(sources[0]), allowNetwork: true },
      { sources, allowNetwork: true, manuscript: "text" },
    ]
  ) await assert.rejects(() => checkCitations(bad, undefined, fail));
  await assert.rejects(() =>
    checkCitations({ sources, allowNetwork: true }, AbortSignal.abort(), fail)
  );
});

Deno.test("titles match across case, markup, punctuation and subtitles", () => {
  for (
    const [a, b] of [
      ["Attention is all you need", "Attention Is All You Need"],
      ["Deep residual learning for image recognition", "Deep Residual Learning for Image Recognition."],
      ["The effect of α-synuclein on neurons", "The effect of alpha-synuclein on neurons"],
      ["Schrödinger operators", "Schrodinger operators"],
      ["A long enough main title here", "A long enough main title here: with a subtitle"],
      ["氮气氛围下钙钛矿薄膜的稳定性", "氮气氛围下钙钛矿薄膜的稳定性研究"],
    ]
  ) assert.ok(sameTitle(a, b), a);
  for (
    const [a, b] of [
      ["Deep learning", "Deep learning for protein structure prediction"],
      ["Nanometre-scale thermometry in a living cell", "Deep learning"],
      ["", ""],
      ["!!!", "???"],
    ]
  ) assert.ok(!sameTitle(a, b), a);
});

Deno.test("reference text escapes BibTeX and follows GB/T 7714", () => {
  const base = {
    type: "journal-article",
    titles: ["Costs of 50% & more in DNA_x {braces}"],
    authors: [
      { family: "van der Berg", given: "Jan-Peter" },
      { family: "李", given: "四" },
      { family: "Doe", given: "AB" },
      { family: "Roe", given: "C." },
    ],
    container: "J. Tests",
    publisher: "Press",
    date: "2020-03-01",
    volume: "7",
    issue: "2",
    pages: "10-19",
  };
  const entry = bibtex(base, "10.1234/x_y", "key");
  assert.match(entry, /title = \{Costs of 50\\% \\& more in \{DNA\\_x\} \\\{braces\\\}\}/);
  assert.match(entry, /author = \{van der Berg, Jan-Peter and 李, 四 and Doe, AB and Roe, C\.\}/);
  assert.match(entry, /pages = \{10--19\}/);
  assert.equal(
    gbt(base, "10.1234/x_y", "2026-01-02"),
    "VAN DER BERG J P, 李四, DOE A B, et al. Costs of 50% & more in DNA_x {braces}[J]. " +
      "J. Tests, 2020, 7(2): 10-19. DOI: 10.1234/x_y.",
  );
  assert.equal(
    gbt({ ...base, type: "preprint", authors: base.authors.slice(1, 2) }, "10.1/x", "2026-01-02"),
    "李四. Costs of 50% & more in DNA_x {braces}[EB/OL]. (2020-03-01)[2026-01-02]. https://doi.org/10.1/x.",
  );
  const rows = Array(3).fill({ key: "key", bibtex: entry });
  assert.deepEqual(
    [...bibliography(rows).matchAll(/@article\{(\w+),/g)].map((m) => m[1]),
    ["key", "keya", "keyb"],
  );
});

Deno.test("DOIs are found in prose without swallowing punctuation", () => {
  assert.deepEqual(
    doisIn(
      "See (10.1016/S0140-6736(97)11096-0), [x](https://doi.org/10.1038/nature12373). " +
        "同时参考10.1021/ja00001a001。arXiv: https://arxiv.org/abs/1706.03762v5, again doi:10.1038/NATURE12373; v10.5/3.",
    ),
    [
      "10.1016/s0140-6736(97)11096-0",
      "10.1038/nature12373",
      "10.1021/ja00001a001",
      "10.48550/arxiv.1706.03762",
    ],
  );
  assert.equal(doiOf("https://arxiv.org/pdf/hep-th/9901001v2.pdf"), "10.48550/arxiv.hep-th/9901001");
  assert.equal(doiOf("https://example.org/10.1038/nature12373"), null);
});
