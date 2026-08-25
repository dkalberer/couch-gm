<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Couch GM

Remote MCP server exposing a single private ESPN Fantasy Football league (read-only) to Claude.
Next.js App Router app deployed on Vercel; the only meaningful route is the MCP endpoint at
`/api/mcp`. There is no database and no user-facing UI beyond a placeholder page.

## Applicable skills

- `dev-standards`: universal — verification before claiming, read before editing, minimal changes
- `vercel:nextjs`: authoritative for App Router, route handlers, and rendering behaviour
- `vercel:vercel-cli`: authoritative for `vercel link` / `deploy` / `env` invocations
- `vercel:env-vars`: authoritative for environment variable management
- `human-docs-authoring`: authoritative for `README.md`

> **Precedence.** When this AGENTS.md and a referenced skill give conflicting guidance, the skill wins for topics within its scope. This AGENTS.md only overrides a skill when it explicitly says "repo-specific override:" followed by the rule.

## Architectural invariants

- Every tool is read-only. Never add a tool that writes to ESPN (set lineup, add/drop, propose trade).
- League identity comes from env vars only. Never accept a league id as a tool argument.
- Nothing about a specific league, scoring format or team is compiled in. This repo is generic and
  public; league-specific strategy, analysis and skill artifacts belong outside it. Anything league-shaped goes through `config()`, `scoring()` or `searchPoolSize()` in `lib/espn.ts`.
- Every request to `/api/mcp` is rejected with `401` unless it carries `Authorization: Bearer $MCP_AUTH_TOKEN`. The auth check runs before the MCP handler.
- ESPN credentials are cookies (`ESPN_S2`, `ESPN_SWID`) and are secrets. They never appear in source, in logs, in tool output, or in a commit.
- Tool responses are shaped, never raw ESPN payloads. Integer ids are mapped to names and irrelevant fields are dropped before returning.
- ESPN signals an expired session with a `3xx` redirect, a `401`/`403`, or an HTML body — not a clean error. All three map to the same actionable message: `ESPN cookies expired — refresh espn_s2/SWID`.

## Configuration

Required: `LEAGUE_ID`, `ESPN_S2`, `ESPN_SWID`, `MCP_AUTH_TOKEN`.
Optional: `SEASON` (defaults to the current NFL season via `currentSeason()`), `SCORING`
(`PPR` | `HALF` | `STANDARD`, default `PPR`), `PLAYER_SEARCH_POOL` (default `1200`).

An invalid optional value throws `EspnError` at call time, not at module load — the endpoint must
stay reachable so the client can read the error.

## Build / test / lint commands

```
npm run build
npm test
npx tsc --noEmit
npm run dev
npm run smoke
```

`npm run smoke` requires a running server. It targets `http://localhost:3000/api/mcp` by default;
override with `MCP_URL` to test a deployment.

## Repo-specific conventions

- Add a tool by registering it in `app/api/mcp/route.ts` with `server.registerTool` and implementing the data shaping in `lib/tools.ts`. Wrap every handler in the local `tool()` helper so `EspnError` becomes readable text instead of a stack trace.
- Throw `EspnError` for anything the user can act on (bad league id, unknown position, expired cookies). Let everything else surface as an unexpected error.
- All ESPN traffic goes through `espnFetch` in `lib/espn.ts`. Do not call `fetch` against ESPN anywhere else — the cookie header, redirect handling and error mapping live there.
- New id-to-name mappings belong in `lib/maps.ts`, not inline. Label only stat ids you are certain
  of; return the rest as raw ids. A wrong label is worse than a missing one.
- Any tool that shapes players must `await ensureByeWeeks()` first — `shapePlayer` reads the cached
  bye map synchronously and silently returns null bye weeks if it was not loaded.
- Env vars are stored once in Vercel, attached to Production, Preview and Development together. Do not create per-stage values.
- Do not run `vercel env pull`: it overwrites `.env.local`, which is the only place the cookies live locally.

## File layout notes

```
app/api/mcp/route.ts   MCP endpoint: bearer auth + tool registration
lib/espn.ts            authenticated ESPN client, error mapping, shared shaping helpers
lib/tools.ts           one exported function per MCP tool
lib/maps.ts            ESPN integer id -> name maps
scripts/test-derive.mjs unit tests for replacement-level arithmetic
scripts/smoke-test.mjs standalone MCP client used for verification
```

`AGENTS.md` and `CLAUDE.md` are regenerated by `next dev`; the `nextjs-agent-rules` block above is
machine-written. Keep repo content below it.
