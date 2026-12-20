// Shared boundary for Research Orchestra worker, quota and math subprocesses.
// Use only the user's existing ChatGPT login; never read/copy its credentials.
import { isAbsolute } from "node:path";
import {
  chatGPTOnly,
  exec,
  exists,
  findOnPath,
  workerCommand,
} from "./util.ts";

export { chatGPTOnly };
export const subscriptionOnlyMessage =
  "仅使用 ChatGPT 登录的 Codex，不能切换到其他引擎、云任务或 API。";
const needLogin =
  "请在本机运行 codex login 并选择 ChatGPT 登录。未启动模型，也不会切换到 API。";
const noCLI = "未找到 Codex CLI。请安装 Codex 并使用 ChatGPT 登录。";

export function codexPath(): string | null {
  const path = findOnPath("DS_WORKERS_CODEX", "codex");
  if (!path || !isAbsolute(path) || !exists(path)) return null;
  return path;
}

// Pass platform basics and the login location, not arbitrary provider keys,
// custom endpoints, child command overrides or third-party model defaults.
const allowed = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "USERPROFILE",
  "USERNAME",
  "APPDATA",
  "LOCALAPPDATA",
  "SYSTEMROOT",
  "WINDIR",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMDATA",
  "PATHEXT",
  "COMSPEC",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR",
  "CODEX_HOME",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
]);

export function codexEnv() {
  return Object.fromEntries(
    Object.entries(Deno.env.toObject()).filter(([k]) =>
      allowed.has(k.toUpperCase())
    ),
  );
}

export const authArgs = [
  "-c",
  'forced_login_method="chatgpt"',
  "-c",
  'model_provider="openai"',
  "-c",
  "features.plugins=false",
  "-c",
  "features.apps=false",
  "-c",
  "features.hooks=false",
  "-c",
  "features.multi_agent=false",
  "-c",
  "features.multi_agent_v2=false",
  "-c",
  "features.image_generation=false",
  "-c",
  "features.skill_mcp_dependency_install=false",
];

// Never expose login status output. An API key, a nonzero status, a timeout
// or an unknown output format must all fail closed, even in a retry.
async function loggedIn(path: string) {
  try {
    const [cmd, args] = workerCommand(path, ["login", "status"]);
    const r = await exec(cmd, args, {
      clearEnv: true,
      env: codexEnv(),
      timeoutMs: 8000,
    });
    const status = (r.stdout + "\n" + r.stderr).split(/\r?\n/)
      .filter((line) => /logged in/i.test(line));
    return r.code === 0 && !r.timedOut && status.length === 1 &&
      status[0].trim().toLowerCase() === "logged in using chatgpt";
  } catch {
    return false;
  }
}

export async function subscriptionStatus() {
  const cmd = codexPath();
  const ok = cmd !== null && await loggedIn(cmd);
  return {
    available: cmd !== null,
    loggedIn: ok,
    message: ok ? "已通过 ChatGPT 登录 Codex" : cmd ? needLogin : noCLI,
  };
}

export async function requireChatGPT(): Promise<string> {
  const cmd = codexPath();
  if (!cmd) throw new Error(noCLI);
  if (!await loggedIn(cmd)) throw new Error(needLogin);
  return cmd;
}

export function codexModel(spec?: string) {
  const name = (spec ?? "").trim().replace(/^(?:openai|codex):/i, "");
  if (!name || name === "default" || name === "auto") return "";
  if (!/^(?:gpt|codex|o[0-9])[a-z0-9._-]{0,120}$/i.test(name)) {
    throw new Error("请留空使用 Codex 默认模型，或填写有效的 OpenAI 模型名。");
  }
  return name;
}

export function assertCodexEngine(engine: string | undefined) {
  if (chatGPTOnly() && engine !== undefined && engine !== "codex") {
    throw new Error(subscriptionOnlyMessage);
  }
}
