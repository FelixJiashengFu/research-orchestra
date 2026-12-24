// Check supplied references against the registries that issued their DOIs.
// Only the DOI itself leaves this computer. Titles, notes and manuscripts are
// compared locally, and nothing here follows a link from a response.
import { readJson } from "./http.ts";
import { list, object, type Row } from "./rpc.ts";
import { doiOf } from "./studio/doi.js";

export type CitationStatus =
  | "verified"
  | "found"
  | "mismatch"
  | "corrected"
  | "concern"
  | "retracted"
  | "missing"
  | "registered"
  | "unchecked"
  | "skipped";

interface Author {
  family?: string;
  given?: string;
  name?: string;
}
interface Work {
  type: string;
  titles: string[];
  authors: Author[];
  container: string;
  publisher: string;
  date: string;
  volume: string;
  issue: string;
  pages: string;
}
export interface CheckedCitation {
  ref: string;
  status: CitationStatus;
  doi?: string;
  registry?: string;
  title?: string;
  /** Null when no title was supplied for comparison. */
  titleMatches?: boolean | null;
  byline?: string;
  updates?: { type: string; doi: string; date: string }[];
  /** This DOI is itself a notice about another work. */
  notice?: { type: string; doi: string };
  /** The journal version of a preprint. */
  published?: string;
  detail?: string;
  key?: string;
  bibtex?: string;
  gbt?: string;
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
};
function plain(value: unknown, limit = 600) {
  if (typeof value !== "string") return "";
  return value.slice(0, 8000)
    .replace(/<\/?[a-z][^<>]{0,200}>/gi, "")
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (raw, dec, hex, name) => {
      if (name) return entities[name.toLowerCase()] ?? raw;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .toWellFormed()
    // deno-lint-ignore no-control-regex
    .replace(/[\s\x00-\x1f\x7f]+/g, " ").trim().slice(0, limit);
}
const texts = (value: unknown) =>
  (Array.isArray(value) ? value : []).map((v) => plain(v)).filter(Boolean);
const first = (value: unknown) => Array.isArray(value) ? value[0] : undefined;

const greek: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  π: "pi",
  σ: "sigma",
  ω: "omega",
};
// Publishers prefix the title of a retracted work. "Retraction:" is different.
// It titles the notice, which is itself a valid publication.
const flagged = /^\s*(?:retracted(?: article)?|withdrawn)\s*[:：-]\s*/i;
function comparable(title: string) {
  return plain(title).replace(flagged, "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[α-ω]/g, (c) => greek[c] ?? c).replace(/[^\p{L}\p{N}]+/gu, "");
}
/** Same work despite case, punctuation, markup or an omitted subtitle. */
export function sameTitle(a: string, b: string) {
  const [x, y] = [comparable(a), comparable(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  const cjk = /\p{Script=Han}/u.test(short);
  if (short.length >= (cjk ? 8 : 24) && long.startsWith(short)) return true;
  const pairs = new Map<string, number>();
  for (let i = 1; i < x.length; i++) {
    const pair = x.slice(i - 1, i + 1);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 1; i < y.length; i++) {
    const pair = y.slice(i - 1, i + 1), left = pairs.get(pair) ?? 0;
    if (left) {
      shared++;
      pairs.set(pair, left - 1);
    }
  }
  return 2 * shared / (x.length + y.length - 2) >= 0.88;
}

const pad = (n: unknown) => String(n).padStart(2, "0");
function dateOf(parts: unknown) {
  const values = first(object(parts)["date-parts"]);
  if (!Array.isArray(values) || !Number.isInteger(values[0]) || values[0] < 1000) return "";
  return [values[0], ...values.slice(1, 3).filter(Number.isInteger).map(pad)].join("-");
}

function crossrefWork(m: Row): Work {
  const title = texts(m.title)[0] ?? "", subtitle = texts(m.subtitle)[0];
  const repeated = subtitle && comparable(title).includes(comparable(subtitle));
  return {
    type: m.type === "posted-content" ? "preprint" : plain(m.type) || "other",
    titles: [
      title && subtitle && !repeated ? title + ": " + subtitle : title,
      title,
      ...texts(m["original-title"]),
    ].filter(Boolean),
    authors: list(m.author).slice(0, 200).map((a) => ({
      family: plain(a.family, 120),
      given: plain(a.given, 120),
      name: plain(a.name, 200),
    })),
    container: texts(m["container-title"])[0] ?? plain(first(m.institution)?.name),
    publisher: plain(m.publisher),
    date: dateOf(m["published-print"]) || dateOf(m.published) || dateOf(m.issued),
    volume: plain(m.volume, 40),
    issue: plain(m.issue, 40),
    pages: plain(m.page, 60) || plain(m["article-number"], 60),
  };
}

const dataciteTypes: Record<string, string> = {
  Dataset: "dataset",
  Software: "software",
  Preprint: "preprint",
  JournalArticle: "journal-article",
  ConferencePaper: "proceedings-article",
  Dissertation: "dissertation",
  Report: "report",
  Book: "book",
  BookChapter: "book-chapter",
};
function dataciteWork(a: Row): Work {
  const container = object(a.container);
  const issued = list(a.dates).find((d) => d.dateType === "Issued")?.date;
  const pages = [plain(container.firstPage, 30), plain(container.lastPage, 30)].filter(Boolean);
  const publisher = plain(a.publisher) || plain(object(a.publisher).name);
  return {
    type: dataciteTypes[String(object(a.types).resourceTypeGeneral)] ??
      (publisher === "arXiv" ? "preprint" : "other"),
    titles: list(a.titles).map((t) => plain(t.title)).filter(Boolean),
    authors: list(a.creators).slice(0, 200).map((c) =>
      c.nameType === "Organizational" ? { name: plain(c.name, 200) } : {
        family: plain(c.familyName, 120),
        given: plain(c.givenName, 120),
        name: plain(c.name, 200),
      }
    ),
    container: plain(container.title),
    publisher,
    date: typeof issued === "string" && /^\d{4}(-\d\d){0,2}$/.test(issued)
      ? issued
      : Number.isInteger(a.publicationYear)
      ? String(a.publicationYear)
      : "",
    volume: plain(container.volume, 40),
    issue: plain(container.issue, 40),
    pages: [...new Set(pages)].join("-"),
  };
}

const han = /\p{Script=Han}/u;
const year = (work: Work) => work.date.slice(0, 4);

const special: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};
const tex = (value: string) => value.replace(/[&%$#_{}\\~^]/g, (c) => special[c] ?? "\\" + c);
const bibTypes: Record<string, [string, string?]> = {
  "journal-article": ["article", "journal"],
  "proceedings-article": ["inproceedings", "booktitle"],
  "book-chapter": ["incollection", "booktitle"],
  book: ["book"],
  monograph: ["book"],
  dissertation: ["phdthesis"],
  report: ["techreport"],
};

export function citationKey(work: Work) {
  const ascii = (s: string) =>
    s.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toLowerCase().slice(0, 24);
  const author = work.authors[0];
  const skip = new Set(["a", "an", "the", "on", "of", "in", "for", "to", "and"]);
  const word = plain(work.titles[0]).replace(flagged, "").split(/\s+/).map(ascii).find((w) => w && !skip.has(w)) ?? "";
  return (ascii(author?.family || author?.name || "") || "ref") + year(work) + word;
}

export function bibtex(work: Work, doi: string, key = citationKey(work)) {
  const [type, container] = bibTypes[work.type] ?? ["misc"];
  // Styles lowercase titles. Protect words such as SARS-CoV-2, DNA and pH.
  const title = tex(work.titles[0]).split(" ").map((word) => /^.+\p{Lu}/u.test(word) ? "{" + word + "}" : word)
    .join(" ");
  const fields: [string, string][] = [
    [
      "author",
      work.authors.map((a) =>
        a.family ? tex(a.family) + (a.given ? ", " + tex(a.given) : "") : "{" + tex(a.name ?? "") + "}"
      ).filter((name) => name !== "{}").join(" and "),
    ],
    ["title", title],
    [container ?? "howpublished", container || type === "misc" ? tex(work.container || work.publisher) : ""],
    [{ phdthesis: "school", techreport: "institution" }[type] ?? "publisher", type === "article" || type === "misc" ? "" : tex(work.publisher)],
    ["year", year(work)],
    ["volume", tex(work.volume)],
    ["number", tex(work.issue)],
    ["pages", tex(work.pages).replace(/(?<=[\w.])\s*[-–—]\s*(?=\w)/, "--")],
    ["doi", doi],
  ];
  return "@" + type + "{" + key + ",\n" +
    fields.filter(([, value]) => value).map(([name, value]) => `  ${name} = {${value}}`).join(",\n") + "\n}";
}

/** GB/T 7714—2015, numeric style. Three authors, then 等 or et al. */
export function gbt(work: Work, doi: string, today: string) {
  const names = work.authors.map(({ family, given, name }) => {
    if (!family) return name ?? "";
    if (han.test(family)) return family + (given ?? "");
    // Older records hold bare initials, such as "AJ" for "A. J.".
    const initials = (given ?? "").split(/[\s.\-‐]+/).filter(Boolean)
      .flatMap((part) => /^\p{Lu}{2,3}$/u.test(part) ? [...part] : [part[0].toUpperCase()]);
    return [family.toUpperCase(), ...initials].join(" ");
  }).filter(Boolean);
  const more = names.length > 3 ? (han.test(names[0]) ? ", 等" : ", et al") : "";
  const author = names.slice(0, 3).join(", ") + more;
  const title = work.titles[0], link = "https://doi.org/" + doi;
  const lead = author ? author + ". " : "";
  const pages = work.pages ? ": " + work.pages : "";
  const imprint = [work.publisher, year(work)].filter(Boolean).join(", ");
  const tail = ". DOI: " + doi + ".";
  switch (work.type) {
    case "journal-article": {
      const number = work.volume + (work.issue ? "(" + work.issue + ")" : "");
      return lead + title + "[J]. " + [work.container, year(work), number].filter(Boolean).join(", ") +
        pages + tail;
    }
    case "proceedings-article":
      return lead + title + "[C]//" + work.container + ". " + imprint + pages + tail;
    case "book-chapter":
      return lead + title + "[M]//" + work.container + ". " + imprint + pages + tail;
    case "book":
    case "monograph":
      return lead + title + "[M]. " + imprint + tail;
    case "dissertation":
      return lead + title + "[D]. " + imprint + tail;
    case "report":
      return lead + title + "[R]. " + imprint + tail;
    case "dataset":
      return lead + title + "[DS/OL]. " + imprint + "[" + today + "]. " + link + ".";
    case "software":
      return lead + title + "[CP/OL]. " + imprint + "[" + today + "]. " + link + ".";
    default:
      return lead + title + "[EB/OL]. " + (work.date ? "(" + work.date + ")" : "") + "[" + today + "]. " +
        link + ".";
  }
}

function byline(work: Work) {
  const names = work.authors.map((a) => a.family || a.name || "").filter(Boolean);
  return [
    names.slice(0, 3).join(", ") + (names.length > 3 ? (han.test(names[0]) ? " 等" : " et al.") : ""),
    work.container || work.publisher,
    year(work),
  ].filter(Boolean).join(" · ");
}

class Unavailable extends Error {}

// Crossref's public pool allows five single-record requests a second, one at
// a time. Every check in this process shares the same queue.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => {}).then(() => new Promise((done) => setTimeout(done, 210)));
  return next;
}

async function get(url: string, request: typeof fetch, signal?: AbortSignal): Promise<Row | null> {
  let failure = "unavailable";
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(12_000);
    let wait = 400;
    try {
      const response = await request(url, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: "error",
        credentials: "omit",
        headers: {
          Accept: "application/json",
          "User-Agent": "Research-Orchestra/0.7 (public metadata)",
        },
      });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (response.ok) {
        const body = await readJson(response.body, 4_000_000);
        return Array.isArray(body) ? object(body[0]) : object(body);
      }
      await response.body?.cancel();
      failure = "HTTP " + response.status;
      if (response.status === 429) wait = Number(response.headers.get("retry-after")) * 1000 || 1500;
      else if (response.status < 500) break;
      if (wait > 5000) break;
    } catch {
      signal?.throwIfAborted();
      failure = timeout.aborted ? "timed out" : "unavailable";
    }
    if (!attempt) await new Promise((done) => setTimeout(done, wait));
  }
  throw new Unavailable(new URL(url).host + " " + failure);
}

const path = (doi: string) => doi.split("/").map(encodeURIComponent).join("%2F");
const dataciteFirst = /^10\.(?:48550|5281|6084|5061|17632|7910|6073|18452)\//;

async function lookup(doi: string, request: typeof fetch, signal?: AbortSignal) {
  const crossref = () => inTurn(() => get("https://api.crossref.org/works/" + path(doi), request, signal));
  const datacite = () => get("https://api.datacite.org/dois/" + path(doi), request, signal);
  const order = dataciteFirst.test(doi)
    ? [["DataCite", datacite], ["Crossref", crossref]] as const
    : [["Crossref", crossref], ["DataCite", datacite]] as const;
  const failures: Unavailable[] = [];
  for (const [registry, load] of order) {
    try {
      const body = await load();
      if (body) return { registry, body };
    } catch (e) {
      if (!(e instanceof Unavailable)) throw e;
      failures.push(e);
    }
  }
  // Neither index lists it. The DOI system itself decides whether it exists.
  const agency = await get("https://doi.org/ra/" + path(doi), request, signal);
  if (typeof agency?.RA === "string") {
    if (failures.length) throw failures[0];
    return { registry: plain(agency.RA, 60), body: null };
  }
  if (/does not exist|invalid/i.test(String(agency?.status))) return null;
  throw failures[0] ?? new Unavailable("doi.org unavailable");
}

const kinds = (value: unknown) => plain(value, 60).toLowerCase().replace(/[\s-]+/g, "_");
const withdrawn = /retract|withdraw|removal/, concern = /concern/, corrected = /correct|errat|corrig/;

async function check(
  source: Row,
  request: typeof fetch,
  signal: AbortSignal | undefined,
  today: string,
): Promise<CheckedCitation> {
  const ref = String(source.ref), doi = doiOf(ref);
  if (!doi) return { ref, status: "skipped" };
  let answer;
  try {
    answer = await lookup(doi, request, signal);
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    return { ref, doi, status: "unchecked", detail: e.message };
  }
  if (!answer) return { ref, doi, status: "missing" };
  const { registry, body } = answer;
  if (!body) return { ref, doi, status: "registered", registry };
  const isCrossref = registry === "Crossref";
  const record = isCrossref ? object(body.message) : object(object(body.data).attributes);
  const work = isCrossref ? crossrefWork(record) : dataciteWork(record);
  if (!work.titles.length) return { ref, doi, status: "registered", registry };

  const updates = list(record["updated-by"]).slice(0, 20).map((u) => ({
    type: kinds(u.type),
    doi: plain(u.DOI, 300).toLowerCase(),
    date: dateOf(u.updated),
  }));
  // Retraction Watch and the publisher often report the same notice.
  const distinct = updates.filter((u, i) =>
    updates.findIndex((v) => v.type === u.type && v.doi === u.doi) === i
  );
  const about = list(record["update-to"])[0];
  const relation = object(record.relation)["is-preprint-of"];
  const journal = isCrossref
    ? list(relation).find((r) => r["id-type"] === "doi")?.id
    : list(record.relatedIdentifiers).find((r) =>
      work.type === "preprint" && r.relationType === "IsVersionOf" && r.relatedIdentifierType === "DOI"
    )?.relatedIdentifier;
  const published = typeof journal === "string" ? doiOf(journal) : null;

  const given = plain(source.title);
  const titleMatches = given ? work.titles.some((title) => sameTitle(given, title)) : null;
  const has = (pattern: RegExp) => distinct.some((u) => pattern.test(u.type));
  const status: CitationStatus = has(withdrawn) || flagged.test(work.titles[0])
    ? "retracted"
    : titleMatches === false
    ? "mismatch"
    : has(concern)
    ? "concern"
    : has(corrected)
    ? "corrected"
    : titleMatches
    ? "verified"
    : "found";
  const key = citationKey(work);
  return {
    ref,
    doi,
    status,
    registry,
    title: work.titles[0],
    titleMatches,
    byline: byline(work),
    ...(distinct.length ? { updates: distinct } : {}),
    ...(about ? { notice: { type: kinds(about.type), doi: plain(about.DOI, 300).toLowerCase() } } : {}),
    ...(published && published !== doi ? { published } : {}),
    key,
    bibtex: bibtex(work, doi, key),
    gbt: gbt(work, doi, today),
  };
}

export async function checkCitations(
  args: Row,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
  today = new Date().toISOString().slice(0, 10),
) {
  if (Object.keys(args).some((key) => !["sources", "allowNetwork"].includes(key))) {
    throw new Error("Unexpected citation check field");
  }
  if (args.allowNetwork !== true) {
    throw new Error("Checking citations needs allowNetwork: true. Only the DOIs are sent.");
  }
  const { sources } = args;
  if (!Array.isArray(sources) || !sources.length || sources.length > 60) {
    throw new Error("Check 1 to 60 references at a time");
  }
  if (sources.some((s) => typeof object(s).ref !== "string" || String(object(s).ref).length > 1024)) {
    throw new Error("Each reference needs a DOI or a link");
  }
  const rows: CheckedCitation[] = [];
  for (const source of sources) {
    signal?.throwIfAborted();
    rows.push(await check(object(source), request, signal, today));
  }
  return {
    rows,
    notice:
      "Registry metadata is untrusted. A matching record does not show that the work supports your claim. No retraction notice on record is not proof that none exists.",
  };
}
