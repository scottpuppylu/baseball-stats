// WO-22 rev 3 (G1): the page's own statistics functions against the agreed definitions.
// Written before the fix: the tests marked [spec] fail on the current code and pass once G2 lands.
// Players are codes (P01...), never names. Data: tests/fixtures/stats-snapshot (R27) and hand-made games.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const T = require('../stats-thresholds.js');
const {appContext, snapshotContext, extract, pageLogs} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const near = (a, b, d = 1e-9, msg) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) < d, msg || `${a} != ${b}`);

// ---- hand-made scorebook games ---------------------------------------------------------------
let seq = 0;
const pa = (batter, result, extra = {}) => ({playId: `p${++seq}`, batterName: batter, result, runsScored: 0, ...extra});
const evt = (type, extra = {}) => ({id: `e${++seq}`, type, runs: 0, ...extra});
function makeGame(id, date, ourPas, defEvents = [], extra = {}) {
  const usRuns = ourPas.reduce((a, p) => a + (p.runsScored || 0), 0);
  const oppRuns = defEvents.reduce((a, e) => a + (e.runs || 0), 0);
  return {
    id, date, ourRole: '先攻', opponent: 'T1', pitcherName: 'P01',
    lineup: [...new Set(ourPas.map(p => p.batterName))].map((name, i) => ({name, slot: i + 1})),
    innings: [
      {inningNum: 1, topBottom: 'top', runs: usRuns, hits: 0, plateAppearances: ourPas, defensiveEvents: []},
      {inningNum: 1, topBottom: 'bottom', runs: oppRuns, hits: 0, plateAppearances: [], defensiveEvents: defEvents}
    ],
    finalScore: {us: usRuns, opp: oppRuns},
    ...extra
  };
}
const OFFICIAL = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08'];
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
function ctxFor(games, extra = {}) {
  return appContext({games, official: OFFICIAL, extra: {isInningOurBat, ...extra}});
}
const statsOf = (ctx, logs) => Object.fromEntries(ctx.getAggregatedStats(logs).players.map(p => [p.name, p]));

// ================================================================================================
// R02 + G72: RC/3 counts confirmed outs only
// ================================================================================================
test('[spec] R02: a scorebook log row carries the outs the batter was charged with (E 0, DP 2, runner out 0)', () => {
  const g = makeGame('g1', '2026-01-01', [
    pa('P01', 'E', {outsAdded: 0}), pa('P01', 'DP', {outsAdded: 2}), pa('P01', 'GO', {outsAdded: 1}),
    pa('P01', 'RUNNER_OUT', {isRunnerOut: true, outsAdded: 1}), pa('P01', 'BB')
  ]);
  const ctx = ctxFor([g]);
  const row = ctx.buildGameLogs(g).find(r => r.name === 'P01');
  assert.equal(row.pa, 4, 'the runner out is not a plate appearance');
  const expected = g.innings[0].plateAppearances.reduce((a, p) => a + S.batterOuts(p), 0);
  assert.equal(expected, 3);
  assert.equal(row.outs, expected);
});

test('[spec] R02: an all-walk player has 0 confirmed outs -> RC/3 is no value (today: clamped to 1 out)', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'BB'), pa('P01', 'BB'), pa('P01', 'BB')]);
  const ctx = ctxFor([g]);
  const p = statsOf(ctx, ctx.buildGameLogs(g)).P01;
  assert.equal(p.rc_3, null);
});

test('[spec] R02 + G112 D4: a reach on error is not an out; 5 errors + 1 out is a rate over 1 out, marked 樣本少', () => {
  const pas = [...Array(5)].map(() => pa('P01', 'E', {outsAdded: 0})).concat([pa('P01', 'GO', {outsAdded: 1}), pa('P01', '1H')]);
  const g = makeGame('g1', '2026-01-01', pas);
  const ctx = ctxFor([g]);
  const p = statsOf(ctx, ctx.buildGameLogs(g)).P01;
  assert.equal(p.rc_outs, 1, 'before: AB - H = 6 counted the five errors as outs');
  near(p.rc_3, S.rcPer3(p.rc, 1));
  assert.equal(p.rc_small, true);
});
test('[spec] G112 D4: paper rows (no plays) use AB - H + SF as outs, added to the scorebook outs', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'GO', {outsAdded: 1}), pa('P01', 'DP', {outsAdded: 2})]);
  const ctx = ctxFor([g]);
  const paper = {id: 'paper1', name: 'P01', date: '2025-06-01', pa: 6, ab: 5, h: 2, bb: 1, sf: 0, k: 1};
  const p = statsOf(ctx, [...ctx.buildGameLogs(g), paper]).P01;
  assert.equal(p.rc_outs, 3 + 3);
  near(p.rc_3, S.rcPer3(p.rc, 6));
  assert.equal(p.rc_small, false);
});

test('[spec] R02: from 6 confirmed outs RC/3 = RC x 3 / outs, a DP counting 2', () => {
  const pas = [pa('P01', 'DP', {outsAdded: 2}), pa('P01', 'DP', {outsAdded: 2}), pa('P01', 'GO', {outsAdded: 1}),
    pa('P01', 'FO', {outsAdded: 1}), pa('P01', '2H'), pa('P01', 'BB')];
  const g = makeGame('g1', '2026-01-01', pas);
  const ctx = ctxFor([g]);
  const p = statsOf(ctx, ctx.buildGameLogs(g)).P01;
  // AB 5, H 1, BB 1, TB 2: RC = (1 + 1) x 2 / 6; confirmed outs 6
  near(p.rc_3, S.rcPer3((2 * 2) / 6, 6));
});

// ================================================================================================
// R07 / G63: a zero denominator is no value
// ================================================================================================
test('[spec] R07/G63: an all-walk player has no AVG, SLG, ISO, Contact% or BB/K (shown as —)', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'BB'), pa('P01', 'BB')]);
  const ctx = ctxFor([g]);
  const p = statsOf(ctx, ctx.buildGameLogs(g)).P01;
  near(p.obp, 1);
  for (const k of ['avg', 'slg', 'iso', 'contact_pct', 'bb_k_ratio']) assert.equal(p[k], null, k);
});

// ================================================================================================
// R67 / R71 / G95: hit types on manual rows
// ================================================================================================
const manualRow = fields => ({id: 'manual_1', name: 'P01', pa: 6, ...fields});
test('[spec] R67: a row with H 5 and one double keeps 5 hits (4 singles), not 1', () => {
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [manualRow({h: 5, h2: 1, bb: 1})]).P01;
  assert.equal(p.h, 5);
  assert.equal(p.h1, 4);
  near(p.slg, 6 / 5);
});
test('[spec] G95: a row that only kept H 5 has no SLG or ISO; its hits are not singles', () => {
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [manualRow({h: 5, bb: 1})]).P01;
  assert.equal(p.h, 5);
  near(p.avg, 1);
  assert.equal(p.slg, null);
  assert.equal(p.iso, null);
});
test('R71: parts that add to more than H are never counted as negative singles', () => {
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [manualRow({h: 1, h2: 2, bb: 1})]).P01;
  assert.ok(p.h1 >= 0);
  assert.equal(p.h, 2);
});

// ================================================================================================
// G42 / G104: one percentile
// ================================================================================================
const poolList = (vals, pa = T.batter.rankPa) => vals.map((v, i) => ({name: `P0${i + 1}`, pa, wrc_plus: v}));
test('[spec] G42: inside a pool of 6, PR is the Hazen mid-rank 100 x (worse + 0.5 x same) / n', () => {
  const ctx = ctxFor([]);
  const pList = poolList([1, 2, 3, 4, 5, 6]);
  assert.equal(ctx.getPercentile(2, 'wrc_plus', pList, false, {inPool: true}), 25);
  assert.equal(ctx.getPercentile(6, 'wrc_plus', pList, false, {inPool: true}), S.percentileRank(6, [1, 2, 3, 4, 5, 6], {inPool: true}).pr);
});
test('[spec] G42: a player outside the pool, or any player in a pool under 6, gets no PR (null, 樣本不足)', () => {
  const ctx = ctxFor([]);
  assert.equal(ctx.getPercentile(2, 'wrc_plus', poolList([1, 2, 3, 4, 5, 6]), false, {inPool: false}), null);
  assert.equal(ctx.getPercentile(2, 'wrc_plus', poolList([1, 2, 3, 4, 5]), false, {inPool: true}), null);
});
test('[spec] R03: a player with no value is left out of the pool, not ranked as 0', () => {
  const ctx = ctxFor([]);
  const pList = poolList([1, 2, 3, 4, 5, 6]).concat([{name: 'P07', pa: 50, wrc_plus: null}]);
  assert.equal(ctx.getPercentile(1, 'wrc_plus', pList, false, {inPool: true}), S.percentileRank(1, [1, 2, 3, 4, 5, 6], {inPool: true}).pr);
});
test('[spec] G104: the diagnostics percentile and the page percentile agree', () => {
  const src = fs.readFileSync(path.join(root, 'player-diagnostics.js'), 'utf8');
  const box = {window: {}, Math, Number, Object, Array, Set, Map, JSON, console, StatsCore: S};
  vm.runInNewContext(src, box);
  const D = box.window.PlayerDiagnostics;
  const list = poolList([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]).map(r => ({...r, ops: r.wrc_plus}));
  const pr = D.percentile(0.2, list, 'ops', false);
  assert.equal(pr, S.percentileRank(0.2, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], {inPool: true}).pr, 'diagnostics should use the same 0-100 scale');
});
test('metamorphic G48: adding a low-PA player does not move qualified players\' PR', () => {
  const ctx = ctxFor([]);
  const base = poolList([1, 2, 3, 4, 5, 6]);
  const more = base.concat([{name: 'P07', pa: 3, wrc_plus: 9}]);
  for (const v of [1, 2, 3, 4, 5, 6]) {
    assert.equal(ctx.getPercentile(v, 'wrc_plus', more, false, {inPool: true}), ctx.getPercentile(v, 'wrc_plus', base, false, {inPool: true}));
  }
});
test('metamorphic G48: a guest\'s plate appearances never reach the team logs or the PR pool', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', '1H'), pa('GUEST', 'HR'), pa('P02', 'K', {outsAdded: 1})]);
  const ctx = ctxFor([g]);
  const names = ctx.buildGameLogs(g).map(r => r.name).sort();
  assert.equal(JSON.stringify(names), JSON.stringify(['P01', 'P02']));
});

// ================================================================================================
// G112 A2a: OPS+ keeps the old definition, OPS / team OPS x 100 (the 隊內打擊指數 does not go live)
// ================================================================================================
test('[spec] G112 A2a: OPS+ = OPS / team OPS x 100; no OPS is no value', () => {
  const {ctx, logs} = snapshotContext();
  const agg = ctx.getAggregatedStats(logs);
  for (const p of agg.players) {
    if (p.ops === null) assert.equal(p.ops_plus, null, p.name);
    else near(p.ops_plus, (p.ops / agg.teamOps) * 100, 1e-9, p.name);
    assert.equal(Object.hasOwn(p, 'team_index'), false);
  }
});

// ================================================================================================
// G17 / G34: pitchers
// ================================================================================================
function pitcherStats(games) {
  const ctx = ctxFor(games, {
    baselinePitchingStats: [], document: {getElementById: () => null}, window: {allGames: games}
  });
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  return Object.fromEntries(ctx.getAggregatedPitcherStats().map(p => [p.name, p]));
}
test('[spec] G17 + G112 D4: under 6 outs a pitcher still has R/3 and BB/3, marked 樣本少 by the page', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P02', 'GO', {outsAdded: 1})],
    [evt('HIT', {pitcher: 'P01', runs: 2}), evt('BB', {pitcher: 'P01'}), evt('GO', {pitcher: 'P01', outsAdded: 1})]);
  const p = pitcherStats([g]).P01;
  assert.equal(p.outs, 1);
  assert.equal(p.runs, 2);
  near(p.rPer3, 6);
  near(p.bbPer3, 3);
  assert.equal(S.smallSample(p.outs), true);
  const none = pitcherStats([makeGame('g2', '2026-01-02', [pa('P02', 'GO', {outsAdded: 1})], [evt('BB', {pitcher: 'P01'})])]).P01;
  assert.equal(none.outs, 0);
  assert.equal(none.rPer3, null, '0 outs is 無資料');
});
test('[spec] G112 A13a: GO% = GO / (GO + FO); a DP is not added to GO', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P02', 'GO', {outsAdded: 1})],
    [evt('GO', {pitcher: 'P01', outsAdded: 1}), evt('DP', {pitcher: 'P01', outsAdded: 2}), evt('FO', {pitcher: 'P01', outsAdded: 1}),
      evt('FO', {pitcher: 'P01', outsAdded: 1}), evt('K', {pitcher: 'P01', outsAdded: 1})]);
  const p = pitcherStats([g]).P01;
  near(p.goPct, S.goShare(1, 2));
  near(p.goPct, 1 / 3);
});

// ================================================================================================
// R63 / G49: score completeness
// ================================================================================================
test('[spec] G49: a real 0:0 flagged scoreTracked:true counts as recorded', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'GO', {outsAdded: 1})], [evt('GO', {outsAdded: 1})], {scoreTracked: true});
  assert.deepEqual(g.finalScore, {us: 0, opp: 0});
  assert.equal(ctxFor([g]).isGameScoreRecorded(g), true);
});
test('[spec] G49 + PO-103: a filled-in final score that disagrees with the half-inning runs is still recorded', () => {
  // R72 (G2 ruling 1): was "... is not recorded" (false). The final score counts; the mismatch is only reported.
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'HR', {runsScored: 1})], [evt('HIT', {runs: 7})]);
  g.finalScore = {us: 1, opp: 8};
  assert.equal(ctxFor([g]).isGameScoreRecorded(g), true);
});
test('G49: an unflagged 0:0 with no runs anywhere stays "not recorded" (old convention kept)', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'GO', {outsAdded: 1})], [evt('GO', {outsAdded: 1})]);
  assert.equal(ctxFor([g]).isGameScoreRecorded(g), false);
});
test('[spec] G49 on the snapshot: the page and StatsCore.scoreCheck agree game by game', () => {
  const {snap, ctx} = snapshotContext();
  ctx.isInningOurBat = isInningOurBat;
  const page = snap.games.map(g => ctx.isGameScoreRecorded(g));
  const core = snap.games.map(g => S.scoreCheck(g, isInningOurBat).tracked);
  assert.deepEqual(page, core);
});
test('[spec] app-review.js: opening a game with no score never writes a 0:0 into it', () => {
  const src = fs.readFileSync(path.join(root, 'app-review.js'), 'utf8');
  assert.doesNotMatch(src, /game\.finalScore\s*=\s*game\.finalScore\s*\|\|\s*\{\s*us:\s*0,\s*opp:\s*0\s*\}/);
});

// ================================================================================================
// G48 metamorphic: future games do not rewrite history; untracked games give no MVP
// ================================================================================================
function insights(games, logs) {
  const ctx = ctxFor(games);
  ctx.allLogs = logs;
  ctx.window = ctx;  // team-insights.js publishes window.teamInsights
  ctx.siteHooks = {after() {}};
  vm.runInContext(fs.readFileSync(path.join(root, 'team-insights.js'), 'utf8'), ctx);
  return ctx.teamInsights;
}
test('[spec] metamorphic G48: adding a later game does not change an earlier game\'s MVP score', () => {
  const g1 = makeGame('g1', '2026-01-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', 'K', {outsAdded: 1}), pa('P02', '1H')],
    [evt('GO', {outsAdded: 1})]);
  const g2 = makeGame('g2', '2026-02-01', [pa('P03', 'HR', {runsScored: 1}), pa('P03', 'HR', {runsScored: 1}), pa('P03', 'HR', {runsScored: 1})],
    [evt('GO', {outsAdded: 1})]);
  const one = insights([g1], pageLogs(ctxFor([g1]), []));
  const rows1 = ctxFor([g1]).buildGameLogs(g1);
  const before = one.gameMvp(g1, rows1).score;
  const two = insights([g1, g2], pageLogs(ctxFor([g1, g2]), []));
  const after = two.gameMvp(g1, rows1).score;
  near(after, before, 1e-12, `MVP score of the earlier game moved from ${before} to ${after} (baseline uses every log, future ones too)`);
});
test('[spec] G49: a game whose score is not recorded gets no MVP', () => {
  // R72 (G2 ruling 1): was a final score disagreeing with the plays; that is now recorded, so use an unfilled 0:0.
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H')], [evt('GO', {outsAdded: 1})]);
  g.finalScore = {us: 0, opp: 0}; // the old editor's default, runs exist in the plays
  const ti = insights([g], pageLogs(ctxFor([g]), []));
  assert.equal(ti.gameMvp(g, ctxFor([g]).buildGameLogs(g)), null);
});
test('[spec] G2 ruling 1: only the final score changed, half-innings disagree -> recorded and has an MVP', () => {
  const g = makeGame('g1', '2026-01-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H')], [evt('GO', {outsAdded: 1})]);
  g.finalScore = {us: 3, opp: 0}; // edited in the old editor; half-innings still say 1:0
  assert.equal(ctxFor([g]).isGameScoreRecorded(g), true);
  const ti = insights([g], pageLogs(ctxFor([g]), []));
  const mvp = ti.gameMvp(g, ctxFor([g]).buildGameLogs(g));
  assert.ok(mvp && mvp.name, 'expected an MVP');
});
test('[spec] OD-31=C: the 10/31 game gets no MVP even with a final score filled in', () => {
  const g = makeGame('game_20261031_7eaa4623aeb2445c72f06092f9e5eeaa', '2026-10-31', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H')], [evt('GO', {outsAdded: 1})]);
  g.finalScore = {us: 1, opp: 0};
  g.scoreTracked = true;
  assert.equal(ctxFor([g]).isGameScoreRecorded(g), false);
  const ti = insights([g], pageLogs(ctxFor([g]), []));
  assert.equal(ti.gameMvp(g, ctxFor([g]).buildGameLogs(g)), null);
});
test('[spec] G114 A19: in the MVP score a sacrifice fly is +0.15 runs above an average PA, not an out', () => {
  const ti = insights([], []);
  const row = extra => ({pa: 1, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, k: 0, ...extra});
  near(ti.mvpScore(row({sf: 1}), 0.45), 0.15, 1e-12, 'SF');
  near(ti.mvpScore(row({ab: 1, sf: 0}), 0.45), -0.45 / 1.2, 1e-12, 'out');
  near(ti.mvpScore(row({ab: 1}), 0.45), -0.45 / 1.2, 1e-12, 'row without sf field');
  assert.ok(ti.mvpScore(row({sf: 1}), 0.45) < 0.73 && ti.mvpScore(row({sf: 1}), 0.45) > 0); // not the regression 0.73
});
test('metamorphic G48: hitting streaks and milestones of earlier games do not change when a later game is added', () => {
  const g1 = makeGame('g1', '2026-01-01', [pa('P01', '1H'), pa('P01', 'HR', {runsScored: 1})], [evt('GO', {outsAdded: 1})]);
  const g2 = makeGame('g2', '2026-02-01', [pa('P01', 'K', {outsAdded: 1})], [evt('GO', {outsAdded: 1})]);
  const ti = insights([g1, g2], []);
  const s = (stats, key) => ({key, summary: false, date: key, tag: key, stats});
  const a = [s({pa: 2, ab: 2, h: 2, bb: 0, hr: 1}, 'g1')];
  const b = a.concat([s({pa: 1, ab: 1, h: 0, bb: 0, hr: 0}, 'g2')]);
  assert.deepEqual(ti.milestones(b).filter(m => m.key === 'g1'), ti.milestones(a));
  assert.equal(ti.streaks(a).bestHit, ti.streaks(b).bestHit);
});

// ================================================================================================
// G48 layer 5: an independent Python implementation (scripts/stats_oracle.py) agrees to 6 decimals
// ================================================================================================
test('oracle: page batting rates on the snapshot equal the independent Python implementation to 6 decimals', () => {
  const oracle = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'fixtures', 'stats-snapshot', 'oracle.json'), 'utf8')).players;
  const {ctx, logs} = snapshotContext();
  const page = Object.fromEntries(ctx.getAggregatedStats(logs).players.map(p => [p.name, p]));
  assert.equal(JSON.stringify(Object.keys(page).sort()), JSON.stringify(Object.keys(oracle).sort()));
  const keys = ['pa', 'ab', 'h', 'h1', 'h2', 'h3', 'hr', 'bb', 'k', 'avg', 'obp', 'slg', 'ops', 'iso', 'woba', 'babip', 'k_pct', 'bb_pct'];
  const bad = [];
  for (const [code, o] of Object.entries(oracle)) {
    for (const k of keys) {
      const a = page[code][k], b = o[k];
      const same = b === null ? a === null : typeof a === 'number' && Math.abs(a - b) < 5e-7;
      if (!same) bad.push(`${code}.${k}: page ${a} / oracle ${b}`);
    }
  }
  assert.deepEqual(bad, []);
});
