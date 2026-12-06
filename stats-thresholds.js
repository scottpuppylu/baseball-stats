/* stats-thresholds.js: the one table of sample-size thresholds (G25, WO-22 rev 3). Constants only.
 * WO-22 builds the table and its tests; the pages switch to it in WO-23. Change a number here, not in a page.
 */
(function (root) {
  'use strict';
  const THRESHOLDS = Object.freeze({
    batter: Object.freeze({
      smallSamplePa: 20,   // under 20 PA: labelled "樣本少"
      rankPa: 40,          // ranked / given a PR from 40 PA
      rateBip: 50,         // ISO, BABIP, LD% need 50 balls in play
      typeBip: 25,         // batted-ball type shares need 25 balls in play; below, counts only
      kSplitK: 10          // swinging / foul-strikeout split shown from 10 K
    }),
    pitcher: Object.freeze({
      rankTbf: 40,         // ranked from 40 batters faced
      drawTbf: 15,         // under 15 batters faced: not drawn
      rateOuts: 6          // per-3-outs rates from 6 outs (G17); below, raw counts
    }),
    pool: Object.freeze({
      minRanked: 6         // fewer qualified players than this: no ranking or PR, values only (G42)
    }),
    lineup: Object.freeze({
      minAttendancePa: 14  // MIN_ATTENDANCE_PA (app-lineup.js, lineup-recommender.js)
    })
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = THRESHOLDS;
  else root.STATS_THRESHOLDS = THRESHOLDS;
})(typeof window !== 'undefined' ? window : globalThis);
