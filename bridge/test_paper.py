"""Test the offline bridge with actual PaperOrchestra modules and a one-pair study."""

import json
import os
import sqlite3
from unittest.mock import patch
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import paper

ROW = "| [R1] | 1 | 4 | 2 | 2 | n/a | 1 / 0 / 0 |"


class PaperTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.bundle = str(Path(temp.name) / "研究.zip")
        metric = dict(metric="time", unit="ms", direction="minimize")
        self.packet = {
            "kind": "table", "goal": "比较耗时", "venue": "cvpr2025", "markdown": ROW,
            "study": {"rounds": 1, "sources": [{"kind": "dataset", "ref": "repo:inputs/data.csv"}]},
            "protocol": dict(metric, sources=["S1"], cases=["a"], hypothesis="lower", baseline="A", method="paired"),
            "rounds": [dict(method="X", unit="ms", environment="local", command="untrusted text",
                            observations=[dict(caseId="a", baseline=4, candidate=2)])],
            "summary": dict(metric, complete=True, manuscriptChecked=False, rounds=[
                dict(round=1, method="X", pairs=1, baselineMean=4, candidateMean=2, improvement=2,
                     wins=1, ties=0, losses=0, minImprovement=2, maxImprovement=2, pairedSD=None),
            ]),
        }

    def preview(self, **changes):
        return paper.process({"action": "preview", "packet": dict(self.packet, **changes)})

    def test_edit_and_pinned_roundtrip(self):
        draft = "[S1] 改稿\n[R1] improvement=2.00 ms"
        self.packet.update(draft=draft, venue="journal-acs-jctc-jpc-jcim")
        preview = self.preview()
        self.assertEqual(preview["issues"], [])
        self.assertIn("JCTC", preview["venueNote"])
        pin = preview["manifestSha256"]
        request = dict(action="bundle", packet=self.packet, expectedManifestSha256=pin)
        self.assertEqual(paper.process(request, self.bundle), preview)
        with self.assertRaises(FileExistsError):
            paper.process(request, self.bundle)
        verified = paper.process(dict(action="verify", expectedManifestSha256=pin), source=self.bundle)
        self.assertTrue(verified["valid"])
        with zipfile.ZipFile(self.bundle) as archive:
            self.assertIn(draft, archive.read("data/idea_sparse.md").decode())
            self.assertIn(b"Mean improvement 2 ms", archive.read("data/experimental_log.md"))
            self.assertEqual(ROW, archive.read("data/worker-report.md").decode())
            self.assertEqual(draft, archive.read("data/manuscript.md").decode())
            review = json.loads(archive.read("data/review.json"))
            self.assertEqual(review["citations"], {"S1": [1], "R1": [2]})
            self.assertEqual(review["prose"]["ran"], ["builtin"])
            self.assertNotIn("sourcePath", review["prose"])
            self.assertEqual(set(json.loads(archive.read("data/evidence.json"))), {"study", "protocol", "rounds"})

    def test_stale_draft_refused_without_creating_archive(self):
        pin = self.preview()["manifestSha256"]
        self.packet["draft"] = "changed [R1] [S1]"
        with self.assertRaisesRegex(ValueError, "differs"):
            paper.process(dict(action="bundle", packet=self.packet, expectedManifestSha256=pin), self.bundle)
        self.assertFalse(Path(self.bundle).exists())

    def test_templates_and_provenance(self):
        for path in (paper.BACKEND / "templates").iterdir():
            if path.is_dir():
                with self.subTest(venue=path.name):
                    self.assertTrue(paper.template_info(path.name)["venueNote"])
        with self.assertRaises(ValueError):
            self.preview(venue="../../templates")
        with self.assertRaises(ValueError):
            self.preview(kind="reviewed")
        reviewed = self.preview(kind="reviewed", runId="a", head="b" * 40, draft="[R1] [S1]")
        self.assertEqual(reviewed["ledger"]["head"], "b" * 40)
        self.assertNotIn("head", self.preview(kind="evidence", head="b" * 40)["ledger"])
        self.assertEqual(self.preview(kind="evidence")["issues"], [])
        self.packet["summary"]["complete"] = False
        with self.assertRaises(ValueError):
            self.preview()

    def test_draft_citations_and_prose(self):
        result = self.preview(draft="毫无疑问 [S2] [R01]\nTODO")
        codes = {issue["code"] for issue in result["issues"]}
        self.assertEqual(codes, {"missing-source", "missing-round", "unknown-source", "unknown-round",
                                 "prose-Overclaim", "prose-Placeholder"})
        self.assertEqual(result["issues"][-1]["line"], 2)

    def test_numeric_claims_and_paired_rows(self):
        self.assertEqual(self.preview()["issues"], [])
        for line in ["[R1] improvement=+3 ms", "[R1] improvement=2 s", "[R1] improvement=NaN ms",
                     ROW.replace("4", "5"), ROW.replace("n/a", "0"), ROW.replace("1 / 0", "0 / 1")]:
            with self.subTest(line=line):
                issue, = self.preview(draft="[S1]\n" + line)["issues"]
                self.assertEqual((issue["code"], issue["line"], issue["round"]), ("metric-mismatch", 2, 1))

    def test_case_claim_checks_both_values_unit_and_identifier(self):
        claim = '[R1] case="a" baseline=4 candidate=2 ms'
        self.assertEqual(self.preview(draft="[S1]\n" + claim)["issues"], [])
        for bad in [claim.replace("4", "5"), claim.replace("2", "-2"), claim.replace("ms", "s")]:
            issue, = self.preview(draft="[S1]\n" + bad)["issues"]
            self.assertEqual((issue["line"], issue["replacement"]), (2, claim))
            self.assertIn(claim, issue["messageEn"])
        for bad in [claim.replace('"a"', '"x"'), claim.replace('"a"', "a"), '[R1] case=[1]']:
            issue, = self.preview(draft="[S1]\n" + bad)["issues"]
            self.assertEqual(issue["code"], "metric-mismatch")
            self.assertNotIn("replacement", issue)

    def test_sample_id_cannot_add_a_second_citation(self):
        name = 'a [S2] / "对照"'
        self.packet["protocol"]["cases"] = [name]
        self.packet["rounds"][0]["observations"][0]["caseId"] = name
        literal = paper.case_id(name)
        claim = f"[R1] case={literal} baseline=4 candidate=2 ms"
        self.assertEqual(self.preview(draft="[S1]\n" + claim)["issues"], [])
        self.assertNotIn("[S2]", literal)
        self.assertEqual(json.loads(literal), name)
        self.packet["protocol"]["cases"] = ["[S1]"]
        self.packet["rounds"][0]["observations"][0]["caseId"] = "[S1]"
        sample_only = '[R1] case="[S1]" baseline=4 candidate=2 ms'
        result = self.preview(draft=sample_only)
        self.assertEqual([i["code"] for i in result["issues"]], ["missing-source"])
        self.assertEqual(result["citations"]["S1"], [])

    def test_truncated_table_reports_a_single_reversible_correction(self):
        for bad in [ROW.replace("| 2 | n/a", "| n/a"), ROW.replace("4", "9").replace("n/a", "0")]:
            snapshot = self.preview(draft="[S1]\n" + bad)
            issue, = snapshot["issues"]
            self.assertEqual(issue["replacement"], ROW)
            self.assertEqual(snapshot["citations"], {"S1": [1], "R1": [2]})
            self.assertEqual(self.preview(draft="[S1]\n" + issue["replacement"])["issues"], [])

    def test_reopen_extracts_exact_draft_but_not_stored_authority(self):
        goal = "起始" + "实验" * 95 + "\n\n## Hypothesis\n\n并非标题"
        draft = "原稿 [S1] [R1]\n\n" + ROW
        packet = dict(self.packet, kind="reviewed", head="a" * 40, runId="id", draft=draft, goal=goal)
        saved = paper.process({"action": "bundle", "packet": packet}, self.bundle)
        args = {"action": "reopen", "expectedManifestSha256": saved["manifestSha256"]}
        original = paper.process(args, source=self.bundle)
        self.assertEqual((original["goal"], original["draft"]), (goal, draft))
        self.assertNotIn("head", original["evidence"])
        self.assertNotIn("review", original)
        with self.assertRaisesRegex(ValueError, "expected_manifest"):
            paper.process(dict(args, expectedManifestSha256="0" * 64), source=self.bundle)
        with zipfile.ZipFile(self.bundle) as archive:
            files = {n: archive.read(n) for n in archive.namelist()}
        files["data/manuscript.md"] = b"changed"
        with zipfile.ZipFile(self.bundle, "w") as archive:
            for name, data in files.items():
                archive.writestr(name, data)
        with self.assertRaisesRegex(ValueError, "verification failed"):
            paper.process({"action": "reopen"}, source=self.bundle)

    def test_reopen_v03_brief_and_reject_extra_files(self):
        saved = paper.process({"action": "bundle", "packet": self.packet}, self.bundle)
        root = Path(self.bundle).parent
        with zipfile.ZipFile(self.bundle) as archive:
            for name in saved["files"]:
                (root / name).write_bytes(archive.read("data/" + name))
        ledger = json.loads((root / "ledger.json").read_bytes())
        del ledger["goal"]
        (root / "ledger.json").write_text(json.dumps(ledger), encoding="utf-8")
        old = str(root / "old.zip")
        settings = dict(action="create", run_dir=str(root), files=saved["files"], bundle_path=old)
        paper.po_research_bundle.run(settings)
        self.assertEqual(paper.process({"action": "reopen"}, source=old)["goal"], self.packet["goal"])
        (root / "extra.txt").write_text("extra")
        extra = str(root / "extra.zip")
        paper.po_research_bundle.run(dict(settings, files=saved["files"] + ["extra.txt"], bundle_path=extra))
        with self.assertRaisesRegex(ValueError, "9"):
            paper.process({"action": "reopen"}, source=extra)

    def isolated_studio(self):
        home = Path(self.bundle).parent / "home"
        home.mkdir()
        db = home / "isolated.db"
        env = dict(HOME=str(home), USERPROFILE=str(home), PAPER_ORCHESTRA_DB=str(db),
                   PAPER_ORCHESTRA_PLUGIN_DATA=str(home / "data"))
        self.enterContext(patch.dict(os.environ, env, clear=True))
        return db

    def test_project_requires_clean_pinned_draft_before_access(self):
        db = self.isolated_studio()
        request = dict(action="save-project", packet=self.packet)
        with self.assertRaisesRegex(ValueError, "manifest"):
            paper.process(request)
        request.update(expectedManifestSha256=self.preview()["manifestSha256"])
        self.packet["draft"] = "Broken [R2]"
        with self.assertRaisesRegex(ValueError, "Preview changed"):
            paper.process(request)
        request.update(expectedManifestSha256=self.preview()["manifestSha256"])
        with self.assertRaisesRegex(ValueError, "Resolve manuscript"):
            paper.process(request)
        self.assertFalse(db.exists())
        self.assertFalse((db.parent / "data").exists())

    def test_create_and_reuse_studio_project_without_overwriting_edits(self):
        db = self.isolated_studio()
        self.packet["draft"] = "用户补充 [S1] [R1]"
        pin = self.preview()["manifestSha256"]
        request = dict(action="save-project", packet=self.packet, expectedManifestSha256=pin)
        saved = paper.process(request)
        self.assertFalse(saved["reused"])
        self.assertEqual(paper.process(request), dict(saved, reused=True))
        conn = sqlite3.connect(db)
        self.addCleanup(conn.close)
        project, = conn.execute(
            "SELECT id, title, template_name, idea_markdown, experimental_log_markdown, use_plotting FROM projects"
        )
        self.assertEqual(project[:3], (saved["projectId"], self.packet["goal"], "cvpr2025"))
        self.assertIn(self.packet["draft"], project[3])
        self.assertIn(pin, project[4])
        self.assertEqual(project[5], 0)
        with conn:
            conn.execute("UPDATE projects SET idea_markdown = 'Manual edits'")
        new = paper.process(request)
        self.assertFalse(new["reused"])
        self.assertNotEqual(new["projectId"], saved["projectId"])
        old = conn.execute("SELECT idea_markdown FROM projects WHERE id = ?", (saved["projectId"],)).fetchone()
        self.assertEqual(old, ("Manual edits",))
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM runs").fetchone(), (0,))

    def test_untrusted_tex_is_literal_and_brackets_cannot_set_row_spacing(self):
        text = r"\input{bad} #$%^&*_~ ^^"
        header = "| Round | Pairs | Baseline | Candidate | Improvement | Paired SD | Wins / ties / losses |"
        source = paper.latex(text, header + "\n" + ROW + "\n" + text, "Draft", "cvpr2025")
        self.assertNotIn(r"\input", source)
        self.assertNotIn("^^", source)
        self.assertIn("{}[R1] &", source)


if __name__ == "__main__":
    unittest.main()
