#!/usr/bin/env node
/**
 * Smoke test: lists the MCP tools and calls get_standings against a running server.
 *
 *   npm run dev                       # in one terminal
 *   node scripts/smoke-test.mjs       # in another
 *
 * Env:
 *   MCP_URL         default http://localhost:3000/api/mcp
 *   MCP_AUTH_TOKEN  required (read from .env.local automatically if present)
 */
import { readFileSync } from "node:fs";

// Load .env.local / .env so you don't have to export anything by hand.
for (const file of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
}

const URL_ = process.env.MCP_URL ?? "http://localhost:3000/api/mcp";
const TOKEN = process.env.MCP_AUTH_TOKEN;

if (!TOKEN) {
  console.error("✗ MCP_AUTH_TOKEN is not set (put it in .env.local)");
  process.exit(1);
}

let id = 0;
async function rpc(method, params, { token = TOKEN } = {}) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  const text = await res.text();
  if (!res.ok) return { status: res.status, body: text };
  // The response may be plain JSON or an SSE frame (event:/data: lines); handle both.
  const dataLine = text.split("\n").find((l) => l.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text.trim();
  let json;
  try {
    json = JSON.parse(payload);
  } catch {
    return { status: res.status, body: text };
  }
  return { status: res.status, json };
}

const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exitCode = 1;
};

console.log(`→ ${URL_}\n`);

// 1. unauthenticated request must be rejected
const anon = await rpc("tools/list", {}, { token: null });
if (anon.status === 401) console.log("✓ 401 without bearer token");
else fail(`expected 401 without a token, got ${anon.status}`);

// 2. initialize
const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "smoke-test", version: "1.0.0" },
});
if (init.json?.result) {
  const info = init.json.result.serverInfo ?? {};
  console.log(`✓ initialize — ${info.name ?? "?"} v${info.version ?? "?"}`);
} else {
  fail(`initialize failed: ${JSON.stringify(init).slice(0, 400)}`);
  process.exit(1);
}

// 3. tools/list
const list = await rpc("tools/list", {});
const tools = list.json?.result?.tools ?? [];
if (tools.length) {
  console.log(`✓ tools/list — ${tools.length} tools:`);
  for (const t of tools) console.log(`    • ${t.name}`);
} else {
  fail(`tools/list returned nothing: ${JSON.stringify(list).slice(0, 400)}`);
}

// 4. tools/call get_standings
const call = await rpc("tools/call", { name: "get_standings", arguments: {} });
const content = call.json?.result?.content?.[0]?.text;
if (!content) {
  fail(`get_standings returned no content: ${JSON.stringify(call).slice(0, 400)}`);
} else if (call.json.result.isError) {
  fail(`get_standings errored:\n    ${content}`);
} else {
  const data = JSON.parse(content);
  console.log(`✓ get_standings — season ${data.season}, ${data.standings.length} teams`);
  for (const row of data.standings) {
    console.log(
      `    ${String(row.rank).padStart(2)}. ${row.team.padEnd(22)} ` +
        `${row.wins}-${row.losses}-${row.ties}  PF ${row.points_for}  PA ${row.points_against}`,
    );
  }
}

console.log(process.exitCode ? "\nsmoke test FAILED" : "\nsmoke test passed");
