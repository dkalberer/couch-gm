# Couch GM — ESPN Fantasy Football MCP server

A remote [MCP](https://modelcontextprotocol.io) server that gives Claude read-only access to a
private ESPN Fantasy Football league. Next.js App Router + [`mcp-handler`](https://www.npmjs.com/package/mcp-handler),
deployable on the Vercel hobby tier.

Endpoint: `POST /api/mcp` (streamable HTTP), protected by a static bearer token.

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `get_my_roster` | `team_id?`, `week?` | Roster split into starters / bench / IR — position, lineup slot, injury status, projected + actual points |
| `get_matchup` | `week?` | Every matchup of the week with both starting lineups, live scores and projections (yours first) |
| `get_standings` | — | Records, points for/against, differential, streak, playoff seed, and remaining FAAB per team |
| `get_free_agents` | `position?`, `limit?` | Best available FA/waiver players ranked by weekly PPR projection |
| `get_player` | `name` | Player search: weekly + season stats and projections, a 5-game log with carries/targets/receptions, ownership %, injury status, who rosters them |
| `get_draft` | — | Draft picks so far — round, overall pick, team, player. Works during a live draft |
| `get_recent_activity` | `limit?` | Recent adds, waiver claims, drops and trades, newest first |
| `get_league_settings` | — | Roster slots, scoring, FAAB/waivers, schedule, playoffs, draft — plus derived replacement-level ranks per position |

`get_league_settings` also returns a `derived` block with `replacement_rank` — the rank of the best
freely available player at each position, computed from *your* league's slot counts and size. It is
what makes positional advice format-specific: a 6-team league starting one QB makes QB7 free, while
a 12-team league makes it QB13. Nothing about any particular league is compiled in.

Every player returned by any tool carries `bye_week` and `on_bye`, so a lineup recommendation can
never land on a player who is not playing that week.

All tools are read-only. League id and season come from environment variables, so no tool can
wander into another league.

## 1. Get your ESPN cookies

ESPN has no API keys for fantasy — you authenticate with the same two cookies your browser uses.

1. Open <https://fantasy.espn.com> in Chrome and make sure you are logged in.
2. Open devtools (`⌥⌘I` on macOS, `F12` on Windows).
3. Go to **Application** → **Storage** → **Cookies** → `https://fantasy.espn.com`.
4. Copy the value of **`espn_s2`** — a long URL-encoded string, ~300 characters. Copy the whole thing.
5. Copy the value of **`SWID`** — looks like `{1A2B3C4D-5E6F-...}`. **Keep the curly braces.**

In Firefox/Safari the same values live under **Storage → Cookies**.

Notes:
- These cookies are as good as your ESPN password. Never commit them; they only ever live in
  `.env.local` (git-ignored) and in Vercel's encrypted environment variables.
- They expire roughly annually, or when you change your ESPN password. When they do, every tool
  returns *"ESPN cookies expired — refresh espn_s2/SWID"* — repeat this section and update the
  Vercel env vars.

## 2. Find your league id

Open your league in ESPN. The URL contains it:

```
https://fantasy.espn.com/football/league?leagueId=123456   ← 123456
```

## 3. Run it locally

```bash
npm install
cp .env.example .env.local     # then fill it in
npm run dev
```

`.env.local`:

```
LEAGUE_ID=123456
ESPN_S2=AEB...                 # no quotes needed
ESPN_SWID={1A2B3C4D-...}
MCP_AUTH_TOKEN=<random 64 hex chars>
```

Generate a token with:

```bash
openssl rand -hex 32
```

### Configuration

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `LEAGUE_ID` | yes | — | ESPN league id |
| `ESPN_S2` | yes | — | ESPN session cookie |
| `ESPN_SWID` | yes | — | ESPN account cookie, braces included |
| `MCP_AUTH_TOKEN` | yes | — | Bearer token every client must send |
| `SEASON` | no | current NFL season | Pin to a past season to browse history |
| `SCORING` | no | `PPR` | `PPR`, `HALF` or `STANDARD` |
| `PLAYER_SEARCH_POOL` | no | `1200` | How deep `get_player` searches, by ownership |

Nothing about a specific league is compiled in — point the same deployment at any ESPN league by
changing `LEAGUE_ID`. `SCORING` only affects free-agent tiebreak ordering and wording; the
`projected_points` values always come from your league's own scoring settings, whatever they are.

Then, with the dev server running, in a second terminal:

```bash
npm run smoke
```

Unit tests for the replacement-level arithmetic (no server or cookies needed):

```bash
npm test
```

The smoke test checks that an unauthenticated request gets a `401`, runs `initialize`, lists the
tools, and calls `get_standings` — printing the actual standings table if your cookies work.

## 4. Deploy to Vercel

```bash
npm i -g vercel
vercel login
vercel link            # create a new project, or link an existing one
```

Add the environment variables. Each key is stored **once**, attached to all three environments —
there is no reason to keep separate values per stage here, since the league and the cookies are the
same everywhere:

```bash
vercel env add LEAGUE_ID production,preview,development
vercel env add ESPN_S2 production,preview,development
vercel env add ESPN_SWID production,preview,development
vercel env add MCP_AUTH_TOKEN production,preview,development
```

Optionally also `SEASON`, `SCORING` and `PLAYER_SEARCH_POOL` — see the configuration table above.

Each command prompts for the value (or pipe it in: `printf '%s' "$VAL" | vercel env add ...`).
Check the result with `vercel env ls` — each row should list
`Production, Preview, Development`.

Then deploy:

```bash
vercel deploy --prod
```

Verify the live endpoint (should return `401`):

```bash
curl -i -X POST https://couch-gm.vercel.app/api/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

And with the token (should list seven tools):

```bash
curl -s -X POST https://couch-gm.vercel.app/api/mcp \
  -H "authorization: Bearer $MCP_AUTH_TOKEN" \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Or point the smoke test at production:

```bash
MCP_URL=https://couch-gm.vercel.app/api/mcp npm run smoke
```

To rotate a cookie later, overwrite the single record with `--force` and redeploy so the new value
is picked up:

```bash
vercel env add ESPN_S2 production,preview,development --force
vercel deploy --prod
```

## 5. Add it to Claude as a custom connector

1. In [claude.ai](https://claude.ai) go to **Settings → Connectors**.
2. **Add custom connector**.
3. **Remote MCP server URL**: `https://couch-gm.vercel.app/api/mcp`
4. Open **Advanced settings** and paste your `MCP_AUTH_TOKEN` as the **OAuth Client Secret** /
   authentication token field, or configure the header `Authorization: Bearer <MCP_AUTH_TOKEN>`
   if your client exposes custom headers.
5. Save, then enable the connector in a chat and ask something like *"who's on my roster this week?"*

For Claude Code:

```bash
claude mcp add --transport http espn-fantasy \
  https://couch-gm.vercel.app/api/mcp \
  --header "Authorization: Bearer $MCP_AUTH_TOKEN"
```

## How it talks to ESPN

Everything goes through
`https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{SEASON}/segments/0/leagues/{LEAGUE_ID}`
with the two cookies attached, using ESPN's `view` parameters (`mRoster`, `mMatchupScore`,
`mTeam`, `mStandings`, `kona_player_info`, `mDraftDetail`, `kona_league_communication`) and the
`x-fantasy-filter` header for player queries.

Responses are shaped before they reach the model — ESPN's integer ids for lineup slots, positions
and NFL teams are mapped to names (`QB`, `FLEX`, `D/ST`, `Bench`, `IR`, `KC`, `SF`, …), and only
relevant fields are kept. No raw dumps.

Two ESPN quirks worth knowing:

- **Redirects mean "logged out".** ESPN answers expired cookies with a `302` to its login page or
  an HTML body rather than a clean `401`, so the client treats redirects, `401`/`403` and non-JSON
  bodies alike as *cookies expired*.
- **No server-side name search.** `get_player` pulls the top ~1200 players by ownership and matches
  locally — that covers everyone rostered or worth rostering, but a deep-bench practice-squad name
  may not resolve.

## Security

- Every request to `/api/mcp` must carry `Authorization: Bearer $MCP_AUTH_TOKEN`; anything else gets
  a `401` before the MCP handler runs. The comparison is constant-time.
- The token is the only thing standing between the internet and your league data — treat it like a
  password and rotate it (`openssl rand -hex 32` → `vercel env rm/add` → redeploy) if it leaks.
- Secrets live in `.env.local` and Vercel env vars only. `.gitignore` excludes all `.env*` files
  except `.env.example`.
