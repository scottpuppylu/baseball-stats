// WO-23 G1: the ability card (G108-G111 as revised by G112 §6 and G114) on synthetic data with known abilities,
// plus hand-checked numbers. A team like ours (16 batters, 20-90 PA a season, two seasons) is simulated many times:
// the card must find the abilities again better than the raw numbers do, and its ranges must hold the truth ~95 % of the time.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const A = require('../ability-card.js');

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = r => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
const binom = (r, n, p) => { let x = 0; for (let i = 0; i < n; i++) if (r() < p) x++; return x; };

// One synthetic team: true rates around mu with spread tau, two seasons of AB each.
function team(seed, {mu = 0.42, tau = 0.07, players = 16} = {}) {
  const r = rng(seed);
  return [...Array(players)].map((_, i) => {
    const p = Math.min(0.95, Math.max(0.05, mu + tau * gauss(r)));
    const ab1 = 10 + Math.floor(r() * 30), ab2 = 20 + Math.floor(r() * 60);
    return {id: `S${i}`, p, s1: {ab: ab1, h: binom(r, ab1, p)}, s2: {ab: ab2, h: binom(r, ab2, p)}};
  });
}

test('[spec] recovery: tau fitted on two pooled seasons is near the true spread (median over 40 teams within 35 %)', () => {
  const ratios = [];
  for (let s = 1; s <= 40; s++) {
    const t = team(1000 + s);
    const fit = A.fitBinomialTau([...t.map(p => p.s1.h), ...t.map(p => p.s2.h)], [...t.map(p => p.s1.ab), ...t.map(p => p.s2.ab)]);
    ratios.push(Math.sqrt(fit.tau2) / 0.07);
  }
  const med = A.median(ratios);
  assert.ok(med > 0.65 && med < 1.35, `median tau ratio ${med}`);
  assert.ok(ratios.every(x => x > 0), 'the weak prior keeps tau above 0 (Chung 2013)');
});

test('[spec] recovery: shrunk estimates are closer to the true ability than raw rates (mean squared error)', () => {
  let rawErr = 0, shrunkErr = 0;
  for (let s = 1; s <= 40; s++) {
    const t = team(2000 + s);
    const fit = A.fitBinomialTau([...t.map(p => p.s1.h), ...t.map(p => p.s2.h)], [...t.map(p => p.s1.ab), ...t.map(p => p.s2.ab)]);
    const mean = t.reduce((a, p) => a + p.s2.h, 0) / t.reduce((a, p) => a + p.s2.ab, 0);   // this season's team mean (B3)
    for (const p of t) {
      const post = A.betaPosterior(p.s2.h, p.s2.ab, mean, fit.tau2);
      rawErr += (p.s2.h / p.s2.ab - p.p) ** 2;
      shrunkErr += (post.mean - p.p) ** 2;
    }
  }
  assert.ok(shrunkErr < 0.8 * rawErr, `shrunk ${shrunkErr} vs raw ${rawErr}`);
});

test('[spec] recovery: the 95 % shrunk range holds the true ability 88-99 % of the time', () => {
  let hit = 0, total = 0;
  for (let s = 1; s <= 60; s++) {
    const t = team(3000 + s);
    const fit = A.fitBinomialTau([...t.map(p => p.s1.h), ...t.map(p => p.s2.h)], [...t.map(p => p.s1.ab), ...t.map(p => p.s2.ab)]);
    const mean = t.reduce((a, p) => a + p.s2.h, 0) / t.reduce((a, p) => a + p.s2.ab, 0);
    for (const p of t) {
      const post = A.betaPosterior(p.s2.h, p.s2.ab, mean, fit.tau2);
      total++;
      if (post.range[0] <= p.p && p.p <= post.range[1]) hit++;
    }
  }
  const cover = hit / total;
  assert.ok(cover > 0.88 && cover < 0.99, `coverage ${cover}`);
});

test('[spec] recovery: ability scores order players like their true abilities (Spearman > .6 on average)', () => {
  const rho = [];
  const rank = a => { const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = Array(a.length); idx.forEach(([, i], k) => { r[i] = k; }); return r; };
  for (let s = 1; s <= 30; s++) {
    const t = team(4000 + s, {tau: 0.08});
    const fit = A.fitBinomialTau([...t.map(p => p.s1.h), ...t.map(p => p.s2.h)], [...t.map(p => p.s1.ab), ...t.map(p => p.s2.ab)]);
    const mean = t.reduce((a, p) => a + p.s2.h, 0) / t.reduce((a, p) => a + p.s2.ab, 0);
    const sc = t.map(p => A.item('avg', {h: p.s2.h, ab: p.s2.ab, pa: p.s2.ab}, {params: {tau2: fit.tau2, reliability: 0.6}, teamMean: mean}).estimate);
    const a = rank(sc), b = rank(t.map(p => p.p)), n = t.length;
    const d2 = a.reduce((acc, v, i) => acc + (v - b[i]) ** 2, 0);
    rho.push(1 - 6 * d2 / (n * (n * n - 1)));
  }
  const m = rho.reduce((a, b) => a + b, 0) / rho.length;
  assert.ok(m > 0.6, `mean Spearman ${m}`);
});

test('[spec] recovery: with no true spread, scores stay near 50 (no invented differences)', () => {
  const spread = [];
  for (let s = 1; s <= 20; s++) {
    const t = team(5000 + s, {tau: 0});
    const fit = A.fitBinomialTau([...t.map(p => p.s1.h), ...t.map(p => p.s2.h)], [...t.map(p => p.s1.ab), ...t.map(p => p.s2.ab)]);
    const mean = t.reduce((a, p) => a + p.s2.h, 0) / t.reduce((a, p) => a + p.s2.ab, 0);
    const v = t.map(p => mean * (1 - mean) / p.s2.ab);
    const rel = A.reliability(fit.tau2, v);
    spread.push(rel);
  }
  assert.ok(A.median(spread) < 0.5, `median reliability ${A.median(spread)} must stay below .5 so no score is shown`);
});

// ---- hand-checked pieces --------------------------------------------------------------------------------
test('[spec] Wilson 95 %: 7 / 20 -> .182 ~ .567', () => {
  const [lo, hi] = A.wilson(7, 20);
  assert.ok(Math.abs(lo - 0.1812) < 5e-4 && Math.abs(hi - 0.5671) < 5e-4, `${lo} ${hi}`);
});

test('[spec] Beta posterior: prior mean .400, tau .05 (phi 95), 12 / 30 -> mean (38 + 12) / 125 = .400; range inside 0-1', () => {
  const p = A.betaPosterior(12, 30, 0.4, 0.05 * 0.05);
  assert.ok(Math.abs(p.mean - 0.4) < 1e-9);
  assert.ok(p.range[0] > 0.3 && p.range[1] < 0.5);
});

test('[spec] ability score only for SLG, ISO, wOBA, K%, AVG at reliability >= .5 (G114 D2); others get 「這項隊內差異 n% 來自實力」', () => {
  const c = {pa: 50, ab: 44, h: 20, h2: 4, h3: 1, hr: 2, bb: 5, sf: 1, k: 6, partsKnown: true, woba_num: 25, woba_den: 49};
  const P = {tau2: 0.004, unitVar: 0.25, reliability: 0.62};
  for (const key of A.SCORED) {
    const it = A.item(key, c, {params: {...P, unitVar: key === 'avg' || key === 'k_pct' ? undefined : P.unitVar}, teamMean: key === 'k_pct' ? 0.1 : 0.45});
    assert.equal(it.scored, true, key);
    assert.ok(it.score >= 20 && it.score <= 80 && it.score % 5 === 0, `${key} ${it.score}`);
  }
  for (const key of ['obp', 'bb_pct', 'bbk']) {
    const it = A.item(key, c, {params: P, teamMean: 0.4});
    assert.equal(it.scored, false, key);
    assert.equal(it.score, undefined);
    assert.equal(it.realShare, 62); // R72 (WO-28 item 2): the 來自實力 sentence left the page; the data field stays
  }
  const low = A.item('avg', c, {params: {tau2: 0.004, reliability: 0.49}, teamMean: 0.45});
  assert.equal(low.scored, false, 'reliability under .5 -> no score');
});

test('[spec] K% is lower-is-better: fewer strikeouts than the team -> score above 50', () => {
  const it = A.item('k_pct', {pa: 60, k: 1}, {params: {tau2: 0.003, reliability: 0.6}, teamMean: 0.12});
  assert.ok(it.score > 50, String(it.score));
});

test('[spec] new player prior about 5 % worse (G114 B8)', () => {
  const c = {ab: 10, h: 4, pa: 10};
  const known = A.item('avg', c, {params: {tau2: 0.003, reliability: 0.6}, teamMean: 0.4});
  const fresh = A.item('avg', c, {params: {tau2: 0.003, reliability: 0.6}, teamMean: 0.4, isNew: true});
  assert.ok(fresh.estimate < known.estimate);
});

test('[spec] never 「—」: no plate appearances -> 「無資料」', () => {
  const it = A.item('avg', {ab: 0, h: 0, pa: 0}, {params: {tau2: 0.003, reliability: 0.6}, teamMean: 0.4});
  assert.equal(it.noData, true);
  assert.equal(it.text, '無資料');
  assert.equal(A.fmt(it, null), '無資料');
});

test('[spec] OBP range: whole-game bootstrap when there are 5+ games (G114 A6), seeded so it is the same every time', () => {
  const rows = [...Array(8)].map((_, i) => ({gameId: 'g' + i, ab: 3, h: i % 3, bb: i % 2, sf: 0}));
  const a = A.obpRange(rows), b = A.obpRange(rows);
  assert.equal(a.method, 'game-bootstrap');
  assert.deepEqual(a.range, b.range);
  const few = A.obpRange(rows.slice(0, 3));
  assert.equal(few.method, 'wilson-deff');
});

test('[spec] WO-31 R-M02: a paper season row (no gameId) is never a resampling unit; it is added fixed to every draw', () => {
  const games = [...Array(6)].map((_, i) => ({gameId: 'g' + i, ab: 3, h: i % 3, bb: i % 2, sf: 0}));
  const paper = {ab: 60, h: 30, bb: 10, sf: 0};
  // four game rows + one paper row: the paper row does not count toward the 5 games
  assert.equal(A.obpRange([...games.slice(0, 4), paper]).method, 'wilson-deff');
  const r = A.obpRange([...games, paper]);
  assert.equal(r.method, 'game-bootstrap');
  // the fixed paper part pulls every draw toward 40/70; the interval is much narrower than resampling it as one game would be
  const on = games.reduce((s, g) => s + g.h + g.bb, 0) + 40, den = games.reduce((s, g) => s + g.ab + g.bb, 0) + 70;
  assert.ok(r.range[0] <= on / den && on / den <= r.range[1], 'point inside the range');
  assert.ok(r.range[1] - r.range[0] < 0.2, 'paper row fixed, not a 1-in-7 resampled unit: width ' + (r.range[1] - r.range[0]));
});

test('[spec] rank intervals (G114 B14): clear gaps give a single rank, overlapping players share an interval', () => {
  const r = A.rankIntervals([
    {id: 'a', value: 0.9, se: 0.01}, {id: 'b', value: 0.5, se: 0.05}, {id: 'c', value: 0.48, se: 0.05}, {id: 'd', value: 0.1, se: 0.01}
  ]);
  assert.deepEqual(r.a, {lo: 1, hi: 1, of: 4});
  assert.deepEqual(r.d, {lo: 4, hi: 4, of: 4});
  assert.deepEqual(r.b, {lo: 2, hi: 3, of: 4});
  assert.equal(A.rankText(r.b), '第 2～3／4');
});

test('[spec] self-comparison: 「有變化」 only when season and career ranges do not overlap', () => {
  const s = {range: [0.30, 0.40], estimate: 0.35}, c1 = {range: [0.38, 0.50], estimate: 0.44}, c2 = {range: [0.42, 0.50], estimate: 0.46};
  assert.equal(A.selfCompare(s, c1).changed, false);
  assert.equal(A.selfCompare(s, c2).changed, true);
  assert.equal(A.selfCompare(s, c2).direction, 'worse');
});

test('[spec] pitchers: no scores or ranks until 5 pitchers reach 40 BF (G111 §8)', () => {
  assert.equal(A.pitcherScoresAllowed([{tbf: 55}, {tbf: 52}, {tbf: 30}]), false);
  assert.equal(A.pitcherScoresAllowed([...Array(5)].map(() => ({tbf: 40}))), true);
  const it = A.item('bb_rate', {tbf: 55, bb: 5, k: 3, hit: 20}, {pitcher: true, params: {tau2: 0.002, reliability: 0.9}, teamMean: 0.1});
  assert.equal(it.scored, false);
  assert.equal(it.rangeKind, 'wilson');
});

test('[spec] season label: 09-16 starts a season (114 = 2025-09-16 ~ 2026-09-15)', () => {
  assert.equal(A.seasonOf('2026-01-01'), '114');
  assert.equal(A.seasonOf('2026-09-15'), '114');
  assert.equal(A.seasonOf('2026-09-16'), '115');
  assert.equal(A.seasonOf('2026-12-06'), '115');
});

test('item 6 (總監 G1 ruling): PA < 40 -> the ability score is null, the range and n stay', () => {
  const A = require('../ability-card.js');
  const params = {mu: 0.45, tau2: 0.0167, reliability: 0.73};
  const c = Object.assign(A.emptyCounts(), {pa: 30, ab: 27, h: 12, bb: 3});
  const below = A.item('avg', c, {params, teamMean: 0.45, qualified: false});
  assert.equal(below.score, null);
  assert.equal(below.scored, false);
  assert.equal(below.n, 27);
  assert.equal(below.range.length, 2);
  const at = A.item('avg', c, {params, teamMean: 0.45, qualified: true});
  assert.ok(at.score >= 20 && at.score <= 80);
});
