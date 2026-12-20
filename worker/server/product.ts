// The integrated application, CLI and MCP servers share the same login boundary.
// The original engine integration fixtures run separately with an explicit opt-out.
if (Deno.args[0] === "--studio" || Deno.env.get("RO_CHATGPT_ONLY") !== "0") {
  Deno.env.set("RO_CHATGPT_ONLY", "1");
}
