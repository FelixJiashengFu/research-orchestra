"""Exercise Studio's real packet verifier and preflight without any provider calls."""

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import launch


class LaunchTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.source = root / "source"
        self.source.mkdir()
        self.bundle = root / "paper.zip"
        self.out = root / "draft user's 研究"
        self.files = {
            "idea_sparse.md": "用户修改的草稿 [R1]",
            "experimental_log.md": "Measured effect [R1].",
            "manuscript.md": "Source draft",
            "venue.json": '{"venue":"journal-acs-jctc-jpc-jcim"}',
            "review.json": '{"issues":[]}',
            "ignored.py": "This file must never be unpacked.",
        }

    def package(self):
        for name, text in self.files.items():
            (self.source / name).write_text(text, encoding="utf-8")
        result = launch.bagit.run({
            "action": "create", "run_dir": str(self.source),
            "files": list(self.files), "bundle_path": str(self.bundle),
        })
        return result["manifestSha256"]

    def args(self, *args):
        return ["--input", str(self.bundle), "--output", str(self.out), *args]

    def test_actual_studio_preflight_without_providers(self):
        pin = self.package()
        result = subprocess.run(
            [sys.executable, "-I", "-B", "-X", "utf8", launch.__file__, *self.args("--manifest", pin)],
            text=True, encoding="utf-8", capture_output=True, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Input checks passed.", result.stdout)
        self.assertIn("No model was launched.", result.stdout)
        self.assertIn("--raw_materials_dir", result.stdout)
        self.assertIn("--chatgpt-only", result.stdout)
        self.assertFalse((self.out / "run").exists())
        for name in launch.MATERIALS:
            self.assertEqual((self.out / "raw_materials" / name).read_text(encoding="utf-8"), self.files[name])
        self.assertEqual((self.out / "manuscript.md").read_text(), "Source draft")
        self.assertFalse((self.out / "ignored.py").exists())
        receipt = json.loads((self.out / "receipt.json").read_text())
        self.assertEqual(receipt["manifestSha256"], pin)
        self.assertEqual(receipt["venue"], "journal-acs-jctc-jpc-jcim")
        with self.assertRaises(FileExistsError):
            launch.main(self.args())

    def test_pin_and_tamper_fail_before_output(self):
        self.package()
        with self.assertRaisesRegex(ValueError, "expected_manifest_sha256"):
            launch.main(self.args("--manifest", "a" * 64))
        with zipfile.ZipFile(self.bundle) as archive:
            entries = {name: archive.read(name) for name in archive.namelist()}
        entries["data/experimental_log.md"] = b"changed"
        with zipfile.ZipFile(self.bundle, "w") as archive:
            for name, data in entries.items():
                archive.writestr(name, data)
        with self.assertRaisesRegex(ValueError, "verification failed"):
            launch.main(self.args())
        self.assertFalse(self.out.exists())

    def test_template_path_rejected_before_import(self):
        self.files["venue.json"] = '{"venue":"../../outside"}'
        self.package()
        with self.assertRaisesRegex(ValueError, "template"):
            launch.main(self.args())
        self.assertFalse(self.out.exists())

    def test_missing_material(self):
        del self.files["experimental_log.md"]
        self.package()
        with self.assertRaisesRegex(ValueError, "experimental_log.md"):
            launch.main(self.args())
        self.assertFalse(self.out.exists())

    def test_reported_errors_stop_run(self):
        self.files["review.json"] = '{"issues":[{"severity":"error"}]}'
        self.package()
        with patch.object(launch.subprocess, "run") as execute:
            with self.assertRaisesRegex(ValueError, "paper workspace"):
                launch.main(self.args("--run"))
            execute.assert_not_called()
        self.assertFalse(self.out.exists())

    def test_conflicting_venue(self):
        self.package()
        with self.assertRaisesRegex(ValueError, "Venue conflicts"):
            launch.main(self.args("--venue", "iclr2025"))
        self.assertFalse(self.out.exists())

    def test_explicit_run_and_legacy_venue(self):
        del self.files["venue.json"]
        self.package()
        with (patch.object(launch.subscription, "require_login", return_value="codex"),
              patch.object(launch.subprocess, "run") as execute, redirect_stdout(io.StringIO())):
            execute.side_effect = [subprocess.CompletedProcess([], code) for code in (0, 3)]
            self.assertEqual(launch.main(self.args("--run", "--venue", "iclr2025")), 3)
        check, actual = execute.call_args_list
        self.assertIn("--check-inputs", check.args[0])
        self.assertNotIn("--check-inputs", actual.args[0])
        self.assertIn(str(launch.STUDIO / "templates" / "iclr2025"), actual.args[0])
        self.assertIn(str(self.out / "run"), actual.args[0])
        self.assertEqual(actual.kwargs["cwd"], launch.STUDIO)
        self.assertFalse(actual.kwargs["check"])
        self.assertIn("--chatgpt-only", actual.args[0])
        self.assertEqual(actual.kwargs["env"]["RO_CHATGPT_ONLY"], "1")
        self.assertEqual(actual.kwargs["env"]["PO_HOST_AGENT"], "codex")
        self.assertEqual(check.kwargs["env"], actual.kwargs["env"])

    def test_run_requires_chatgpt_before_writing(self):
        self.package()
        with (patch.dict(os.environ, {"OPENAI_API_KEY": "offline-test"}, clear=True),
              patch.object(launch.subscription, "codex_path", return_value=""),
              self.assertRaisesRegex(RuntimeError, "ChatGPT")):
            launch.main(self.args("--run"))
        self.assertFalse(self.out.exists())

    def test_failed_preflight_never_launches_a_writer(self):
        self.package()
        with (patch.object(launch.subscription, "require_login", return_value="codex"),
              patch.object(launch.subprocess, "run") as execute, redirect_stdout(io.StringIO())):
            execute.return_value = subprocess.CompletedProcess([], 2)
            self.assertEqual(launch.main(self.args("--run")), 2)
            self.assertEqual(execute.call_count, 1)
            self.assertIn("--check-inputs", execute.call_args.args[0])


if __name__ == "__main__":
    unittest.main()
