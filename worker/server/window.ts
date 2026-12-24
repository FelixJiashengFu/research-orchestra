// Show the workbench in a window of its own, using a Chromium browser that is
// already installed. The window has a separate profile, so it never touches the
// user's tabs, extensions or sign-ins.
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { cleanEnv, ensureDir, STATE_HOME } from "./util.ts";

const basePort = 37431;

function browsers(): string[] {
  const env = (name: string) => Deno.env.get(name);
  const chosen = env("ORCHESTRA_BROWSER");
  if (chosen) return [chosen];
  switch (Deno.build.os) {
    case "windows": {
      const roots = [env("ProgramFiles(x86)"), env("ProgramFiles"), env("LOCALAPPDATA")];
      return ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"]
        .flatMap((path) => roots.filter(Boolean).map((root) => join(root!, path)));
    }
    case "darwin":
      return ["Google Chrome", "Microsoft Edge", "Chromium"]
        .map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
    default:
      return (env("PATH") ?? "").split(delimiter).filter(Boolean).flatMap((dir) =>
        ["google-chrome", "microsoft-edge", "chromium", "chromium-browser"].map((name) => join(dir, name))
      );
  }
}

export interface Slot {
  /** Stable per slot, because theme and language belong to the page's origin. */
  port: number;
  profile: string;
  release(): void;
}

/** Reserve a profile. Opening the app twice gives two independent windows. */
export async function claimSlot(root = join(STATE_HOME, "window")): Promise<Slot> {
  for (let i = 0; i < 8; i++) {
    const profile = join(root, String(i + 1));
    ensureDir(profile);
    const file = await Deno.open(join(profile, "in-use"), { create: true, write: true });
    // Older Deno 2 releases have no file locks. They share the first slot.
    if (!file.tryLock || await file.tryLock(true)) {
      return { port: basePort + i, profile, release: () => file.close() };
    }
    file.close();
  }
  throw new Error("Too many workbench windows are open");
}

/** Start the window, or return null when no supported browser is installed. */
export function openWindow(url: string, profile: string) {
  const browser = browsers().find((path) => existsSync(path));
  if (!browser) return null;
  return new Deno.Command(browser, {
    args: [
      "--app=" + url,
      "--user-data-dir=" + profile,
      "--window-size=1440,980",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-mode",
      "--disable-sync",
    ],
    env: cleanEnv(),
    clearEnv: true,
    stdin: "null",
    stdout: "null",
    stderr: "null",
  }).spawn();
}
