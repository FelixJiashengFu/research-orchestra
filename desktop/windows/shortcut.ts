// Add or remove a Start menu entry for this checkout. Nothing else is
// installed. The entry only points at Research-Orchestra.cmd.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (Deno.build.os !== "windows") throw new Error("Start menu shortcuts need Windows");
const [action, folder] = Deno.args;
if (action && !["--remove", "--folder"].includes(action)) {
  throw new Error("Use: deno task shortcut [--remove | --folder PATH]");
}
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const target = join(
  action === "--folder" ? folder : join(Deno.env.get("APPDATA")!, "Microsoft", "Windows", "Start Menu", "Programs"),
  "Research Orchestra.lnk",
);

if (action === "--remove") {
  await Deno.remove(target);
  console.log("已移除 Removed: " + target);
} else {
  // Paths travel as environment variables, so no character in them is code.
  const { success } = await new Deno.Command("powershell.exe", {
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference = 'Stop';" +
      "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:RO_LINK);" +
      "$s.TargetPath = $env:RO_CMD; $s.WorkingDirectory = $env:RO_ROOT;" +
      "$s.IconLocation = $env:RO_ICON; $s.WindowStyle = 7; $s.Save()",
    ],
    env: {
      RO_LINK: target,
      RO_CMD: join(root, "Research-Orchestra.cmd"),
      RO_ROOT: root,
      RO_ICON: join(here, "icon.ico"),
    },
  }).output();
  if (!success) throw new Error("Could not create the shortcut");
  console.log("已添加 Added: " + target);
}
