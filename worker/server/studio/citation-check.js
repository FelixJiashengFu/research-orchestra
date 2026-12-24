// Ask the DOI registries about each reference. Nothing is sent before the
// user presses the button, and then only the DOIs listed on screen.
import { onLanguageChange, t } from "./i18n.js";
import { bibliography, doiOf } from "./doi.js";

const states = {
  verified: ["题名一致", "Title matches", "check", "good"],
  found: ["已登记", "Registered", "check", "good"],
  corrected: ["有更正", "Corrected", "info", ""],
  concern: ["编辑部关注", "Expression of concern", "info", "bad"],
  mismatch: ["题名不符", "Title differs", "compare", "bad"],
  retracted: ["已撤稿", "Retracted", "close", "bad"],
  missing: ["DOI 不存在", "DOI not found", "close", "bad"],
  registered: ["已登记，无元数据", "Registered, no metadata", "info", ""],
  unchecked: ["未能核实", "Not checked", "info", ""],
};

const suspect = (r) => ["retracted", "missing", "mismatch", "concern"].includes(r.status);

export function bindCitationCheck({ $, api, text, icon, download, toast }) {
  const dialog = $("citation-dialog"), start = $("citation-start");
  // Registry answers for this page only, keyed by DOI and the compared title.
  const results = new Map();
  const keyOf = (s) => JSON.stringify([doiOf(s.ref), s.title ?? ""]);
  let items = [], running, onChange;

  function chip(status) {
    const [zh, en, symbol, tone] = states[status];
    const el = text("span", "", "citation-state " + tone);
    el.append(icon(symbol), text("span", t(zh, en)));
    return el;
  }
  const link = (doi) => {
    const a = text("a", doi);
    a.href = "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/");
    a.target = "_blank";
    a.rel = "noreferrer";
    return a;
  };

  function note(zh, en, doi) {
    const el = text("p", t(zh, en), "citation-note");
    if (doi) el.append(" ", link(doi));
    return el;
  }

  function rowView(item) {
    const result = results.get(keyOf(item));
    const row = text("div", "", "citation-row");
    const head = text("div", "", "citation-head");
    head.append(text("span", item.label, "index"));
    const title = text("strong", result?.title || item.title || doiOf(item.ref));
    head.append(title);
    if (result) head.append(chip(result.status));
    row.append(head);
    const detail = text("small", result?.byline ? result.byline + " · " : "");
    detail.append(link(doiOf(item.ref)));
    row.append(detail);
    if (!result) return row;
    if (result.titleMatches === false) {
      row.append(note("你填写的题名是「" + item.title + "」。", "You entered “" + item.title + "”."));
    }
    for (const update of result.updates ?? []) {
      const kind = /retract|withdraw|removal/.test(update.type)
        ? ["撤稿声明", "Retraction notice"]
        : /concern/.test(update.type)
        ? ["编辑部关注声明", "Expression of concern"]
        : /correct|errat|corrig/.test(update.type)
        ? ["更正", "Correction"]
        : null;
      if (kind) row.append(note(kind[0] + " " + update.date, kind[1] + " " + update.date, update.doi));
    }
    if (result.notice) {
      row.append(note("这条记录是对另一篇文献的声明：", "This record is a notice about another work:", result.notice.doi));
    }
    if (result.published) {
      row.append(note("预印本已有期刊版本：", "This preprint has a journal version:", result.published));
    }
    if (result.status === "missing") {
      row.append(note(
        "DOI 系统中没有这个编号。请回到原文核对，它可能是抄错或虚构的引用。",
        "The DOI system has no such identifier. Check the original work: it may be mistyped or made up.",
      ));
    }
    if (result.status === "unchecked") row.append(note(result.detail, result.detail));
    if (result.gbt) {
      const reference = text("p", result.gbt, "citation-text");
      row.append(reference);
    }
    return row;
  }

  function render() {
    const done = items.filter((item) => results.has(keyOf(item)));
    const rows = done.map((item) => results.get(keyOf(item)));
    const bad = rows.filter(suspect).length;
    const usable = rows.filter((r) => r.bibtex).length;
    $("citation-rows").replaceChildren(...items.map(rowView));
    $("citation-status").textContent = running
      ? t("正在核实 ", "Checking ") + done.length + " / " + items.length
      : !items.length
      ? t("没有可核实的 DOI 或 arXiv 链接。", "There is no DOI or arXiv link to check.")
      : done.length < items.length
      ? t("共 " + items.length + " 个 DOI。", items.length + (items.length === 1 ? " DOI." : " DOIs."))
      : bad
      ? t(bad + " 条需要处理，其余已在登记机构查到。", bad + " need attention. The rest are on record.")
      : t("全部已在登记机构查到。", "All are on record.");
    start.hidden = !items.length || done.length === items.length && !rows.some((r) => r.status === "unchecked");
    start.disabled = !!running;
    start.textContent = done.length ? t("继续核实", "Check the rest") : t("联网核实", "Check online");
    for (const id of ["citation-bib", "citation-gbt"]) $(id).disabled = !usable || !!running;
  }

  async function run() {
    const request = running = new AbortController();
    try {
      // One at a time, so every answer appears as it arrives and closing the
      // dialog stops the remaining lookups.
      for (const item of items) {
        const key = keyOf(item), known = results.get(key);
        if (known && known.status !== "unchecked") continue;
        render();
        const { rows } = await api("citation-check", {
          sources: [{ ref: item.ref, ...(item.title ? { title: item.title } : {}) }],
          allowNetwork: true,
        }, request.signal);
        results.set(key, rows[0]);
      }
    } catch (e) {
      if (!request.signal.aborted) toast(e.message);
    } finally {
      if (running === request) running = null;
      render();
      onChange?.();
    }
  }
  start.onclick = run;
  dialog.onclose = () => {
    running?.abort();
    running = null;
  };
  // Exports keep flagged works, because dropping one silently would leave a
  // citation without its entry. Say how many still need a decision.
  function exported(zh, en) {
    const n = usable().filter(suspect).length;
    toast(t(zh, en) + (n ? t("其中 " + n + " 条需要处理。", " " + n + " need attention.") : ""));
  }
  const usable = () => items.map((item) => results.get(keyOf(item))).filter((r) => r?.bibtex);
  $("citation-bib").onclick = () => {
    download("references.bib", new Blob([bibliography(usable())], { type: "application/x-bibtex" }));
    exported("已导出 " + usable().length + " 条参考文献。", "Exported " + usable().length + " references.");
  };
  $("citation-gbt").onclick = async () => {
    const list = usable().map((r, i) => "[" + (i + 1) + "] " + r.gbt).join("\n");
    try {
      await navigator.clipboard.writeText(list);
      exported("已复制 " + usable().length + " 条参考文献。", "Copied " + usable().length + " references.");
    } catch {
      getSelection().selectAllChildren($("citation-rows"));
    }
  };
  onLanguageChange(() => dialog.open && render());

  return {
    /** Show the DOIs of these references. Rows: {ref, title?, label}. */
    open(sources, changed) {
      const seen = new Set();
      items = sources.filter((s) => {
        const doi = s.ref && doiOf(s.ref);
        return doi && !seen.has(doi) && seen.add(doi);
      });
      onChange = changed;
      render();
      dialog.showModal();
      dialog.scrollTop = 0;
    },
    /** A status chip for a reference already checked on this page, or null. */
    badge(source) {
      const result = source.ref && results.get(keyOf(source));
      return result ? chip(result.status) : null;
    },
  };
}
