// DOI handling shared by the browser, the server and the command line.

/** The DOI behind a DOI, a doi.org link or an arXiv link, or null. */
export function doiOf(ref) {
  const value = String(ref).trim();
  const arxiv = /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/((?:[a-z-]+(?:\.[a-z]{2})?\/)?\d{4}\.?\d{3,5})(?:v\d+)?(?:\.pdf)?\/?$/i
    .exec(value);
  if (arxiv) return "10.48550/arxiv." + arxiv[1].toLowerCase();
  const doi = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i.exec(value);
  return doi && doi[1].length <= 512 ? doi[1].toLowerCase() : null;
}

/** Distinct DOIs written anywhere in a text, in order of appearance. */
export function doisIn(text) {
  const found = [];
  const pattern =
    /\b10\.\d{4,9}\/[^\s"'<>|\\{}\u3000-\u303f\uff00-\uffef]+|https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/[\w./-]+/gi;
  for (const [match] of String(text).matchAll(pattern)) {
    let value = match;
    // Markdown and prose close their own brackets and sentences after a DOI.
    for (;;) {
      const next = value.replace(/[.,;:!?*_\]]+$/, "");
      const open = next.split("(").length, close = next.split(")").length;
      value = close > open && next.endsWith(")") ? next.slice(0, -1) : next;
      if (value === next) break;
    }
    const doi = doiOf(value);
    if (doi && !found.includes(doi)) found.push(doi);
  }
  return found;
}

const uniqueKey = (key, used) => {
  let next = key;
  for (let i = 0; used.has(next); i++) next = key + String.fromCharCode(97 + i % 26).repeat(1 + Math.floor(i / 26));
  used.add(next);
  return next;
};

/** Join checked records into one .bib file with distinct keys. */
export function bibliography(rows) {
  const used = new Set();
  return rows.filter((row) => row.bibtex).map((row) =>
    row.bibtex.replace("{" + row.key + ",", "{" + uniqueKey(row.key, used) + ",")
  ).join("\n\n") + "\n";
}
