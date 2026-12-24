"""Build the Apple Silicon app from tracked files and verified release runtimes."""
from __future__ import annotations
import argparse
import hashlib
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[2]
MAC = ROOT / "desktop" / "macos"
VERSION = plistlib.loads((MAC / "Info.plist").read_bytes())["CFBundleShortVersionString"]
NAME = "Research Orchestra"
PRODUCT = f"Research-Orchestra-{VERSION}-macOS-arm64"
# Pin portable distributions. Homebrew executables may link to Homebrew libraries.
ASSETS = {
    "codex.tgz": (
        "https://registry.npmjs.org/@openai/codex/-/codex-0.176.0-darwin-arm64.tgz",
        "c9bb2f2eb8be9413151785a33ad59665fb895cbcaff402d2f5c28fe72e07c2b8"),
    "CODEX-LICENSE": (
        "https://raw.githubusercontent.com/openai/codex/rust-v0.176.0/LICENSE",
        "d17f227e4df5da1600391338865ce0f3055211760a36688f816941d58232d8dc"),
    "CODEX-NOTICE": (
        "https://raw.githubusercontent.com/openai/codex/rust-v0.176.0/NOTICE",
        "9d71575ecfd9a843fc1677b0efb08053c6ba9fd686a0de1a6f5382fd3c220915"),
    "deno.tgz": (
        "https://registry.npmjs.org/@deno/darwin-arm64/-/darwin-arm64-2.9.9.tgz",
        "3d2a2ceb7bc3986341a35fac308b74b9d3c4ee978355995257cf90be8486aa46"),
    "DENO-LICENSE": (
        "https://raw.githubusercontent.com/denoland/deno/v2.9.9/LICENSE.md",
        "f62497fffecc0852960c8d3e6934b9db86d16396e9b604072e923892cae3a588"),
    "node.tgz": (
        "https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.gz",
        "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"),
    "python.tgz": (
        "https://github.com/astral-sh/python-build-standalone/releases/download/20261026/"
        "cpython-3.12.16%2B20261026-aarch64-apple-darwin-install_only_stripped.tar.gz",
        "353d5f1b4fd2715e7053f12f068435d5bbad16b91e057006b5d01e0925709a7e"),
}


def run(*args, **options):
    subprocess.run(list(map(str, args)), check=True, **options)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def extract(cache, runtime):
    cache.mkdir(parents=True, exist_ok=True)
    for name, (url, expected) in ASSETS.items():
        path = cache / name
        if not path.exists():
            run("curl", "--fail", "--location", "--retry", "3", "--proto", "=https", url, "-o", path)
        if digest(path) != expected:
            raise RuntimeError("Invalid runtime digest: " + name)
    runtime.mkdir(parents=True)
    for notice in ("DENO-LICENSE", "CODEX-LICENSE", "CODEX-NOTICE"):
        shutil.copyfile(cache / notice, runtime / notice)
    codex_prefix = "package/vendor/aarch64-apple-darwin/"
    codex_files = ["bin/codex", "bin/codex-code-mode-host", "codex-path/rg", "codex-package.json"]
    for archive, members in [
        ("deno.tgz", {"package/deno": "deno"}),
        ("codex.tgz", {codex_prefix + f: "codex-cli/" + f for f in codex_files}),
        ("node.tgz", {"node-v24.24.0-darwin-arm64/bin/node": "node",
                      "node-v24.24.0-darwin-arm64/LICENSE": "NODE-LICENSE"}),
    ]:
        with tarfile.open(cache / archive) as source:
            for item, dest in members.items():
                (runtime / dest).parent.mkdir(parents=True, exist_ok=True)
                with source.extractfile(item) as fp, (runtime / dest).open("xb") as output:
                    shutil.copyfileobj(fp, output)
                if Path(dest).name in ("node", "deno", "codex", "rg", "codex-code-mode-host"):
                    (runtime / dest).chmod(0o755)
    with tarfile.open(cache / "python.tgz") as source:
        for entry in source:
            path = Path(entry.name)
            if not entry.isfile() or ".." in path.parts:
                continue
            if "site-packages" in path.parts or "ensurepip" in path.parts or "config-3.12-darwin" in path.parts:
                continue
            if entry.name != "python/bin/python3.12" and not entry.name.startswith("python/lib/python3.12/"):
                continue
            if path.suffix in (".so", ".pyc", ".a"):
                continue
            target = runtime / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.extractfile(entry) as fp, target.open("xb") as output:
                shutil.copyfileobj(fp, output)
    binary = runtime / "python/bin/python3.12"
    binary.chmod(0o755)
    for alias in ("python", "python3"):
        (binary.parent / alias).symlink_to(binary.name)
    for program in [binary, runtime / "node", runtime / "deno", runtime / "codex-cli/bin/codex",
                    runtime / "codex-cli/bin/codex-code-mode-host", runtime / "codex-cli/codex-path/rg"]:
        libs = subprocess.check_output(["otool", "-L", str(program)], text=True).splitlines()[1:]
        if any(not line.strip().startswith(("/System/", "/usr/lib/")) for line in libs):
            raise ValueError(f"Non-portable executable {program.name}: {libs}")
        if subprocess.run(["codesign", "--verify", str(program)], capture_output=True).returncode:
            run("codesign", "--force", "--sign", "-", program)
        if program.name != "codex-code-mode-host":
            run(program, "--version")
    run(binary, "-I", "-B", "-c", "import hashlib, ssl, sqlite3, zipfile, subprocess, ctypes, math, json")


def shell(app, staging):
    macos = app / "Contents/MacOS"
    resources = app / "Contents/Resources"
    macos.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(MAC / "Info.plist", app / "Contents/Info.plist")
    run("swiftc", "-O", "-target", "arm64-apple-macos13.5", "-framework", "AppKit",
        "-framework", "WebKit", MAC / "main.swift", "-o", macos / "ResearchOrchestra", cwd=ROOT)
    with tempfile.TemporaryDirectory(dir=staging) as tmp:
        icons = Path(tmp) / "AppIcon.iconset"
        icons.mkdir()
        for size in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                target = icons / (f"icon_{size}x{size}" + ("@2x" if scale == 2 else "") + ".png")
                run("sips", "-Z", size * scale, ROOT / "worker/server/studio/assets/mark.png",
                    "--out", target, stdout=subprocess.DEVNULL)
        run("iconutil", "-c", "icns", icons, "-o", resources / "AppIcon.icns")
    run("codesign", "--force", "--sign", "-", "--timestamp=none", app)
    run("codesign", "--verify", "--deep", "--strict", app)


def copy_sources(dest):
    # Explicit Git allowlist. Never copy local model configuration or research data.
    wanted = ["LICENSE", "NOTICE", "worker/LICENSE", "worker/icon.svg", "worker/server",
              "worker/examples/research-evidence.json", "examples/assay.csv", "bridge/paper.py", "bridge/research_zip.py",
              "bridge/stats_check.py", "bridge/figure_tex.py",
              "studio/LICENSE", "studio/THIRD_PARTY_NOTICES.md", "studio/plugins/shared/mcp_server",
              "studio/paper-orchestra/LICENSE", "studio/paper-orchestra/THIRD_PARTY_NOTICES.md",
              "studio/paper-orchestra/templates", "studio/paper-orchestra/utils"]
    listing = subprocess.check_output(["git", "ls-files", "-z", "--", *wanted], cwd=ROOT)
    for entry in filter(None, listing.decode().split("\0")):
        source = ROOT / entry
        if source.is_symlink() or source.name in (".env", "providers.json") or source.suffix in (".pem", ".key", ".db"):
            raise RuntimeError("Unexpected app resource " + entry)
        target = dest / entry
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    for item in ["worker/server/main.ts", "worker/server/subscription.ts", "worker/server/python.ts",
                 "worker/server/citations.ts", "worker/server/window.ts", "worker/server/studio/figure.js",
                 "bridge/paper.py", "bridge/research_zip.py", "bridge/stats_check.py", "bridge/figure_tex.py"]:
        if not (dest / item).is_file():
            raise RuntimeError("Add all required source files to the Git index before packaging: " + item)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / "artifacts/runtime-cache")
    parser.add_argument("--stage", type=Path, default=ROOT / "artifacts/stage")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/dist")
    parser.add_argument("--runtime-only", action="store_true")
    parser.add_argument("--smoke-test", action="store_true")
    parser.add_argument("--app-only", action="store_true")
    args = parser.parse_args()
    stage = args.stage.resolve()
    app = stage / (NAME + ".app")
    resources = app / "Contents/Resources"
    if app.exists():
        raise SystemExit("Use a fresh --stage directory.")
    extract(args.cache.resolve(), resources / "runtime")
    if args.runtime_only:
        return
    copy_sources(resources / "orchestra")
    shell(app, stage)
    if args.smoke_test:
        run(app / "Contents/MacOS/ResearchOrchestra", "--smoke-test", timeout=100)
    if args.app_only:
        return
    (stage / "Applications").symlink_to("/Applications")
    if set(stage.iterdir()) != {app, stage / "Applications"}:
        raise RuntimeError("Unexpected files in release staging area")
    args.output.mkdir(parents=True, exist_ok=True)
    dmg = args.output / (PRODUCT + ".dmg")
    run("hdiutil", "create", "-volname", NAME, "-srcfolder", stage, "-format", "UDZO", "-fs", "HFS+", dmg)
    run("hdiutil", "verify", dmg)
    archive = args.output / (PRODUCT + ".zip")
    if archive.exists():
        raise FileExistsError(archive)
    run("ditto", "-c", "-k", "--norsrc", "--keepParent", app, archive)
    with (args.output / "SHA256SUMS.txt").open("x") as out:
        for item in [dmg, archive]:
            out.write(f"{digest(item)}  {item.name}\n")


if __name__ == "__main__":
    main()
