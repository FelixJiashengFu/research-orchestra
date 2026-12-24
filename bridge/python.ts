// Run a bundled Python program with the first suitable interpreter. The host
// keeps the same stdin, stdout and exit code on macOS, Linux and Windows.
import { findPython } from "../worker/server/python.ts";

if (!Deno.args.length) {
  console.error("Usage: deno run bridge/python.ts SCRIPT [arguments]");
  Deno.exit(2);
}
try {
  const child = new Deno.Command(await findPython(), {
    args: ["-B", "-X", "utf8", ...Deno.args],
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    try {
      Deno.addSignalListener(signal, () => {
        try {
          child.kill(signal);
        } catch { /* already finished */ }
      });
    } catch { /* unsupported on this platform */ }
  }
  Deno.exit((await child.status).code);
} catch (e) {
  console.error(e instanceof Error ? e.message : "Python could not be started");
  Deno.exit(1);
}
