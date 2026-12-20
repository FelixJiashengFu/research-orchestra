"""Research Orchestra's local, ChatGPT-only policy. Standard library only.

No token files are read here. The CLI reports its sign-in type, and the
generation command independently enforces the same type in case it changes.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from collections.abc import Mapping
from pathlib import Path

LOGIN_ERROR = (
    "Research Orchestra requires a ChatGPT sign-in. Run codex login, choose "
    "Sign in with ChatGPT, then check codex login status. API fallback is disabled."
)
CODEX_FLAGS = (
    "-c", 'forced_login_method="chatgpt"', "-c", 'model_provider="openai"',
    "-c", "features.plugins=false", "-c", "features.apps=false", "-c", "features.hooks=false",
    "-c", "features.multi_agent=false", "-c", "features.multi_agent_v2=false",
    "-c", "features.image_generation=false", "-c", "features.skill_mcp_dependency_install=false",
)

# Start from a small allowlist. In particular, no API keys, alternative
# provider URLs, authorization headers, extra CLI arguments or Python hooks.
_RUNTIME = {
    "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT",
    "WINDIR", "PATHEXT", "COMSPEC", "TEMP", "TMP", "TMPDIR", "LANG", "LANGUAGE",
    "LC_ALL", "LC_CTYPE", "TZ", "USER", "LOGNAME", "SHELL", "CODEX_HOME",
    "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
    "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "REQUESTS_CA_BUNDLE",
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "ALL_PROXY", "VIRTUAL_ENV",
}
_STUDIO = {
    "PAPER_ORCHESTRA_PLUGIN_DATA", "PAPER_ORCHESTRA_STUDIO_DATA_DIR", "PAPER_ORCHESTRA_DB",
    "PAPER_ORCHESTRA_PYTHON", "PAPER_ORCHESTRA_OUTPUT_ROOT", "PO_DEFAULT_PDF_DIR",
    "PO_DEFAULT_HTML_DIR", "PO_GOOGLE_DRIVE_DIR", "PO_SCHOLAR_SOURCES",
    "PO_AGENT_STATE_DIR", "PO_CODEX_TIMEOUT", "PO_CODEX_CONCURRENCY", "MPLCONFIGDIR",
    "TEXINPUTS", "BIBINPUTS", "BSTINPUTS", "TEXMFHOME", "TEXMFVAR", "TEXMFCACHE",
}


def locked() -> bool:
    return os.environ.get("RO_CHATGPT_ONLY") == "1"


def environment(source: Mapping[str, str], *, cli: bool = False) -> dict[str, str]:
    allowed = _RUNTIME if cli else _RUNTIME | _STUDIO
    env = {k: source[k] for k in source if k.upper() in allowed}
    env.update(RO_CHATGPT_ONLY="1", PO_HOST_AGENT="codex", PO_HOST_AGENT_STRICT="1",
               PO_HOST_PLATFORM="codex", PYTHON_DOTENV_DISABLED="1",
               PYTHONDONTWRITEBYTECODE="1", PYTHONUTF8="1", NO_COLOR="1", TERM="dumb")
    return env


def enforce() -> None:
    """Run at a product entry point, before importing any providers or user data."""
    clean = environment(os.environ)
    for key in set(os.environ) - clean.keys():
        del os.environ[key]
    os.environ.update(clean)


def codex_path() -> str:
    # GUI apps on macOS often have only /usr/bin:/bin on PATH.
    home = Path.home()
    extra = (home / ".local/bin", Path("/opt/homebrew/bin"), Path("/usr/local/bin"),
             home / ".npm-global/bin", home / ".codex/bin")
    paths = [part for part in os.get_exec_path() if part and os.path.isabs(part)]
    return shutil.which("codex", path=os.pathsep.join(paths + list(map(str, extra)))) or ""


def require_login() -> str:
    binary = codex_path()
    if not binary:
        raise RuntimeError("Codex CLI not found. " + LOGIN_ERROR)
    try:
        result = subprocess.run(
            [binary, "login", "status"], env=environment(os.environ, cli=True),
            stdin=subprocess.DEVNULL, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=12, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise RuntimeError(LOGIN_ERROR) from exc
    # Unknown formats, non-zero exits and API-key logins all fail closed.
    # Do not echo raw status text: some CLI versions include a masked key.
    lines = (result.stdout + "\n" + result.stderr).splitlines()
    if result.returncode or [s.strip().lower() for s in lines
                             if "logged in" in s.lower()] != ["logged in using chatgpt"]:
        raise RuntimeError(LOGIN_ERROR)
    return binary
