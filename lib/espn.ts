import { positionName, proTeam, slotName } from "./maps";

const BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl";

/** Thrown when ESPN says "no" in a way the user can act on. */
export class EspnError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "EspnError";
  }
}

/**
 * The NFL season an unqualified "now" belongs to. A season is labelled by the
 * year it kicks off in, so January–February (playoffs) still belongs to the
 * previous year.
 */
export function currentSeason(now = new Date()) {
  return now.getMonth() >= 2 ? now.getFullYear() : now.getFullYear() - 1;
}

/** PPR / HALF / STANDARD, defaulting to PPR. */
export function scoring() {
  const raw = (process.env.SCORING ?? "PPR").toUpperCase().replace(/[\s_-]/g, "");
  const known: Record<string, { label: string; rankType: "PPR" | "STANDARD" }> = {
    PPR: { label: "PPR", rankType: "PPR" },
    HALF: { label: "half-PPR", rankType: "PPR" },
    HALFPPR: { label: "half-PPR", rankType: "PPR" },
    STANDARD: { label: "standard", rankType: "STANDARD" },
    STD: { label: "standard", rankType: "STANDARD" },
  };
  const match = known[raw];
  if (!match) {
    throw new EspnError(
      `Unknown SCORING value "${process.env.SCORING}". Use PPR, HALF or STANDARD.`,
    );
  }
  return match;
}

/** How deep the player pool goes when searching by name. */
export function searchPoolSize() {
  const raw = Number(process.env.PLAYER_SEARCH_POOL ?? 1200);
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 5000) : 1200;
}

export function config() {
  const leagueId = process.env.LEAGUE_ID;
  const season = process.env.SEASON || String(currentSeason());
  const s2 = process.env.ESPN_S2;
  const swid = process.env.ESPN_SWID;
  const missing = [!leagueId && "LEAGUE_ID", !s2 && "ESPN_S2", !swid && "ESPN_SWID"].filter(
    Boolean,
  );
  if (missing.length) {
    throw new EspnError(`Missing environment variables: ${missing.join(", ")}`);
  }
  // SWID is expected in braces; tolerate it being pasted without them.
  const swidCookie = swid!.startsWith("{") ? swid! : `{${swid!}}`;
  return {
    leagueId: leagueId!,
    season: Number(season),
    cookie: `espn_s2=${s2}; SWID=${swidCookie}`,
  };
}

export function leagueUrl(path = "") {
  const { leagueId, season } = config();
  return `${BASE}/seasons/${season}/segments/0/leagues/${leagueId}${path}`;
}

type FetchOpts = {
  /** `?view=` params, repeated */
  views?: string[];
  /** extra query params */
  params?: Record<string, string | number | undefined>;
  /** value of the `x-fantasy-filter` header */
  filter?: unknown;
  /** override the URL entirely (still authenticated) */
  url?: string;
};

export async function espnFetch<T = any>(opts: FetchOpts = {}): Promise<T> {
  const { cookie } = config();
  const url = new URL(opts.url ?? leagueUrl());
  for (const v of opts.views ?? []) url.searchParams.append("view", v);
  for (const [k, v] of Object.entries(opts.params ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }

  const headers: Record<string, string> = {
    cookie,
    accept: "application/json",
    // ESPN 403s some datacenter UAs without a browser-ish one.
    "user-agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  };
  if (opts.filter) headers["x-fantasy-filter"] = JSON.stringify(opts.filter);

  let res: Response;
  try {
    res = await fetch(url, { headers, redirect: "manual", cache: "no-store" });
  } catch (e) {
    throw new EspnError(`Could not reach ESPN: ${(e as Error).message}`);
  }

  // A 3xx here means ESPN bounced us to the login page.
  if (res.status >= 300 && res.status < 400) {
    throw new EspnError(
      "ESPN cookies expired — refresh espn_s2/SWID. ESPN redirected the request to its login page. " +
        "Grab fresh values from your browser devtools and update the ESPN_S2 / ESPN_SWID env vars.",
      res.status,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new EspnError(
      "ESPN cookies expired — refresh espn_s2/SWID. ESPN rejected the request " +
        `(HTTP ${res.status}). Grab fresh values from your browser devtools and update the ` +
        "ESPN_S2 / ESPN_SWID env vars. If they are fresh, check that LEAGUE_ID and SEASON are correct " +
        "and that this account is a member of the league.",
      res.status,
    );
  }
  if (res.status === 404) {
    const { leagueId, season } = config();
    throw new EspnError(
      `ESPN returned 404 — no league ${leagueId} for season ${season}. Check LEAGUE_ID and SEASON.`,
      404,
    );
  }
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    throw new EspnError(`ESPN request failed (HTTP ${res.status}): ${body}`, res.status);
  }

  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    // HTML back instead of JSON is, again, the login wall.
    throw new EspnError(
      "ESPN cookies expired — refresh espn_s2/SWID. ESPN returned an HTML page instead of JSON " +
        "(that is its login wall).",
    );
  }
}

/* ------------------------------------------------------------------ *
 * Shared shaping helpers
 * ------------------------------------------------------------------ */

export type Stats = { projected: number | null; actual: number | null };

/**
 * Pull weekly projected/actual points out of ESPN's stat array.
 * statSourceId: 0 = actual, 1 = projection. statSplitTypeId 1 = weekly.
 */
export function weeklyPoints(player: any, week: number): Stats {
  const stats: any[] = player?.stats ?? [];
  const pick = (sourceId: number) =>
    stats.find(
      (s) => s.scoringPeriodId === week && s.statSourceId === sourceId && s.statSplitTypeId === 1,
    );
  const actual = pick(0);
  const proj = pick(1);
  return {
    projected: proj?.appliedTotal != null ? round(proj.appliedTotal) : null,
    actual: actual?.appliedTotal != null ? round(actual.appliedTotal) : null,
  };
}

/** Season-to-date totals (statSplitTypeId 0 = season). */
export function seasonPoints(player: any, season: number): Stats {
  const stats: any[] = player?.stats ?? [];
  const pick = (sourceId: number) =>
    stats.find(
      (s) => s.seasonId === season && s.statSourceId === sourceId && s.statSplitTypeId === 0,
    );
  return {
    projected: pick(1)?.appliedTotal != null ? round(pick(1).appliedTotal) : null,
    actual: pick(0)?.appliedTotal != null ? round(pick(0).appliedTotal) : null,
  };
}

export const round = (n: number) => Math.round(n * 10) / 10;

/* ------------------------------------------------------------------ *
 * Bye weeks
 * ------------------------------------------------------------------ */

// proTeamId -> bye week, for the configured season. Static for a whole season,
// so it is fetched once per process and reused.
let byeCache: { season: number; byes: Map<number, number> } | null = null;

export async function ensureByeWeeks(): Promise<Map<number, number>> {
  const { season } = config();
  if (byeCache?.season === season) return byeCache.byes;
  const data = await espnFetch<any>({
    url: `${BASE}/seasons/${season}`,
    views: ["proTeamSchedules_wl"],
  });
  const teams: any[] = data?.settings?.proTeams ?? data?.proTeams ?? [];
  const byes = new Map<number, number>();
  for (const t of teams) if (t.byeWeek) byes.set(t.id, t.byeWeek);
  byeCache = { season, byes };
  return byes;
}

/** Bye week for a pro team, or null when unknown. Requires ensureByeWeeks(). */
function byeWeekFor(proTeamId: number | undefined): number | null {
  if (proTeamId === undefined || !byeCache) return null;
  return byeCache.byes.get(proTeamId) ?? null;
}

/** Compact player shape used by every tool that returns players. */
export function shapePlayer(player: any, week: number, lineupSlotId?: number) {
  const wk = weeklyPoints(player, week);
  const bye = byeWeekFor(player.proTeamId);
  return {
    id: player.id,
    name: player.fullName,
    position: positionName(player.defaultPositionId),
    team: proTeam(player.proTeamId),
    ...(lineupSlotId !== undefined ? { slot: slotName(lineupSlotId) } : {}),
    injury_status: player.injuryStatus ?? (player.injured ? "INJURED" : "ACTIVE"),
    bye_week: bye,
    on_bye: bye !== null ? bye === week : null,
    projected_points: wk.projected,
    actual_points: wk.actual,
  };
}

/** Team name that survives ESPN's several naming schemes across seasons. */
export function teamName(team: any) {
  const composed = [team.location, team.nickname].filter(Boolean).join(" ").trim();
  return team.name || composed || `Team ${team.id}`;
}

/** Look up player names/positions by id (used by the activity feed). */
export async function playersByIds(ids: number[], week: number) {
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return new Map<number, any>();
  const data = await espnFetch<any>({
    views: ["kona_playercard"],
    filter: { players: { filterIds: { value: unique } } },
  });
  const map = new Map<number, any>();
  for (const entry of data?.players ?? []) {
    if (entry.player) map.set(entry.id ?? entry.player.id, shapePlayer(entry.player, week));
  }
  return map;
}
