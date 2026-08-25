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
console.log(process.exitCode ? "\nFAILED" : "\nall derive cases pass");
