// Keep the current finding beside the editor, even when the full ledger is
// below the fold. This guide never edits text, exports or approves a repair
// directly. Those actions reuse the existing confirmation and snapshot checks.
import { t } from "./i18n.js";

// setSelectionRange alone leaves the selection offscreen in long textareas.
// Measure the wrapped prefix on demand, without changing the draft or its undo
// history. Match the actual editor width (including padding, excluding scrollbar).
export function revealRange(editor, start, end) {
  editor.setSelectionRange(start, end);
  if (editor.scrollHeight > editor.clientHeight) {
    const ruler = document.createElement("div");
    ruler.className = "review-ruler";
    ruler.setAttribute("aria-hidden", "true");
    const style = getComputedStyle(editor);
    for (
      const key of [
        "font",
        "lineHeight",
        "padding",
        "letterSpacing",
        "tabSize",
        "whiteSpace",
        "overflowWrap",
        "wordBreak",
      ]
    ) ruler.style[key] = style[key];
    ruler.style.width = editor.clientWidth + "px";
    ruler.textContent = editor.value.slice(0, start) + "\u200b";
    editor.after(ruler);
    editor.scrollTop = ruler.clientHeight - editor.clientHeight / 2;
    ruler.remove();
  }
  editor.scrollIntoView({ block: "nearest" });
}

function statusMessage($, preview, errors, progress) {
  if (progress) return progress;
  if (!preview) {
    if (!$("paper-title").value.trim()) {
      return t("先填写写作主题", "Enter a topic to check the draft");
    }
    if (!$("paper-draft").value.trim()) {
      return t("请先填写正文或导入文稿", "Write or import a draft to check it");
    }
    return t("内容已更改，请重新检查", "Edited · Check again before exporting");
  }
  if (errors) {
    return t(
      "请修正 " + errors + " 处错误后重新检查",
      "Fix " + errors + (errors === 1 ? " error" : " errors") + " and check again",
    );
  }
  if (preview.issues.length) return t("仅有建议，仍可导出", "Suggestions only · Export available");
  return t("当前版本已检查", "Current version checked");
}

function checklist($, preview, progress) {
  const state = $("paper-state");
  const errors = preview?.issues.filter((i) => i.severity === "error").length;
  const ready = !!preview && !progress;
  const canExport = ready && !errors;
  const message = statusMessage($, preview, errors, progress);
  if (message !== state.textContent) state.textContent = message;
  state.className = !ready || (preview.issues.length && !errors)
    ? "hint"
    : errors
    ? "worse"
    : "local";
  $("review-export").hidden = !canExport;
  $("paper-audit").classList.toggle("primary", !canExport);
  $("review-shortcut").hidden = !!preview || $("paper-audit").disabled;
}

export function reviewGuide({ $, icon }, { jump, repair, activate }) {
  const panel = $("review-finding");
  const previous = $("review-previous"), next = $("review-next");
  const locate = $("review-locate"), fix = $("review-fix");
  const list = $("paper-issues");
  let findings;
  let current = 0;
  let checking = false;
  $("paper-audit").addEventListener("click", () => checking = true);
  $("review-shortcut").textContent = /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘ Enter"
    : "Ctrl Enter";
  $("review-export").onclick = () => $("paper-bundle").click();
  $("review-export").prepend(icon("down"));

  function display() {
    const issue = findings[current];
    const error = issue.severity === "error";
    const label = error ? t("错误", "Error") : t("建议", "Note");
    const row = list.children[current];
    list.querySelector('[aria-current="true"]')?.removeAttribute(
      "aria-current",
    );
    if (row) {
      row.setAttribute("aria-current", "true");
      const offset = row.getBoundingClientRect().top -
        list.getBoundingClientRect().top;
      if (offset < 0 || offset + row.offsetHeight > list.clientHeight) {
        list.scrollTop += offset;
      }
    }
    $("review-index").textContent = (current + 1) + " / " + findings.length + " · " + label;
    $("review-index").className = error ? "worse" : "";
    $("review-message").textContent = t(
      issue.message,
      issue.messageEn ?? issue.message,
    );
    previous.hidden = next.hidden = findings.length < 2;
    locate.textContent = issue.line
      ? t("定位第 " + issue.line + " 行", "Go to line " + issue.line)
      : issue.round
      ? t("查看该轮样本", "View pairs")
      : t("查看来源", "View sources");
    fix.hidden = !issue.replacement;
  }

  function select(index) {
    if (panel.hidden) return;
    current = (index + findings.length) % findings.length;
    display();
    if (findings[current].line) {
      jump(findings[current].line);
      const available = panel.getBoundingClientRect().bottom -
        $("paper-draft").getBoundingClientRect().top;
      if (available > innerHeight) return;
    } else locate.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  }
  locate.onclick = () => {
    if (panel.hidden) return;
    const issue = findings[current];
    if (issue.line) select(current);
    else if (issue.round) activate("R" + issue.round);
    else {
      const sources = $("paper-source-heading");
      sources.focus();
      sources.scrollIntoView({ block: "center" });
    }
  };
  fix.onclick = () => {
    if (!panel.hidden && !fix.hidden) repair(findings[current]);
  };
  previous.onclick = () => select(current - 1);
  next.onclick = () => select(current + 1);
  // A just-disabled Check button leaves focus on the body. Still allow
  // navigation there, but never intercept other pages, dialogs or the sidebar.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "F8" || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (panel.hidden || $("paper").hidden || document.querySelector("dialog[open]")) return;
    if (event.target !== document.body && !$("paper-work").contains(event.target)) return;
    event.preventDefault();
    select(current + (event.shiftKey ? -1 : 1));
  });
  return {
    select,
    render(preview, progress) {
      checklist($, preview, progress);
      if (findings !== preview?.issues) {
        findings = preview?.issues;
        current = 0;
        if (!findings?.length) $("review-message").textContent = "";
      }
      panel.hidden = !!progress || !findings?.length;
      if (!panel.hidden) {
        previous.title = t("上一条意见", "Previous finding") + " · Shift F8";
        next.title = t("下一条意见", "Next finding") + " · F8";
        previous.setAttribute("aria-label", previous.title);
        next.setAttribute("aria-label", next.title);
        fix.textContent = t("预览修正", "Preview fix");
        display();
      }
      if (!$("review-export").hidden) {
        $("review-export-label").textContent = t("导出 ZIP", "Export ZIP");
      }
      // After an explicit check, make the result visible if it can share the
      // screen with the text. Leave other pages and scrolled-away users alone.
      if (checking && !progress) {
        checking = false;
        const editor = $("paper-draft").hidden ? $("paper-reader") : $("paper-draft");
        const view = editor.getBoundingClientRect();
        const guide = $("review-guide");
        const bottom = guide.getBoundingClientRect().bottom;
        if (view.bottom > 0 && bottom > innerHeight && bottom - view.top <= innerHeight) {
          guide.scrollIntoView({ block: "nearest" });
        }
      }
    },
  };
}
