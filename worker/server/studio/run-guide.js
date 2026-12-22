import { locale, t, ui } from "./i18n.js";
import { stageGroup, untouched } from "./workflow.js";

function groups() {
  return {
    complete: t("已完成", "Complete"),
    active: t("进行中", "In progress"),
    waiting: t("等待中", "Waiting"),
    attention: t("需处理", "Needs attention"),
  };
}

function advice(item, { active, resumable }) {
  const { task, stale, group } = item;
  if (group === "attention") {
    const reason = stale
      ? t(
        "上游结果已变化。先核对上游阶段，再用最新输入重试。",
        "Upstream results changed. Check them before retrying with fresh inputs.",
      )
      : task.verdict === "REVISE"
      ? t(
        "复核要求修订。先核对意见、修正相关结果，再把修改依据写进重试反馈。",
        "The reviewer requested changes. Check the notes, correct the result and include evidence in your retry feedback.",
      )
      : task.state === "timeout"
      ? t(
        "此阶段超时。检查任务范围和输入，再把需要集中核对的内容写进重试反馈。",
        "This stage timed out. Check its scope and inputs, then narrow the request in your retry feedback.",
      )
      : task.state === "interrupted" || task.state === "cancelled"
      ? t(
        "此阶段未能完成。核对已有记录后，可在反馈中注明还需要完成的内容。",
        "This stage stopped early. Check existing work and describe what remains in the retry feedback.",
      )
      : t(
        "先核对该阶段的错误或复核意见。处理原因后，说明修正方法再重试。",
        "Check the error or reviewer notes. Address the cause, then describe your fix before retrying.",
      );
    return reason +
      (active
        ? t("等待本次执行结束后再重试。", " Wait for active tasks to finish before retrying.")
        : "");
  }
  if (active) {
    return group === "active"
      ? t(
        "运行中，结果会自动更新。排队中的任务可能还在等待前置阶段或空闲工人。",
        "Results update automatically. Queued tasks may be waiting on earlier stages or available workers.",
      )
      : t(
        "任务仍在队列中，可能在等待前置阶段或空闲工人。进度会自动更新。",
        "Tasks are queued, possibly waiting on earlier stages or available workers. Progress updates automatically.",
      );
  }
  return resumable
    ? t(
      "已有结果会保留。确认继续派工后，只启动还没执行过的阶段。",
      "Existing results stay intact. Confirm to start only the stages that have not run yet.",
    )
    : t(
      "检查尚未通过的阶段和复核意见。若记录没有变化，请刷新运行状态。",
      "Inspect outstanding stages and review notes. Refresh the run if nothing changes.",
    );
}

// Only predefined labels, ordinals and numeric counts may leave the workbench.
// Stage IDs and engine names can be user-defined. Never copy them or raw logs.
function diagnostic(items) {
  const labels = groups();
  const lines = [
    "Research Orchestra · " + t("阶段排障摘要", "Stage diagnostics"),
    ...Object.entries(labels).map(([key, label]) =>
      label + " · " + items.filter((entry) => entry.group === key).length
    ),
    "",
  ];
  for (const { task, group, stale, number } of items) {
    const state = [
        "queued",
        "preparing",
        "running",
        "finishing",
        "done",
        "blocked",
        "cancelled",
        "interrupted",
        "timeout",
        "failed",
      ].includes(task.state)
      ? task.state
      : "unknown";
    const verdict = ["PASS", "REVISE"].includes(task.verdict) ? task.verdict : "";
    const attempt = Number.isSafeInteger(task.attempt) && task.attempt >= 0 ? task.attempt : "—";
    lines.push(
      [
        "#" + number,
        labels[group],
        state,
        verdict,
        stale ? "stale" : "",
        t("尝试 ", "Attempts ") + attempt,
      ].filter(Boolean).join(" · "),
    );
  }
  return new Blob([lines.join("\n") + "\n"], { type: "text/plain;charset=utf-8" });
}

export function bindRunGuide(
  { $, button, text, icon, svg, stageName, states, download, startRetry },
) {
  const panel = $("run-guide"), stages = $("progress"), select = $("stage-filter");
  let signature, selected, items = [], focusIndex = 0;
  const legend = $("stage-legend");
  const empty = button("", () => filter("all", true), "quiet");
  const move = (node) => {
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center" });
  };
  stages.setAttribute("aria-label", t("阶段列表", "Stage list"));
  $("report-note").tabIndex = -1;
  $("manuscript").tabIndex = 0;
  $("view-guidance").onclick = () => move($("run-next"));
  $("download-status").onclick = () => download("stage-diagnostics.txt", diagnostic(items));
  select.onchange = () => filter(select.value);
  function filter(key, focus = false) {
    select.value = key;
    for (const row of items) row.node.hidden = key !== "all" && row.group !== key;
    empty.hidden = items.some((row) => !row.node.hidden);
    for (const btn of legend.children) {
      btn.setAttribute("aria-pressed", String(key === btn.dataset.group));
    }
    if (focus) move(select);
  }

  function overview() {
    const plot = svg("svg", { viewBox: "0 0 100 100" });
    const counts = Object.entries(groups()).map(([key, label]) => ({
      key,
      label,
      count: items.filter((item) => item.group === key).length,
    }));
    const previous = select.value || "all";
    select.replaceChildren(new Option(t("全部阶段", "All stages") + " · " + items.length, "all"));
    legend.replaceChildren();
    let offset = 0;
    for (const { key, label, count } of counts) {
      const portion = count / Math.max(1, items.length) * 100;
      if (count) {
        const line = portion === 100 ? portion : portion - Math.min(1.25, portion / 4);
        const arc = svg("circle", {
          cx: 50,
          cy: 50,
          r: 42,
          pathLength: 100,
          transform: "rotate(-90 50 50)",
          "stroke-dasharray": line + " " + (100 - line),
          "stroke-dashoffset": -offset,
          "data-group": key,
        });
        plot.append(arc);
        offset += portion;
      }
      select.add(new Option(label + " · " + count, key));
      const btn = button("", () => filter(select.value === key ? "all" : key, true));
      btn.dataset.group = key;
      btn.setAttribute("aria-controls", "progress");
      btn.append(text("span", label), text("strong", count));
      legend.append(btn);
    }
    const percentage = Math.round(100 * counts[0].count / Math.max(1, items.length));
    $("stage-chart").replaceChildren(
      plot,
      text("strong", percentage + "%"),
      text("small", counts[0].label),
    );
    filter(previous);
  }

  function stage(task, index, stale, retry, reviews) {
    const group = stageGroup(task, stale);
    const name = stageName(task.id);
    const number = String(index + 1).padStart(2, "0");
    const label = stale
      ? t("输入过期", "Stale input")
      : group === "attention" && task.verdict === "REVISE"
      ? t("需修订", "Revise")
      : group === "attention" && task.state === "done"
      ? t("复核未通过", "Not approved")
      : untouched(task) && task.state === "interrupted"
      ? t("未启动", "Not started")
      : ui(states[task.state] || task.state);
    const node = text("div", "", "stage");
    node.dataset.group = group;
    node.tabIndex = -1;
    node.setAttribute("role", "group");
    node.setAttribute("aria-label", number + " · " + name + " · " + label);
    node.append(
      text("span", name),
      text("span", label, "stage-state"),
      text("b", number, "stage-index"),
    );
    if (retry && task.state !== "blocked") {
      const control = button(t("重试", "Retry"), () => startRetry(task.id), "quiet");
      control.setAttribute("aria-label", control.textContent + " · " + name);
      node.append(control);
    }
    node.append(text(
      "small",
      task.engine +
        (task.attempt
          ? t(" · 第 ", " · Attempt ") + task.attempt + t(" 次", "")
          : t(" · 尚未运行", " · Not started")) +
        (task.head ? " · " + task.head.slice(0, 10) : ""),
    ));
    if (task.error) node.append(text("small", task.error, "error"));
    if (task.review) {
      const detail = document.createElement("details");
      detail.dataset.stage = task.id;
      detail.open = reviews.has(task.id);
      detail.append(text("summary", t("复核意见", "Review notes")), text("p", task.review, "hint"));
      node.append(detail);
    }
    return { task, group, number, stale, name, node, label };
  }

  function guide(status, options) {
    const issues = items.filter((item) => item.group === "attention");
    focusIndex %= Math.max(1, issues.length);
    const target = issues[focusIndex] || items.find((item) => item.group === "active") ||
      items.find((item) => item.group === "waiting");
    const next = $("next-issue"), jump = $("stage-jump");
    next.hidden = issues.length < 2;
    next.textContent = t("下一项", "Next issue") + " · " + (focusIndex + 1) + " / " + issues.length;
    next.onclick = () => {
      focusIndex++;
      guide(status, options);
    };
    const resume = options.resumable && options.control && !issues.length;
    jump.hidden = !target && !status.ready;
    jump.replaceChildren(
      status.ready
        ? t("查看研究记录", "View report")
        : resume
        ? t("定位继续按钮", "Find resume button")
        : target?.task.review
        ? t("查看复核意见", "Read review notes")
        : t("定位阶段", "Locate stage"),
      icon("arrow"),
    );
    jump.onclick = () => {
      if (status.ready) return move($("manuscript").hidden ? $("report-note") : $("manuscript"));
      if (resume) return move($("resume"));
      if (target.node.hidden) filter(target.group);
      const details = target.node.querySelector("details");
      if (details) details.open = true;
      move(target.node);
    };
    $("next-step").textContent = status.ready
      ? t("所有阶段已通过", "All stages complete")
      : target
      ? target.number + " · " + target.name + " · " + target.label
      : t("请核对当前记录", "Check the current run");
    const help = status.ready
      ? t(
        "核对记录和来源后，选择下方的格式保存当前版本。",
        "Check the report and sources, then choose an export format below.",
      )
      : target
      ? advice(target, options)
      : t("刷新运行记录，重新检查状态。", "Refresh to recheck the run.");
    $("run-advice").textContent = help +
      (!status.ready && !options.control
        ? t(
          "此窗口只可查看。请回到启动这次研究的工作台操作。",
          " Read-only here. Manage this run from its original workbench.",
        )
        : "");
    $("run-next").dataset.group = target?.group || "complete";
  }

  function render(status, options) {
    const same = selected === options.runId;
    // Regular polling must not collapse notes, reset filters or steal focus.
    const key = JSON.stringify([locale(), status, options]);
    if (key === signature) return;
    const reviews = new Set(
      same ? [...stages.querySelectorAll("details[open]")].map((el) => el.dataset.stage) : [],
    );
    const active = document.activeElement;
    const previous = same && items.find((item) => item.node.contains(active));
    const legendFocus = same && active.closest?.("#stage-legend button")?.dataset.group;
    if (!same) {
      select.value = "all";
      focusIndex = stages.scrollTop = 0;
    }
    selected = options.runId;
    signature = key;
    const retry = options.control && !options.active && !status.ready;
    items = status.stages.map((task, index) =>
      stage(task, index, status.stale.includes(task.id), retry, reviews)
    );
    empty.textContent = t("没有匹配阶段，显示全部", "No matches. Show all stages");
    stages.replaceChildren(...items.map((item) => item.node), empty);
    select.setAttribute("aria-label", t("按状态筛选阶段", "Filter stages by status"));
    stages.setAttribute("aria-label", t("阶段列表", "Stage list"));
    legend.setAttribute("aria-label", t("按状态查看阶段", "Show stages by status"));
    $("view-guidance").textContent = t("查看下一步", "Next steps");
    $("download-status").replaceChildren(icon("down"), t("下载排障摘要", "Download diagnostics"));
    $("status-privacy").textContent = t(
      "仅含阶段序号、状态、尝试次数与复核结论。",
      "Only stage numbers, status, attempts and verdicts.",
    );
    panel.hidden = $("stage-tools").hidden = false;
    overview();
    guide(status, options);
    if (previous) {
      const row = items.find((item) => item.task.id === previous.task.id && !item.node.hidden)
        ?.node;
      const focus = row?.querySelector(active.tagName === "SUMMARY" ? "summary" : "button") ||
        row || select;
      focus.focus({ preventScroll: true });
    } else if (legendFocus) {
      legend.querySelector('[data-group="' + legendFocus + '"]')?.focus({ preventScroll: true });
    }
  }

  return {
    render,
    reportUnavailable() {
      signature = undefined;
      $("readiness").dataset.group = $("run-next").dataset.group = "attention";
      $("readiness").textContent = t("读取失败", "Read failed");
      $("next-step").textContent = t("暂时无法读取研究记录", "Could not read the report");
      $("run-advice").textContent = t(
        "阶段状态已保留。请核对下方的提示，再重新读取当前版本。",
        "The stage list is still available. Check the message below and try loading this version again.",
      );
      $("stage-jump").hidden = true;
    },
    clear() {
      signature = selected = undefined;
      panel.hidden = $("stage-tools").hidden = true;
      stages.replaceChildren();
      items = [];
    },
  };
}
