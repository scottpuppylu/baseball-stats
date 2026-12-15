// WO-33 S2: one regression test per KNOWN_ISSUES row of group S1 (stats algorithms). Every row is marked fixed; each test
// calls the product code on a small hand-checkable input so that reverting the fix makes it fail.
// Test name = test_ki_<row id lowercased, '-' -> '_'>_<slug>. Players are codes only.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const T = require('../stats-thresholds.js');
const AC = require('../ability-card.js');
const AP = require('../ability-params.js');
const {appContext, extract, loadSnapshot, snapshotContext} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const near = (a, b, d = 1e-9, msg) => assert.ok(typeof a === 'number' && Math.abs(a - b) < d, msg || `${a} != ${b}`);

// ---- hand-made scorebook games (same shape as the app's games) -------------------------------------------------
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
const ctxFor = (games, extra = {}) => appContext({games, official: OFFICIAL, extra: {isInningOurBat, STATS_THRESHOLDS: T, ...extra}});
const statsOf = (ctx, logs) => Object.fromEntries(ctx.getAggregatedStats(logs).players.map(p => [p.name, p]));
const pageStats = pas => { const g = makeGame('g1', '2026-10-01', pas); const ctx = ctxFor([g]); return statsOf(ctx, ctx.buildGameLogs(g)).P01; };
const poolList = (vals, pa = T.batter.rankPa) => vals.map((v, i) => ({name: `P0${i + 1}`, pa, wrc_plus: v}));

// ---- the page's pitcher aggregation and per-3-outs cell (app-pitching.js) --------------------------------------
function pitcherStats(games) {
  const ctx = ctxFor(games, {baselinePitchingStats: [], document: {getElementById: () => null}, window: {allGames: games}});
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  return Object.fromEntries(ctx.getAggregatedPitcherStats().map(p => [p.name, p]));
}
// per3Html is a local of the pitcher page renderer: read its three lines (PER3, per3Mark, per3Html) and run them.
function per3Html() {
  const src = read('app-pitching.js').replace(/\r\n/g, '\n');
  const start = src.indexOf('      const PER3 = ');
  const at = src.indexOf('      const per3Html = ', start);
  assert.ok(start > 0 && at > start, 'per3Html not found in app-pitching.js');
  const end = src.indexOf('\n\n', at);
  const box = vm.createContext({StatsCore: S});
  return vm.runInContext(`${src.slice(start, end)}\n;per3Html`, box);
}

// ---- the leaderboard places (app-stats.js) -----------------------------------------------------------------------
function leaderboard() {
  const src = read('app-stats.js');
  const rateKeys = /    const RATE_KEYS = (\[[^\]]*\]);/.exec(src);
  assert.ok(rateKeys, 'RATE_KEYS not found');
  const ctx = vm.createContext({StatsCore: S});
  vm.runInContext(`var RATE_KEYS = ${rateKeys[1]};`, ctx);
  vm.runInContext(extract('shownDecimals'), ctx);
  vm.runInContext(extract('leaderboardPlaces'), ctx);
  return ctx;
}

// ---- player-diagnostics.js in a DOM-less context, as the page loads it ----------------------------------------
function diagnostics() {
  const ctx = vm.createContext({window: {}, StatsCore: S, AbilityCard: AC, ABILITY_PARAMS: AP, STATS_THRESHOLDS: T});
  vm.runInContext(read('player-diagnostics.js'), ctx);
  return ctx.window.PlayerDiagnostics;
}
function player(name, c) {
  const p = {name, pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, k_swing: 0, k_foul: 0, bip: 0, ld: 0, gb: 0, fb: 0, pu: 0, ...c};
  const tb = p.h + p.h2 + 2 * p.h3 + 3 * p.hr;
  p.avg = p.ab ? p.h / p.ab : 0; p.slg = p.ab ? tb / p.ab : 0; p.iso = p.slg - p.avg;
  p.obp = p.pa ? (p.h + p.bb) / p.pa : 0; p.ops = p.obp + p.slg; p.ops_plus = 100;
  p.k_pct = p.pa ? p.k / p.pa : 0; p.bb_pct = p.pa ? p.bb / p.pa : 0;
  const d = p.ab - p.k - p.hr + p.sf; p.babip = d > 0 ? (p.h - p.hr) / d : 0;
  p.tracked = p.bip > 0;
  return p;
}
const league = () => Array.from({length: 8}, (_, i) => player(`B${i + 1}`, {pa: 40, ab: 36, h: 12 + i, h2: i % 3, hr: i % 2, bb: 2 + (i % 4), k: 2 + i, bip: 12}));
const axisIndex = key => S.RADAR_AXES.findIndex(a => a.key === key);

// ---- ability card helpers -----------------------------------------------------------------------------------------
const counts = c => ({...AC.emptyCounts(), ...c});

// =================================================================================================================
// Leaderboard places (G15, ALGO-A5, COV-D12)
// =================================================================================================================
test('test_ki_g15_leaderboard_equal_shown_avg_shares_place', () => {
  const L = leaderboard();
  // .3334 and .3331 both show as .333 (AVG has 3 decimals): one shared 1st place, the next player is 3rd (1, 1, 3).
  const list = [{avg: 0.3334}, {avg: 0.3331}, {avg: 0.25}];
  const places = L.leaderboardPlaces(list, 'avg', false);
  assert.deepEqual(places.map(p => p.lo), [1, 1, 3]);
  assert.deepEqual(places.map(p => p.short), ['第 1～2 名', '第 1～2 名', '第 3 名']);
});

test('test_ki_algo_a5_leaderboard_all_tied_says_no_order', () => {
  const L = leaderboard();
  // RC/3 is shown with 2 decimals: 1.234 / 1.231 / 1.2349 all show 1.23 -> nobody is ahead.
  const places = L.leaderboardPlaces([{rc_3: 1.234}, {rc_3: 1.231}, {rc_3: 1.2349}], 'rc_3', false);
  assert.deepEqual(places.map(p => p.text), Array(3).fill('第 1～3 名（分不出先後）'));
  // Lower-is-better metric: the smaller shown value is 1st, an exact tie still shares.
  const k = L.leaderboardPlaces([{k_pct: 0.2}, {k_pct: 0.1}, {k_pct: 0.1}], 'k_pct', true);
  assert.deepEqual(k.map(p => p.lo), [3, 1, 1]);
});

test('test_ki_cov_d12_shared_ranks_follow_display_precision', () => {
  // 3 decimals: .3331 and .3334 both show .333 -> shared rank 2 behind .3336 (.334).
  assert.deepEqual(S.sharedRanks([0.3331, 0.3334, 0.3336], {decimals: 3}), [2, 2, 1]);
  // 4 decimals: all three differ.
  assert.deepEqual(S.sharedRanks([0.3331, 0.3334, 0.3336], {decimals: 4}), [3, 2, 1]);
  // Lower is better and missing values.
  assert.deepEqual(S.sharedRanks([0.1, null, 0.1, 0.3], {decimals: 2, lowerIsBetter: true}), [1, null, 1, 3]);
});

// =================================================================================================================
// Pitcher per-3-outs rates (G17, COV-D55)
// =================================================================================================================
test('test_ki_g17_pitcher_bb_per3_kept_under_6_outs_with_mark', () => {
  // 1 out, 1 BB: BB/3 = 3.00 is still a number (not hidden as —), marked 樣本少 with the raw counts.
  const g = makeGame('g1', '2026-10-01', [pa('P02', 'GO', {outsAdded: 1})],
    [evt('BB', {pitcher: 'P01'}), evt('GO', {pitcher: 'P01', outsAdded: 1})]);
  const p = pitcherStats([g]).P01;
  assert.equal(p.outs, 1);
  near(p.bbPer3, 3);
  const html = per3Html()(p, 'bbPer3');
  assert.ok(html.startsWith('3.00'), html);
  assert.match(html, /樣本少<br>1 出局<br>保送 1/);
});

test('test_ki_cov_d55_zero_outs_no_data_not_infinity_and_bf_rates', () => {
  const cell = per3Html();
  // 0 outs: the rate is 無資料 (G112 §4 chose this over ∞); pitcherRate never returns Infinity.
  assert.equal(S.pitcherRate(4, 0), null);
  assert.equal(cell({bbPer3: null, outs: 0, bb: 4}, 'bbPer3'), '無資料');
  const g = makeGame('g1', '2026-10-01', [pa('P02', 'GO', {outsAdded: 1})], [evt('BB', {pitcher: 'P01'}), evt('BB', {pitcher: 'P01'})]);
  assert.equal(pitcherStats([g]).P01.bbPer3, null);
  // From 6 outs: number only, no 樣本少 mark.
  assert.equal(cell({bbPer3: 1.5, outs: 6, bb: 3}, 'bbPer3'), '1.50');
  // The batters-faced denominators exist: on-base allowed (H + BB) / BF, BB/BF and K/BF for the ranks.
  near(S.pitcherOnBase({bf: 10, h: 2, bb: 1}), 0.3);
  assert.equal(S.pitcherOnBase({bf: 0, h: 2, bb: 1}), null);
  const r = S.pitcherRankInputs({bf: 25, bb: 5, k: 2});
  near(r.rankBy.bbRate, 0.2);
  near(r.rankBy.kRate, 0.08);
});

// =================================================================================================================
// Radar PR: shrunk values, rank threshold (G21, ALGO-A3, COV-D72, COV-CR1-24, R08)
// =================================================================================================================
test('test_ki_g21_radar_pr_from_rank_pa_only', () => {
  const D = diagnostics();
  const list = league().concat([player('U', {pa: T.batter.rankPa - 1, ab: 19, h: 10, hr: 3, k: 0, bip: 8}),
    player('Q', {pa: T.batter.rankPa, ab: 19, h: 10, hr: 3, bb: 1, k: 0, bip: 8})]);
  // One PA under the threshold: no PR on any axis; at the threshold: every axis has a PR.
  assert.deepEqual(D.radarPrs(list.find(p => p.name === 'U'), list), [null, null, null, null]);
  const q = D.radarPrs(list.find(p => p.name === 'Q'), list);
  assert.ok(q.every(v => typeof v === 'number' && v >= 0 && v <= 100), JSON.stringify(q));
});

test('test_ki_algo_a3_four_pa_player_gets_no_radar_pr', () => {
  const D = diagnostics();
  // 4 PA, 4 home runs: before the fix this got PR 90+ on power.
  const list = league().concat([player('T', {pa: 4, ab: 4, h: 4, hr: 4})]);
  assert.deepEqual(D.radarPrs(list.find(p => p.name === 'T'), list), [null, null, null, null]);
  // The qualified players still get PRs.
  assert.ok(D.radarPrs(list[0], list).some(v => typeof v === 'number'));
});

test('test_ki_cov_d72_radar_ranks_shrunk_not_raw_iso', () => {
  const D = diagnostics();
  // S: 20 AB, ISO .500; L: 100 AB, ISO .450. Raw ISO puts S first; shrunk toward the team ISO, the longer sample leads.
  const S20 = player('S20', {pa: 20, ab: 20, h: 5, h2: 1, hr: 3, bip: 10});
  const L100 = player('L100', {pa: 100, ab: 100, h: 30, hr: 15, bip: 40});
  near(S20.iso, 0.5); near(L100.iso, 0.45);
  const list = league().concat([S20, L100]);
  const i = axisIndex('power');
  const prS = D.radarPrs(S20, list)[i], prL = D.radarPrs(L100, list)[i];
  assert.ok(prL > prS, `shrunk: L100 ${prL} should be above S20 ${prS}`);
  // The raw-value percentile would have put S20 above L100.
  const raw = list.map(p => p.iso);
  assert.ok(S.percentileRank(S20.iso, raw, {inPool: true}).pr > S.percentileRank(L100.iso, raw, {inPool: true}).pr);
});

test('test_ki_cov_cr1_24_axis_score_is_percentile_of_shrunk_values', () => {
  const D = diagnostics();
  // Different sample sizes, so shrinking changes the order (equal PA would rank raw and shrunk values the same).
  const list = league().concat([player('S20', {pa: 20, ab: 20, h: 5, h2: 1, hr: 3, k: 0, bip: 10}),
    player('L100', {pa: 100, ab: 100, h: 30, hr: 15, k: 1, bip: 40})]);
  const team = D.teamContext(list, null);
  const p = list.find(x => x.name === 'S20');
  const scores = D.axisScores(p, team);
  for (const a of S.RADAR_AXES) {
    if (a.key === 'babip') continue;
    const pool = team.qualified.map(x => D.shrunkAxisValue(x, team, a.key));
    const want = S.percentileRank(D.shrunkAxisValue(p, team, a.key), pool, {inPool: true, lowerIsBetter: a.lowerIsBetter}).pr;
    assert.equal(scores[a.key], want, a.key);
  }
  // the shrunk K% is the ability card's Beta posterior, not the raw rate
  const raw = p.k / p.pa, shr = D.shrunkAxisValue(p, team, 'contact');
  near(shr, AC.betaPosterior(p.k, p.pa, team.k, AP.items.k_pct.tau2).mean, 1e-12);
  assert.ok(Math.abs(shr - raw) > 1e-6, 'shrunk value differs from the raw K%');
});

test('test_ki_r08_diagnosis_bars_equal_radar_and_shown_ranges_are_shrunk', () => {
  const D = diagnostics();
  const list = league().concat([player('B9', {pa: 22, ab: 21, h: 9, h2: 3, hr: 2, bb: 1, k: 0, bip: 10})]);
  const {team, results} = D.analyze({players: list}, null);
  const keys = S.RADAR_AXES.map(a => a.key);
  for (const r of results) {
    const p = list.find(x => x.name === r.name);
    assert.deepEqual(keys.map(k => r.scores[k]), D.radarPrs(p, list), r.name);
  }
  // The diagnosis's shrunk K value is the same posterior that ranks the bar, and its range contains it.
  const r9 = results.find(r => r.name === 'B9');
  const p9 = list.find(x => x.name === 'B9');
  near(r9.shrunk.k, D.shrunkAxisValue(p9, team, 'contact'), 1e-12);
  assert.ok(r9.ranges.k[0] <= r9.shrunk.k && r9.shrunk.k <= r9.ranges.k[1]);
});

// =================================================================================================================
// One team percentile (G42, G104, COV-CR1-21, R04, R05, R03, COV-B24, COV-B118, R54)
// =================================================================================================================
test('test_ki_g42_pool_hazen_midrank_inpool', () => {
  const pool = [10, 20, 30, 40, 50, 60];
  near(S.percentileRank(20, pool, {inPool: true}).pr, 25);            // 100 x (1 + 0.5) / 6
  near(S.percentileRank(30, [10, 30, 30, 40, 50, 60], {inPool: true}).pr, 100 * (1 + 0.5 * 2) / 6);
  assert.equal(S.percentileRank(20, pool, {inPool: false}).pr, null);
  assert.equal(S.percentileRank(20, pool.slice(0, 5), {inPool: true}).reason, 'small-pool');
  // The page's getPercentile uses the same pool rule (rankPa) and number.
  const ctx = ctxFor([]);
  assert.equal(ctx.getPercentile(20, 'wrc_plus', poolList(pool), false, {inPool: true}), 25);
});

test('test_ki_g104_diagnostics_and_page_percentile_agree', () => {
  const D = diagnostics();
  const ctx = ctxFor([]);
  const list = poolList([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]).map(r => ({...r, ops: r.wrc_plus}));
  list.push({name: 'P09', pa: T.batter.rankPa - 5, ops: 0.9, wrc_plus: 0.9}); // below rankPa: not in either pool
  for (const v of [0.1, 0.4, 0.7]) {
    const page = ctx.getPercentile(v, 'wrc_plus', list, false, {inPool: true});
    assert.equal(D.percentile(v, list, 'ops', false), page, String(v));
    near(page, S.percentileRank(v, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], {inPool: true}).pr);
  }
});

test('test_ki_cov_cr1_21_midrank_counts_player_in_pool', () => {
  const pool = [1, 2, 3, 4, 5, 6];
  // Player counted in the pool: best = 100 x 5.5 / 6, worst = 100 x 0.5 / 6 (the exclude-self form would give 100 and 0).
  near(S.percentileRank(6, pool, {inPool: true}).pr, 100 * 5.5 / 6);
  near(S.percentileRank(1, pool, {inPool: true}).pr, 100 * 0.5 / 6);
  assert.equal(S.percentileRank(6, pool, {inPool: true}).n, 6);
});

test('test_ki_r04_inpool_flag_required_and_checked', () => {
  assert.throws(() => S.percentileRank(3, [1, 2, 3, 4, 5, 6]), TypeError);
  assert.throws(() => S.percentileRank(3, [1, 2, 3, 4, 5, 6], {}), TypeError);
  // Claimed in the pool but the value is not there: an error, not a shifted denominator.
  assert.throws(() => S.percentileRank(3.5, [1, 2, 3, 4, 5, 6], {inPool: true}), RangeError);
  // The page turns that error into "no PR" instead of guessing.
  assert.equal(ctxFor([]).getPercentile(3.5, 'wrc_plus', poolList([1, 2, 3, 4, 5, 6]), false, {inPool: true}), null);
});

test('test_ki_r05_diagnostics_percentile_no_zero_for_single_player_no_pull_to_50', () => {
  const D = diagnostics();
  // Old diagnostics: one player -> 0 %. Now a pool under 6 gives no PR at all.
  assert.equal(D.percentile(0.3, [{name: 'P01', pa: 40, ops: 0.3}], 'ops', false), null);
  // Old main page: small pools pulled toward 50. Now the top of a pool of 6 is exactly 100 x 5.5 / 6 on both.
  const list = poolList([1, 2, 3, 4, 5, 6]).map(r => ({...r, ops: r.wrc_plus}));
  near(D.percentile(6, list, 'ops', false), 100 * 5.5 / 6);
  near(ctxFor([]).getPercentile(6, 'wrc_plus', list, false, {inPool: true}), 100 * 5.5 / 6);
});

test('test_ki_r03_missing_values_left_out_not_zero', () => {
  // Missing values are dropped from the pool (n 6), not ranked as 0 (which would lift the player above them).
  const withMissing = S.percentileRank(1, [1, 2, 3, 4, 5, 6, null, undefined, NaN, ''], {inPool: true});
  assert.equal(withMissing.n, 6);
  near(withMissing.pr, 100 * 0.5 / 6);
  const asZero = S.percentileRank(1, [1, 2, 3, 4, 5, 6, 0, 0], {inPool: true});
  assert.notEqual(asZero.pr, withMissing.pr);
  // A missing own value gets no PR.
  assert.deepEqual(S.percentileRank(null, [1, 2, 3, 4, 5, 6], {inPool: true}), {pr: null, n: 6, reason: 'no-value'});
  // A pitcher with no batters faced has no rate (null), so the rank lists leave him out.
  assert.equal(S.pitcherRankInputs({bf: 0, bb: 0, k: 0}).rankBy.bbRate, null);
});

test('test_ki_cov_b24_out_of_pool_no_pr_and_unranked_text', () => {
  const r = S.percentileRank(9, [1, 2, 3, 4, 5, 6], {inPool: false});
  assert.equal(r.pr, null);
  assert.equal(r.reason, 'out-of-pool');
  assert.equal(S.unrankedText(12, T.batter.rankPa), `還沒排（12／${T.batter.rankPa} 打席）`);
  // The page passes inPool explicitly: without it a below-threshold player whose value ties a pool value is not ranked.
  const ctx = ctxFor([]);
  assert.equal(ctx.getPercentile(3, 'wrc_plus', poolList([1, 2, 3, 4, 5, 6]), false, {}), null);
});

test('test_ki_cov_b118_low_pa_and_guest_do_not_move_qualified_pr', () => {
  const ctx = ctxFor([]);
  const base = poolList([1, 2, 3, 4, 5, 6]);
  const more = base.concat([{name: 'P07', pa: 2, wrc_plus: 100}, {name: 'P08', pa: T.batter.rankPa - 1, wrc_plus: -5}]);
  for (const v of [1, 3, 6]) {
    assert.equal(ctx.getPercentile(v, 'wrc_plus', more, false, {inPool: true}), ctx.getPercentile(v, 'wrc_plus', base, false, {inPool: true}));
  }
  // A guest's plate appearances never become a team log row (so never reach the pool).
  const g = makeGame('g1', '2026-10-01', [pa('P01', '1H'), pa('GUEST9', 'HR'), pa('P02', 'K', {outsAdded: 1})]);
  assert.equal(JSON.stringify(ctxFor([g]).buildGameLogs(g).map(r => r.name).sort()), JSON.stringify(['P01', 'P02']));
});

test('test_ki_r54_property_pr_bounds_mean_50_and_monotone', () => {
  // Property checks (not formula copies): for any pool, every PR is inside (0, 100), the pool's PRs average 50,
  // and a larger value never gets a smaller PR.
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let t = 0; t < 200; t++) {
    const n = 6 + Math.floor(rnd() * 15);
    const pool = Array.from({length: n}, () => Math.round(rnd() * 10) / 10);
    const prs = pool.map(v => S.percentileRank(v, pool, {inPool: true}).pr);
    assert.ok(prs.every(p => p > 0 && p < 100));
    near(prs.reduce((a, b) => a + b, 0) / n, 50, 1e-9);
    const order = pool.map((v, i) => [v, prs[i]]).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < order.length; i++) assert.ok(order[i][1] >= order[i - 1][1]);
  }
});

// =================================================================================================================
// Score recorded (G49)
// =================================================================================================================
test('test_ki_g49_score_tracked_rules', () => {
  const g = (extra, finalScore) => ({...makeGame('g1', '2026-10-01', [pa('P01', 'GO', {outsAdded: 1})], [evt('GO', {outsAdded: 1})], extra), ...(finalScore ? {finalScore} : {})});
  assert.equal(S.scoreCheck(g({}), isInningOurBat).tracked, false, 'unflagged 0:0 = not recorded');
  assert.equal(S.scoreCheck(g({scoreTracked: true}), isInningOurBat).tracked, true, 'real 0:0 flagged');
  assert.equal(S.scoreCheck(g({scoreTracked: false}, {us: 3, opp: 1}), isInningOurBat).reason, 'flagged-untracked');
  // The final score counts; half-inning runs that disagree are only reported.
  const m = S.scoreCheck(g({}, {us: 4, opp: 2}), isInningOurBat);
  assert.equal(m.tracked, true);
  assert.ok(m.mismatch.includes('us-innings-mismatch'));
  // The page uses the same rule.
  assert.equal(ctxFor([]).isGameScoreRecorded(g({scoreTracked: true})), true);
});

// =================================================================================================================
// Zero denominators (G63, ALGO-A12, R07)
// =================================================================================================================
test('test_ki_g63_contact_pct_no_value_without_at_bats', () => {
  const p = pageStats([pa('P01', 'BB'), pa('P01', 'BB'), pa('P01', 'BB')]);
  assert.equal(p.ab, 0);
  assert.equal(p.contact_pct, null, 'AB 0 used to give Contact% 1.0');
});

test('test_ki_algo_a12_contact_pct_is_ab_minus_k_over_ab', () => {
  const p = pageStats([pa('P01', 'K', {outsAdded: 1}), pa('P01', '1H'), pa('P01', 'GO', {outsAdded: 1}), pa('P01', 'FO', {outsAdded: 1}), pa('P01', 'BB')]);
  assert.equal(p.ab, 4);
  near(p.contact_pct, 3 / 4);
});

test('test_ki_r07_zero_denominator_rates_are_null', () => {
  assert.equal(S.rate(2, 0), null);
  assert.equal(S.rate(2, undefined), null);
  assert.equal(S.rate(0, 3), 0);
  const p = pageStats([pa('P01', 'BB'), pa('P01', 'BB')]);
  near(p.obp, 1);
  for (const k of ['avg', 'slg', 'iso', 'bb_k_ratio']) assert.equal(p[k], null, k);
});

// =================================================================================================================
// RC/3 outs (R02, COV-CA37, ALGO-A1a, ALGO-D4)
// =================================================================================================================
test('test_ki_r02_batter_outs_confirmed_and_no_clamp', () => {
  assert.equal(S.batterOuts({result: 'E', outsAdded: 0}), 0);
  assert.equal(S.batterOuts({result: 'E'}), 0);
  assert.equal(S.batterOuts({result: 'DP'}), 2);
  assert.equal(S.batterOuts({result: 'FC'}), 0);
  assert.equal(S.batterOuts({result: 'K'}), 1);
  assert.equal(S.batterOuts({result: 'RUNNER_OUT', isRunnerOut: true, outsAdded: 1}), 0);
  assert.equal(S.rcPer3(1.5, 0), null, '0 outs used to be clamped to 1');
  near(S.rcPer3(2, 6), 1);
  // all walks: 0 outs on the page too
  assert.equal(pageStats([pa('P01', 'BB'), pa('P01', 'BB')]).rc_3, null);
});

test('test_ki_cov_ca37_page_rc_outs_are_confirmed_outs_labelled_estimate', () => {
  // 3 reaches on error + 1 DP + 1 single: AB - H would be 4 outs; confirmed outs are 2.
  const p = pageStats([pa('P01', 'E', {outsAdded: 0}), pa('P01', 'E', {outsAdded: 0}), pa('P01', 'E', {outsAdded: 0}),
    pa('P01', 'DP', {outsAdded: 2}), pa('P01', '1H')]);
  assert.equal(p.ab, 5);
  assert.equal(p.rc_outs, 2);
  near(p.rc_3, S.rcPer3(p.rc, 2));
  // the page calls it an estimate (估計得分)
  assert.ok(read('app-stats.js').includes('每 3 出局估計得分'));
});

test('test_ki_algo_a1a_rc_outs_scorebook_plus_paper_rows', () => {
  const g = makeGame('g1', '2026-10-01', [pa('P01', 'GO', {outsAdded: 1}), pa('P01', 'E', {outsAdded: 0}), pa('P01', 'DP', {outsAdded: 2})]);
  const ctx = ctxFor([g]);
  // paper row: AB 6, H 2, SF 1 -> 6 - 2 + 1 = 5 outs
  const paper = {id: 'paper1', name: 'P01', date: '2025-06-01', pa: 7, ab: 6, h: 2, bb: 0, sf: 1, k: 1};
  const p = statsOf(ctx, [...ctx.buildGameLogs(g), paper]).P01;
  assert.equal(p.rc_outs, 3 + 5);
  near(p.rc_3, S.rcPer3(p.rc, 8));
});

test('test_ki_algo_d4_rc3_number_kept_with_small_sample_mark', () => {
  // 2 confirmed outs: RC/3 is a number, flagged small; the page text keeps the number and adds 樣本少・出局 2.
  const p = pageStats([pa('P01', '2H'), pa('P01', 'GO', {outsAdded: 1}), pa('P01', 'K', {outsAdded: 1}), pa('P01', 'BB')]);
  assert.equal(p.rc_outs, 2);
  assert.equal(typeof p.rc_3, 'number');
  assert.equal(p.rc_small, true);
  assert.equal(S.smallSample(5), true);
  assert.equal(S.smallSample(6), false);
  const ctx = vm.createContext({});
  vm.runInContext("var NO_DATA = '無資料';", ctx);
  vm.runInContext(extract('statMissing'), ctx);
  vm.runInContext(extract('rc3Text'), ctx);
  const text = ctx.rc3Text({rc3_idx: 87.4, rc_small: true, rc_outs: 2});
  assert.ok(text.startsWith('87'), text);
  assert.match(text, /（樣本少・出局 2）/);
  assert.equal(ctx.rc3Text({rc3_idx: null, rc_small: false, rc_outs: 0}), '無資料');
});

// =================================================================================================================
// Strikeout split (G113, R29), hit parts (R67), xBA (R68)
// =================================================================================================================
test('test_ki_g113_k_split_shows_foul_and_swing_separately', () => {
  assert.equal(S.kSplitText(5, 2, 3), '合計5／界外2／揮空3');
  assert.deepEqual(S.kParts(5, 2, 3), {total: 5, foul: 2, swing: 3, unclassified: 0});
  assert.equal(S.kSplitText(5, 2, 3, false), '界外2／揮空3');
});

test('test_ki_r29_unsplit_paper_k_is_unclassified_not_swinging', () => {
  assert.deepEqual(S.kParts(4, null, null), {total: 4, foul: 0, swing: 0, unclassified: 4});
  assert.equal(S.kSplitText(4, null, null), '合計4／界外0／揮空0／未分類4');
  assert.deepEqual(S.kParts(4, 1, null), {total: 4, foul: 1, swing: 0, unclassified: 3});
});

test('test_ki_r67_hit_parts_keep_total_hits', () => {
  assert.deepEqual(S.hitParts({h: 5, h2: 1}), {h: 5, h1: 4, h2: 1, h3: 0, hr: 0, known: true});
  // parts adding to more than H: H is the larger, never negative singles
  const over = S.hitParts({h: 1, h2: 2});
  assert.equal(over.h, 2); assert.equal(over.h1, 0);
  // only an H total: types unknown, not guessed as singles
  const only = S.hitParts({h: 5});
  assert.equal(only.h, 5); assert.equal(only.h1, 0); assert.equal(only.known, false);
  // the page keeps 5 hits for the manual row
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [{id: 'manual_1', name: 'P01', pa: 6, ab: 5, h: 5, h2: 1, bb: 1}]).P01;
  assert.equal(p.h, 5); assert.equal(p.h1, 4);
});

test('test_ki_r68_no_xba_backfilled_from_avg', () => {
  const p = pageStats([pa('P01', '1H'), pa('P01', 'GO', {outsAdded: 1}), pa('P01', 'FO', {outsAdded: 1})]);
  near(p.avg, 1 / 3);
  assert.equal(Object.hasOwn(p, 'xba'), false, 'no xBA field copied from AVG');
  assert.doesNotMatch(read('app-stats.js'), /\bxba\s*=\s*p\.avg/);
});

// =================================================================================================================
// Thresholds and data snapshot (R22, R27)
// =================================================================================================================
test('test_ki_r22_pages_read_the_one_threshold_table', () => {
  assert.ok(Object.isFrozen(T) && Object.isFrozen(T.batter) && Object.isFrozen(T.pitcher));
  // ability card: pitcher scores need MIN_PITCHER_POOL pitchers at T.pitcher.rankTbf (read from the table, not a copy)
  const at = n => Array.from({length: AC.MIN_PITCHER_POOL}, () => ({tbf: n}));
  assert.equal(AC.pitcherScoresAllowed(at(T.pitcher.rankTbf)), true);
  assert.equal(AC.pitcherScoresAllowed(at(T.pitcher.rankTbf - 1)), false);
  // diagnostics and the page pool use T.batter.rankPa
  assert.equal(diagnostics().MIN_PA, T.batter.rankPa);
  const ctx = ctxFor([]);
  const pool = poolList([1, 2, 3, 4, 5, 6]);
  pool[0].pa = T.batter.rankPa - 1; // one player drops out -> pool of 5 -> no PR
  assert.equal(ctx.getPercentile(6, 'wrc_plus', pool, false, {inPool: true}), null);
  assert.equal(S.MIN_POOL, T.pool.minRanked);
});

test('test_ki_r27_fixed_snapshot_gives_repeatable_numbers', () => {
  const snap = loadSnapshot();
  assert.match(snap.meta.dataCommit, /^[0-9a-f]{40}$/);
  assert.match(String(snap.meta.anonymised), /names -> Pnn/);
  assert.ok(snap.games.length > 0 && snap.logs.length > 0);
  const a = snapshotContext(), b = snapshotContext();
  const pick = ({ctx, logs}) => ctx.getAggregatedStats(logs).players.map(p => [p.name, p.pa, p.h, p.avg]);
  const first = pick(a);
  assert.ok(first.length > 0);
  assert.deepEqual(pick(b), first);
  assert.ok(first.every(([name]) => /^P\d+$/.test(name)), 'player codes, not names');
});

// =================================================================================================================
// Ability card (G80, ALGO-B14, COV-CA16, G84, G102, COV-CR1-22, G108, G110, G111, ALGO-A6, ALGO-C6, ALGO-D3)
// =================================================================================================================
test('test_ki_g80_rank_intervals_give_tiers_for_close_players', () => {
  // Three players inside each other's noise share the tier 1-3; a clearly better player is alone at 1.
  const close = AC.rankIntervals([{id: 'a', value: 0.40, se: 0.1}, {id: 'b', value: 0.42, se: 0.1}, {id: 'c', value: 0.41, se: 0.1}]);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(close[id], {lo: 1, hi: 3, of: 3});
  assert.equal(AC.rankText(close.a), '第 1～3／3');
  const apart = AC.rankIntervals([{id: 'a', value: 0.9, se: 0.01}, {id: 'b', value: 0.3, se: 0.01}, {id: 'c', value: 0.31, se: 0.01}]);
  assert.deepEqual(apart.a, {lo: 1, hi: 1, of: 3});
  assert.equal(AC.rankText(apart.a), '第 1／3');
});

test('test_ki_algo_b14_rank_interval_bonferroni_cutoff', () => {
  // Two players: critical z = 1.96 (Bonferroni over 1 comparison). diff .2, se .05 each -> .2 > 1.96 x .0707: separated.
  const sep = AC.rankIntervals([{id: 'a', value: 0.5, se: 0.05}, {id: 'b', value: 0.3, se: 0.05}]);
  assert.deepEqual([sep.a.lo, sep.a.hi, sep.b.lo, sep.b.hi], [1, 1, 2, 2]);
  // se .1 each -> 1.96 x .1414 = .277 > .2: not separated, both 1-2.
  const tie = AC.rankIntervals([{id: 'a', value: 0.5, se: 0.1}, {id: 'b', value: 0.3, se: 0.1}]);
  assert.deepEqual([tie.a.lo, tie.a.hi, tie.b.lo, tie.b.hi], [1, 2, 1, 2]);
  // lower is better flips the order; no se -> left out
  const low = AC.rankIntervals([{id: 'a', value: 0.5, se: 0.05}, {id: 'b', value: 0.3, se: 0.05}, {id: 'x', value: 0.1, se: 0}], {lowerIsBetter: true});
  assert.deepEqual(low.b, {lo: 1, hi: 1, of: 2});
  assert.equal(low.x, undefined);
});

test('test_ki_cov_ca16_card_shows_pr_steps_of_100_over_m_no_rank_text', () => {
  // m = 8 players in the pool: passing one teammate moves the PR by exactly 100 / 8.
  const it = v => ({key: 'avg', raw: v, estimate: v, range: [v - 0.01, v + 0.01]});
  const others = [0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50];
  const a = AC.prSummary(S, it(0.32), others, 0.35, true);
  const b = AC.prSummary(S, it(0.37), others, 0.35, true);
  assert.equal(a.poolN, 8);
  near(b.pr - a.pr, 100 / 8);
  // the batter card row is a PR bar in plain words, not a rank tier
  const html = AC.prRowHtml({key: 'avg', ...b});
  assert.match(html, /贏過隊上 <b class="pr-num">\d+<\/b> 成的人/);
  assert.doesNotMatch(html, /第 \d/);
});

test('test_ki_g84_k_pct_scored_bb_pct_ranked_on_radar_only', () => {
  assert.ok(AC.SCORED.includes('k_pct'));
  assert.ok(!AC.SCORED.includes('bb_pct'));
  const P = {tau2: 0.002, reliability: 0.9};
  const c = counts({pa: 40, ab: 36, h: 12, bb: 4, k: 6});
  assert.equal(AC.item('k_pct', c, {params: P, teamMean: 0.12}).scored, true);
  assert.equal(AC.item('bb_pct', c, {params: P, teamMean: 0.1}).scored, false);
  // BB% still gets a radar PR (WO-24 D1): the discipline axis reads bb_pct
  assert.equal(S.RADAR_AXES.find(a => a.key === 'discipline').field, 'bb_pct');
});

test('test_ki_g102_item_carries_raw_estimate_range_and_n', () => {
  // AVG 10/20 against a team .400 with tau2 .002: phi = .24/.002 - 1 = 119, estimate = (47.6 + 10) / 139.
  const it = AC.item('avg', counts({pa: 22, ab: 20, h: 10}), {params: {tau2: 0.002, reliability: 0.8}, teamMean: 0.4});
  near(it.raw, 0.5);
  near(it.estimate, 57.6 / 139, 1e-12);
  assert.equal(it.n, 20);
  assert.equal(it.unit, 'AB');
  assert.ok(it.range[0] < it.estimate && it.estimate < it.range[1]);
  assert.equal(it.rangeKind, 'shrunk');
});

test('test_ki_cov_cr1_22_raw_and_shrunk_both_kept_shrunk_between', () => {
  const it = AC.item('avg', counts({pa: 22, ab: 20, h: 10}), {params: {tau2: 0.002, reliability: 0.8}, teamMean: 0.4});
  // raw is not overwritten; the estimate sits between the raw value and the team mean
  assert.ok(it.raw > it.estimate && it.estimate > 0.4);
  // the PR is read from the shrunk estimate (prValue), the raw number stays for display
  assert.equal(AC.prValue(it), it.estimate);
  assert.equal(AC.prValue({raw: 0.3}), 0.3);
});

test('test_ki_g108_ability_score_20_to_80_team_average_50', () => {
  const P = {tau2: 0.002, reliability: 0.8};
  const avgPlayer = AC.item('avg', counts({pa: 22, ab: 20, h: 8}), {params: P, teamMean: 0.4});
  assert.equal(avgPlayer.score, 50);
  // 10/20: z = (57.6/139 - .4) / sqrt(.002) = 0.322 -> 53.2 -> 55 (steps of 5)
  assert.equal(AC.item('avg', counts({pa: 22, ab: 20, h: 10}), {params: P, teamMean: 0.4}).score, 55);
  const top = AC.item('avg', counts({pa: 200, ab: 200, h: 200}), {params: P, teamMean: 0.4});
  assert.equal(top.score, 80, 'capped at 80');
  for (const s of [avgPlayer.score, top.score]) assert.equal(s % 5, 0);
});

test('test_ki_g110_unscored_items_still_have_range_and_n', () => {
  // OBP: no score, but a range and n (shown in the tap-open layer)
  const rows = Array.from({length: 6}, (_, i) => ({gameId: `g${i}`, h: i % 3, bb: 1, ab: 3, sf: 0}));
  const c = counts({pa: 24, ab: 18, h: 6, bb: 6});
  const obp = AC.item('obp', c, {params: {tau2: 0.002, reliability: 0.8}, teamMean: 0.45, gameRows: rows});
  assert.equal(obp.scored, false);
  assert.equal(obp.n, 24);
  assert.ok(Array.isArray(obp.range) && obp.range[0] <= obp.raw && obp.raw <= obp.range[1]);
  // a player below the rank threshold: no score, still raw + n + range
  const un = AC.item('avg', counts({pa: 10, ab: 10, h: 4}), {params: {tau2: 0.002, reliability: 0.8}, teamMean: 0.4, qualified: false});
  assert.equal(un.score, null); assert.equal(un.unranked, true);
  near(un.raw, 0.4); assert.equal(un.n, 10); assert.ok(Array.isArray(un.range));
});

test('test_ki_g111_no_data_says_wu_zi_liao_not_dash', () => {
  const none = AC.item('avg', counts({pa: 0, ab: 0}), {});
  assert.equal(none.noData, true);
  assert.equal(none.text, '無資料');
  assert.equal(AC.fmt({digits: 3}, null), '無資料');
  const row = AC.prRowHtml({key: 'avg', state: 'no-data'});
  assert.match(row, /無資料/);
  assert.doesNotMatch(row, /[—–]/);
  assert.match(AC.prRowHtml({key: 'avg', state: 'unranked', pa: 7, need: T.batter.rankPa}), new RegExp(`還沒排（7／${T.batter.rankPa} 打席）`));
});

test('test_ki_algo_a6_obp_range_game_bootstrap_or_widened_wilson', () => {
  const game = (i, h, bb) => ({gameId: `g${i}`, h, bb, ab: 4, sf: 0});
  // 6 scorebook games: whole-game bootstrap
  const six = [game(1, 1, 0), game(2, 2, 1), game(3, 0, 0), game(4, 3, 1), game(5, 1, 0), game(6, 2, 0)];
  const r6 = AC.obpRange(six);
  assert.equal(r6.method, 'game-bootstrap');
  const on = 9 + 2, den = 24 + 2;
  assert.ok(r6.range[0] <= on / den && on / den <= r6.range[1]);
  // 4 games: Wilson widened by the design effect 1.28, so wider than plain Wilson
  const r4 = AC.obpRange(six.slice(0, 4));
  assert.equal(r4.method, 'wilson-deff');
  assert.equal(AC.OBP_DESIGN_EFFECT, 1.28);
  const w = AC.wilson(6 + 2, 16 + 2);
  assert.ok(r4.range[1] - r4.range[0] > w[1] - w[0]);
  // a paper season row is not a resampling game
  const paper = {id: 'paper_114', h: 20, bb: 5, ab: 60, sf: 0};
  assert.equal(AC.obpRange([...six.slice(0, 4), paper]).method, 'wilson-deff');
});

test('test_ki_algo_c6_iso_shrunk_with_normal_posterior', () => {
  const P = AP.items.iso;
  assert.ok(P.tau2 > 0 && P.unitVar > 0);
  // ISO 10/20 = .500 against a team .200: estimate = normal posterior with unitVar / AB and tau2
  const c = counts({pa: 21, ab: 20, h: 5, h2: 1, hr: 3});
  const it = AC.item('iso', c, {params: P, teamMean: 0.2});
  near(it.raw, 0.5);
  const want = AC.normalPosterior(0.5, P.unitVar / 20, 0.2, P.tau2);
  near(it.estimate, want.mean, 1e-12);
  assert.ok(it.estimate < 0.5 && it.estimate > 0.2);
  assert.ok(AC.SCORED.includes('iso'));
});

test('test_ki_algo_d3_self_compare_changed_only_without_overlap', () => {
  const season = (lo, hi, v, lowerIsBetter = false) => ({range: [lo, hi], raw: v, lowerIsBetter});
  assert.deepEqual(AC.selfCompare(season(0.30, 0.50, 0.40), season(0.35, 0.45, 0.40)), {changed: false, comparable: true, direction: null});
  assert.deepEqual(AC.selfCompare(season(0.50, 0.60, 0.55), season(0.30, 0.45, 0.38)), {changed: true, comparable: true, direction: 'better'});
  // K%: lower is better, so a higher season K% that does not overlap is worse
  assert.deepEqual(AC.selfCompare(season(0.20, 0.30, 0.25, true), season(0.05, 0.15, 0.10, true)), {changed: true, comparable: true, direction: 'worse'});
  assert.deepEqual(AC.selfCompare({noData: true}, season(0.3, 0.4, 0.35)), {changed: false, comparable: false});
});
