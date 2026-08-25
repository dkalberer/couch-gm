// ESPN fantasy API returns everything as integer ids. These maps turn them
// into the abbreviations a human (or an LLM) actually recognises.

/** lineupSlotId -> slot name (where a player is *slotted* in a lineup) */
export const SLOT_NAMES: Record<number, string> = {
  0: "QB",
  1: "TQB",
  2: "RB",
  3: "RB/WR",
  4: "WR",
  5: "WR/TE",
  6: "TE",
  7: "OP",
  8: "DT",
  9: "DE",
  10: "LB",
  11: "DL",
  12: "CB",
  13: "S",
  14: "DB",
  15: "DP",
  16: "D/ST",
  17: "K",
  18: "P",
  19: "HC",
  20: "Bench",
  21: "IR",
  23: "FLEX",
  24: "ER",
};

/** defaultPositionId -> the player's real position */
export const POSITION_NAMES: Record<number, string> = {
  1: "QB",
  2: "RB",
  3: "WR",
  4: "TE",
  5: "K",
  7: "P",
  9: "DT",
  10: "DE",
  11: "LB",
  12: "CB",
  13: "S",
  14: "DB",
  16: "D/ST",
};

/** Position name -> eligible lineupSlotIds, for filtering free agents. */
export const POSITION_SLOT_IDS: Record<string, number[]> = {
  QB: [0],
  RB: [2],
  WR: [4],
  TE: [6],
  FLEX: [23],
  K: [17],
  "D/ST": [16],
  DST: [16],
};

/** proTeamId -> NFL team abbreviation (0 = free agent / no team) */
export const PRO_TEAMS: Record<number, string> = {
  0: "FA",
  1: "ATL",
  2: "BUF",
  3: "CHI",
  4: "CIN",
  5: "CLE",
  6: "DAL",
  7: "DEN",
  8: "DET",
  9: "GB",
  10: "TEN",
  11: "IND",
  12: "KC",
  13: "LV",
  14: "LAR",
  15: "MIA",
  16: "MIN",
  17: "NE",
  18: "NO",
  19: "NYG",
  20: "NYJ",
  21: "PHI",
  22: "ARI",
  23: "PIT",
  24: "LAC",
  25: "SF",
  26: "SEA",
  27: "TB",
  28: "WSH",
  29: "CAR",
  30: "JAX",
  33: "BAL",
  34: "HOU",
};

/** Message type ids used by the league activity feed. */
export const ACTIVITY_MSG_TYPES: Record<number, string> = {
  178: "FA ADDED",
  179: "DROPPED",
  180: "WAIVER ADDED",
  181: "DROPPED",
  198: "DROPPED",
  224: "TRADE ACCEPTED",
  226: "TRADED",
  239: "DROPPED",
  242: "TRADED",
  244: "TRADED",
  245: "TRADE ACCEPTED",
};

export const slotName = (id: number | undefined) =>
  id === undefined ? "UNKNOWN" : (SLOT_NAMES[id] ?? `SLOT_${id}`);

export const positionName = (id: number | undefined) =>
  id === undefined ? "UNKNOWN" : (POSITION_NAMES[id] ?? `POS_${id}`);

export const proTeam = (id: number | undefined) =>
  id === undefined ? "FA" : (PRO_TEAMS[id] ?? `TEAM_${id}`);

/**
 * Scoring stat ids we are confident about. ESPN has hundreds and reuses them
 * across sports; anything not listed here is returned verbatim rather than
 * guessed at, because a mislabelled scoring rule is worse than an unlabelled one.
 */
export const SCORING_STATS: Record<number, string> = {
  4: "passing_td",
  19: "two_point_pass",
  20: "interception_thrown",
  25: "rushing_td",
  26: "two_point_rush",
  43: "receiving_td",
  44: "two_point_reception",
  53: "reception",
  72: "fumble_lost",
  86: "extra_point_made",
  95: "defensive_interception",
  96: "fumble_recovered",
  98: "safety",
  99: "sack",
};

/** Lineup slots that hold more than one position. */
export const FLEX_SLOT_ELIGIBILITY: Record<number, string[]> = {
  3: ["RB", "WR"],
  5: ["WR", "TE"],
  7: ["QB", "RB", "WR", "TE"],
  23: ["RB", "WR", "TE"],
};

/** Slots that are not part of a starting lineup. */
export const NON_STARTING_SLOTS = new Set([20, 21, 24]);

/**
 * Raw per-game stat ids we are confident about. As with scoring ids, anything
 * not listed is dropped rather than guessed at — a wrong label on a box score
 * is worse than a missing one.
 */
export const STAT_IDS: Record<number, string> = {
  3: "passing_yards",
  4: "passing_td",
  20: "interceptions",
  23: "carries",
  24: "rushing_yards",
  25: "rushing_td",
  42: "receiving_yards",
  43: "receiving_td",
  53: "receptions",
  58: "targets",
  72: "fumbles_lost",
};
