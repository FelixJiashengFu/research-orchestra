"""Launch the actual root plugin transports in an isolated local profile."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def host(config, directory):
    cwd = ROOT / config.get("cwd", ".")
    args = [part.replace("${CLAUDE_PLUGIN_ROOT}", str(ROOT)) for part in config["args"]]
    env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "SystemDrive", "ProgramData", "TMP", "TEMP", "TMPDIR") if k in os.environ}
    env.update(HOME=directory, USERPROFILE=directory, DS_WORKERS_HOME=directory,
               PAPER_ORCHESTRA_PLUGIN_DATA=directory, PAPER_ORCHESTRA_DB=str(Path(directory) / "test.db"),
               DS_WORKERS_PANEL="0", DENO_NO_UPDATE_CHECK="1")
    with subprocess.Popen([config["command"], *args], cwd=cwd, env=env,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8") as proc:
        def invoke(method, params=None):
            msg = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
            proc.stdin.write(json.dumps(msg) + "\n")
            proc.stdin.flush()
            result = json.loads(proc.stdout.readline())["result"]
            if result.get("isError"):
                raise AssertionError(result["content"][0]["text"])
            return result
        try:
            invoke("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                  "clientInfo": {"name": "offline", "version": "1"}})
            yield invoke
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


class HostTests(unittest.TestCase):
    def test_shared_tool_catalogs_and_cross_server_bundle(self):
        catalogs = {}
        for platform in ("codex", "claude"):
            manifest = ROOT / f".{platform}-plugin" / "mcp.json"
            servers = json.loads(manifest.read_text(encoding="utf-8"))["mcpServers"]
            self.assertEqual(set(servers), {"orchestra", "orchestra_papers", "orchestra_desktop"})
            with tempfile.TemporaryDirectory() as tmp:
                for name in ("orchestra", "orchestra_papers", "orchestra_desktop"):
                    with self.subTest(platform=platform, server=name), host(servers[name], tmp) as invoke:
                        names = sorted(tool["name"] for tool in invoke("tools/list")["tools"])
                        self.assertTrue(names)
                        self.assertEqual(catalogs.setdefault(name, names), names)
                        if name == "orchestra":
                            self.assertIn("paper", names)
                            self.assertIn("dispatch", names)
                            self.assertNotIn("cloud", names)
                            with self.assertRaisesRegex(AssertionError, "ChatGPT"):
                                invoke("tools/call", {"name": "plan", "arguments": {
                                    "engine": "muse", "tasks": [{"id": "refuse_wrong_engine"}]}})
                            with self.assertRaisesRegex(AssertionError, "ChatGPT"):
                                invoke("tools/call", {"name": "compose", "arguments": {
                                    "lead": {"engine": "dsh"}, "workers": []}})
                            req = {"name": "paper", "arguments": {
                                "source": "demo", "action": "preview",
                                "language": "en" if platform == "codex" else "zh-CN",
                            }}
                            result = invoke("tools/call", req)
                            snapshot = json.loads(result["content"][0]["text"])
                            self.assertIn("Six paired" if platform == "codex" else "六组模拟", snapshot["draft"])
                            self.assertNotIn("observations", snapshot)
                            pin = snapshot["manifestSha256"]
                            req["arguments"].update(action="bundle", manifestSha256=pin, confirm=True)
                            result = invoke("tools/call", req)
                            path = json.loads(result["content"][0]["text"])["path"]
                            req["arguments"]["action"] = "save-project"
                            project_id = json.loads(invoke("tools/call", req)["content"][0]["text"])["projectId"]
                        elif name == "orchestra_papers":
                            self.assertIn("po_research_bundle", names)
                            get = {"name": "po_projects", "arguments": {"action": "get", "project_id": project_id}}
                            project = json.loads(invoke("tools/call", get)["content"][0]["text"])["project"]
                            self.assertIn(pin, project["experimental_log_markdown"])
                            self.assertEqual(project["template_name"], "cvpr2025")
                            self.assertEqual(project["runs"], [])
                            req = {"name": "po_research_bundle", "arguments": {
                                "action": "verify", "bundle_path": path, "expected_manifest_sha256": pin}}
                            result = invoke("tools/call", req)
                            self.assertTrue(json.loads(result["content"][0]["text"])["valid"])
                        else:
                            self.assertIn("studio_status", names)
                            self.assertIn("list_projects", names)
                            self.assertFalse(set(names) & {"start_run", "resume_run", "run_sop_workflow",
                                                          "run_custom_skill", "latex_copilot_edit"})
                            with self.assertRaisesRegex(AssertionError, "Unknown"):
                                invoke("tools/call", {"name": "start_run", "arguments": {}})
