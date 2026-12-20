// A separate, already-installed Studio app owns its own credentials. Only
// expose operations that do not delegate model generation to that app.
import { tools } from "../studio/plugins/codex/mcp/tools.mjs";

const local = new Set([
  "studio_status", "open_studio", "list_jobs", "job_status", "cancel_job",
  "list_projects", "get_project", "create_project", "update_project",
  "delete_project", "import_cvpr_example", "add_project_figure",
  "update_project_figure_caption", "delete_project_figure", "parse_intake_form",
  "stop_run", "delete_run", "list_runs", "get_run_logs", "get_run_artifacts_summary",
  "read_run_text_artifact", "copy_run_pdf", "export_run_latex", "live_edit_open",
  "live_edit_read", "live_edit_save", "live_edit_restore", "live_edit_compile",
  "live_edit_sync_view", "live_edit_sync_edit", "trace_latex_citations",
  "run_data_profile", "list_figures", "register_figure", "restore_figure",
  "list_library_items", "save_library_item", "delete_library_item", "export_library_bib",
  "list_research_memories", "save_research_memory", "delete_research_memory",
  "get_research_preferences", "list_ssh_hosts", "list_skills", "get_skill",
  "get_export_environment", "export_markdown_document", "export_markdown_to_google_drive",
]);
// Filter before the original server constructs both the catalogue and dispatch map.
tools.splice(0, tools.length, ...tools.filter((tool) => local.has(tool.name)));
await import("../studio/plugins/codex/mcp/server.mjs");
