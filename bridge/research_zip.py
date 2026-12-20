"""Verified, allowlisted inputs shared by local editing and the writing pipeline."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import zipfile

import po_research_bundle as bagit

MATERIALS = ("idea_sparse.md", "experimental_log.md")
COMPANIONS = (
    "manuscript.md", "manuscript.tex", "evidence.json", "review.json",
    "venue.json", "ledger.json", "worker-report.md",
)
MAX_TEXT = 8 * 1024 * 1024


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


def metadata(payload: dict[str, bytes], name: str) -> dict:
    value = json.loads(payload.get(name, b"{}"))
    if not isinstance(value, dict):
        raise TypeError(f"Expected an object in {name}")
    return value


def reopen(path: Path, pin: str | None) -> dict:
    """Read a Research Orchestra archive without trusting its previous verdict."""
    report, payload = read_packet(path, pin)
    required = set(MATERIALS + COMPANIONS)
    if set(payload) != required or report["fileCount"] != len(required):
        raise ValueError("请选择包含 9 个资料文件的研究包。其他 BagIt 文件请用 verify 校验。")
    ledger = metadata(payload, "ledger.json")
    if ledger.get("version") != 1:
        raise ValueError("不支持此版本的研究包。")
    goal = ledger.get("goal")
    if goal is None:
        # v0.3 wrote the unabridged goal only in the generated writing brief.
        brief = payload["idea_sparse.md"].decode("utf-8")
        _, found, rest = brief.partition("\n\n## Research question\n\n")
        goal, end, _ = rest.partition("\n\n## Hypothesis\n\n")
        if not found or not end:
            raise ValueError("旧版研究包缺少写作主题，请改用证据 JSON 和 Markdown 导入。")
    evidence = metadata(payload, "evidence.json")
    if set(evidence) != {"study", "protocol", "rounds"}:
        raise ValueError("研究包中的证据结构不完整。")
    return {
        "manifestSha256": report["manifestSha256"],
        "ledger": ledger,
        "goal": goal,
        "venue": metadata(payload, "venue.json")["venue"],
        "evidence": evidence,
        "draft": payload["manuscript.md"].decode("utf-8"),
    }
