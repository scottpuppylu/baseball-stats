/* stats-thresholds.js: the one table of sample-size thresholds (G25, WO-22 rev 3). Constants only.
 * WO-22 builds the table and its tests; the pages read it since WO-23 (no local copies). Change a number here, not in a page.
 */
(function (root) {
  'use strict';
  const THRESHOLDS = Object.freeze({
    batter: Object.freeze({
      smallSamplePa: 20,   // under 20 PA: labelled "樣本少"
      rankPa: 20,          // ranked / given a PR from 20 PA (PO-123, was 40); ranks always shown as ranges
      sampleSolidPa: 40,   // PO-123a: ranked players under 40 PA (20-39) carry smallSample: true (the 樣本少 hint)
      careerRankPa: 40,    // career team-record rate leaderboards (team-records.js), several seasons: stays 40 (PO-123)
      rateBip: 50,         // BABIP, LD% need 50 balls in play (ISO is per at-bat: PA gate only, WO-28 G3)
      typeBip: 25,         // batted-ball type shares need 25 balls in play; below, counts only
      kSplitK: 10          // swinging / foul-strikeout split shown from 10 K
    }),
    pitcher: Object.freeze({
      rankTbf: 20,         // ranked from 20 batters faced (PO-123, was 40); ranks shown as ranges / ties
      sampleSolidBf: 40,   // PO-123a: ranked pitchers under 40 BF (20-39) carry smallSample: true
      drawTbf: 15,         // under 15 batters faced: not drawn
      rateOuts: 6,         // per-3-outs rates from 6 outs (G17); below, raw counts
      minPool: 5           // fewer than 5 pitchers at rankTbf: no PR, no radar, no ability score (G112 A14)
    }),
    pool: Object.freeze({
      minRanked: 6         // fewer qualified players than this: no ranking or PR, values only (G42)
    }),
    lineup: Object.freeze({
      minAttendancePa: 14  // MIN_ATTENDANCE_PA (app-lineup.js, lineup-recommender.js)
    }),
    // WO-25 item 50: data-gate thresholds (scripts/data-gate.cjs reads them; DATA_GATE_PLAN.md gives each source).
    // These are research triggers, not display thresholds: a READY row is reported, never shown automatically.
    gates: Object.freeze({
      completeGames: 15,                    // C03, C11, A06, K-17, PRIOR, A12 (alt): games with a complete, adding-up score
      seasons: 2,                           // C06, A27-Y, B3: seasons of electronic scorebook
      errorGames: 5,                        // B14, DEF-E, E-RUNS, B17 (PO-122): games with at least one E event
      reliability: 0.3,                     // C2, C10s: odd/even-game Spearman-Brown reliability
      pitcherPool: 5,                       // C13, B14r, D1: pitchers at sampleSolidBf
      A29: Object.freeze({grounders: 25}),  // one batter's grounders (GO + DP + FC)
      C01: Object.freeze({overlapGames: 1}),
      C10: Object.freeze({tapped: 150}),    // balls whose trajectory the scorer tapped (C25 field), also C3
      A12: Object.freeze({pa30Batters: 10}),
      C05: Object.freeze({mainApps: 20}),
      A25: Object.freeze({bipOuts: 300}),
      C10s: Object.freeze({minN: 15}),      // G1 ruling 7
      C04: Object.freeze({window: 5}),
      C07: Object.freeze({rho: 0.9, minPa: 10}), // watch row: QAB-A vs OBP Spearman below .9 -> re-evaluate QAB (G2a ruling 7)
      RADAR5: Object.freeze({batters: 10})  // batters with typeBip located balls before the 5th axis is re-tested
    }),
    season: Object.freeze({
      startMd: '09-16'     // WO-25 item 3 (A21): every 學年度 starts on 09-16 (seasonOf, the header date buttons)
    })
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = THRESHOLDS;
  else root.STATS_THRESHOLDS = THRESHOLDS;
})(typeof window !== 'undefined' ? window : globalThis);
