// Always enter the subscription-only product, even inside a mixed-engine host.
Deno.env.set("RO_CHATGPT_ONLY", "1");
await import("../worker/server/main.ts");
