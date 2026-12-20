"""Offline checks for the Studio MCP, Codex subprocess and provider registry."""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

BRIDGE = Path(__file__).resolve().parent
BACKEND = BRIDGE.parent / "studio" / "paper-orchestra"
sys.path.insert(0, str(BACKEND))
from utils import agent_cli_utils as agent
from utils import subscription


class SubscriptionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.home = Path(directory.name)
        self.credentials = {
            "HOME": directory.name, "USERPROFILE": directory.name,
            "CODEX_HOME": str(self.home / ".codex"), "PATH": os.environ.get("PATH", ""),
            "PO_AGENT_STATE_DIR": str(self.home / "activity"), "PAPER_ORCHESTRA_DB": str(self.home / "test.db"),
            "RO_CHATGPT_ONLY": "1", "PO_HOST_AGENT": "off", "PO_HOST_AGENT_STRICT": "0",
            "PO_CODEX_EXTRA_ARGS": "--oss", "PO_CODEX_LEAN": "off", "PO_CODEX_ALLOW_API_KEY": "1",
            "OPENAI_API_KEY": "test-key", "CODEX_API_KEY": "other-key", "ANTHROPIC_API_KEY": "test-key",
            "OPENAI_BASE_URL": "https://example.invalid", "PAPER_ORCHESTRA_REPO": directory.name,
            "PO_PROVIDERS_FILE": str(self.home / "fake.json"), "PO_TASK_MODEL_OUTLINE": "third-party",
        }
        env = patch.dict(os.environ, self.credentials, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def test_only_codex_even_for_legacy_project_model_pins(self):
        from utils import providers
        (self.home / "fake.json").write_text('{"providers":[{"name":"codex","kind":"openai"}]}')
        self.assertTrue(providers.host_agent_strict())
        self.assertEqual(providers.host_agent(), "codex")
        self.assertEqual([p.name for p in providers.configured_providers()], ["codex"])
        for raw in ("auto", "muse:ember", "gpt-test", "codex:default", "gemini:other", "ollama:local"):
            spec, _ = providers.resolve_model(raw)
            self.assertEqual((spec.name, spec.kind, spec.vision), ("codex", "cli", False))
        with self.assertRaisesRegex(RuntimeError, "disabled"):
            providers.get_client(providers.get_provider("openai"))
        with self.assertRaisesRegex(agent.AgentCliError, "only supports Codex"):
            agent.run_once("muse", "other", "ignored")

    def test_preflight_rejects_unknown_api_and_failed_login(self):
        for code, status in ((0, "Logged in using API key: test-token"), (0, "Not logged in"),
                             (0, "Unknown"), (1, "Logged in using ChatGPT")):
            with (patch.object(subscription, "codex_path", return_value="codex"),
                  patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], code, "", status)) as call,
                  self.assertRaisesRegex(RuntimeError, "ChatGPT") as caught):
                agent.run_once("codex", "", "ignored")
            self.assertNotIn("test-token", str(caught.exception))
            self.assertEqual(call.call_count, 1)
            self.assertEqual(call.call_args.args[0], ["codex", "login", "status"])

    def test_actual_argument_builder_and_environment(self):
        responses = [
            subprocess.CompletedProcess([], 0, "", "Logged in using ChatGPT\n"),
            subprocess.CompletedProcess([], 0, '{"type":"turn.started"}\n{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}\n', ""),
        ]
        with (patch.object(subscription, "codex_path", return_value="codex"),
              patch.object(subprocess, "run", side_effect=responses) as execute):
            self.assertEqual(agent.run_once("codex", "stale-model", "private prompt"), "ok")
        login, generation = execute.call_args_list
        for call in (login, generation):
            env = call.kwargs["env"]
            self.assertEqual(env["CODEX_HOME"], self.credentials["CODEX_HOME"])
            for name in ("OPENAI_API_KEY", "CODEX_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_BASE_URL",
                         "PO_CODEX_EXTRA_ARGS", "PO_TASK_MODEL_OUTLINE", "PO_PROVIDERS_FILE"):
                self.assertNotIn(name, env)
        cmd = generation.args[0]
        self.assertIn('forced_login_method="chatgpt"', cmd)
        self.assertIn('model_provider="openai"', cmd)
        self.assertIn("--ignore-user-config", cmd)
        self.assertNotIn("--oss", cmd)
        self.assertNotIn("stale-model", cmd)
        self.assertNotIn("private prompt", cmd)
        self.assertIn("private prompt", generation.kwargs["input"])

    def test_quota_stops_without_retry_or_fallback(self):
        responses = [
            subprocess.CompletedProcess([], 0, "", "Logged in using ChatGPT"),
            subprocess.CompletedProcess([], 1, "", "Usage limit reached. Try again later."),
        ]
        with (patch.object(subscription, "codex_path", return_value="codex"),
              patch.object(subprocess, "run", side_effect=responses) as execute,
              redirect_stdout(io.StringIO()),
              self.assertRaisesRegex(agent.AgentCliError, "usage limit") as caught):
            agent.call_agent_cli("private", "", spec_name="codex", max_retries=3, base_interval_sec=0)
        self.assertTrue(caught.exception.fatal)
        self.assertEqual(execute.call_count, 2)

    @unittest.skipIf(os.name == "nt", "POSIX fixture")
    def test_staged_writer_declines_api_login_before_importing_sdks(self):
        fixture = self.home / "codex"
        fixture.write_text("#!/bin/sh\necho 'Logged in using API key: fixture-hidden' >&2\n")
        fixture.chmod(0o700)
        source = self.home / "materials"
        source.mkdir()
        for name in ("idea_sparse.md", "experimental_log.md"):
            (source / name).write_text("fixture")
        command = [sys.executable, "-B", str(BACKEND / "paper_writing_cli.py"), "--chatgpt-only",
                   "--raw_materials_dir", str(source), "--latex_template_dir", str(BACKEND / "templates/acl"),
                   "--output_dir", str(self.home / "run")]
        env = {**self.credentials, "PATH": str(self.home), "RO_CHATGPT_ONLY": "0"}
        check = subprocess.run([*command, "--check-inputs"], cwd=self.home, env=env, text=True,
                               capture_output=True, timeout=10, check=False)
        self.assertEqual(check.returncode, 0, check.stderr)
        result = subprocess.run(command, cwd=self.home, env=env, text=True, capture_output=True,
                                timeout=10, check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Sign in with ChatGPT", result.stderr)
        self.assertNotIn("fixture-hidden", result.stderr)
        self.assertFalse((self.home / "run").exists())

    @unittest.skipIf(os.name == "nt", "POSIX fixture")
    def test_stdio_locks_settings_and_stops_before_background_start(self):
        fixture = self.home / "codex"
        fixture.write_text("#!/bin/sh\necho 'Logged in using API key: fixture-hidden' >&2\n")
        fixture.chmod(0o700)
        (self.home / "paper-orchestra").mkdir()
        env_file = self.home / "paper-orchestra" / ".env"
        env_file.write_text("PO_HOST_AGENT=off\n")
        env = {**self.credentials, "PATH": str(self.home)}
        requests = [
            ("po_settings_and_setup", {"action": "subscription_status"}),
            ("po_settings_and_setup", {"action": "set_host_agent", "host_agent": "off"}),
            ("po_settings_and_setup", {"action": "update_settings", "python_path": "/tmp/example"}),
            ("po_check_providers", {"ping": True}),
            ("po_studio_bridge", {"action": "dispatch_bridge_action", "command": "start_paper"}),
            ("po_start_paper_run", {"project_id": "unavailable", "writer_model": "other"}),
            ("po_projects", {"action": "resume_run", "run_id": "unavailable"}),
            ("po_settings_and_setup", {"action": "get_settings"}),
            ("po_list_templates", {}),
        ]
        msgs = "".join(json.dumps({"jsonrpc": "2.0", "id": i, "method": "tools/call",
                                  "params": {"name": name, "arguments": args}}) + "\n"
                       for i, (name, args) in enumerate(requests))
        result = subprocess.run([sys.executable, "-I", "-B", str(BRIDGE / "studio_mcp.py")],
                                cwd=self.home, input=msgs, capture_output=True, env=env, timeout=15, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("fixture-hidden", result.stdout)
        replies = [json.loads(line)["result"] for line in result.stdout.splitlines()]
        self.assertFalse(replies[0]["structuredContent"]["ready"])
        self.assertFalse(replies[0]["structuredContent"]["apiFallback"])
        for item in replies[1:7]:
            self.assertTrue(item["isError"])
        for item in replies[5:7]:
            self.assertIn("Sign in with ChatGPT", item["content"][0]["text"])
        resolved = replies[7]["structuredContent"]["resolved"]
        self.assertEqual(resolved["repoDir"], str(BACKEND))
        self.assertEqual(resolved["envFile"], "")
        self.assertFalse(replies[8]["isError"])
        self.assertEqual(env_file.read_text(), "PO_HOST_AGENT=off\n")


if __name__ == "__main__":
    unittest.main()
