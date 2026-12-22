// Save explicit, independent input copies. A draft never restores a dispatch
// ticket, a checked manifest, an undo stack or a "reviewed" flag.
import { locale, onLanguageChange, t, ui } from "./i18n.js";

const titles = { design: "研究设计", compare: "数据分析", paper: "论文工作室" };
const timestamp = (time) =>
  new Date(time).toLocaleString(locale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });

function describe(kind, data) {
  if (kind === "design") {
    return t(
      "包含研究问题、假设、任务设置、" + data.sources.length + " 条引用和 " +
        data.inputs.length + " 份附件的完整内容。",
      "Includes your question, hypothesis, settings, " + data.sources.length +
        " references and the full contents of " + data.inputs.length +
        " attachments.",
    );
  }
  if (kind === "compare") {
    return t(
      "包含整张表格、指标、单位和评价方向。",
      "Includes the full table, metric, unit and direction.",
    );
  }
  return data.source === "run"
    ? t(
      "包含正文、模板和运行编号。重新核稿需要原始运行记录。",
      "Includes text, template and a run reference. Rechecking requires the original run.",
    )
    : t(
      "包含正文、模板和对应数据或示例引用。再次打开时会重新核稿。",
      "Includes text, template and the data or sample reference. Rechecked when reopened.",
    );
}

export function bindDrafts({
  $,
  api,
  text,
  icon,
  button,
  toast,
  confirmAction,
  active,
  closeNav,
  capture,
  restore,
  paper,
}) {
  const library = $("draft-library"),
    save = $("draft-save"),
    query = $("draft-query");
  const saved = new Map();
  const saveButtons = new Map();
  let list = [],
    access,
    revision = 0,
    selection = 0,
    error = "",
    loading = false;
  const busy = () => document.querySelector("dialog[open]");
  const label = (item) =>
    ui(titles[item.kind]) + " · " + timestamp(item.savedAt);
  const status = (message) => $("draft-status").textContent = message;
  const message = (value) => library.open ? status(value) : toast(value);

  function paintButtons() {
    for (const [kind, control] of saveButtons) {
      control.hidden = !access;
      const time = saved.get(kind)?.savedAt;
      control.replaceChildren(
        icon(time ? "check" : "file"),
        time ? t("已存草稿", "Draft saved") : ui("存为草稿"),
      );
      control.title = time
        ? timestamp(time) +
          t(" · 点击另存一份", " · Click to save another copy")
        : t(
          "将当前页面的内容保存到本机",
          "Save this page's inputs on this device",
        );
    }
  }
  function changed(kind) {
    if (saved.delete(kind)) paintButtons();
  }
  function remember(item) {
    saved.set(item.kind, item);
    paintButtons();
  }

  function promptSave(kind) {
    if (busy()) return;
    if (!access) {
      return toast(
        t("请使用专用工作台链接。", "Use the private workbench link."),
      );
    }
    const data = capture(kind);
    if (!data) {
      return toast(
        t("请先打开要保存的内容。", "Open the content you want to save first."),
      );
    }
    const name = $("draft-name");
    const suggested = data.goal || data.metric || data.hypothesis ||
      data.inputs?.[0]?.name;
    name.value = (suggested || ui(titles[kind])).replace(/\s+/g, " ").trim()
      .slice(0, 72);
    $("save-scope").textContent = describe(kind, data);
    $("save-error").textContent = "";
    save.showModal();
    name.focus();
    name.select();
    $("save-form").onsubmit = async (event) => {
      event.preventDefault();
      if (!name.value.trim()) {
        $("save-error").textContent = t(
          "请给草稿起一个名字。",
          "Enter a name for this draft.",
        );
        return name.focus();
      }
      const submit = $("save-copy");
      if (submit.disabled) return;
      const request = { name: name.value.trim(), data, kind, confirm: true };
      const snapshot = JSON.stringify(data);
      submit.disabled = true;
      name.readOnly = true;
      save.querySelectorAll("[data-close]").forEach((el) => el.disabled = true);
      try {
        const item = await api("draft-save", request);
        if (snapshot === JSON.stringify(capture(kind))) {
          remember(item);
          if (kind === "paper") paper.markSaved();
        }
        save.close();
        toast(
          t("已保存到「本机草稿」", "Saved in Local drafts") + " · " +
            item.name,
        );
        refresh();
      } catch (e) {
        $("save-error").textContent = e.message;
      } finally {
        submit.disabled = false;
        name.readOnly = false;
        save.querySelectorAll("[data-close]").forEach((el) =>
          el.disabled = false
        );
      }
    };
  }
  save.oncancel = (event) => {
    if ($("save-copy").disabled) event.preventDefault();
  };
  save.onclose = () => {
    $("save-form").onsubmit = null;
    $("draft-name").value = "";
  };

  function remove(item) {
    confirmAction(
      t("删除这份草稿？", "Delete this draft?"),
      item.name + "\n" + label(item) + "\n" +
        t(
          "删除后无法恢复。已打开的内容和其他副本都会保留。",
          "This cannot be undone. Open content and other copies stay intact.",
        ),
      t("删除草稿", "Delete draft"),
      async () => {
        try {
          await api("draft-delete", { id: item.id, confirm: true });
          list = list.filter((copy) => copy.id !== item.id);
          if (saved.get(item.kind)?.id === item.id) {
            changed(item.kind);
            if (item.kind === "paper") paper.markUnsaved();
          }
          await refresh();
          if (library.open) query.focus();
        } catch (e) {
          message(e.message);
        }
      },
    );
  }

  async function read(item, markdown = false) {
    const parent = busy();
    const current = ++selection;
    const kind = item.kind;
    const snapshot = JSON.stringify(capture(kind));
    if (library.open) status(t("正在读取草稿…", "Reading draft…"));
    try {
      const { data } = await api("draft-read", { id: item.id });
      if (current !== selection || parent !== busy()) return;
      if (markdown) {
        render();
        return paper.downloadDraft(data.draft);
      }
      if (snapshot !== JSON.stringify(capture(kind))) {
        return message(
          t(
            "当前内容已更改，请重新打开草稿。",
            "Your inputs changed. Reopen the draft.",
          ),
        );
      }
      library.close();
      restore(kind, data, () => {
        // A user can reopen the library and delete a copy while the editor
        // is rechecking its evidence. Keep that open text protected.
        if (list.some((copy) => copy.id === item.id)) remember(item);
        else if (kind === "paper") paper.markUnsaved();
      });
    } catch (e) {
      if (current === selection) message(e.message);
    }
  }

  function render() {
    const latest = list[0];
    $("drafts-count").textContent = String(list.length);
    $("drafts-count").hidden = !list.length;
    $("resume-draft").hidden = !latest;
    if (!latest) {
      $("resume-title").textContent = $("resume-meta").textContent = "";
      $("resume-latest").onclick = null;
    } else {
      $("resume-title").textContent = latest.name;
      $("resume-meta").textContent =
        t("继续上次的草稿", "Continue your latest draft") + " · " +
        label(latest);
      $("resume-latest").onclick = () => read(latest);
    }
    const term = query.value.trim().toLowerCase();
    const matches = list.filter((item) =>
      [item.name, titles[item.kind], ui(titles[item.kind]), item.kind].join(" ")
        .toLowerCase().includes(term)
    );
    $("draft-list").replaceChildren(...matches.map((item) => {
      const row = text("div", "", "draft-row");
      const open = button("", () => read(item), "draft-open");
      const title = text("span");
      title.append(text("strong", item.name), text("small", label(item)));
      open.append(
        icon({ paper: "paper", design: "route", compare: "chart" }[item.kind]),
        title,
      );
      row.append(open);
      if (item.kind === "paper") {
        const download = button("", () => read(item, true), "icon");
        download.title = t("另存正文 Markdown", "Download Markdown") + " · " +
          item.name;
        download.setAttribute("aria-label", download.title);
        download.append(icon("down"));
        row.append(download);
      }
      const del = button(
        t("删除", "Delete"),
        () => remove(item),
        "quiet danger",
      );
      del.setAttribute("aria-label", del.textContent + " · " + item.name);
      row.append(del);
      return row;
    }));
    status(
      error ||
        (loading
          ? t("正在查找草稿…", "Looking for drafts…")
          : !list.length
          ? t("还没有保存草稿。", "No drafts saved yet.")
          : !matches.length
          ? t(
            "没有找到草稿，试试其他关键词。",
            "No matches. Try a different name.",
          )
          : matches.length +
            t(
              " 份草稿，按保存时间排序",
              matches.length === 1 ? " draft" : " drafts · Newest first",
            )),
    );
  }

  async function refresh() {
    const current = ++revision;
    error = "";
    loading = true;
    if (!access) {
      list = [];
      error = t("请使用专用工作台链接。", "Use the private workbench link.");
      loading = false;
      return render();
    }
    if (library.open) status(t("正在查找草稿…", "Looking for drafts…"));
    try {
      const result = await api("draft-list");
      if (current !== revision) return;
      list = result.drafts;
      for (const [kind, item] of saved) {
        if (!list.some((copy) => copy.id === item.id)) {
          changed(kind);
          if (kind === "paper") paper.markUnsaved();
        }
      }
    } catch (e) {
      if (current !== revision) return;
      error = e.message;
    }
    if (current === revision) {
      loading = false;
      render();
    }
  }

  for (const kind of Object.keys(titles)) {
    const control = button("", () => promptSave(kind), "save-local");
    control.id = "save-" + kind;
    control.setAttribute("aria-haspopup", "dialog");
    control.hidden = true;
    $(kind).querySelector(".page-heading .buttons").prepend(control);
    saveButtons.set(kind, control);
  }
  query.oninput = render;
  $("draft-refresh").onclick = refresh;
  $("drafts-open").onclick = $("resume-all").onclick = () => {
    if (busy()) return;
    closeNav();
    selection++;
    query.value = "";
    library.showModal();
    query.focus();
    refresh();
  };
  globalThis.addEventListener(
    "orchestra-open-drafts",
    () => $("drafts-open").click(),
  );
  globalThis.addEventListener(
    "orchestra-save-draft",
    () => promptSave(active()),
  );
  onLanguageChange(() => {
    paintButtons();
    render();
    if (save.open) {
      $("save-scope").textContent = describe(active(), capture(active()));
    }
  });
  return {
    changed,
    hasCopy: (kind) => saved.has(kind),
    saveCurrent: () => promptSave(active()),
    update(granted) {
      if (access === granted) return;
      access = granted;
      paintButtons();
      refresh();
    },
  };
}
