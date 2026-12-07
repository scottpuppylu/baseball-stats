/* stats-weights.js: the event-weight version file (WO-24 items 2–5; G20, G32, G78, G87). Constants + pure helpers only.
 *
 * Every number that turns batting events into runs (wOBA, the game MVP, the team baseline) reads its weights from here,
 * by date: a game is always scored with the version that was in force on its date, so adding later games or a later
 * version never changes an earlier MVP (G48). A new version is appended once per season, never between games.
 *
 * Version borrowed-mlb2013 (2026-12-07, WO-24 G1 -> director ruling 1): the team-derived weights did not pass G78
 * (BaseRuns HR/1B 2.78 is outside 1.3–2.0 and the two methods differ by 1.26; only 5 games have a fully kept score,
 * fewer than the 15 needed to check them against actual runs), so the weights are the MLB 2013 wOBA weights
 * (FanGraphs Guts!, 2013: BB .690, 1B .888, 2B 1.271, 3B 1.616, HR 2.101; HBP folded into BB, the scorebook has none),
 * rounded to two places as the site has always used them. Report: out\WO-24\WEIGHTS_REPORT.md.
 *
 * sf and dp are runs, not wOBA weights. wOBA keeps the SF in its denominator with weight 0 (the usual definition); the
 * MVP credits a sacrifice fly with sf runs above an average plate appearance and charges a double play dp runs beyond an
 * ordinary out:
 *   sf = 0.15  FanGraphs RE24 matrix (1 out, runner on 3rd -> 2 outs, bases empty, +1 run = +0.148), low end of the
 *              +0.15..+0.23 range (G114 A19); same value the MVP used since WO-22.
 *   dp = -0.5  the Markov run-expectancy chain below (lineup-model.js event model, ADVANCE defaults) fed with MLB 2013
 *              event rates: a ground-ball double play costs 0.49 runs more than the average out (exact -0.485;
 *              tests/wo24-g2.test.cjs re-derives it). Rounded to 0.1 like the other team weights.
 */
(function (root) {
  'use strict';

  const VERSIONS = Object.freeze([
    Object.freeze({
      version: 'borrowed-mlb2013',
      label: '借用 MLB 2013 比例',
      // WO-28 G3 fix2 (LAYMAN_R2 盤點表以外): the footer said 「2013」 on every page and nobody understood it; the year and
      // the numbers stay in the glossary card (weights unchanged).
      plain: '參考公開棒球研究的比例（細節見名詞解釋）', // what the page shows (PO-111: no version codes on screen)
      borrowed: true,
      date: '2026-12-07',
      snapshotCommit: 'data a6380552 (scoreTracked games checked against data 89117508)',
      method: '借用 MLB 2013 wOBA 權重比例（FanGraphs 2013）；本隊完整比分僅 5 場，不足以自推（G78 未過）',
      values: Object.freeze({bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10, sf: 0.15, dp: -0.5}),
      scale: 1.2, // wOBA points per run (MLB 2013 wOBA scale 1.277, the site's long-standing 1.2)
      intervals: null, // borrowed: no team interval; the team estimates and their bootstrap ranges are in WEIGHTS_REPORT.md
      teamEstimate: Object.freeze({games: 5, pa: 128, baseRunsHrPer1b: 2.776, markovHrPer1b: 1.520, spearman: 1})
    })
  ]);

  const byDate = [...VERSIONS].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  // The version in force on a date (YYYY-MM-DD or anything that sorts the same). Dates before the first version use
  // the first one: those games were played before any team weights existed and are scored on the borrowed weights.
  function weightsFor(date) {
    const d = date == null ? '' : String(date);
    let pick = byDate[0];
    for (const v of byDate) if (d && v.date <= d) pick = v;
    return pick;
  }
  const CURRENT = byDate[byDate.length - 1];
  // The one plain line the page shows (footer, glossary, pitcher card). The version code (v.version) stays in data
  // attributes, tests and docs only (PO-111, WO-24 G3 補修); the pre-game shadow record (WO-25) stores v.version.
  const versionText = (v = CURRENT) => `得分權重：${v.plain || v.label}`;

  // ------------------------------------------------------------------------------------------ derivation helpers
  // Kept in the shipped file so the season refit (and the tests) rerun the exact G1 method.

  // Markov RE24 linear weights from per-PA event rates (G1 method (b); G67: no observed base states, only rates and the
  // ADVANCE assumptions). rates: {bb, s1, s2, s3, hr, k, go, fo, po} per PA. Returns run values above the average out:
  // {bb, h1, h2, h3, hr, sf, dp, out, re0}. sf = fly out that scores the runner from 3rd; dp = double play beyond the
  // average out.
  function lineupModel() {
    if (root.LineupModel) return root.LineupModel;
    if (typeof require === 'function') return require('./lineup-model.js');
    throw new Error('stats-weights: lineup-model.js is needed for the Markov derivation');
  }
  function markovLinearWeights(rates, advance) {
    const LM = lineupModel();
    const A = advance || LM.ADVANCE;
    const p = rates;
    const outcomes = (s, e) => LM.eventOutcomes(s >> 3, s & 7, e, A);
    const RE = new Float64Array(24);
    for (let it = 0; it < 5000; it++) {
      let diff = 0;
      for (let s = 23; s >= 0; s--) {
        let v = 0;
        for (const e of LM.EVENTS) {
          const pe = p[e] || 0;
          if (!pe) continue;
          for (const [pr, o2, b2, r] of outcomes(s, e)) v += pe * pr * (r + (o2 >= 3 ? 0 : RE[o2 * 8 + b2]));
        }
        diff = Math.max(diff, Math.abs(v - RE[s]));
        RE[s] = v;
      }
      if (diff < 1e-12) break;
    }
    // How often each base-out state comes up in an average half-inning (model-derived).
    const occ = new Float64Array(24);
    let cur = new Float64Array(24);
    cur[0] = 1;
    for (let j = 0; j < 300; j++) {
      const nx = new Float64Array(24);
      let alive = 0;
      for (let s = 0; s < 24; s++) {
        if (!cur[s]) continue;
        occ[s] += cur[s];
        for (const e of LM.EVENTS) {
          const pe = p[e] || 0;
          if (!pe) continue;
          for (const [pr, o2, b2] of outcomes(s, e)) if (o2 < 3) { nx[o2 * 8 + b2] += cur[s] * pe * pr; alive += cur[s] * pe * pr; }
        }
      }
      cur = nx;
      if (alive < 1e-12) break;
    }
    const after = (o2, b2, r) => r + (o2 >= 3 ? 0 : RE[o2 * 8 + b2]);
    const value = (e, only) => {
      let v = 0, w = 0;
      for (let s = 0; s < 24; s++) {
        if (only && !only(s)) continue;
        let d = -RE[s];
        for (const [pr, o2, b2, r] of outcomes(s, e)) d += pr * after(o2, b2, r);
        v += occ[s] * d;
        w += occ[s];
      }
      return w ? v / w : 0;
    };
    const outs = {k: p.k || 0, go: p.go || 0, fo: p.fo || 0, po: p.po || 0};
    const outTotal = Object.values(outs).reduce((a, b) => a + b, 0);
    let out = 0;
    for (const [e, q] of Object.entries(outs)) if (q) out += q / outTotal * value(e);
    const w = {bb: value('bb') - out, h1: value('s1') - out, h2: value('s2') - out, h3: value('s3') - out, hr: value('hr') - out};
    // Sacrifice fly: runner on 3rd, fewer than two outs, the runner scores (a runner on 2nd may tag to 3rd).
    let sf = 0, sfw = 0, dp = 0, dpw = 0;
    for (let s = 0; s < 16; s++) {
      const o = s >> 3, b = s & 7;
      if (b & 4) {
        const tag = (b & 2) ? A.foR2ToThird : 0;
        const next = (1 - tag) * RE[(o + 1) * 8 + (b & 3)] + tag * RE[(o + 1) * 8 + ((b & 1) | 4)];
        sf += occ[s] * (1 + next - RE[s]);
        sfw += occ[s];
      }
      // Double play: batter and the runner from 1st out, the others move up if the inning goes on (lineup-model 'go').
      if (b & 1) {
        const o2 = o + 2;
        const d = o2 >= 3 ? -RE[s] : (b & 4 ? 1 : 0) + RE[o2 * 8 + ((b & 2) ? 4 : 0)] - RE[s];
        dp += occ[s] * d;
        dpw += occ[s];
      }
    }
    w.sf = sfw ? sf / sfw - out : 0;
    w.dp = dpw ? dp / dpw - out : 0;
    w.out = out;
    w.re0 = RE[0];
    return w;
  }

  // Scale a set of weights so that the team's wOBA equals its OBP (G32: the usual wOBA scale).
  // t: {ab, bb, sf, h1, h2, h3, hr}. Weights keep their ratios.
  function scaleToObp(weights, t) {
    const den = (t.ab || 0) + (t.bb || 0) + (t.sf || 0);
    const raw = (weights.bb * (t.bb || 0) + weights.h1 * (t.h1 || 0) + weights.h2 * (t.h2 || 0) + weights.h3 * (t.h3 || 0) + weights.hr * (t.hr || 0));
    const on = (t.h1 || 0) + (t.h2 || 0) + (t.h3 || 0) + (t.hr || 0) + (t.bb || 0);
    if (!(den > 0) || !(raw > 0)) return {...weights};
    const k = on / raw;
    const out = {...weights};
    for (const key of ['bb', 'h1', 'h2', 'h3', 'hr']) out[key] = weights[key] * k;
    return out;
  }

  // G32 small-sample blend: team event counts mixed with MLB 2013 proportions as pseudo-PA (used when the team has
  // fewer than 400 PA). Returns per-PA rates for markovLinearWeights.
  function blendRates(teamCounts, priorRates, pseudoPa) {
    const n = teamCounts.pa || 0, m = pseudoPa || 0;
    const out = {};
    for (const k of Object.keys(priorRates)) out[k] = ((teamCounts[k] || 0) + m * priorRates[k]) / (n + m || 1);
    return out;
  }

  const api = {VERSIONS, CURRENT, weightsFor, versionText, markovLinearWeights, scaleToObp, blendRates};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StatsWeights = api;
})(typeof window !== 'undefined' ? window : globalThis);
