// Register trusted static markup before rendering any researcher or model text.
// Retain the original text nodes. Swapping languages never reloads the page,
// replaces a form control or searches the rendered document for matching text.
import { english } from "./strings.js";
const key = "research-orchestra-language";
let language = "zh-CN";
try {
  if ((globalThis.orchestraLocale ?? localStorage.getItem(key)) === "en") {
    language = "en";
  }
} catch { /* Preferences are optional. */ }
export const locale = () => language;
export const t = (zh, en) => language === "en" ? en : zh;
export const ui = (source) => t(source, english[source] ?? source);

function capture(root) {
  const entries = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest("script,style,#glass-runs,#glass-dialog,#glass-stage")) {
      continue;
    }
    const original = node.data, label = original.trim();
    if (Object.hasOwn(english, label)) {
      entries.push(() => node.data = original.replace(label, ui(label)));
    }
  }
  for (const el of root.querySelectorAll("[title],[aria-label],[alt],[placeholder]")) {
    for (const attr of ["title", "aria-label", "alt", "placeholder"]) {
      const label = el.getAttribute(attr);
      if (label && Object.hasOwn(english, label)) {
        entries.push(() => el.setAttribute(attr, ui(label)));
      }
    }
  }
  return () => entries.forEach((paint) => paint());
}

const paintPage = capture(document);
const templates = [...document.querySelectorAll("template")].map((item) => capture(item.content));
function paint() {
  document.documentElement.lang = language;
  paintPage();
  templates.forEach((render) => render());
  for (const control of document.querySelectorAll("[data-language]")) {
    control.lang = t("en", "zh-CN");
    control.textContent = t("EN", "中文");
    control.setAttribute("aria-label", t("EN · English", "中文"));
    control.title = t("Switch to English", "切换为中文");
  }
}
function change(next, persist) {
  if (!["zh-CN", "en"].includes(next) || next === language) return;
  language = next;
  paint();
  if (persist) {
    try {
      localStorage.setItem(key, language);
    } catch { /* session only */ }
    globalThis.webkit?.messageHandlers?.orchestraLanguage?.postMessage(language);
  }
  document.dispatchEvent(new Event("orchestra-locale"));
}
export function toggleLanguage() {
  change(t("en", "zh-CN"), true);
}
export function onLanguageChange(callback) {
  document.addEventListener("orchestra-locale", callback);
}
for (const el of document.querySelectorAll("[data-language]")) el.onclick = toggleLanguage;
globalThis.addEventListener("storage", (e) => {
  if (e.key === key) change(e.newValue, false);
});
globalThis.addEventListener("orchestra-native-locale", (e) => change(e.detail, false));
paint();

// Map application validation messages only. Unknown diagnostics keep their
// original detail, including filenames and external tool output.
const errors = {
  "恢复副本已更新，请刷新列表后重试。": "This recovery copy has changed. Refresh the list and try again.",
  "自动保存已关闭，请先在设置中开启。": "Autosave is off. Turn it on in settings first.",
  "已有 30 份恢复副本，请先删除不需要的副本。":
    "You have 30 recovery copies. Delete an unneeded copy before saving another.",
  "请先确认本次操作。": "Confirm this action first.",
  "草稿名称需为 1 至 100 个字符。": "Use a draft name of 1 to 100 characters.",
  "草稿格式无效，请检查输入。": "Invalid draft format. Check the input.",
  "每份本机草稿不能超过 8 MiB。": "Each local draft must be 8 MiB or smaller.",
  "已有 30 份本机草稿，请先手动删除不需要的草稿。":
    "You have 30 local drafts. Delete an unneeded draft before saving another.",
  "草稿不存在或已损坏，请刷新列表。": "This draft is missing or damaged. Refresh the list.",
  "无法访问本机草稿，请检查目录权限和可用空间。":
    "Cannot access local drafts. Check folder permissions and available space.",
  "每条记录请单独占一行，检查引号是否闭合。":
    "Use one line per record. Check that all quotes are closed.",
  "基线后可添加 1 至 3 个方案列。": "Include one to three method columns after the baseline.",
  "最多比较 1000 对数据。": "Use at most 1,000 pairs.",
  "引号与分隔符之间有多余字符。":
    "Unexpected characters between a closing quote and the delimiter.",
  "请提供 1 MB 以内的 CSV 或 TSV 数据。": "Enter CSV or TSV data up to 1 MB.",
  "请填写指标和单位。": "Enter a metric and unit.",
  "请选择指标方向。": "Choose a direction.",
  "首行需要 caseId、baseline 和 1 至 3 个不同的方案名。":
    "Start with caseId, baseline and one to three distinct method names.",
  "先选择一项资料或导入数据，再预览实验计划。":
    "Add at least one source or dataset before previewing experiments.",
  "请按导入表格的方案列数选择实验轮次。":
    "Select one round per method column in the imported table.",
  "请先打开已复核的稿件版本。": "Open the reviewed manuscript first.",
  "稿件版本已变化，请重新打开本次运行。": "The draft changed. Reopen this run.",
  "请先预览，再确认当前版本。": "Preview and confirm the current version first.",
  "请选择已安装的投稿模板。": "Choose an installed template.",
  "请提供全部实验轮次。": "Supply all experimental rounds.",
  "请缩小稿件或实验数据。": "Reduce the size of the manuscript or evidence.",
  "预览已过期，请重新检查稿件。": "Preview expired. Check the draft again.",
  "研究包中的证据索引与原始观测复算结果不一致，请核对原始文件。":
    "The archived ledger disagrees with the recomputed data. Check the original file.",
  "清单摘要与指定版本不符，请核对原包和完整摘要。":
    "The manifest hash does not match. Check the archive and hash.",
  "无法校验研究包。请选用工作台导出的完整 ZIP，确认文件没有损坏。":
    "Verification failed. Choose the complete, unmodified ZIP exported by the workbench.",
  "PaperOrchestra: 请选择包含 9 个资料文件的研究包。其他 BagIt 文件请用 verify 校验。":
    "Choose a study ZIP with nine files. Use verify for other BagIt archives.",
  "PaperOrchestra: 不支持此版本的研究包。": "Unsupported study archive version.",
  "PaperOrchestra: 研究包中的证据结构不完整。": "The archive is missing required evidence fields.",
  "请使用专用工作台链接。": "Use the private workbench link.",
  "研究包不能超过 8 MiB。": "The archive must not exceed 8 MiB.",
  "本次计划已使用或已过期，请重新创建研究。":
    "This plan was already used or expired. Create a new study.",
  "未找到 Codex CLI。请安装 Codex 并使用 ChatGPT 登录。":
    "Install the Codex CLI and sign in with ChatGPT.",
  "请在本机运行 codex login 并选择 ChatGPT 登录。未启动模型，也不会切换到 API。":
    "Sign in to Codex with ChatGPT. No model started and no API fallback was used.",
  "请留空使用 Codex 默认模型，或填写有效的 OpenAI 模型名。":
    "Enter an OpenAI model or leave blank to use the Codex default.",
  "请将正文和汇总缩短至 80 KB 以内再试。": "Shorten the draft and summary to 80 KB or less.",
  "Codex 写作超时，已停止。原稿保持不变。": "Codex timed out. The original draft is unchanged.",
  "Codex 未完成写作，请检查 ChatGPT 登录、网络和可用额度。原稿保持不变。":
    "Writing failed. Check your sign-in, network and allowance. Your draft is unchanged.",
  "ChatGPT 当前额度不可用，已停止。未切换到 API。":
    "Your ChatGPT allowance is unavailable. No API fallback was used.",
  "Codex 返回了无效的稿件。": "Codex returned an invalid draft.",
  "Codex 未返回正文。": "Codex returned an empty draft.",
};
const chinese = {
  "hypothesis must be nonempty and at most 2048 UTF-8 bytes": "请缩短已有假设，最多 2,048 个 UTF-8 字节。",
  "maxTokens must be a positive safe integer": "Token 预算需要填写正整数。",
  "Invalid DOI": "请核对 DOI 的数字前缀和斜杠后的内容。",
  "Invalid DOI prefix": "请使用以 10. 开头的 DOI。",
  "Sources need a DOI, https:// URL or repo:path": "请填写 DOI 或 HTTPS 链接，本机文件请通过导入添加。",
  "Use a short stable source reference without query, fragment or credentials": "请使用简短的稳定链接，去掉查询参数、片段和登录信息。",
  "A study needs a question of 1..8192 bytes": "请填写研究问题，UTF-8 编码后最多 8,192 字节。",
  "Attach up to 12 UTF-8 text files": "最多添加 12 个 UTF-8 文本文件。",
  "Attach nonempty UTF-8 text, 1 MB total": "请上传非空的 UTF-8 文件，合计最多 1 MB。",
  "Choose distinct plain input filenames such as data.csv":
    "文件名需各不相同，请使用 data.csv 等常规文本文件名。",
  "Choose at most 24 distinct sources including attachments":
    "含附件在内最多添加 24 项不同的资料。",
  "Non-finite measurement or aggregate": "计算结果超出数值范围，请缩放单位。",
  "Body too large": "数据超出上限，请缩小输入后重试。",
};
export function problemMessage(raw) {
  if (locale() !== "en") return Object.hasOwn(chinese, raw) ? chinese[raw] : raw;
  if (Object.hasOwn(errors, raw)) return errors[raw];
  const cell = /^第 (\d+) 行、第 (\d+) 列(.*)$/.exec(raw);
  if (cell) {
    const suffix = cell[3].includes("过小")
      ? "value too small. Rescale the unit."
      : cell[3].includes("整数")
      ? "integer exceeds the safe range. Rescale the unit."
      : "enter a finite number. Missing values cannot be treated as zero.";
    return "Row " + cell[1] + ", column " + cell[2] + " · " + suffix;
  }
  const row = /第 (\d+) 行(.*)/.exec(raw);
  if (row) {
    const widths = /有 (\d+) 列，表头有 (\d+) 列/.exec(row[2]);
    const issue = widths
      ? widths[1] + " columns, expected " + widths[2] + ". Check delimiters and missing values."
      : row[2].includes("重复")
      ? "duplicate sample ID."
      : row[2].includes("缺少")
      ? "missing sample ID."
      : row[2].includes("引号")
      ? "check the quotes."
      : "the ID must have no control characters and fit in 128 UTF-8 bytes.";
    return "Row " + row[1] + " · " + issue;
  }
  return raw;
}
