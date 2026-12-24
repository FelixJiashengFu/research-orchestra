// Find a working Python 3.11+ without running a shell. Windows ships a
// python3.exe placeholder that only opens the Microsoft Store, so a name on
// PATH proves nothing until the interpreter has answered.
import { delimiter, join } from "node:path";

const windows = Deno.build.os === "windows";
let found: Promise<string> | undefined;

function candidates() {
  const names = windows ? ["python.exe", "python3.exe"] : ["python3", "python"];
  const paths: string[] = [];
  for (const dir of (Deno.env.get("PATH") ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const path = join(dir.replace(/^"|"$/g, ""), name);
      try {
        // Store placeholders are zero-byte reparse points.
        const info = Deno.statSync(path);
        if (info.isFile && !(windows && info.size === 0)) paths.push(path);
      } catch { /* not installed here, or not readable */ }
    }
  }
  // The launcher knows about installations that were never added to PATH.
  if (windows) paths.push(join(Deno.env.get("SystemRoot") ?? "C:\\Windows", "py.exe"));
  return [...new Set(paths)];
}

async function probe(path: string) {
  try {
    const { success, stdout } = await new Deno.Command(path, {
      args: [
        "-I",
        "-c",
        "import sys; sys.stdout.buffer.write(sys.executable.encode()) if sys.version_info >= (3, 11) else sys.exit(1)",
      ],
      stdin: "null",
      stdout: "piped",
      stderr: "null",
      signal: AbortSignal.timeout(10_000),
    }).output();
    return success ? new TextDecoder().decode(stdout) : "";
  } catch {
    return "";
  }
}

async function search() {
  for (const path of candidates()) {
    const executable = await probe(path);
    if (executable) return executable;
  }
  throw new Error(
    "需要 Python 3.11 或更高版本。安装后重试，或用 ORCHESTRA_PYTHON 指定解释器。Python 3.11+ is required.",
  );
}

export function findPython(): Promise<string> {
  const chosen = Deno.env.get("ORCHESTRA_PYTHON");
  if (chosen) return Promise.resolve(chosen);
  found ??= search().catch((e) => {
    found = undefined;
    throw e;
  });
  return found;
}

/** Variables that system libraries need to resolve known folders on Windows. */
export const systemKeys = windows
  ? ["PATH", "PATHEXT", "SystemRoot", "SystemDrive", "WINDIR", "ProgramData", "TEMP", "TMP"]
  : ["PATH", "TMPDIR"];
