import { timingSafeEqual } from "node:crypto";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { EspnError, scoring } from "@/lib/espn";
import {
  getDraft,
  getFreeAgents,
  getLeagueSettings,
  getMatchup,
  getMyRoster,
  getPlayer,
  getRecentActivity,
  getStandings,
} from "@/lib/tools";

export const maxDuration = 60;

// Scoring only affects wording and free-agent tiebreaks; a bad value should not
// take the whole endpoint down, so fall back rather than throw at module load.
const SCORING = (() => {
  try {
    return scoring().label;
  } catch {
    return "PPR";
  }
})();

/** Wraps a tool so ESPN failures come back as readable text, not stack traces. */
function tool<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      const result = await fn(args);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    } catch (e) {
      const message =
        e instanceof EspnError
          ? e.message
          : `Unexpected error: ${e instanceof Error ? e.message : String(e)}`;
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  };
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "get_my_roster",
      {
        title: "Get roster",
        description:
          "Roster for a fantasy team: every player with position, lineup slot, injury status, " +
          "and projected + actual points for the week. Defaults to the authenticated user's own team " +
          "and the current week.",
        inputSchema: z.object({
          team_id: z.number().int().optional().describe("League team id; omit for your own team"),
          week: z.number().int().min(1).max(18).optional().describe("Week number; omit for current"),
        }),
      },
      tool(({ team_id, week }) => getMyRoster(team_id, week)),
    );

    server.registerTool(
      "get_matchup",
      {
        title: "Get matchup",
        description:
          "Matchups for a week with both starting lineups, live scores and projections. " +
          "Your own matchup is listed first. Defaults to the current week.",
        inputSchema: z.object({
          week: z.number().int().min(1).max(18).optional().describe("Week number; omit for current"),
        }),
      },
      tool(({ week }) => getMatchup(week)),
    );

    server.registerTool(
      "get_league_settings",
      {
        title: "Get league settings",
        description:
          "League format: roster and lineup slots, scoring rules, waiver/FAAB setup, schedule, " +
          "playoff structure, trade deadline and draft type. Also returns derived replacement-level " +
          "ranks per position — the rank of the best freely available player, which is what makes " +
          "positional value format-specific. Call this before any advice that depends on league shape.",
        inputSchema: z.object({}),
      },
      tool(() => getLeagueSettings()),
    );

    server.registerTool(
      "get_standings",
      {
        title: "Get standings",
        description:
          "League standings: record, points for/against, point differential, streak and playoff seed.",
        inputSchema: z.object({}),
      },
      tool(() => getStandings()),
    );

    server.registerTool(
      "get_free_agents",
      {
        title: "Get free agents",
        description:
          `Best available free agents and waiver players, ranked by this week's ${SCORING} projection. ` +
          "Optionally filter by position.",
        inputSchema: z.object({
          position: z
            .enum(["QB", "RB", "WR", "TE", "FLEX", "K", "D/ST"])
            .optional()
            .describe("Filter by position; omit for all"),
          limit: z.number().int().min(1).max(50).optional().describe("How many players (default 15)"),
        }),
      },
      tool(({ position, limit }) => getFreeAgents(position, limit ?? 15)),
    );

    server.registerTool(
      "get_player",
      {
        title: "Search player",
        description:
          "Search a player by name and return stats, weekly and season projections, ownership " +
          "percentages, injury status and which league team rosters them.",
        inputSchema: z.object({
          name: z.string().min(2).describe("Full or partial player name"),
        }),
      },
      tool(({ name }) => getPlayer(name)),
    );

    server.registerTool(
      "get_draft",
      {
        title: "Get draft",
        description:
          "Draft picks made so far — round, overall pick, which team took which player. " +
          "Works during a live draft to see picks as they happen.",
        inputSchema: z.object({}),
      },
      tool(() => getDraft()),
    );

    server.registerTool(
      "get_recent_activity",
      {
        title: "Get recent activity",
        description:
          "Recent league transactions: free agent adds, waiver claims, drops and trades, newest first.",
        inputSchema: z.object({
          limit: z.number().int().min(1).max(50).optional().describe("How many entries (default 15)"),
        }),
      },
      tool(({ limit }) => getRecentActivity(limit ?? 15)),
    );
  },
  {
    serverInfo: { name: "espn-fantasy-football", version: "1.0.0" },
    instructions:
      `Read-only access to a private ESPN Fantasy Football league (${SCORING} scoring). ` +
      "League and season are fixed by server configuration.",
  },
);

/** Static bearer token check — 401 for anything that isn't the configured token. */
function authorized(request: Request) {
  const expected = process.env.MCP_AUTH_TOKEN;
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return false;
  // Constant-time-ish compare; lengths differ rarely enough not to matter here.
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function unauthorized() {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: send Authorization: Bearer <MCP_AUTH_TOKEN>" },
      id: null,
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": 'Bearer realm="espn-fantasy-football"',
      },
    },
  );
}

const guarded = async (request: Request) =>
  authorized(request) ? handler(request) : unauthorized();

export { guarded as GET, guarded as POST, guarded as DELETE };
