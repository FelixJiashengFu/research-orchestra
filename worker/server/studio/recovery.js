import { autosave } from "./autosave.js";
import { locale, onLanguageChange, t, ui } from "./i18n.js";

const titles = {
  design: "研究设计", compare: "数据分析", paper: "论文工作室",
  quick: "快速开题", math: "数学研究",
};
const kinds = Object.keys(titles);
const stamp = (time) => new Date(time).toLocaleString(locale(), {
  dateStyle: "medium", timeStyle: "short",
});

function nameFor(kind, data) {
  const title = data.goal || data.question || data.metric || data.hypothesis ||
    data.inputs?.[0]?.name || data.draft;
  const value = title?.slice(0, 512).replace(/[\s\p{Cc}]+/gu, " ").trim() || ui(titles[kind]);
  return Array.from(value.slice(0, 150)).slice(0, 65).join("");
}

function previewText(kind, data) {
  if (kind === "compare") {
    return [data.metric + " · " + data.unit, data.csv].join("\n\n");
  }
  if (kind === "design") {
    return [data.goal, data.hypothesis, data.inputs.map((item) => item.name).join(", "),
      data.sources.map((item) => item.title || item.ref).join(", ")].filter(Boolean).join("\n\n");
  }
  if (kind === "paper") return data.goal + "\n\n" + data.draft;
  return data.question ?? data.goal;
}

export function bindRecovery({
  $, api, text, button, icon, toast, closeNav, confirmAction, capture, restore, download,
}) {
  const dialog = $("recovery"), toggle = $("autosave-toggle"), query = $("recovery-query");
  const chips = new Map(), owned = new Set();
  let list = [], access, load = 0, reading = 0, settingsPending = false, problem = "";
  let unavailable = false;
  const visible = () => dialog.open;
  const queue = autosave({
    write: (data, leaving) => api("recovery-save", data, AbortSignal.timeout(8000), null, leaving),
    update: paint,
    committed(item) {
      owned.add(item.id);
      list = [item, ...list.filter((copy) => copy.id !== item.id)];
      summary();
      if (visible()) render();
    },
    failed(slot) {
      if (!visible()) toast(ui(titles[slot.kind]) + " · " +
        t("自动保存失败。请打开「自动保存与恢复」重试。", "Autosave failed. Open Autosave & recovery to retry."));
    },
  });

  function paint(only) {
    for (const [kind, chip] of chips) {
      if (only && only !== kind) continue;
      const state = unavailable && queue.enabled === undefined ? "error" : queue.state(kind);
      const date = queue.current(kind)?.savedAt;
      const label = {
        idle: t("本机自动保存", "Local autosave"),
        pending: t("正在保存…", "Saving…"),
        error: t("保存失败 · 重试", "Save failed · Retry"),
        off: t("自动保存已关", "Autosave off"),
        saved: t("已自动保存 ", "Autosaved ") + (date ? new Date(date).toLocaleTimeString(locale(), {
          hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
        }) : ""),
      }[state];
      chip.hidden = !access || (kind === "quick" && state === "idle");
      if (chip.dataset.recoveryState !== state || chip.textContent !== label) {
        chip.dataset.recoveryState = state;
        chip.replaceChildren(icon(state === "saved" ? "check" : "recover"), label);
      }
      chip.title = ui("自动保存与恢复");
    }
    $("recovery-settings").classList.toggle("save-error", !!queue.errors.length);
    $("recovery-retry").hidden = !queue.errors.length && !unavailable;
    $("recovery-error").textContent = problem ||
      queue.errors.map((s) => ui(titles[s.kind]) + " · " + s.error.message).join("\n");
  }

  function summary() {
    const count = $("recovery-count");
    count.textContent = String(list.length);
    count.hidden = !list.length;
    const other = list.filter((item) => !owned.has(item.id));
    const latest = other[0];
    $("recovery-open").hidden = !latest;
    $("recovery-lead").textContent = latest
      ? t("发现 " + other.length + " 份可恢复的草稿",
        other.length === 1 ? "1 draft available to recover" : other.length + " drafts available to recover")
      : "";
    $("recovery-meta").textContent = latest
      ? [ui(titles[latest.kind]), latest.name, stamp(latest.savedAt)].join(" · ") : "";
  }

  function render() {
    const term = query.value.trim().toLowerCase();
    const matches = list.filter((item) =>
      [titles[item.kind], ui(titles[item.kind]), item.name, item.kind].join(" ").toLowerCase().includes(term)
    );
    $("recovery-list").replaceChildren(...matches.map((item) => {
      const row = text("div", "", "recovery-row");
      const name = text("strong", item.name);
      const meta = [ui(titles[item.kind]), stamp(item.savedAt)];
      if (queue.current(item.kind)?.id === item.id) meta.push(t("本窗口", "This window"));
      const preview = button("", () => read(item, row), "recovery-preview");
      preview.append(name, text("small", meta.join(" · ")));
      preview.setAttribute("aria-expanded", "false");
      preview.title = t("预览内容", "Preview contents");
      const resume = button(t("恢复", "Restore"), () => read(item));
      resume.dataset.recover = item.kind;
      resume.setAttribute("aria-label", resume.textContent + " · " + item.name);
      const remove = button(t("删除", "Delete"), () => discard(item), "danger quiet");
      remove.setAttribute("aria-label", remove.textContent + " · " + item.name);
      row.append(preview, resume, remove);
      return row;
    }));
    $("recovery-status").textContent = !list.length
      ? t("还没有恢复副本。", "No recovery copies yet.")
      : !matches.length ? t("没有匹配的副本。", "No matching copies.")
      : t("点名称预览，确认内容后再恢复。", "Select a name to preview before restoring.") +
        "  " + matches.length + " / 30";
    paint();
  }

  async function refresh() {
    const version = ++load;
    problem = "";
    try {
      const result = await api("recovery-list", {}, AbortSignal.timeout(8000));
      if (version !== load || !access) return;
      unavailable = false;
      list = result.drafts;
      queue.configure(result.enabled);
      for (const kind of kinds) {
        const slot = queue.current(kind);
        if (slot?.savedAt && !list.some((item) => item.id === slot.id)) queue.forget(slot.id);
      }
      toggle.checked = result.enabled;
      toggle.disabled = settingsPending;
      summary();
      if (visible()) render();
      else paint();
    } catch (e) {
      if (version !== load) return;
      unavailable = true;
      problem = e.message;
      if (!visible()) toast(t("无法读取自动保存设置，请重试。", "Could not load autosave settings. Retry."));
      paint();
    }
  }

  async function read(item, row) {
    const preview = row?.firstElementChild;
    if (preview?.getAttribute("aria-expanded") === "true") {
      row.lastElementChild.remove();
      preview.setAttribute("aria-expanded", "false");
      return;
    }
    const version = ++reading;
    problem = "";
    paint();
    try {
      const result = await api("recovery-read", { id: item.id });
      if (version !== reading || !visible() || $("confirm").open) return;
      if (result.revision !== item.revision || result.kind !== item.kind) {
        throw new Error(t("这份草稿刚刚更新，请刷新后查看。", "This draft changed. Refresh to see its latest version."));
      }
      const data = result.data;
      if (row) {
        if (!row.isConnected) return;
        const details = text("div", "", "recovery-details");
        const content = previewText(item.kind, data);
        const excerpt = text("pre", content.length > 1500 ? content.slice(0, 1500) + "…" : content);
        excerpt.tabIndex = 0;
        details.append(excerpt);
        if (item.kind === "paper") {
          details.append(button(t("下载正文 Markdown", "Download Markdown"), () => download("manuscript.md", data.draft)));
        }
        preview.setAttribute("aria-expanded", "true");
        row.append(details);
        details.scrollIntoView({ block: "nearest" });
        return;
      }
      dialog.close();
      restore(item.kind, data, () => {
        toast(t("已恢复，原副本仍保留。", "Restored. The original copy is still available."));
      });
    } catch (e) {
      if (version === reading) {
        problem = e.message;
        paint();
      }
    }
  }

  function discard(item) {
    confirmAction(t("删除这份恢复副本？", "Delete this recovery copy?"),
      item.name + "\n" + stamp(item.savedAt) + "\n" +
        t("无法撤销。手动草稿和编辑中的内容都会保留。", "This cannot be undone. Manual drafts and open text stay intact."),
      t("删除副本", "Delete copy"), async () => {
        try {
          await api("recovery-delete", { id: item.id, revision: item.revision, confirm: true });
          queue.forget(item.id);
          await refresh();
          if (visible()) query.focus();
        } catch (e) { problem = e.message; paint(); }
      });
  }

  async function open() {
    if (!access) return toast(t("请使用专用工作台链接。", "Use the private workbench link."));
    if (document.querySelector("dialog[open]")) return;
    if (settingsPending) return;
    closeNav();
    query.value = "";
    dialog.showModal();
    query.focus();
    $("recovery-status").textContent = t("正在读取恢复副本…", "Loading recovery copies…");
    if (!queue.errors.length) await queue.flush();
    await refresh();
  }
  toggle.onchange = async () => {
    const enabled = toggle.checked;
    settingsPending = toggle.disabled = true;
    load++;
    try {
      const result = await api("recovery-settings", { enabled, confirm: true });
      queue.configure(result.enabled);
      problem = "";
      $("recovery-status").textContent = result.enabled
        ? t("已开启，下次编辑时自动保存。", "Autosave will resume with your next edit.")
        : t("自动保存已关闭。需要保留时请手动保存。", "Autosave is off. Save manual copies to keep edits.");
    } catch (e) {
      problem = e.message;
      toggle.checked = queue.enabled;
    } finally {
      settingsPending = toggle.disabled = false;
      paint();
    }
  };
  $("recovery-refresh").onclick = refresh;
  $("recovery-retry").onclick = async () => {
    await refresh();
    if (unavailable) return;
    await queue.flush();
    render();
  };
  $("draft-recovery").onclick = () => { $("draft-library").close(); open(); };
  $("recovery-open").onclick = $("recovery-settings").onclick = open;
  query.oninput = render;
  dialog.onclose = () => {
    reading++;
    $("recovery-list").replaceChildren();
  };

  for (const kind of kinds) {
    const chip = button("", open, "autosave-chip quiet");
    chip.setAttribute("aria-haspopup", "dialog");
    chip.hidden = true;
    chips.set(kind, chip);
    if (kind === "quick") $("quick-form").after(chip);
    else $(kind).querySelector(".page-heading .kicker").append(chip);
  }
  onLanguageChange(() => {
    summary();
    paint();
    if (visible()) render();
  });
  globalThis.addEventListener("orchestra-recovery", open);
  globalThis.orchestraFlushRecovery = () => queue.flush();
  globalThis.addEventListener("pagehide", () => queue.flush(true));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) queue.flush(true);
    else if (access && !settingsPending) refresh();
  });
  return {
    update(granted) {
      if (access === granted) return;
      access = granted;
      $("draft-recovery").hidden = $("recovery-settings").hidden = !access;
      if (access) refresh();
      else {
        list = [];
        summary();
        queue.configure(false);
      }
      paint();
    },
    edit(kind) {
      if (queue.enabled === false) return;
      const data = capture(kind, true);
      if (data) queue.edit(kind, nameFor(kind, data), data);
    },
    separate: queue.separate,
    flush: queue.flush,
    saved: (kind) => queue.state(kind) === "saved",
    dirty: () => queue.dirty,
  };
}
