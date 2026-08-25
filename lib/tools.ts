import {
  EspnError,
  config,
  ensureByeWeeks,
  scoring,
  searchPoolSize,
  espnFetch,
  leagueUrl,
  playersByIds,
  round,
  seasonPoints,
  shapePlayer,
  teamName,
} from "./espn";
import {
  ACTIVITY_MSG_TYPES,
  STAT_IDS,
  FLEX_SLOT_ELIGIBILITY,
  NON_STARTING_SLOTS,
  POSITION_SLOT_IDS,
  SCORING_STATS,
  slotName,
} from "./maps";

/* ------------------------------------------------------------------ *
 * League basics
 * ------------------------------------------------------------------ */

type LeagueMeta = {
  currentWeek: number;
  scoringPeriodId: number;
  teams: Map<number, { id: number; name: string; abbrev?: string; owner?: string }>;
  raw: any;
};

async function leagueMeta(): Promise<LeagueMeta> {
  const data = await espnFetch<any>({ views: ["mTeam", "mSettings", "mStatus"] });
  const teams = new Map<number, any>();
  for (const t of data.teams ?? []) {
    teams.set(t.id, { id: t.id, name: teamName(t), abbrev: t.abbrev });
  }
  const currentWeek =
    data.status?.currentMatchupPeriod ?? data.scoringPeriodId ?? 1;
  return {
    currentWeek,
    scoringPeriodId: data.scoringPeriodId ?? currentWeek,
    teams,
    raw: data,
  };
}

/** The team owned by the SWID we are authenticating as, if we can tell. */
function findMyTeam(teamsRaw: any[]): any | undefined {
  const swid = process.env.ESPN_SWID ?? "";
  const id = swid.replace(/[{}]/g, "").toUpperCase();
  if (!id) return undefined;
  return teamsRaw.find((t: any) => {
    const owners: string[] = (t.owners ?? []).map((o: any) =>
      String(typeof o === "string" ? o : (o?.id ?? "")).replace(/[{}]/g, "").toUpperCase(),
    );
    return owners.includes(id);
  });
}

/**
 * Week-by-week actuals from a player card. Usage is what carries predictive
 * weight, so carries/targets/receptions matter more here than the point total.
 */
export function gameLog(player: any, season: number, upToWeek: number, weeks: number) {
  const blocks: any[] = (player?.stats ?? []).filter(
    (st: any) =>
      st.seasonId === season &&
      st.statSplitTypeId === 1 &&
      st.statSourceId === 0 &&
      st.scoringPeriodId <= upToWeek,
  );
  return blocks
    .sort((a, b) => b.scoringPeriodId - a.scoringPeriodId)
    .slice(0, weeks)
    .map((st) => {
      const line: Record<string, number> = {};
      for (const [statId, value] of Object.entries(st.stats ?? {})) {
        const name = STAT_IDS[Number(statId)];
        if (name && typeof value === "number" && value !== 0) line[name] = round(value);
      }
      return {
        week: st.scoringPeriodId,
        points: st.appliedTotal != null ? round(st.appliedTotal) : null,
        ...line,
      };
    });
}

/* ------------------------------------------------------------------ *
 * Tools
 * ------------------------------------------------------------------ */

export async function getMyRoster(teamId?: number, week?: number) {
  const [meta] = await Promise.all([leagueMeta(), ensureByeWeeks()]);
  const wk = week ?? meta.currentWeek;
  const data = await espnFetch<any>({
    views: ["mRoster", "mTeam"],
    params: { scoringPeriodId: wk },
  });

  const teamsRaw: any[] = data.teams ?? [];
  const team =
    (teamId != null ? teamsRaw.find((t) => t.id === teamId) : undefined) ??
    findMyTeam(teamsRaw) ??
    teamsRaw[0];

  if (!team) throw new EspnError("No teams found in this league.");
  if (teamId != null && team.id !== teamId) {
    throw new EspnError(
      `No team with id ${teamId}. Available: ${teamsRaw
        .map((t) => `${t.id}=${teamName(t)}`)
        .join(", ")}`,
    );
  }

  const entries: any[] = team.roster?.entries ?? [];
  const players = entries
    .map((e) => shapePlayer(e.playerPoolEntry.player, wk, e.lineupSlotId))
    .sort((a, b) => (b.projected_points ?? 0) - (a.projected_points ?? 0));

  const starters = players.filter((p) => p.slot !== "Bench" && p.slot !== "IR");
  const sum = (list: typeof players, key: "projected_points" | "actual_points") =>
    round(list.reduce((acc, p) => acc + (p[key] ?? 0), 0));

  return {
    week: wk,
    team: { id: team.id, name: teamName(team), abbrev: team.abbrev },
    record: recordOf(team),
    projected_total_starters: sum(starters, "projected_points"),
    actual_total_starters: sum(starters, "actual_points"),
    starters,
    bench: players.filter((p) => p.slot === "Bench"),
    ir: players.filter((p) => p.slot === "IR"),
  };
}

function recordOf(team: any) {
  const o = team.record?.overall;
  if (!o) return undefined;
  return {
    wins: o.wins,
    losses: o.losses,
    ties: o.ties,
    points_for: round(o.pointsFor ?? 0),
    points_against: round(o.pointsAgainst ?? 0),
  };
}

export async function getMatchup(week?: number) {
  const [meta] = await Promise.all([leagueMeta(), ensureByeWeeks()]);
  const wk = week ?? meta.currentWeek;
  const data = await espnFetch<any>({
    views: ["mMatchupScore", "mRoster", "mTeam"],
    params: { scoringPeriodId: wk },
  });

  const teamsRaw: any[] = data.teams ?? [];
  const byId = new Map(teamsRaw.map((t) => [t.id, t]));
  const mine = findMyTeam(teamsRaw);

  const schedule: any[] = (data.schedule ?? []).filter(
    (m: any) => m.matchupPeriodId === wk,
  );
  if (!schedule.length) {
    return { week: wk, matchups: [], note: `No matchups scheduled for week ${wk}.` };
  }

  const side = (s: any) => {
    if (!s?.teamId) return null;
    const team = byId.get(s.teamId);
    const entries: any[] = team?.roster?.entries ?? [];
    const lineup = entries
      .map((e) => shapePlayer(e.playerPoolEntry.player, wk, e.lineupSlotId))
      .filter((p) => p.slot !== "Bench" && p.slot !== "IR")
      .sort((a, b) => (b.projected_points ?? 0) - (a.projected_points ?? 0));
    return {
      team_id: s.teamId,
      team: team ? teamName(team) : `Team ${s.teamId}`,
      score: s.totalPoints != null ? round(s.totalPoints) : null,
      projected: round(lineup.reduce((a, p) => a + (p.projected_points ?? 0), 0)),
      lineup,
    };
  };

  const matchups = schedule.map((m: any) => ({
    id: m.id,
    is_mine: mine ? m.home?.teamId === mine.id || m.away?.teamId === mine.id : false,
    home: side(m.home),
    away: side(m.away),
  }));

  // Put the user's own matchup first — it's what they usually mean.
  matchups.sort((a, b) => Number(b.is_mine) - Number(a.is_mine));
  return { week: wk, matchups };
}

export async function getStandings() {
  const data = await espnFetch<any>({ views: ["mTeam", "mStandings", "mSettings"] });
  const teams: any[] = data.teams ?? [];
  const budget = data.settings?.acquisitionSettings?.acquisitionBudget ?? 0;
  const usesFaab = budget > 0;
  const rows = teams
    .map((t) => {
      const o = t.record?.overall ?? {};
      return {
        team_id: t.id,
        team: teamName(t),
        abbrev: t.abbrev,
        wins: o.wins ?? 0,
        losses: o.losses ?? 0,
        ties: o.ties ?? 0,
        points_for: round(o.pointsFor ?? 0),
        points_against: round(o.pointsAgainst ?? 0),
        point_diff: round((o.pointsFor ?? 0) - (o.pointsAgainst ?? 0)),
        streak: o.streakLength ? `${o.streakType === "WIN" ? "W" : "L"}${o.streakLength}` : null,
        playoff_seed: t.playoffSeed,
        ...(usesFaab
          ? {
              faab_spent: t.transactionCounter?.acquisitionBudgetSpent ?? 0,
              faab_remaining: budget - (t.transactionCounter?.acquisitionBudgetSpent ?? 0),
            }
          : {}),
      };
    })
    .sort(
      (a, b) =>
        (a.playoff_seed || 99) - (b.playoff_seed || 99) ||
        b.wins - a.wins ||
        b.points_for - a.points_for,
    )
    .map((row, i) => ({ rank: i + 1, ...row }));

  return {
    season: config().season,
    ...(usesFaab ? { faab_budget: budget } : {}),
    standings: rows,
  };
}

export async function getFreeAgents(position?: string, limit = 15) {
  const [meta] = await Promise.all([leagueMeta(), ensureByeWeeks()]);
  const wk = meta.currentWeek;
  const pos = position?.toUpperCase().replace("DST", "D/ST");
  const slotIds = pos ? POSITION_SLOT_IDS[pos] : undefined;
  if (pos && !slotIds) {
    throw new EspnError(
      `Unknown position "${position}". Use one of: ${Object.keys(POSITION_SLOT_IDS).join(", ")}`,
    );
  }

  const data = await espnFetch<any>({
    views: ["kona_player_info"],
    params: { scoringPeriodId: wk },
    filter: {
      players: {
        filterStatus: { value: ["FREEAGENT", "WAIVERS"] },
        ...(slotIds ? { filterSlotIds: { value: slotIds } } : {}),
        limit: 250,
        sortPercOwned: { sortPriority: 1, sortAsc: false },
        sortDraftRanks: { sortPriority: 100, sortAsc: true, value: scoring().rankType },
      },
    },
  });

  const players = (data.players ?? [])
    .map((entry: any) => {
      const p = entry.player;
      const shaped = shapePlayer(p, wk);
      const season = seasonPoints(p, config().season);
      return {
        ...shaped,
        status: entry.status === "WAIVERS" ? "WAIVERS" : "FREEAGENT",
        percent_owned: p.ownership?.percentOwned != null ? round(p.ownership.percentOwned) : null,
        percent_started:
          p.ownership?.percentStarted != null ? round(p.ownership.percentStarted) : null,
        season_projected_points: season.projected,
        season_actual_points: season.actual,
      };
    })
    .sort(
      (a: any, b: any) =>
        (b.projected_points ?? -1) - (a.projected_points ?? -1) ||
        (b.season_projected_points ?? -1) - (a.season_projected_points ?? -1) ||
        (b.percent_owned ?? 0) - (a.percent_owned ?? 0),
    )
    .slice(0, Math.max(1, Math.min(limit, 50)));

  return {
    week: wk,
    position: pos ?? "ALL",
    sorted_by: `weekly ${scoring().label} projection`,
    count: players.length,
    players,
  };
}

export async function getPlayer(name: string) {
  const [meta] = await Promise.all([leagueMeta(), ensureByeWeeks()]);
  const wk = meta.currentWeek;
  const season = config().season;

  // ESPN has no name search on this endpoint, so pull the top-owned pool
  // (covers every rostered/relevant player) and match locally.
  const data = await espnFetch<any>({
    views: ["kona_player_info"],
    params: { scoringPeriodId: wk },
    filter: {
      players: {
        limit: searchPoolSize(),
        sortPercOwned: { sortPriority: 1, sortAsc: false },
      },
    },
  });

  const needle = name.trim().toLowerCase();
  const all: any[] = data.players ?? [];
  const matches = all.filter((e) => (e.player?.fullName ?? "").toLowerCase().includes(needle));
  if (!matches.length) {
    return {
      query: name,
      found: false,
      message: `No player matching "${name}" in the top ${all.length} owned players. Check the spelling or try a last name.`,
    };
  }

  // Who owns whom.
  const rosterData = await espnFetch<any>({ views: ["mRoster", "mTeam"] });
  const owners = new Map<number, string>();
  for (const t of rosterData.teams ?? []) {
    for (const e of t.roster?.entries ?? []) owners.set(e.playerId, teamName(t));
  }

  const players = matches.slice(0, 5).map((entry) => {
    const p = entry.player;
    const s = seasonPoints(p, season);
    return {
      ...shapePlayer(p, wk),
      owned_by: owners.get(p.id) ?? (entry.onTeamId ? `team ${entry.onTeamId}` : "Free agent"),
      status: entry.status ?? (owners.has(p.id) ? "ONTEAM" : "FREEAGENT"),
      percent_owned: p.ownership?.percentOwned != null ? round(p.ownership.percentOwned) : null,
      percent_started:
        p.ownership?.percentStarted != null ? round(p.ownership.percentStarted) : null,
      percent_change:
        p.ownership?.percentChange != null ? round(p.ownership.percentChange) : null,
      season_projected_points: s.projected,
      season_actual_points: s.actual,
      game_log: gameLog(p, season, wk, 5),
      average_points: p.stats?.find(
        (x: any) => x.seasonId === season && x.statSplitTypeId === 0 && x.statSourceId === 0,
      )?.appliedAverage,
      eligible_slots: [...new Set((p.eligibleSlots ?? []).map((id: number) => slotName(id)))],
    };
  });

  return {
    query: name,
    found: true,
    week: wk,
    matches_total: matches.length,
    shown: players.length,
    truncated: matches.length > players.length,
    players,
  };
}

export async function getDraft() {
  const [meta] = await Promise.all([leagueMeta(), ensureByeWeeks()]);
  const data = await espnFetch<any>({ views: ["mDraftDetail", "mTeam"] });
  const detail = data.draftDetail ?? {};
  const allPicks: any[] = detail.picks ?? [];

  // ESPN pre-populates the whole pick order; unmade picks carry playerId -1.
  const made = allPicks
    .filter((p) => p.playerId > 0)
    .sort((a, b) => a.overallPickNumber - b.overallPickNumber);
  const pending = allPicks
    .filter((p) => !(p.playerId > 0))
    .sort((a, b) => a.overallPickNumber - b.overallPickNumber);

  const teamLabel = (id: number) => meta.teams.get(id)?.name ?? `Team ${id}`;
  const slot = (p: any) => ({
    overall: p.overallPickNumber,
    round: p.roundId,
    pick_in_round: p.roundPickNumber,
    team_id: p.teamId,
    team: teamLabel(p.teamId),
  });

  const status = {
    drafted: detail.drafted ?? false,
    in_progress: detail.inProgress ?? false,
    type: detail.draftType ?? "SNAKE",
  };

  if (!made.length) {
    return {
      ...status,
      total_picks: 0,
      picks: [],
      rounds: pending.length && meta.teams.size ? Math.round(pending.length / meta.teams.size) : undefined,
      on_the_clock: pending[0] ? slot(pending[0]) : undefined,
      upcoming: pending.slice(0, 12).map(slot),
      message: "No picks made yet — the draft has not started. `upcoming` shows the pick order.",
    };
  }

  const playerMap = await playersByIds(made.map((p) => p.playerId), meta.currentWeek);

  const shaped = made
    .map((p) => {
      const player = playerMap.get(p.playerId);
      return {
        overall: p.overallPickNumber,
        round: p.roundId,
        pick_in_round: p.roundPickNumber,
        team_id: p.teamId,
        team: teamLabel(p.teamId),
        player: player?.name ?? `Player ${p.playerId}`,
        position: player?.position ?? "?",
        nfl_team: player?.team ?? "?",
        keeper: p.keeper || undefined,
        auction_value: p.bidAmount || undefined,
      };
    })
    .sort((a, b) => a.overall - b.overall);

  return {
    ...status,
    total_picks: shaped.length,
    picks_remaining: pending.length,
    last_pick: shaped[shaped.length - 1],
    on_the_clock: pending[0] ? slot(pending[0]) : undefined,
    picks: shaped,
  };
}

/**
 * Which team acted depends on the message type: trades carry it in `from`,
 * drops in `for`, adds in `to`. A single fixed precedence gets adds wrong.
 */
function actingTeamId(msg: any): number {
  if (msg.messageTypeId === 244 || msg.messageTypeId === 242) return msg.from ?? 0;
  if (msg.messageTypeId === 239) return msg.for ?? 0;
  return msg.to ?? 0;
}

export async function getRecentActivity(limit = 15) {
  const [meta] = await Promise.all([leagueMeta(), ensureByeWeeks()]);
  const capped = Math.max(1, Math.min(limit, 50));

  const data = await espnFetch<any>({
    url: leagueUrl("/communication/"),
    views: ["kona_league_communication"],
    filter: {
      topics: {
        filterType: { value: ["ACTIVITY_TRANSACTIONS"] },
        limit: capped,
        limitPerMessageSet: { value: capped },
        offset: 0,
        sortMessageDate: { sortPriority: 1, sortAsc: false },
        sortFor: { sortPriority: 2, sortAsc: false },
        filterIncludeMessageTypeIds: {
          value: [178, 180, 179, 239, 181, 244, 224, 226, 242, 245],
        },
      },
    },
  });

  const topics: any[] = data.topics ?? [];
  const playerIds = topics.flatMap((t) => (t.messages ?? []).map((m: any) => m.targetId));
  const playerMap = await playersByIds(playerIds, meta.currentWeek);

  const items = topics.slice(0, capped).map((topic) => ({
    date: topic.date ? new Date(topic.date).toISOString() : null,
    moves: (topic.messages ?? []).map((m: any) => {
      const player = playerMap.get(m.targetId);
      return {
        action: ACTIVITY_MSG_TYPES[m.messageTypeId] ?? `TYPE_${m.messageTypeId}`,
        team: meta.teams.get(actingTeamId(m))?.name,
        player: player?.name ?? `Player ${m.targetId}`,
        position: player?.position,
        nfl_team: player?.team,
        bid: m.bidAmount || undefined,
      };
    }),
  }));

  return { count: items.length, activity: items };
}

/* ------------------------------------------------------------------ *
 * League settings
 * ------------------------------------------------------------------ */

/**
 * Replacement level: the rank of the best player at a position that nobody
 * has to draft, i.e. one past the number of starters the league as a whole
 * fields. It is what makes positional advice format-specific — a 1-QB league
 * of 6 teams starts 6 quarterbacks, so QB7 is free, while 12 teams make it
 * QB13. Everything above the line is scarce; everything below is a commodity.
 */
export function deriveReplacementLevels(lineupSlotCounts: Record<string, number>, size: number, rosterSize: number) {
  const dedicated: Record<string, number> = {};
  const flexPools: { positions: string[]; count: number }[] = [];

  for (const [slotId, count] of Object.entries(lineupSlotCounts)) {
    const id = Number(slotId);
    if (!count || NON_STARTING_SLOTS.has(id)) continue;
    const flex = FLEX_SLOT_ELIGIBILITY[id];
    if (flex) {
      flexPools.push({ positions: flex, count });
      continue;
    }
    const name = slotName(id);
    dedicated[name] = (dedicated[name] ?? 0) + count;
  }

  const startersLeagueWide: Record<string, number> = {};
  for (const [pos, count] of Object.entries(dedicated)) {
    startersLeagueWide[pos] = count * size;
  }

  // A flex slot is shared, so it cannot be attributed to one position. Split it
  // evenly across the positions it accepts and say so, rather than inventing a
  // precision the format does not have.
  const flexNotes: string[] = [];
  for (const pool of flexPools) {
    const share = (pool.count * size) / pool.positions.length;
    for (const pos of pool.positions) {
      startersLeagueWide[pos] = (startersLeagueWide[pos] ?? 0) + share;
    }
    flexNotes.push(
      `${pool.count} FLEX slot(s) eligible for ${pool.positions.join("/")} split evenly (${share} each)`,
    );
  }

  const replacementRank: Record<string, number> = {};
  for (const [pos, starters] of Object.entries(startersLeagueWide)) {
    replacementRank[pos] = Math.floor(starters) + 1;
  }

  return {
    starters_per_team: Object.entries(lineupSlotCounts).reduce(
      (total, [slotId, count]) => total + (NON_STARTING_SLOTS.has(Number(slotId)) ? 0 : count),
      0,
    ),
    starters_league_wide: startersLeagueWide,
    replacement_rank: replacementRank,
    total_drafted: rosterSize * size,
    flex_assumption: flexNotes.length
      ? flexNotes.join("; ") +
        ". Treat RB/WR replacement ranks as approximate — the true split depends on how managers fill the flex."
      : "No flex slots; replacement ranks are exact.",
  };
}

export async function getLeagueSettings() {
  const data = await espnFetch<any>({ views: ["mSettings"] });
  const s = data.settings ?? {};
  const size = s.size ?? (data.teams?.length || 0);
  const roster = s.rosterSettings ?? {};
  const slotCounts: Record<string, number> = roster.lineupSlotCounts ?? {};

  const lineup: Record<string, number> = {};
  let bench = 0;
  let ir = 0;
  for (const [slotId, count] of Object.entries(slotCounts)) {
    if (!count) continue;
    const id = Number(slotId);
    const name = slotName(id);
    if (id === 20) bench = count;
    else if (id === 21) ir = count;
    else lineup[name] = count;
  }
  const rosterSize = Object.values(slotCounts).reduce((a, c) => a + c, 0);

  // Label only the scoring rules we are sure of; hand back the rest untouched.
  const scoring: Record<string, number> = {};
  const otherScoring: { stat_id: number; points: number }[] = [];
  for (const item of s.scoringSettings?.scoringItems ?? []) {
    if (!item.points) continue;
    const name = SCORING_STATS[item.statId];
    if (name) scoring[name] = item.points;
    else otherScoring.push({ stat_id: item.statId, points: item.points });
  }

  const acquisition = s.acquisitionSettings ?? {};
  const schedule = s.scheduleSettings ?? {};
  const trade = s.tradeSettings ?? {};
  const draft = s.draftSettings ?? {};
  const iso = (ms: unknown) =>
    typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null;

  const playoffTeams = schedule.playoffTeamCount ?? 0;

  return {
    league: {
      name: s.name,
      size,
      season: config().season,
      scoring_type: s.scoringSettings?.scoringType,
      player_rank_type: s.scoringSettings?.playerRankType,
    },
    roster: {
      lineup_slots: lineup,
      bench,
      ir,
      roster_size: rosterSize,
    },
    scoring: {
      ...scoring,
      ppr: scoring.reception ?? 0,
      unlabelled: otherScoring.length ? otherScoring : undefined,
      note:
        "Only high-confidence stat ids are labelled; the rest are returned as raw ids. " +
        "Player projections from the other tools already reflect this league's full scoring settings.",
    },
    acquisitions: {
      faab_budget: acquisition.acquisitionBudget ?? null,
      uses_faab: (acquisition.acquisitionBudget ?? 0) > 0,
      waiver_hours: acquisition.waiverHours ?? null,
      waiver_process_days: acquisition.waiverProcessDays ?? [],
      acquisition_limit:
        acquisition.acquisitionLimit != null && acquisition.acquisitionLimit >= 0
          ? acquisition.acquisitionLimit
          : "unlimited",
    },
    schedule: {
      regular_season_weeks: schedule.matchupPeriodCount ?? null,
      playoff_teams: playoffTeams,
      has_playoffs: playoffTeams > 0,
      playoff_seeding_rule: playoffTeams > 0 ? (schedule.playoffSeedingRule ?? null) : null,
    },
    trades: {
      deadline: iso(trade.deadlineDate),
      has_deadline: iso(trade.deadlineDate) !== null,
    },
    draft: {
      type: draft.type ?? null,
      date: iso(draft.date),
    },
    derived: deriveReplacementLevels(slotCounts, size, rosterSize),
  };
}
