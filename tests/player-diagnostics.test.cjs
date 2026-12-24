// Pure analysis of player-diagnostics.js, loaded without a DOM.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = {window: {}, StatsCore: require('../stats-core.js')}; // WO-22 G104: PR comes from StatsCore.percentileRank
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'player-diagnostics.js'), 'utf8'), ctx);
const D = ctx.window.PlayerDiagnostics;

// A player object shaped like getAggregatedStats() output.
function player(name, c) {
  const p = {name, pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, k_swing: 0, k_foul: 0, bip: 0, ld: 0, gb: 0, fb: 0, pu: 0, pull: 0, cent: 0, oppo: 0, ...c};
  const tb = p.h + p.h2 + 2 * p.h3 + 3 * p.hr;
  p.avg = p.ab ? p.h / p.ab : 0;
  p.obp = p.pa ? (p.h + p.bb) / p.pa : 0;
  p.slg = p.ab ? tb / p.ab : 0;
  p.ops = p.obp + p.slg;
  p.iso = p.slg - p.avg;
  p.k_pct = p.pa ? p.k / p.pa : 0;
  p.bb_pct = p.pa ? p.bb / p.pa : 0;
  for (const t of ['ld', 'gb', 'fb', 'pu']) p[`${t}_pct`] = p.bip ? p[t] / p.bip : 0;
  for (const t of ['pull', 'cent', 'oppo']) p[`${t}_pct`] = p.bip ? p[t] / p.bip : 0;
  p.tracked = p.bip > 0;
  p.ops_plus = p.ops_plus ?? 100; // WO-23 item 3 (R72): wRC+ is gone; the overall-value rule reads 隊內 OPS 比
  return p;
}
const RATES = {line: {hit: 0.9, tb: 1.3}, grounder: {hit: 0.2, tb: 0.21}, fly: {hit: 0.15, tb: 0.3}, popup: {hit: 0.02, tb: 0.02}};
// A league of ordinary hitters to compare against.
const base = () => Array.from({length: 8}, (_, i) => player(`隊員${i}`, {pa: 40, ab: 36, h: 19, h2: 4, h3: 1, hr: 1, bb: 4, k: 3, bip: 12, ld: 7, gb: 2, fb: 3, pull: 5, cent: 4, oppo: 3}));
const textOf = r => JSON.stringify([r.issues, r.strengths, r.insights, r.plan]);

test('shrinkage pulls small samples toward the team rate', () => {
  assert.equal(D.shrink(2, 5, 0.1, 20), (2 + 2) / 25);
  assert.ok(D.shrink(2, 5, 0.1, 20) < 2 / 5);
  assert.ok(Math.abs(D.shrink(40, 400, 0.1, 20) - 0.1) < 0.01);
});

// WO-22 R72 (G42/G104): PR is 0–100 Hazen mid-rank over batters with >= rankPa PA, the same as the stats pages;
// a value outside the pool, or a pool under 6, gets null (shown as 「樣本不足」).
// R72 (WO-25 G2a, PO-123): the pool threshold is read from stats-thresholds.js (20 PA, was the literal 40).
test('percentiles are team-relative, on 0–100, can be inverted, and need a pool of 6', () => {
  const RANK_PA = require('../stats-thresholds.js').batter.rankPa;
  const list = [1, 2, 3, 4, 5, 6].map(v => ({v, pa: RANK_PA}));
  assert.equal(D.percentile(6, list, 'v'), 100 * 5.5 / 6);
  assert.equal(D.percentile(1, list, 'v'), 100 * 0.5 / 6);
  assert.equal(D.percentile(1, list, 'v', true), 100 * 5.5 / 6);
  assert.equal(D.percentile(99, list, 'v'), null);
  assert.equal(D.percentile(NaN, list, 'v'), null);
  assert.equal(D.percentile(5, list.slice(1), 'v'), null);
  assert.equal(D.percentile(1, list.concat([{v: 0, pa: RANK_PA - 1}]), 'v'), 100 * 0.5 / 6, 'a player under rankPa is not in the pool');
});

test('team context uses totals, not averages of averages', () => {
  const team = D.teamContext([player('a', {pa: 10, ab: 10, h: 5, k: 1}), player('b', {pa: 30, ab: 30, h: 9, k: 6})], RATES);
  assert.equal(team.k, 7 / 40);
  assert.equal(team.avg, 14 / 40);
});

test('one strikeout in a few plate appearances is not a weakness', () => {
  const list = [...base(), player('新人', {pa: 6, ab: 6, h: 2, k: 1})];
  const r = D.analyze({players: list}, RATES).results.find(x => x.name === '新人');
  assert.ok(!r.issues.some(x => x.key === 'k'));
  assert.equal(r.reliability.level, 'low');
  assert.equal(r.archetype.label, '目前 6 打席');
});

test('strikeouts that are mostly foul third strikes point at two-strike contact, not plate discipline', () => {
  const list = [...base(), player('界外K', {pa: 40, ab: 38, h: 15, bb: 2, k: 8, k_swing: 2, k_foul: 6, bip: 10, ld: 6, gb: 2, fb: 2})];
  const r = D.analyze({players: list}, RATES).results.find(x => x.name === '界外K');
  assert.equal(r.issues[0].key, 'k');
  assert.ok(r.insights.some(x => x.title.includes('界外')));
  assert.match(r.plan[0].focus, /界內/);
  assert.equal(r.archetype.label, '三振風險型');
});

// R72 (WO-24 G2, item 7 / G47 / ruling 3): the lost-hits estimate (「約多 X 支安打」) and the luck reading are gone, and the
// batted-ball axes need 25 balls in play (the old cases had 10-12). Same players, enough balls in play; the shape
// and power insights stay, with no estimate.
test('fly-ball heavy hitters without power: an observation with no lost-hits estimate', () => {
  const list = [...base(), player('高飛', {pa: 40, ab: 38, h: 13, h2: 1, bb: 2, k: 2, bip: 30, ld: 4, gb: 2, fb: 19, pu: 5})];
  const r = D.analyze({players: list}, RATES).results.find(x => x.name === '高飛');
  const air = r.issues.find(x => x.key === 'air');
  assert.ok(air, 'fly-ball issue');
  assert.match(air.title, /觀察/);
  assert.doesNotMatch(textOf(r), /約多|運氣/);
  assert.ok(r.insights.some(x => x.title.includes('擊球點偏下')));
  assert.equal(r.plan[0].key, r.issues[0].key, 'plan follows issue priority');
  assert.ok(r.plan.length <= 3);
});
test('below 25 balls in play the same fly-ball hitter gets no batted-ball issue (ruling 3)', () => {
  const list = [...base(), player('高飛', {pa: 40, ab: 38, h: 13, h2: 1, bb: 2, k: 2, bip: 12, ld: 2, gb: 1, fb: 7, pu: 2})];
  const r = D.analyze({players: list}, RATES).results.find(x => x.name === '高飛');
  assert.ok(!r.issues.some(x => ['air', 'gb', 'ld'].includes(x.key)));
});

test('power hitters who fly out are told to flatten the swing, not that they lack power', () => {
  const list = [...base(), player('重砲', {pa: 40, ab: 37, h: 20, h2: 3, h3: 1, hr: 6, bb: 3, k: 2, bip: 30, ld: 5, gb: 3, fb: 22})];
  const r = D.analyze({players: list}, RATES).results.find(x => x.name === '重砲');
  assert.ok(r.insights.some(x => x.title.includes('力量型')));
  assert.ok(!r.issues.some(x => x.key === 'iso'));
  assert.ok(r.strengths.some(x => x.title === '長打火力'));
});

test('no luck reading in either direction (R51 #37)', () => {
  const lucky = player('好運', {pa: 40, ab: 36, h: 19, bb: 4, k: 3, bip: 10, ld: 5, gb: 3, fb: 2, xba: 0.45, t_avg: 0.7});
  const unlucky = player('壞運', {pa: 40, ab: 36, h: 12, bb: 4, k: 3, bip: 10, ld: 8, gb: 1, fb: 1, xba: 0.8, t_avg: 0.5});
  const res = D.analyze({players: [...base(), lucky, unlucky]}, RATES).results;
  for (const name of ['好運', '壞運']) {
    const r = res.find(x => x.name === name);
    assert.doesNotMatch(textOf(r), /運氣/);
    assert.ok(!r.luck);
  }
});

test('every result has a plan and never claims data the scorebook does not record', () => {
  const list = [...base(), player('高飛', {pa: 40, ab: 38, h: 13, bb: 2, k: 2, bip: 12, ld: 2, gb: 1, fb: 7, pu: 2}), player('少', {pa: 3, ab: 3, h: 1})];
  for (const r of D.analyze({players: list}, RATES).results) {
    assert.ok(r.plan.length >= 1, r.name);
    assert.doesNotMatch(textOf(r), /追打|壞球|球路|球速|揮棒速度/, `${r.name}: no pitch-level claims`);
  }
});

test('analysis works without batted-ball rates and without tracked balls', () => {
  const list = base().map(p => ({...p, bip: 0, ld: 0, gb: 0, fb: 0, pu: 0, tracked: false}));
  for (const r of D.analyze({players: list}, null).results) {
    // R72 (WO-25 G2a item 20/B35): the 平飛比例 bar left; with no balls in play the BABIP bar (same pool rule) is null.
    assert.equal(r.scores.babip, null);
    assert.ok(r.plan.length >= 1);
  }
});
