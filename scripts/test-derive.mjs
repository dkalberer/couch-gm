#!/usr/bin/env node
/**
 * Unit test for replacement-level arithmetic — the one piece of non-obvious
 * logic in the server. Run with: npm test
 *
 * Covers formats other than the author's own league on purpose: the numbers
 * must fall out of the settings, never be baked in.
 */
import { deriveReplacementLevels } from "../lib/tools.ts";
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) { console.log("   got :", JSON.stringify(got)); console.log("   want:", JSON.stringify(want)); process.exitCode = 1; }
};
// This league: 6 teams, QB1 RB2 WR2 TE1 FLEX(RB/WR)1 DST1 K1, 6 bench
const six = deriveReplacementLevels({0:1,2:2,3:1,4:2,6:1,16:1,17:1,20:6}, 6, 15);
eq("6-team replacement ranks", six.replacement_rank, {QB:7,RB:16,WR:16,TE:7,"D/ST":7,K:7});
eq("6-team starters/team", six.starters_per_team, 9);
eq("6-team total drafted", six.total_drafted, 90);

// Standard 12-team: QB1 RB2 WR2 TE1 FLEX(RB/WR/TE)1 DST1 K1, 7 bench
const twelve = deriveReplacementLevels({0:1,2:2,4:2,6:1,23:1,16:1,17:1,20:7}, 12, 16);
eq("12-team replacement ranks", twelve.replacement_rank, {QB:13,RB:29,WR:29,TE:17,"D/ST":13,K:13});
eq("12-team total drafted", twelve.total_drafted, 192);

// Superflex 10-team: QB1 OP1 RB2 WR3 TE1, no K/DST
const sf = deriveReplacementLevels({0:1,7:1,2:2,4:3,6:1,20:6}, 10, 14);
console.log("  superflex QB replacement:", sf.replacement_rank.QB, "(1 QB + share of OP)");
eq("superflex has no K", sf.replacement_rank.K, undefined);

// No flex at all
const nf = deriveReplacementLevels({0:1,2:2,4:2,6:1,20:5}, 8, 11);
eq("no-flex exactness note", nf.flex_assumption, "No flex slots; replacement ranks are exact.");

// --- game log ---------------------------------------------------------
// Exercised with a synthetic payload because it cannot be verified against a
// live league until games have actually been played.
import { gameLog } from "../lib/tools.ts";

const block = (week, source, total, stats) => ({
  seasonId: 2026, scoringPeriodId: week, statSplitTypeId: 1,
  statSourceId: source, appliedTotal: total, stats,
});
const player = { stats: [
  block(1, 0, 18.4, { 23: 17, 24: 84, 25: 1, 53: 4, 58: 5, 42: 31 }),
  block(2, 0, 9.1,  { 23: 11, 24: 41, 53: 3, 58: 3, 42: 20 }),
  block(3, 1, 15.0, { 23: 14 }),            // projection, must be excluded
  block(3, 0, 22.7, { 23: 19, 24: 110, 25: 2, 53: 2, 58: 2, 42: 12 }),
  block(4, 0, 4.0,  { 23: 6, 24: 20, 999: 3 }), // unknown stat id, must drop
  { seasonId: 2025, scoringPeriodId: 9, statSplitTypeId: 1, statSourceId: 0, appliedTotal: 30, stats: { 23: 20 } },
]};

const log = gameLog(player, 2026, 4, 5);
eq("game log excludes projections and other seasons", log.length, 4);
eq("game log is newest first", log.map(g => g.week), [4, 3, 2, 1]);
// keys arrive in stat-id order: 23, 24, 25, 42, 53, 58
eq("game log labels known stats", log[3], { week: 1, points: 18.4, carries: 17, rushing_yards: 84, rushing_td: 1, receiving_yards: 31, receptions: 4, targets: 5 });
eq("game log drops unknown stat ids", Object.keys(log[0]).includes("999"), false);
eq("game log respects upToWeek", gameLog(player, 2026, 2, 5).map(g => g.week), [2, 1]);
eq("game log respects the week limit", gameLog(player, 2026, 4, 2).map(g => g.week), [4, 3]);
eq("empty stats yield an empty log", gameLog({ stats: [] }, 2026, 4, 5), []);
console.log(process.exitCode ? "\nFAILED" : "all game-log cases pass");
