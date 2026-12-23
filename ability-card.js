/* ability-card.js: the player ability card (WO-23; G108-G111 as revised by G112 §6 and G114). Pure functions only:
 * no DOM, storage or network. Pages pass counts in and get numbers, ranges and sentences back.
 *
 *  Main display (every item):   raw number + sample size + 95% range. Never 「—」: no data -> 「無資料」.
 *    - items with a fitted spread (tau): the shrunk estimate's 95% range (Beta posterior for rates, normal posterior
 *      for per-AB/per-PA values) - G112 §6;
 *    - OBP: whole-game bootstrap of the raw rate (between-game correlation, design effect 1.28; G114 A6);
 *    - any other raw rate: Wilson.
 *  Shrinkage: prior mean = this season's team average (G114 B3); a player with no earlier season starts 5 % worse
 *    (G114 B8); tau comes from all seasons pooled with a weak prior on tau (Chung et al. 2013), fixed once per season
 *    in ability-params.js (never re-fitted between games).
 *  Score (20-80, steps of 5, 50 = team average, 10 = one between-player SD): only SLG, ISO, wOBA, K%, AVG
 *    (G114 D2) and only when the season's reliability is at least .5. It stays in the data; since WO-28 the card shows
 *    PR bars instead (prSummary / prRowHtml below) and the score lives on the glossary card only.
 *  Ranks: only players at the rank threshold (stats-thresholds.js rankPa / rankTbf: 20 PA / 20 BF since PO-123; G114 A4 had 40), as rank intervals (csranks-style marginal sets; G114 B14).
 *    No pitcher ranks or scores while fewer than 5 pitchers reach rankTbf (G111 §8).
 *  Self-comparison: this season vs career, both with ranges; 「有變化」 only when the ranges do not overlap.
 *    Last 20 PA: raw counts only (G112 §6).
 */
(function (root) {
  'use strict';
  // PO-123: the pitcher ranking threshold is read from stats-thresholds.js, never copied.
  const rankTbfNow = () => { const T = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require('./stats-thresholds.js') : root.STATS_THRESHOLDS; return T && T.pitcher ? T.pitcher.rankTbf : 20; };

  const Z95 = 1.959963984540054;
  const SCORED = Object.freeze(['avg', 'slg', 'iso', 'woba', 'k_pct']);       // G114 D2
  const MIN_RELIABILITY = 0.5;                                               // G112 §6
  const NEW_PLAYER_SHIFT = 0.05;                                             // G114 B8: about 5 % worse than average
  const OBP_DESIGN_EFFECT = 1.28;                                            // G114 A6
  const BOOTSTRAP_RUNS = 2000;
  const MIN_BOOTSTRAP_GAMES = 5;
  const MIN_PITCHER_POOL = 5;                                                // G111 §8

  // ---------------------------------------------------------------------------------------------- numerics
  const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  function lnGamma(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
    x -= 1;
    let a = 0.99999999999980993;
    const t = x + 7.5;
    for (let i = 0; i < 8; i++) a += LANCZOS[i] / (x + i + 1);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  function betacf(a, b, x) {
    const FPMIN = 1e-300;
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 3e-14) break;
    }
    return h;
  }
  // Regularized incomplete beta I_x(a, b).
  function betaCdf(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  function betaQuantile(p, a, b) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (betaCdf(mid, a, b) < p) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  // Inverse standard normal (Acklam), for the rank-interval critical value.
  function normInv(p) {
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const q = p < 0.5 ? p : 1 - p;
    let x;
    if (q < 0.02425) {
      const r = Math.sqrt(-2 * Math.log(q));
      x = (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
    } else {
      const r = q - 0.5, s = r * r;
      x = (((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
    }
    return p < 0.5 ? x : -x;
  }
  // Small seeded generator so a bootstrap range is the same on every device and every render.
  function mulberry32(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const median = arr => {
    const s = [...arr].sort((x, y) => x - y);
    if (!s.length) return null;
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const finite = v => typeof v === 'number' && Number.isFinite(v);

  // ---------------------------------------------------------------------------------------------- ranges
  function wilson(x, n) {
    if (!(n > 0)) return null;
    const p = x / n, z2 = Z95 * Z95;
    const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
    const half = (Z95 / (1 + z2 / n)) * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n));
    return [Math.max(0, centre - half), Math.min(1, centre + half)];
  }

  // Beta posterior of a rate: prior mean m, between-player variance tau2 (on the rate scale).
  function betaPosterior(x, n, m, tau2) {
    if (!(n > 0) || !(tau2 > 0) || !(m > 0 && m < 1)) return null;
    const phi = m * (1 - m) / tau2 - 1;
    if (!(phi > 0)) return null;
    const a = m * phi + x, b = (1 - m) * phi + (n - x);
    return {mean: a / (a + b), range: [betaQuantile(0.025, a, b), betaQuantile(0.975, a, b)], weight: n / (n + phi)};
  }

  // Normal posterior for a per-AB / per-PA value y with sampling variance v.
  function normalPosterior(y, v, m, tau2) {
    if (!finite(y) || !(v > 0) || !(tau2 > 0)) return null;
    const prec = 1 / v + 1 / tau2;
    const mean = (y / v + m / tau2) / prec;
    const sd = Math.sqrt(1 / prec);
    return {mean, range: [mean - Z95 * sd, mean + Z95 * sd], weight: (1 / v) / prec};
  }

  // Whole-game bootstrap of OBP = (H + BB) / (AB + BB + SF): each game row is resampled as one unit (G114 A6).
  // Fewer than 5 game rows: Wilson widened by the design effect.
  // WO-31 R-M02 (PO-161 a): a paper row (no gameId and no log_game_ id, the StatsCore.logSource rule; e.g. a season
  // summary such as 114年度總數據) is many games in one row, so it is not a resampling unit and does not count toward the
  // 5 games; its on-base and denominator are added unchanged to every draw. Before: it was one "game", so a player with
  // few scorebook games passed the 5-game gate and the range moved by the summary row's weight (R3 BL N-1 / I-8).
  const isPaperRow = r => !(r && (r.gameId || /^log_game_/.test(String(r.id || ''))));
  function obpRange(rows, seed = 20261206) {
    const unit = r => ({on: (+r.h || 0) + (+r.bb || 0), den: (+r.ab || 0) + (+r.bb || 0) + (+r.sf || 0)});
    const all = (rows || []).filter(Boolean);
    const games = all.filter(r => !isPaperRow(r)).map(unit).filter(g => g.den > 0);
    const fixed = all.filter(isPaperRow).map(unit).reduce((a, g) => ({on: a.on + g.on, den: a.den + g.den}), {on: 0, den: 0});
    const on = games.reduce((a, g) => a + g.on, 0) + fixed.on, den = games.reduce((a, g) => a + g.den, 0) + fixed.den;
    if (!den) return null;
    if (games.length < MIN_BOOTSTRAP_GAMES) {
      const w = wilson(on, den), p = on / den, k = Math.sqrt(OBP_DESIGN_EFFECT);
      return {method: 'wilson-deff', range: [Math.max(0, p - (p - w[0]) * k), Math.min(1, p + (w[1] - p) * k)]};
    }
    const rnd = mulberry32(seed + games.length * 7919 + den);
    const out = [];
    for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
      let o = fixed.on, d = fixed.den;
      for (let i = 0; i < games.length; i++) { const g = games[Math.floor(rnd() * games.length)]; o += g.on; d += g.den; }
      out.push(o / d);
    }
    out.sort((x, y) => x - y);
    return {method: 'game-bootstrap', range: [out[Math.floor(0.025 * BOOTSTRAP_RUNS)], out[Math.ceil(0.975 * BOOTSTRAP_RUNS) - 1]]};
  }

  // WO-33 G79 / COV-CA11 / ALGO-C4: the same whole-game bootstrap for statistics built from several counts.
  // unit(row) -> counts object; stat(sum) -> value or null. Game rows are resampled as units (within-game correlation,
  // G114 A6); paper rows are added unchanged to every draw and do not count toward the 5 games (R-M02). Fewer than 5
  // game rows -> fallback(sum) (null when not given). Data only: no ITEMS row, nothing new on the page (PO-255:
  // the ability rows move to actual value vs team average in WO-20 G3, which decides what is shown).
  function gameBootstrap(rows, unit, stat, {seed = 20261206, fallback = null} = {}) {
    const all = (rows || []).filter(Boolean);
    const add = (a, b) => { const o = {...a}; for (const k of Object.keys(b)) o[k] = (o[k] || 0) + b[k]; return o; };
    const games = all.filter(r => !isPaperRow(r)).map(unit).filter(Boolean);
    const fixed = all.filter(isPaperRow).map(unit).filter(Boolean).reduce(add, {});
    const total = games.reduce(add, fixed);
    const value = stat(total);
    if (value == null || !Number.isFinite(value)) return null;
    if (games.length < MIN_BOOTSTRAP_GAMES) {
      const r = fallback ? fallback(total) : null;
      return r ? {method: 'fallback', value, range: r, games: games.length} : {method: 'too-few-games', value, range: null, games: games.length};
    }
    const rnd = mulberry32(seed + games.length * 7919);
    const out = [];
    for (let b = 0; b < BOOTSTRAP_RUNS; b++) {
      let acc = {...fixed};
      for (let i = 0; i < games.length; i++) acc = add(acc, games[Math.floor(rnd() * games.length)]);
      const v = stat(acc);
      if (v != null && Number.isFinite(v)) out.push(v);
    }
    if (out.length < BOOTSTRAP_RUNS * 0.9) return {method: 'too-few-games', value, range: null, games: games.length};
    out.sort((x, y) => x - y);
    const q = f => out[Math.min(out.length - 1, Math.max(0, Math.round(f * (out.length - 1))))];
    return {method: 'game-bootstrap', value, range: [q(0.025), q(0.975)], games: games.length};
  }
  const rowNum = v => Math.max(0, Number(v) || 0);
  // OPS = OBP + SLG. ROOT_CAUSE_ROUND2 A6: OBP has between-game correlation (deff 1.28, p=.020), so the OBP part needs
  // the game as the unit; SLG alone shows none (deff 0.94) and keeps its event-distribution range (PO-99). OPS is
  // resampled by game as a whole. The OPS row needs known hit types (TB); hits kept only as an H total give null.
  function opsRange(rows, S, seed = 20261206) {
    const unit = r => { const p = S.hitParts(r); if (!p.known) return {bad: 1};
      return {h: p.h, bb: rowNum(r.bb), sf: rowNum(r.sf), ab: rowNum(r.ab), tb: p.h1 + 2 * p.h2 + 3 * p.h3 + 4 * p.hr, hr: p.hr, bad: 0}; };
    const stat = t => (t.bad || !(t.ab > 0) ? null : (t.h + t.bb) / (t.ab + t.bb + t.sf) + t.tb / t.ab);
    const r = gameBootstrap(rows, unit, stat, {seed});
    if (!r) return null;
    const hr = (rows || []).filter(Boolean).reduce((a, x) => a + S.hitParts(x).hr, 0);
    // G79: 「HR ≤2 支主導時不給區間、只描述」. The rule has no numeric definition of 主導 in the research, so the
    // range is kept and the HR count is returned for the page to decide (reported to the director, WO-33 s2).
    return {...r, hr, fewHr: hr > 0 && hr <= 2};
  }
  // ALGO-C4 (G112 §2: keep BABIP, add a range, note that luck and skill cannot be told apart; G45 BABIP 一律附區間).
  // BABIP = (H - HR) / (AB - K - HR + SF). Whole-game bootstrap from 5 game rows; fewer -> Wilson on the totals.
  function babipRange(rows, S, seed = 20261206) {
    const unit = r => { const p = S.hitParts(r);
      return {num: Math.max(0, p.h - p.hr), den: rowNum(r.ab) - S.kParts(r.k, r.k_foul, r.k_swing).total - p.hr + rowNum(r.sf)}; };
    const stat = t => (t.den > 0 ? t.num / t.den : null);
    const r = gameBootstrap(rows, unit, stat, {seed, fallback: t => wilson(Math.min(t.num, t.den), t.den)});
    return r ? {...r, note: '分不出運氣與實力'} : null;
  }

  // ---------------------------------------------------------------------------------------------- spread (tau)
  // Beta-Binomial marginal likelihood with Chung et al. (2013)'s weak gamma(2, ->0) prior on tau (adds log tau):
  // the mode never sits at tau = 0, so a small team does not "prove" that everybody is the same.
  function fitBinomialTau(xs, ns) {
    const units = xs.map((x, i) => [x, ns[i]]).filter(([, n]) => n > 0);
    const X = units.reduce((a, u) => a + u[0], 0), N = units.reduce((a, u) => a + u[1], 0);
    if (!N || units.length < 2) return null;
    const pbar = X / N;
    if (pbar <= 0 || pbar >= 1) return {mu: pbar, tau2: 0};
    let best = null;
    for (let i = 0; i <= 60; i++) {
      const mu = Math.min(0.995, Math.max(0.005, pbar - 0.15 + 0.3 * i / 60));
      const tauMax = Math.sqrt(mu * (1 - mu)) * 0.98;
      for (let j = 0; j <= 120; j++) {
        const tau = Math.exp(Math.log(0.002) + (Math.log(tauMax) - Math.log(0.002)) * j / 120);
        const phi = mu * (1 - mu) / (tau * tau) - 1;
        if (!(phi > 0)) continue;
        const a = mu * phi, b = (1 - mu) * phi;
        let ll = Math.log(tau);
        for (const [x, n] of units) ll += lnGamma(x + a) + lnGamma(n - x + b) - lnGamma(n + phi) - lnGamma(a) - lnGamma(b) + lnGamma(phi);
        if (!best || ll > best.ll) best = {ll, mu, tau2: tau * tau};
      }
    }
    return {mu: best.mu, tau2: best.tau2};
  }

  // Normal-normal random effects with the same weak prior on tau (penalised likelihood, mean profiled out).
  function fitNormalTau(ys, vs) {
    const units = ys.map((y, i) => [y, vs[i]]).filter(([y, v]) => finite(y) && v > 0);
    if (units.length < 2) return null;
    const spread = Math.max(...units.map(u => u[0])) - Math.min(...units.map(u => u[0])) || 0.01;
    let best = null;
    for (let j = 0; j <= 200; j++) {
      const tau = Math.exp(Math.log(spread * 1e-3) + (Math.log(spread * 3) - Math.log(spread * 1e-3)) * j / 200);
      const t2 = tau * tau;
      const w = units.map(([, v]) => 1 / (v + t2));
      const sw = w.reduce((a, b) => a + b, 0);
      const mu = units.reduce((a, [y], i) => a + w[i] * y, 0) / sw;
      let ll = Math.log(tau);
      units.forEach(([y, v], i) => { ll += -0.5 * Math.log(v + t2) - 0.5 * (y - mu) * (y - mu) * w[i]; });
      if (!best || ll > best.ll) best = {ll, mu, tau2: t2};
    }
    return {mu: best.mu, tau2: best.tau2};
  }

  // Share of the observed between-player spread that is real ability, at the current sample (G112 §6).
  function reliability(tau2, samplingVars) {
    const v = median((samplingVars || []).filter(x => x > 0));
    if (!(tau2 > 0) || v === null) return 0;
    return tau2 / (tau2 + v);
  }

  // ---------------------------------------------------------------------------------------------- items
  // Counts for one player and one span (season or career). hits parts: h2, h3, hr; partsKnown false -> no SLG/ISO/wOBA.
  const ITEMS = Object.freeze({
    avg:    {label: '打擊率', kind: 'binomial', x: c => c.h, n: c => c.ab, unit: 'AB', digits: 3},
    k_pct:  {label: '三振率', kind: 'binomial', x: c => c.k, n: c => c.pa, unit: 'PA', lowerIsBetter: true, pct: true},
    obp:    {label: '上壘率', kind: 'binomial', x: c => c.h + c.bb, n: c => c.ab + c.bb + c.sf, unit: 'PA', digits: 3, bootstrap: true},
    bb_pct: {label: '保送率', kind: 'binomial', x: c => c.bb, n: c => c.pa, unit: 'PA', pct: true},
    slg:    {label: '長打率', kind: 'normal', y: c => (c.partsKnown ? tb(c) / c.ab : null), n: c => c.ab, unit: 'AB', digits: 3},
    iso:    {label: '長打力', kind: 'normal', y: c => (c.partsKnown ? (tb(c) - c.h) / c.ab : null), n: c => c.ab, unit: 'AB', digits: 3},
    woba:   {label: '加權上壘率', kind: 'normal', y: c => (c.partsKnown && c.woba_den > 0 ? c.woba_num / c.woba_den : null), n: c => c.woba_den, unit: 'PA', digits: 3},
    bbk:    {label: '(保送−三振)／打席', kind: 'normal', y: c => (c.pa > 0 ? (c.bb - c.k) / c.pa : null), n: c => c.pa, unit: 'PA', digits: 3}
  });
  const PITCHER_ITEMS = Object.freeze({
    bb_rate: {label: '保送／打席', kind: 'binomial', x: c => c.bb, n: c => c.tbf, unit: 'BF', lowerIsBetter: true, pct: true},
    k_rate:  {label: '三振／打席', kind: 'binomial', x: c => c.k, n: c => c.tbf, unit: 'BF', pct: true},
    pobp:    {label: '被上壘率', kind: 'binomial', x: c => c.hit + c.bb, n: c => c.tbf, unit: 'BF', lowerIsBetter: true, digits: 3}
  });
  function tb(c) { return c.h + c.h2 + 2 * c.h3 + 3 * c.hr; }

  // Sampling variance of one unit (one AB / one PA) of a normal item, taken from the team's pooled events.
  function unitVariance(key, team) {
    if (key === 'slg' || key === 'iso') {
      const ab = team.ab, singles = team.h - team.h2 - team.h3 - team.hr;
      if (!(ab > 0)) return null;
      const vals = key === 'slg' ? [[1, singles], [2, team.h2], [3, team.h3], [4, team.hr]] : [[1, team.h2], [2, team.h3], [3, team.hr]];
      const m = vals.reduce((a, [v, k]) => a + v * k, 0) / ab;
      const m2 = vals.reduce((a, [v, k]) => a + v * v * k, 0) / ab;
      return m2 - m * m;
    }
    if (key === 'woba') return team.woba_sq_den > 0 ? team.woba_sq / team.woba_sq_den - (team.woba_num / team.woba_den) ** 2 : null;
    if (key === 'bbk') {
      if (!(team.pa > 0)) return null;
      const m = (team.bb - team.k) / team.pa;
      return (team.bb + team.k) / team.pa - m * m;
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------- counts
  // One player's counts from log rows; shared by the page and ability-fit.cjs (S = StatsCore, passed in so this file
  // stays free of load-order dependencies).
  const WOBA_WEIGHTS = Object.freeze({bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10}); // same as getAggregatedStats
  const num0 = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  function emptyCounts() {
    return {pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, partsKnown: true,
      woba_num: 0, woba_den: 0, woba_sq: 0, woba_sq_den: 0};
  }
  function addRow(c, row, S) {
    const W = WOBA_WEIGHTS;
    const p = S.hitParts(row);
    const pa = num0(row.pa), bb = num0(row.bb);
    c.pa += pa; c.ab += num0(row.ab); c.h += p.h; c.h2 += p.h2; c.h3 += p.h3; c.hr += p.hr;
    c.bb += bb; c.sf += num0(row.sf);
    c.k += S.kParts(row.k, row.k_foul, row.k_swing).total;
    if (!p.known) { c.partsKnown = false; return c; }
    c.woba_num += W.bb * bb + W.h1 * p.h1 + W.h2 * p.h2 + W.h3 * p.h3 + W.hr * p.hr;
    c.woba_sq += W.bb ** 2 * bb + W.h1 ** 2 * p.h1 + W.h2 ** 2 * p.h2 + W.h3 ** 2 * p.h3 + W.hr ** 2 * p.hr;
    c.woba_den += pa; c.woba_sq_den += pa;
    return c;
  }

  // ---------------------------------------------------------------------------------------------- the card
  /**
   * One item for one player and one span.
   * @param {string} key          item key (ITEMS or PITCHER_ITEMS)
   * @param {object} counts       the player's counts in the span
   * @param {object} ctx          {params: the season's ability-params item ({tau2, unitVar, reliability}),
   *                               teamMean: this season's team value, isNew: no earlier season,
   *                               gameRows: rows for the OBP bootstrap, pitcher: true for pitcher items}
   */
  function item(key, counts, ctx = {}) {
    const def = (ctx.pitcher ? PITCHER_ITEMS : ITEMS)[key];
    if (!def) throw new Error(`unknown ability item ${key}`);
    const n = def.n(counts) || 0;
    const out = {key, label: def.label, unit: def.unit, n, lowerIsBetter: !!def.lowerIsBetter, pct: !!def.pct, digits: def.digits};
    if (!(n > 0)) return {...out, noData: true, text: '無資料'};
    const raw = def.kind === 'binomial' ? def.x(counts) / n : def.y(counts);
    if (!finite(raw)) return {...out, noData: true, text: '無資料'};
    out.raw = raw;
    const P = ctx.params || null;
    const m0 = finite(ctx.teamMean) ? ctx.teamMean : (P && finite(P.mu) ? P.mu : null);
    // WO-31 R-M16: "5 % worse than average" moves the prior by 5 % of |m0| in the worse direction, so a negative team
    // value (bbk) is not turned better. Same as m0 × 0.95 / × 1.05 for every positive value (unchanged there).
    const worse = def.lowerIsBetter ? 1 : -1;
    const prior = m0 === null ? null : (ctx.isNew ? m0 + worse * Math.abs(m0) * NEW_PLAYER_SHIFT : m0);
    let post = null;
    if (P && P.tau2 > 0 && prior !== null) {
      post = def.kind === 'binomial' ? betaPosterior(def.x(counts), n, prior, P.tau2)
        : normalPosterior(raw, P.unitVar / n, prior, P.tau2);
    }
    out.reliability = P && finite(P.reliability) ? P.reliability : 0;
    // WO-23 item 6: a score only for a ranked player (rankPa, 20 PA since PO-123); below it the item shows raw + range + n, score null.
    const qualified = ctx.qualified !== false;
    out.scored = !ctx.pitcher && SCORED.includes(key) && qualified && out.reliability >= MIN_RELIABILITY && !!post;
    if (!ctx.pitcher && SCORED.includes(key) && !qualified) { out.score = null; out.unranked = true; }
    if (out.scored) {
      out.estimate = post.mean;
      out.range = post.range;
      out.rangeKind = 'shrunk';
      const z = (post.mean - m0) / Math.sqrt(P.tau2) * (def.lowerIsBetter ? -1 : 1);
      out.score = Math.min(80, Math.max(20, Math.round((50 + 10 * z) / 5) * 5));
    } else if (def.bootstrap && ctx.gameRows) {
      const r = obpRange(ctx.gameRows);
      out.range = r ? r.range : wilson(def.x(counts), n);
      out.rangeKind = r ? r.method : 'wilson';
    } else if (def.kind === 'binomial') {
      out.range = wilson(def.x(counts), n);
      out.rangeKind = 'wilson';
    } else if (P && P.unitVar > 0) {
      const sd = Math.sqrt(P.unitVar / n);
      out.range = [raw - Z95 * sd, raw + Z95 * sd];
      out.rangeKind = 'normal';
    }
    if (!out.scored && !out.unranked) out.realShare = Math.round(100 * out.reliability);
    return out;
  }

  // Rank intervals among qualified players (G114 B14): player j's rank set is [1 + #clearly better, n - #clearly worse],
  // "clearly" = the difference exceeds a Bonferroni critical value over the n - 1 comparisons (marginal csranks sets).
  function rankIntervals(entries, {lowerIsBetter = false} = {}) {
    const list = entries.filter(e => finite(e.value) && e.se > 0);
    const n = list.length;
    const zc = n > 1 ? normInv(1 - 0.05 / (2 * (n - 1))) : Z95;
    const res = {};
    for (const e of list) {
      let better = 0, worse = 0;
      for (const o of list) {
        if (o === e) continue;
        const diff = (o.value - e.value) * (lowerIsBetter ? -1 : 1);
        const se = Math.sqrt(e.se * e.se + o.se * o.se);
        if (diff > zc * se) better++;
        else if (-diff > zc * se) worse++;
      }
      res[e.id] = {lo: 1 + better, hi: n - worse, of: n};
    }
    return res;
  }

  function rankText(r) {
    if (!r) return null;
    return r.lo === r.hi ? `第 ${r.lo}／${r.of}` : `第 ${r.lo}～${r.hi}／${r.of}`;
  }

  // Season vs career: both ranges shown; 「有變化」 only when they do not overlap.
  function selfCompare(season, career) {
    if (!season || !career || season.noData || career.noData || !season.range || !career.range) return {changed: false, comparable: false};
    const changed = season.range[0] > career.range[1] || season.range[1] < career.range[0];
    const up = (season.estimate ?? season.raw) > (career.estimate ?? career.raw);
    return {changed, comparable: true, direction: changed ? ((up !== !!season.lowerIsBetter) ? 'better' : 'worse') : null};
  }

  function pitcherScoresAllowed(pitchers, minBf = rankTbfNow()) {
    return (pitchers || []).filter(p => (+p.tbf || 0) >= minBf).length >= MIN_PITCHER_POOL;
  }

  // Season label (學年度) of an ISO date: a season starts on STATS_THRESHOLDS.season.startMd (09-16, WO-25 item 3).
  function seasonOf(date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
    if (!m) return null;
    const th = typeof module !== 'undefined' && module.exports ? require('./stats-thresholds.js') : root.STATS_THRESHOLDS;
    const start = ((th && th.season && th.season.startMd) || '09-16').replace('-', '');
    const y = +m[1], md = m[2] + m[3];
    return String(md >= start ? y - 1911 : y - 1912);
  }

  function fmt(it, v) {
    if (!finite(v)) return '無資料';
    if (it.pct) return `${(100 * v).toFixed(1)}%`;
    const s = v.toFixed(it.digits ?? 3);
    return Math.abs(v) < 1 && (it.digits ?? 3) === 3 ? s.replace(/^(-?)0\./, '$1.') : s;
  }
  // WO-28 G3 fix1 (LAYMAN_R1 §3-17): a range bound below 0 is shown as 0 for items that cannot be negative (display
  // only; it.range itself is unchanged). bbk ((BB−K)/PA) can be negative, so it is left as is.
  function rangeText(it) {
    if (!it.range) return '';
    const lo = it.key !== 'bbk' && finite(it.range[0]) && it.range[0] < 0 ? 0 : it.range[0];
    return `${fmt(it, lo)}～${fmt(it, it.range[1])}`;
  }

  // ---------------------------------------------------------------------------------------------- WO-28 PR rows
  // Item 1 / D1-D4: the card shows 「贏過隊上 x 成的人」 (PR rounded to 成), a band for the 95% range (D2: the range ends
  // are put into the pool and read with the same percentileRank) and a line where the team average lands (D4: the
  // PR of the team-average value, not a fixed 50). Only StatsCore.percentileRank is used; no new math.
  const PLAIN_LABELS = Object.freeze({woba: '綜合打擊', avg: '打擊率', obp: '上壘率', slg: '長打率', iso: '長打力',
    k_pct: '少被三振', bb_pct: '保送率', bbk: '保送比三振多多少'}); // R72 WO-28 G3 audit: fix2 LAYMAN_R2 §3-17 wording reverted (not an OD-33 item)
  // D7: 綜合打擊 on top. The collapsed card keeps five rows (WO-23 G3 height bound); the other three open with 「詳細」.
  const PR_ORDER = Object.freeze(['woba', 'avg', 'slg', 'iso', 'k_pct', 'obp', 'bb_pct', 'bbk']);
  const PR_SUMMARY = 5;
  // value the PR is read from: the shrunk estimate where there is one, else the raw rate (D3).
  function prValue(it) {
    if (!it || it.noData) return null;
    if (finite(it.estimate)) return it.estimate;
    return finite(it.raw) ? it.raw : null;
  }
  // S = StatsCore; others = the other ranked players' values; teamVal = the team-average value.
  function prSummary(S, it, others, teamVal, ranked) {
    const v = prValue(it);
    const out = {state: 'no-data', pr: null, prRange: null, teamPr: null, poolN: 0};
    if (v === null) return out;
    if (!ranked) { out.state = 'unranked'; return out; }
    const lib = !!it.lowerIsBetter;
    const pool = others.filter(finite).concat([v]);
    const own = S.percentileRank(v, pool, {inPool: true, lowerIsBetter: lib});
    out.poolN = own.n;
    if (own.pr === null) { out.state = own.reason === 'small-pool' ? 'small-pool' : 'no-data'; return out; }
    out.state = 'ranked';
    out.pr = own.pr;
    const at = x => (finite(x) ? S.percentileRank(x, pool.concat([x]), {inPool: true, lowerIsBetter: lib}).pr : null);
    // WO-31 R-M16: a range end stands in for the player, so it is read among the others plus itself (the player is in
    // the pool once, G104); before, the player's own value stayed in and the player counted twice.
    const othersOnly = others.filter(finite);
    const atEnd = x => (finite(x) ? S.percentileRank(x, othersOnly.concat([x]), {inPool: true, lowerIsBetter: lib}).pr : null);
    if (it.range && finite(it.range[0]) && finite(it.range[1])) {
      const ends = [atEnd(it.range[0]), atEnd(it.range[1])];
      if (ends.every(finite)) out.prRange = ends.sort((a, b) => a - b);
    }
    out.teamPr = at(teamVal);
    return out;
  }
  function cheng(pr) { return Math.round(pr / 10); }                         // D1: PR -> 「x 成」, rounded
  function escText(s) {
    return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  }
  // row = {key, label, state, pr, prRange, teamPr, pa, need}. Returns the HTML string of one summary row.
  function prRowHtml(row) {
    const label = escText(row.label || PLAIN_LABELS[row.key] || row.key);
    const pct = x => Math.max(0, Math.min(100, x)).toFixed(1);
    let value, plain = '', track = '';
    if (row.state === 'ranked') {
      value = `贏過隊上 <b class="pr-num">${cheng(row.pr)}</b> 成的人`;
      if (row.prRange) {
        const a = cheng(row.prRange[0]), b = cheng(row.prRange[1]);
        plain = a === b ? '' : `大約 ${a}～${b} 成`;
      }
      const band = row.prRange
        ? `<span class="pr-band" data-pr-range="${Math.round(row.prRange[0])}-${Math.round(row.prRange[1])}" style="left:${pct(row.prRange[0])}%;width:${pct(row.prRange[1] - row.prRange[0])}%"></span>`
        : '<span class="pr-band" data-pr-range="none" hidden></span>';
      const team = finite(row.teamPr)
        ? `<span class="pr-team" data-team-avg="${Math.round(row.teamPr)}" style="left:${pct(row.teamPr)}%"></span>`
        : '<span class="pr-team" data-team-avg="none" hidden></span>';
      track = `<div class="pr-track" aria-hidden="true">${band}<span class="pr-fill" style="width:${pct(row.pr)}%"></span>${team}</div>`;
    } else if (row.state === 'unranked') {
      value = `<span class="pr-unranked"><span class="pr-ring" aria-hidden="true"></span>還沒排（${row.pa}／${row.need} 打席）</span>`;
      track = '<div class="pr-track pr-track-empty" aria-hidden="true"></div>';
    } else if (row.state === 'small-pool') {
      value = '<span class="pr-unranked">先不比</span>';
      track = '<div class="pr-track pr-track-empty" aria-hidden="true"></div>';
    } else {
      value = '<span class="pr-unranked">無資料</span>';
    }
    return `<div class="pr-row${row.top ? ' pr-row-top' : ''}" data-ability-row="${escText(row.key)}">
      <div class="pr-head"><span class="pr-name">${label}</span><span class="pr-val">${value}${plain ? `<span class="pr-plain">（${plain}）</span>` : ''}</span></div>
      ${track}
    </div>`;
  }

  // One bar from the team average to the player's own value (both 0-100 on the track). side: is-above (better) / is-below / ''.
  function vsAvgBarHtml(own, avg, side, avgText) {
    return `<div class="fl-vsavg" aria-hidden="true"><span class="fl-vsavg-fill ${side || 'is-flat'}" style="left:${Math.min(own, avg).toFixed(1)}%;width:${Math.abs(own - avg).toFixed(1)}%"></span><span class="fl-vsavg-mid" data-team-avg="${escText(avgText || '')}" style="left:${avg.toFixed(1)}%"></span></div>`;
  }
  // The one line that explains every bar under it.
  const VS_AVG_KEY = '<div class="fl-vsavg-key" aria-hidden="true"><span>← 比較差</span><span>隊平均</span><span>比較好 →</span></div>';

  // WO-20 批 2 (PO-255/273/274, R1 corrected 12/19): the card row shows the actual value against the team average, no PR.
  // row = {key, label, value, text, teamValue, teamText, range:[lo,hi], scale:{lo,hi}, lowerIsBetter, top}; scale is the same
  // team-average-centred scale as the radar (flRadarScale.axisScale), so the team tick sits in the middle of every track.
  // A value beyond an end sits on that end. prRowHtml above stays for the tests and the leaderboard; the card no longer calls it.
  function meterRowHtml(row) {
    const label = escText(row.label || PLAIN_LABELS[row.key] || row.key);
    if (!finite(row.value)) {
      return `<div class="pr-row${row.top ? ' pr-row-top' : ''}" data-ability-row="${escText(row.key)}">
      <div class="pr-head"><span class="pr-name">${label}</span><span class="pr-val"><span class="pr-unranked">無資料</span></span></div>
    </div>`;
    }
    const sc = row.scale && finite(row.scale.lo) && finite(row.scale.hi) && row.scale.hi > row.scale.lo ? row.scale : null;
    // PO 12/24 (「這種表有更簡單易懂的方法嗎」): one bar from the team average (middle) to the player, better to the right. The
    // range moved to the opened details (item cards). A lower-is-better row runs from high to low.
    const pos = x => { const t = Math.max(0, Math.min(100, (x - sc.lo) / (sc.hi - sc.lo) * 100)); return row.lowerIsBetter ? 100 - t : t; };
    const side = finite(row.teamValue) ? (row.value === row.teamValue ? '' : ((row.value > row.teamValue) !== !!row.lowerIsBetter ? ' is-above' : ' is-below')) : '';
    const sub = finite(row.teamValue) ? `<span class="pr-plain">隊平均 ${escText(row.teamText)}${row.lowerIsBetter ? '・越低越好' : ''}</span>` : '';
    return `<div class="pr-row fl-meter-row${row.top ? ' pr-row-top' : ''}${side}" data-ability-row="${escText(row.key)}">
      <div class="pr-head"><span class="pr-name">${label}</span><span class="pr-val"><b class="pr-num tabular-nums">${escText(row.text)}</b>${sub}</span></div>
      ${sc && finite(row.teamValue) ? vsAvgBarHtml(pos(row.value), pos(row.teamValue), side.trim(), row.teamText) : ''}
    </div>`;
  }

  const api = {WOBA_WEIGHTS, emptyCounts, addRow, SCORED, MIN_RELIABILITY, NEW_PLAYER_SHIFT, OBP_DESIGN_EFFECT, MIN_PITCHER_POOL, ITEMS, PITCHER_ITEMS,
    lnGamma, betaCdf, betaQuantile, normInv, wilson, betaPosterior, normalPosterior, obpRange, gameBootstrap, opsRange, babipRange,
    fitBinomialTau, fitNormalTau, reliability, unitVariance, item, rankIntervals, rankText, selfCompare,
    pitcherScoresAllowed, seasonOf, fmt, rangeText, median,
    PLAIN_LABELS, PR_ORDER, PR_SUMMARY, prValue, prSummary, prRowHtml, meterRowHtml, vsAvgBarHtml, VS_AVG_KEY, cheng};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AbilityCard = api;
})(typeof window !== 'undefined' ? window : globalThis);
