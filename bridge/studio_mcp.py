"""Research Orchestra's ChatGPT-only entry point for the bundled Studio MCP.

Keep the upstream platform bundles byte-identical. Apply this policy to both
the tool descriptions and their handlers before accepting any stdio messages.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "studio"
BACKEND = ROOT / "paper-orchestra"
sys.path[:0] = [str(BACKEND), str(ROOT / "plugins/shared/mcp_server")]

import paper_orchestra_mcp as studio
from utils import subscription


class ResearchContext(studio.RuntimeContext):
    def _find_repo_dir(self, home, settings):
        return BACKEND

    def _find_env_file(self, home, repo_dir):
        # Do not import provider keys or routing from another installation.
        return None

    def _find_python_bin(self, home, settings, repo_dir):
        # Allow an interpreter selected by the user or managed by Studio,
        # never a project-level command stored in the shared SQLite settings.
        return super()._find_python_bin(home, {}, repo_dir)

    def subprocess_env(self, extra=None):
        # Sanitize *after* the upstream tool merges per-step and saved overrides.
        env = subscription.environment(super().subprocess_env(extra))
        # Preserve the caller's executable search order so preflight, background
        # jobs and per-call login checks use the same Codex installation.
        env["PATH"] = os.pathsep.join(dict.fromkeys(os.get_exec_path() + os.get_exec_path(env)))
        return env


def status():
    """Report only the login method check. Never probe a model or return a credential."""
    try:
        subscription.require_login()
    except RuntimeError as exc:
        ready, note = False, str(exc)
    else:
        ready, note = True, "ChatGPT login detected. Writing uses the local Codex CLI in text-only mode."
    agent = {"name": "codex", "enabled": True, "strict": True, "cliFound": bool(subscription.codex_path()),
             "signedInWithChatGPT": ready, "plan": "ChatGPT", "note": note}
    return {"ok": True, "ready": ready, "hostAgent": agent, "agents": [agent], "apiFallback": False,
            "providers": [{"name": "codex", "kind": "cli", "configured": ready}], "nextStep": note}


# Block before queuing an unattended job, creating an output directory, or
# claiming an existing run. Offline analysis and local previews need no login.
def uses_model(tool, action, args):
    if tool == "po_literature_library":
        return ((action == "search_online" and args.get("expand")) or
                (action == "import_pdf" and not args.get("no_llm")) or action == "build_graph")
    if tool == "po_latex_copilot":
        return action == "edit" or (action == "polish_abstract" and
                                    str(args.get("mode") or "").strip().lower() == "rewrite")
    return tool in ("po_start_paper_run", "po_run_sop") or action in {
        "po_projects": ("resume_run",),
        "po_data_analysis": ("analyze",),
        "po_custom_skills": ("run",),
        "po_figure_studio": ("create", "revise"),
    }.get(tool, ())


SETTINGS = ("get_settings", "env_readiness", "subscription_status", "setup_info")
BRIDGE = ("status", "open_studio", "list_bridge_jobs", "bridge_job_status", "cancel_bridge_job")
MODEL_FIELDS = ("model", "writer_model", "reflection_model", "plotting_model", "image_model")


def guarded(name, handler):
    def invoke(ctx, args):
        action = str(args.get("action") or "").strip().lower()
        if name == "po_check_providers":
            if any(args.values()):
                raise ValueError("Only a local ChatGPT login check is available. Omit provider probe options.")
            return status()
        if name == "po_settings_and_setup":
            if action in ("subscription_status", "env_readiness"):
                return status()
            if action and action not in SETTINGS:
                raise ValueError("Research Orchestra uses a fixed ChatGPT sign-in and bundled backend.")
        if name == "po_studio_bridge" and action and action not in BRIDGE:
            raise ValueError("External Studio model dispatch is unavailable in ChatGPT-only mode.")
        if uses_model(name, action, args):
            subscription.require_login()
            # Saved identifiers may name another provider. The backend also
            # overrides models on resume, where the CLI reads saved run options.
            args = dict(args)
            for field in MODEL_FIELDS:
                if field in args or (name == "po_start_paper_run" and field != "model"):
                    args[field] = "auto"
            args.pop("step_model_overrides", None)
        result = handler(ctx, args)
        if name == "po_check_environment":
            login = status()
            result.update(hostAgent=login["hostAgent"], subscriptionAgents=login["agents"])
        return result
    return invoke


def configure():
    subscription.enforce()
    studio.RuntimeContext = ResearchContext
    studio.SERVER_INSTRUCTIONS = studio.SERVER_INSTRUCTIONS.split("4. Subscription mode:")[0] + (
        "4. Research Orchestra only uses local Codex signed in with ChatGPT. Check "
        "po_settings_and_setup(action='subscription_status'). Do not switch providers, "
        "request API keys or start models without explicit approval."
    )
    catalog = []
    for name, desc, schema, handler, meta in studio.TOOLS:
        fields = dict(schema.get("properties", {}))
        if name == "po_check_providers":
            desc, fields = "Check local Codex ChatGPT sign-in without making a model request.", {}
        elif name == "po_settings_and_setup":
            desc = "Inspect the bundled Studio backend or check the required Codex ChatGPT sign-in."
            fields = {"action": {"type": "string", "enum": list(SETTINGS)}}
        elif name == "po_studio_bridge":
            desc = "Inspect or open the separate Studio desktop app and manage existing jobs."
            fields["action"] = {"type": "string", "enum": list(BRIDGE)}
        elif name == "po_start_paper_run":
            desc = "Start a paper run using the user's ChatGPT login via local Codex after explicit approval."
            fields.pop("step_model_overrides", None)
        for field in MODEL_FIELDS:
            if field in fields:
                fields[field] = {"type": "string", "enum": ["auto"], "description": "Codex using ChatGPT."}
        catalog.append((name, desc, {**schema, "properties": fields}, guarded(name, handler), meta))
    studio.TOOLS = catalog
    studio.TOOL_MAP = {name: (desc, schema, fn, meta) for name, desc, schema, fn, meta in catalog}


if __name__ == "__main__":
    configure()
    if sys.argv[1:] == ["--self-check"]:
        print(json.dumps(status(), ensure_ascii=False))
    else:
        sys.exit(studio.main())
