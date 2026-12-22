import { locale, t, ui } from "./i18n.js";

export function dispatchAccess(job, auth) {
  if (!job?.ticket) {
    return {
      disabled: true,
      note: t(
        "从专用工作台链接启动模型，或把派工参数交给 dispatch。",
        "Use the private workbench link or pass the settings to dispatch.",
      ),
    };
  }
  if (Date.now() >= job.expiresAt) {
    return {
      disabled: true,
      expired: true,
      note: t(
        "本次确认已过期，请重新准备。已创建的本机目录会保留。",
        "This confirmation expired. Prepare again. The existing local directory will be kept.",
      ),
    };
  }
  const time = new Date(job.expiresAt).toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const note = t("仅可启动一次，有效至 ", "Single use. Expires at ") + time + t("。", ".");
  if (auth && !auth.loggedIn) {
    return {
      disabled: true,
      note: t(
        "请先通过 ChatGPT 登录 Codex，然后点击侧栏检查。",
        "Sign in to Codex with ChatGPT, then check the sidebar. ",
      ) + note,
    };
  }
  return { disabled: false, note };
}

export function inspectStage({ $, text, stageName }, task, batch, waveIndex) {
  const upstream = task.dependsOn ?? [];
  const downstream = batch.tasks.filter((item) => item.dependsOn?.includes(task.id));
  const role = {
    research: t("调研", "Research"),
    implement: t("实施", "Implementation"),
    review: t("独立复核", "Review"),
    synthesize: t("汇总", "Synthesis"),
  }[task.role];
  const join = (ids) => ids.map(stageName).join(t("、", ", "));
  $("stage-heading").textContent = stageName(task.id);
  $("stage-meta").textContent = [
    t("第 " + (waveIndex + 1) + " 批", "Batch " + (waveIndex + 1)),
    role,
    task.engine ?? batch.engine,
    task.id,
  ].filter(Boolean).join(" · ");
  const fields = [
    [
      t("前置阶段", "Requires"),
      join(upstream) || t("无，可并行开始", "None, can start in parallel"),
    ],
    [t("后续阶段", "Next"), join(downstream.map((s) => s.id)) || t("最终阶段", "Final stage")],
    [t("文件范围", "File scope"), task.files?.join(", ") || t("仅提交报告", "Report only")],
    [
      ui("沙箱"),
      (task.sandbox ?? batch.sandbox) === "on" ? ui("开启") : t("使用默认设置", "Default"),
    ],
  ];
  $("stage-list").replaceChildren(
    ...fields.flatMap(([key, value]) => [text("dt", key), text("dd", value)]),
  );
  $("stage-prompt").textContent = task.prompt;
  $("stage-dialog").showModal();
}

export function runList($, studies, selected) {
  const filter = $("run-filter").value;
  const query = $("run-query").value.trim().toLowerCase();
  const matches = studies.filter((study) => {
    const state = study.ready ? "ready" : study.active ? "active" : "attention";
    return (filter === "all" || filter === state) && study.id.toLowerCase().includes(query);
  });
  $("run-filters").hidden = !studies.length;
  $("run-count").textContent = studies.length
    ? matches.length + " / " + studies.length +
      (studies.length === 40 ? t(" · 最近", " · recent") : "")
    : "";
  $("runs").disabled = !matches.length;
  $("runs").replaceChildren(...matches.map((r) => {
    const date = new Date(r.createdAt).toLocaleString(locale(), {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const type = r.rounds ? "R" + r.rounds : t("开题", "Proposal");
    const state = r.ready ? ui("可导出") : r.active ? ui("执行中") : ui("需要检查");
    return new Option([date, type, state, r.id].join(" · "), r.id);
  }));
  if (!matches.length) {
    $("runs").add(
      new Option(
        studies.length
          ? t("没有匹配记录", "No matching runs")
          : t("暂无研究记录", "No studies yet"),
        "",
      ),
    );
  } else if (matches.some((r) => r.id === selected)) {
    $("runs").value = selected;
  }
  return $("runs").value;
}

// The status endpoint exposes no dependency edges or timing estimates.
// Use the same completed-stage rule as studyRuns(), including review verdicts.
export const untouched = (task) => !task.attempt && ["blocked", "interrupted"].includes(task.state);

export function stageGroup(task, stale) {
  if (stale || (task.state === "done" && task.verdict && task.verdict !== "PASS")) {
    return "attention";
  }
  if (task.state === "done") return "complete";
  if (task.state === "queued" || task.state === "blocked" || untouched(task)) return "waiting";
  if (["preparing", "running", "finishing"].includes(task.state)) return "active";
  return "attention";
}

export function updateProgress($, status) {
  const completed =
    status.stages.filter((stage) =>
      stageGroup(stage, status.stale.includes(stage.id)) === "complete"
    ).length;
  const total = status.stages.length;
  $("run-meter").max = Math.max(1, total);
  $("run-meter").value = completed;
  $("stage-tally").textContent = t(
    completed + " / " + total + " 个阶段完成 · " + status.sourceCount + " 项资料",
    completed + " / " + total + " stages complete · " + status.sourceCount + " sources",
  );
  $("run-stats").hidden = false;
}
