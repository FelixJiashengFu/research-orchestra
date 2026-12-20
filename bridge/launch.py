"""Import a Studio BagIt packet locally. Only --run requests model-backed writing."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shlex
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STUDIO = ROOT / "studio" / "paper-orchestra"
sys.path.insert(0, str(ROOT / "studio" / "plugins" / "shared" / "mcp_server"))
import po_research_bundle as bagit

sys.path.insert(0, str(STUDIO))
from utils import subscription

MATERIALS = ("idea_sparse.md", "experimental_log.md")
COMPANIONS = (
    "manuscript.md", "manuscript.tex", "evidence.json", "review.json",
    "venue.json", "ledger.json", "worker-report.md",
)
MAX_TEXT = 8 * 1024 * 1024
WARNING = (
    "Writing sends text to Codex using your ChatGPT sign-in and uses your plan allowance. "
    "Scholarly services may receive search terms. Review the inputs before compiling generated TeX. "
    "Model API keys and fallback providers are disabled."
)


def read_packet(path: Path, pin: str | None) -> tuple[dict, dict[str, bytes]]:
    request = {"action": "verify", "bundle_path": str(path)}
    if pin is not None:
        request["expected_manifest_sha256"] = pin
    report = bagit.run(request)
    if not report["valid"]:
        raise ValueError("Bundle verification failed: " + ", ".join(report["issues"]))

    records = {f["path"]: f for f in report["files"]}
    payload = {}
    # Never use archive paths as destinations. Bind each actual read to the
    # verifier's report in case the file changed after the verification pass.
    with zipfile.ZipFile(path) as archive:
        for name in MATERIALS + COMPANIONS:
            if name not in records:
                if name in MATERIALS:
                    raise ValueError(f"Missing Studio input: {name}")
                continue
            size = records[name]["bytes"]
            if size > MAX_TEXT:
                raise ValueError(f"Studio input exceeds 8 MiB: {name}")
            with archive.open("data/" + name) as member:
                data = member.read(size + 1)
            if len(data) != size or hashlib.sha256(data).hexdigest() != records[name]["sha256"]:
                raise ValueError("The archive changed after verification")
            text = data.decode("utf-8")
            if "\x00" in text or (name in MATERIALS and not text.strip()):
                raise ValueError(f"Expected non-empty UTF-8 text: {name}")
            payload[name] = data
    return report, payload


def template_for(venue: str) -> Path:
    base = STUDIO / "templates"
    for path in base.iterdir():
        if path.name != venue or not path.is_dir() or path.is_symlink():
            continue
        files = (path / "template.tex", path / "guidelines.md")
        if all(f.is_file() and not f.is_symlink() for f in files):
            return path
    raise ValueError("Expected a bundled Studio template name, e.g. cvpr2025")


def metadata(payload: dict[str, bytes], name: str) -> dict:
    value = json.loads(payload.get(name, b"{}"))
    if not isinstance(value, dict):
        raise TypeError(f"Expected an object in {name}")
    return value


def materialize(destination: Path, payload: dict[str, bytes], report: dict, venue: str) -> None:
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    raw = destination / "raw_materials"
    raw.mkdir(mode=0o700)
    receipt = {
        "manifestSha256": report["manifestSha256"],
        "venue": venue,
        "files": [f for f in report["files"] if f["path"] in payload],
    }
    for name, data in payload.items():
        folder = raw if name in MATERIALS else destination
        with (folder / name).open("xb") as handle:
            handle.write(data)
    with (destination / "receipt.json").open("x", encoding="utf-8") as handle:
        json.dump(receipt, handle, indent=2)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--input", required=True, type=Path, help="Studio research .zip")
    parser.add_argument("--output", required=True, type=Path, help="New project directory")
    parser.add_argument("--manifest", help="Expected manifestSha256 from a trusted preview")
    parser.add_argument("--venue", help="Template for bundles without venue metadata (default cvpr2025)")
    parser.add_argument("--run", action="store_true", help=WARNING)
    args = parser.parse_args(argv)
    path = args.input.expanduser()
    destination = args.output.expanduser().absolute()
    report, payload = read_packet(path, args.manifest)
    recorded = metadata(payload, "venue.json")
    venue = recorded.get("venue", args.venue or "cvpr2025")
    template = template_for(venue)
    if args.venue is not None and venue != args.venue:
        raise ValueError("Venue conflicts with the recorded writing instructions. Re-export for that venue.")
    issues = metadata(payload, "review.json").get("issues", [])
    if not isinstance(issues, list) or any(not isinstance(item, dict) for item in issues):
        raise ValueError("Invalid review.json issues")
    errors = sum(item.get("severity") == "error" for item in issues)
    if args.run and errors:
        raise ValueError("Fix the errors in the paper workspace and export a new bundle before --run")
    if args.run:
        # Do not create an output directory on a missing/incompatible sign-in.
        subscription.require_login()
    materialize(destination, payload, report, venue)
    print("Verified manifest:", report["manifestSha256"])
    if "review.json" in payload:
        print(f"Recorded audit: {len(issues)} findings, {errors} errors")
    else:
        print("No recorded paper audit.")
    print("Checksums confirm file integrity. Verify provenance and scientific claims independently.")
    command = [
        sys.executable, "-B", str(STUDIO / "paper_writing_cli.py"), "--chatgpt-only",
        "--raw_materials_dir", str(destination / "raw_materials"),
        "--latex_template_dir", str(template),
        "--output_dir", str(destination / "run"),
        "--use_plotting", "false",
    ]
    # The upstream CLI validates arguments and paths before importing any
    # provider dependencies. Isolate this preflight from user-installed code.
    check = [sys.executable, "-I", "-S", *command[1:], "--check-inputs"]
    sys.stdout.flush()
    env = subscription.environment(os.environ)
    result = subprocess.run(check, cwd=STUDIO, env=env, check=False)
    if result.returncode:
        return result.returncode
    if errors:
        print("Resolve the recorded errors in the paper workspace before writing.")
        return 0
    print(WARNING, flush=True)
    if args.run:
        return subprocess.run(command, cwd=STUDIO, env=env, check=False).returncode
    print("No model was launched. To write from the staged inputs, run from", STUDIO)
    if os.name == "nt":
        print("& " + " ".join("'" + part.replace("'", "''") + "'" for part in command))
    else:
        print(shlex.join(command))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError, ValueError, TypeError, KeyError, zipfile.BadZipFile) as exc:
        sys.exit(f"Cannot prepare paper: {exc}")
