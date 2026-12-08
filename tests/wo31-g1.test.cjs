// WO-31 G1 (round-3 research fixes, PO-159 / PO-161): one or more tests per item. Players are codes (P01...), never
// names. Numbers are read on the anonymous test snapshot (tests/fixtures/stats-snapshot, origin/data a6380552).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const AC = require('../ability-card.js');
const {extract, appContext, loadSnapshot, pageLogs} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const code = g => `${g.date.slice(5)}#${g.id.slice(-4)}`;
const clone = v => JSON.parse(JSON.stringify(v));
const RECENT = ['12-06#861a', '12-06#5d96', '12-05#e14c', '12-05#b942'];

// The page context with team-insights.js and team-records.js loaded on the given games and stored logs.
function page(games, storedLogs, official, extra = {}) {
  const ctx = appContext({games, official, extra: {isInningOurBat, ...extra}});
  const logs = pageLogs(ctx, storedLogs);
  ctx.allLogs = logs;
  ctx.window = ctx;
  ctx.siteHooks = {after() {}};
  ctx.StatsWeights = require('../stats-weights.js');
  ctx.document = {getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}};
  ctx.addEventListener = () => {};
  ctx.getFilteredLogs = ctx.getFilteredLogs || (() => logs);
  ctx.JERSEY_TO_NAME = Object.fromEntries((official || []).map((n, i) => [i + 1, n]));
  ctx.isOfficialTeamPlayer = () => true;
  const quiet = console.error;
  console.error = () => {};
  try {
    try { vm.runInContext(read('team-insights.js'), ctx); } catch (e) { /* init touches the page; the API is set first */ }
    vm.runInContext(read('team-records.js'), ctx);
  } finally { console.error = quiet; }
  return {ctx, logs, ti: ctx.teamInsights, tr: ctx.teamRecords};
}
let snapPage = null;
const snapshot = () => {
  if (snapPage) return snapPage;
  const snap = loadSnapshot();
  snapPage = {snap, ...page(snap.games, snap.logs, snap.meta.officialCodes)};
  return snapPage;
};
const record = (tr, key) => tr.teamGameRecords().find(r => r.key === key);

// ================================================================================================ R-M01
test('R-M01: 單場安打 is recounted from the plays without runner outs: 13 on 12-05#b942 (was 16 on 09-20)', () => {
  const {tr} = snapshot();
  const r = record(tr, '單場安打');
  assert.equal(r.value, 13);
  assert.equal(code(r.game), '12-05#b942');
});
test('R-M01: halfHits leaves old-format runner outs out and keeps the counter only for a half without plays', () => {
  const {tr} = snapshot();
  const inn = {hits: 3, plateAppearances: [
    {playId: 'p1', result: '1H'}, {playId: 'play_runner_7', result: '1H'}, {playId: 'p3', result: 'RUNNER_OUT'},
    {playId: 'p4', result: '2H', isRunnerOut: true}, {playId: 'p5', result: 'HR'}]};
  assert.equal(tr.halfHits(inn), 2);
  assert.equal(tr.halfHits({hits: '4', plateAppearances: []}), 4, 'counter-only half (K-04: text read as a number)');
});
test('R-M01: a game switched off from the stats is not a team game record', () => {
  const snap = loadSnapshot();
  const games = clone(snap.games);
  const big = clone(games.find(g => code(g) === '12-05#b942'));
  big.id = 'game_20261207_excluded_test'; big.date = '2026-12-07'; big.excludedFromLogs = true;
  for (const inn of big.innings) for (const p of inn.plateAppearances || []) if (p.result === 'GO') p.result = '1H';
  games.push(big);
  const {tr} = page(games, snap.logs, snap.meta.officialCodes);
  assert.equal(code(record(tr, '單場安打').game), '12-05#b942');
  assert.equal(record(tr, '單場安打').value, 13);
});
test('R-M01 / PO-159: 單局得分 reads half totals only from games whose halves add up to the final', () => {
  const {tr, snap} = snapshot();
  const r = record(tr, '單局得分');
  assert.equal(r.value, 5);
  // R-S05: 5 runs twice (12-05#b942 6上, 12-06#5d96 4下); the first game to reach it holds the record
  assert.equal(code(r.game), '12-05#b942');
  assert.equal(r.tied, 2);
  assert.match(r.note, /並列 2 場/);
  assert.ok(S.halfTotalsTrusted(r.game, isInningOurBat));
  const trusted = snap.games.filter(g => S.halfTotalsTrusted(g, isInningOurBat)).map(code).sort();
  assert.deepEqual(trusted, RECENT.slice().sort(), 'only the four recent games have trusted half totals');
});

// ================================================================================================ R-M06
test('R-M06: each of the four recent games has exactly one of our halves whose per-PA runs do not add up', () => {
  const {snap} = snapshot();
  const flagged = {};
  for (const g of snap.games) {
    const ours = S.halfPlayTrust(g, isInningOurBat).filter(h => h.side === 'us');
    if (ours.length) flagged[code(g)] = ours.map(h => `${h.inning}${h.topBottom === 'top' ? '上' : '下'}:${h.issues.map(i => i.code).join(',')}`);
  }
  assert.deepEqual(flagged['12-06#861a'], ['4上:no-runner,runs-exceed']);
  assert.deepEqual(flagged['12-06#5d96'], ['4下:bases-overflow,bases-overflow,runs-exceed,sf-no-run']);
  assert.deepEqual(flagged['12-05#e14c'], ['2下:after-third-out']);
  assert.deepEqual(flagged['12-05#b942'], ['6上:runs-exceed,runs-exceed']);
  for (const g of snap.games.filter(x => x.date < '2026-10-01')) assert.equal(S.halfPlayTrust(g, isInningOurBat).length, 0, code(g));
});
test('R-M06: a clean half is trusted; a run after the third out is not', () => {
  const g = {id: 'g', date: '2026-12-07', ourRole: '先攻', finalScore: {us: 1, opp: 0}, innings: [
    {inningNum: 1, topBottom: 'top', runs: 1, plateAppearances: [
      {playId: 'a', result: '1H', runsScored: 0, outsAdded: 0}, {playId: 'b', result: '2H', runsScored: 1, outsAdded: 0},
      {playId: 'c', result: 'GO', outsAdded: 1}, {playId: 'd', result: 'FO', outsAdded: 1}, {playId: 'e', result: 'K', outsAdded: 1}]},
    {inningNum: 1, topBottom: 'bottom', runs: 0, defensiveEvents: [{type: 'GO', outsAdded: 1}, {type: 'FO', outsAdded: 1}, {type: 'K', outsAdded: 1}]}]};
  assert.ok(S.playRunsTrusted(g, g.innings[0], isInningOurBat));
  const bad = clone(g);
  bad.innings[0].plateAppearances.push({playId: 'f', result: '1H', runsScored: 0});
  bad.innings[0].plateAppearances[1].runsScored = 0;
  bad.innings[0].plateAppearances[5].runsScored = 1;
  assert.ok(!S.playRunsTrusted(bad, bad.innings[0], isInningOurBat));
});
test('R-M06: 賽事分析 keeps the half total but drops the per-PA runs of a flagged half (key moments too)', () => {
  const {snap} = snapshot();
  const window = {siteHooks: {after() {}}};
  const ctx = vm.createContext({window, StatsCore: S, document: {getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}},
    console, isGameScoreRecorded: () => true, isInningOurBat});
  vm.runInContext(read('game-analysis.js'), ctx);
  const g = snap.games.find(x => code(x) === '12-06#861a');
  const a = window.gameAnalysis.analyse(g);
  const half = a.halves.find(h => h.num === 4 && h.half === 'top');
  assert.equal(half.playsTrusted, false);
  assert.equal(half.runs, Number(g.innings.find(i => i.inningNum === 4 && i.topBottom === 'top').runs), 'the half total stays');
  const halfPlays = a.plays.filter(p => half.pas.some(x => x.playId === p.playId));
  assert.ok(halfPlays.length > 0 && halfPlays.every(p => p.runsTrusted === false));
  assert.ok(a.plays.filter(p => !halfPlays.includes(p)).every(p => p.runsTrusted === true), 'other halves keep their per-PA runs');
  const moments = window.gameAnalysis.keyMoments(a).find(m => m.title === '有得分的打席');
  const flaggedScorers = a.batting.filter(p => p.inning === 4 && p.runsTrusted === false && Number(p.runsScored) > 0);
  if (moments) for (const p of flaggedScorers) assert.ok(!moments.text.includes(`第 4 局`), `${p.batterName} 4th inning run not listed`);
  assert.match(read('game-analysis.js'), /data-plays-untrusted/);
  assert.match(read('app-review.js'), /data-plays-untrusted/);
});
test('R-M06 / PO-159: the MVP does not move when the per-PA runs of a game change', () => {
  const {snap} = snapshot();
  for (const id of RECENT) {
    const games = clone(snap.games);
    const before = page(snap.games, snap.logs, snap.meta.officialCodes).ti;
    const g0 = snap.games.find(x => code(x) === id);
    const g1 = games.find(x => code(x) === id);
    for (const inn of g1.innings) for (const p of inn.plateAppearances || []) p.runsScored = 0;
    const after = page(games, snap.logs, snap.meta.officialCodes).ti;
    const m0 = before.gameMvp(g0, before.gameSummary(g0).rows), m1 = after.gameMvp(g1, after.gameSummary(g1).rows);
    assert.equal(m1 && m1.name, m0 && m0.name, id);
  }
});

// ================================================================================================ R-M05 (drift)
test('R-M05: the MVP pre-game baseline reads every earlier game, whatever the header date filter', () => {
  const snap = loadSnapshot();
  const runWith = from => {
    const p = page(snap.games, snap.logs, snap.meta.officialCodes);
    // getAnalysisLogs honours {allDates: true} the way app-stats.js does; otherwise it applies the header filter.
    p.ctx.getAnalysisLogs = opts => (opts && opts.allDates ? p.logs : p.logs.filter(l => !from || String(l.date) >= from));
    return p.ti;
  };
  const all = runWith(''), narrow = runWith('2026-12-01');
  for (const id of RECENT) {
    const g = snap.games.find(x => code(x) === id);
    assert.equal(narrow.teamWobaBaseline(g), all.teamWobaBaseline(g), id);
    const a = all.gameMvp(g, all.gameSummary(g).rows), b = narrow.gameMvp(g, narrow.gameSummary(g).rows);
    assert.equal(b && b.name, a && a.name, id);
  }
  assert.match(read('app-stats.js'), /function getFilteredLogs\(opts\)[\s\S]{0,300}allDates/);
});

// ================================================================================================ R-M07
test('R-M07: the research scripts use StatsCore.isRunnerOutRecord (RUNNER_OUT, play_runner_*)', () => {
  for (const f of ['scripts/research-rerun.cjs', 'scripts/data-gate.cjs']) {
    const src = read(f);
    assert.match(src, /const isRunnerOut = S\.isRunnerOutRecord/, f);
    assert.doesNotMatch(src, /p\.result === 'RO'/, f);
  }
});
test('R-M07: the data gate rebuilds scorebook log rows from the games (no stale stored row) and never defaults to the test data', () => {
  const gate = require('../scripts/data-gate.cjs');
  const snap = loadSnapshot();
  const data = gate.loadData({snapshot: true});
  const stale = snap.logs.filter(l => String(l.id || '').startsWith('log_game_') && String(l.gameId || '').endsWith('4922'));
  const fresh = data.logs.filter(l => String(l.gameId || '').endsWith('4922'));
  const h = list => list.reduce((a, l) => a + (Number(l.h) || 0), 0);
  assert.ok(h(stale) > h(fresh), `stored 09-20#4922 rows carry runner outs as hits (${h(stale)} vs ${h(fresh)})`);
  const manual = snap.logs.filter(l => l.id && !l.id.startsWith('log_game_') && !l.id.startsWith('log_auto_'));
  for (const l of manual) assert.ok(data.logs.includes(l) || data.logs.some(x => x.id === l.id), 'paper / manual rows are kept');
  const src = read('scripts/data-gate.cjs');
  assert.match(src, /else if \(opts\.snapshot\)/);
  assert.match(src, /git', \['show', `origin\/data:/, 'the default reads origin/data read-only');
});
test('R-M07: C06 ICC on the rebuilt logs is .132 on the snapshot; C11 batter level uses trusted halves only', () => {
  const rr = require('../scripts/research-rerun.cjs');
  const gate = require('../scripts/data-gate.cjs');
  const out = rr.run(gate.loadData({snapshot: true}));
  assert.equal(out.C06.icc, 0.117, 'snapshot a6380552 (live 05e9c7c: .183 -> .132)');
  assert.equal(out.C11.batter.games, 4, 'games whose halves add up to the final');
  assert.match(out.C11.batter.measure, /球隊得分/);
});

// ================================================================================================ R-M10
test('R-M10: a rate leaderboard of 5 qualified players gives no places; 6 does; counting boards always do', () => {
  const ctx = vm.createContext({StatsCore: S});
  vm.runInContext(extract('leaderboardSmallPool'), ctx);
  assert.equal(S.MIN_POOL, 6);
  assert.equal(ctx.leaderboardSmallPool(false, 5), true);
  assert.equal(ctx.leaderboardSmallPool(false, 6), false);
  assert.equal(ctx.leaderboardSmallPool(true, 5), false);
  assert.equal(ctx.leaderboardSmallPool(false, 0), false);
});
test('R-M10: direction shares wait for 50 balls in play (49 waits, 50 is ranked), as the profile line does', () => {
  const line = read('app-stats.js').split(/\r?\n/).find(l => l.includes('const LEADERBOARD_WAIT = Object.freeze('));
  const WAIT = vm.runInNewContext(line.replace(/^\s*const LEADERBOARD_WAIT = /, '(').replace(/;\s*$/, ')'));
  for (const k of ['pull_pct', 'cent_pct', 'oppo_pct']) assert.equal(WAIT[k], 'rate', k);
  const TB = require('../stats-thresholds.js').batter;
  assert.equal(TB.rateBip, 50);
  assert.equal(S.rateEligible(49, TB.rateBip), false);
  assert.equal(S.rateEligible(50, TB.rateBip), true);
});
test('R-M10: the ability card gives no rank range below 6 ranked teammates', () => {
  assert.match(read('app-stats.js'), /pool\.length >= StatsCore\.MIN_POOL \? A\.rankIntervals\(entries\)\[name\] : null/);
});

// ================================================================================================ R-M11
test('R-M11: attendance counts 9 games (10-16 is switched off from the stats)', () => {
  const {ti} = snapshot();
  assert.equal(ti.attendance().games, 9);
});
test('R-M11: 比分未確認 and the spray charts skip games switched off from the stats', () => {
  assert.match(read('team-insights.js'), /const unconfirmed = [^\n]*!statsExcluded\(g\)/);
  const stats = read('app-stats.js');
  assert.ok((stats.match(/if \(isStatsExcludedGame\((g|game)\)\) return; \/\/ WO-31 R-M11/g) || []).length >= 3, 'three spray loops');
});
test('R-M11: the two 12-06 games are in play order in the pitcher lines (5d96 before 861a)', () => {
  const {snap} = snapshot();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat, document: {getElementById: () => null}}});
  ctx.window = ctx;
  ctx.baselinePitchingStats = [];
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  const p12 = ctx.getAggregatedPitcherStats().find(p => p.name === 'P12');
  const order = p12.gameLines.slice().sort(S.compareGameOrder).map(l => `${l.date.slice(5)}#${l.key.slice(-4)}`);
  assert.deepEqual(order, ['12-05#e14c', '12-06#5d96', '12-06#861a']);
});
test('R-M11: the ability card 「最近」 list skips season-summary rows and rows without PA', () => {
  const src = read('app-stats.js');
  assert.match(src, /const singleGame = r => !summaryTag\(r\.tag\) && Number\(r\.pa\) > 0;/);
  assert.match(src, /mine\.filter\(singleGame\)\.sort/);
});

// ================================================================================================ R-M16
test('R-M16: a new player starts 5 % worse than the team value in the worse direction (positive values unchanged)', () => {
  const params = {tau2: 0.002, unitVar: 0.25, reliability: 0.8};
  const counts = {pa: 25, ab: 22, h: 6, h1: 4, h2: 1, h3: 0, hr: 1, bb: 3, sf: 0, k: 5, bip: 17};
  const avg = AC.item('avg', counts, {params, teamMean: 0.33, isNew: true}), avgOld = AC.item('avg', counts, {params, teamMean: 0.33, isNew: false});
  assert.ok(avg.estimate < avgOld.estimate, 'new player: lower AVG estimate');
  const kp = AC.item('k_pct', counts, {params: {tau2: 0.004, unitVar: 0.2, reliability: 0.8}, teamMean: 0.2, isNew: true});
  const kpOld = AC.item('k_pct', counts, {params: {tau2: 0.004, unitVar: 0.2, reliability: 0.8}, teamMean: 0.2, isNew: false});
  assert.ok(kp.estimate > kpOld.estimate, 'new player: higher K% estimate (lower is better)');
  assert.match(read('ability-card.js'), /m0 \+ worse \* Math\.abs\(m0\) \* NEW_PLAYER_SHIFT/);
});
test('R-M16: a PR range end is read among the others plus that end, the player counted once', () => {
  const others = [0.30, 0.31, 0.32, 0.34, 0.36, 0.38];
  const it = {raw: 0.33, range: [0.30, 0.37]};
  const out = AC.prSummary(S, it, others, 0.33, true);
  const pr = x => S.percentileRank(x, others.concat([x]), {inPool: true}).pr;
  assert.deepEqual(out.prRange, [pr(0.30), pr(0.37)].sort((a, b) => a - b));
});

// ================================================================================================ R-M18
test('R-M18: R/3 leaves out the runs and outs of a defensive half that cannot add up (10-31 1上: 4 runs, 0 outs)', () => {
  const {snap} = snapshot();
  const g = snap.games.find(x => code(x) === '10-31#eeaa');
  assert.ok(!S.playRunsTrusted(g, g.innings.find(i => i.inningNum === 1 && i.topBottom === 'top'), isInningOurBat));
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat, document: {getElementById: () => null}}});
  ctx.window = ctx;
  ctx.baselinePitchingStats = [];
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  const p09 = ctx.getAggregatedPitcherStats().find(p => p.name === 'P09');
  assert.equal(p09.runs, 12, 'the run total stays');
  assert.equal(p09.rateRuns, 8);
  assert.equal(p09.rateOuts, 30);
  assert.ok(Math.abs(p09.rPer3 - 0.8) < 1e-9, `R/3 ${p09.rPer3} (was 1.2)`);
});

// ================================================================================================ R-M21
test('R-M21: the custom chart r uses players with rankPa PA and both values present', () => {
  const src = read('app-stats.js');
  const body = src.match(/^function customChartPairs\([\s\S]*?^\}/m)[0];
  const ctx = vm.createContext({});
  vm.runInContext(body, ctx);
  const players = [{pa: 30, a: 0.3, b: 1}, {pa: 19, a: 0.4, b: 2}, {pa: 25, a: null, b: 3}, {pa: 40, a: '', b: 4}, {pa: 20, a: 0.2, b: 0}];
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.customChartPairs(players, 'a', 'b', 20))), [[0.3, 1], [0.2, 0]]);
  assert.match(src, /customChartPairs\(pList, xKey, yKey, STATS_THRESHOLDS\.batter\.rankPa\)/);
});

// ================================================================================================ R-M19 / R-M20 / R-M22
test('R-M19: estimated values are not written as 「幾分」; the contact formula is (AB − K) ÷ AB', () => {
  // index.html is checked with assert.ok (never match / doesNotMatch) so a failure never prints the page.
  const full = read('index.html');
  const html = full.split(/\r?\n/).filter(l => !l.includes('說法改前／改後：')).join('\n'); // the block quotes the old words
  const shell = read('app-shell.js'), stats = read('app-stats.js');
  for (const [f, t] of [['index.html', html], ['app-shell.js', shell], ['app-stats.js', stats]]) {
    assert.ok(!/大約能幫球隊拿幾分|估計能得幾分/.test(t), f);
  }
  assert.ok(/沒被三振的打數比例＝\(打數 − 三振\) ÷ 打數/.test(html), 'contact formula');
  assert.ok(!/沒被三振的打數比例 \(1 − K%\)/.test(html), 'old contact formula gone');
  // WO-31 G2 R-M04: renamed 保送換算值 and labelled 借用、相對出局 (still says it is not runs allowed).
  assert.ok(/保送換算值＝[^<]*相對值[^<]*不是實際失分/.test(html), 'walk conversion note');
  assert.ok(!/保送換算失分/.test(html.replace(/<details class="fl-algo" data-algo-change>[\s\S]*?<\/details>/g, '')), 'old 換算失分 name gone outside the history blocks');
  assert.ok(full.includes('說法改前／改後：'), 'PO-108 before/after block on the RC/3 card');
});
test('R-M20: the runs card says why there is no RISP average (base state is not recorded)', () => {
  assert.ok(/data-no-risp[^>]*>[\s\S]{0,80}為什麼沒有得點圈打擊率[\s\S]{0,60}不記當時壘上有沒有人/.test(read('index.html')), 'RISP note');
});
test('R-M22: K-18 reads the observed maximum on the snapshot (opp 9 in 12-05#e14c 3上; ours 5, twice)', () => {
  const {snap} = snapshot();
  const halves = [];
  for (const g of snap.games.filter(x => !x.excludedFromLogs)) for (const inn of g.innings || []) {
    halves.push({g: code(g), side: isInningOurBat(g.ourRole, inn.topBottom) ? 'us' : 'opp', half: `${inn.inningNum}${inn.topBottom === 'top' ? '上' : '下'}`, runs: Number(inn.runs) || 0});
  }
  const max = side => Math.max(...halves.filter(h => h.side === side).map(h => h.runs));
  assert.equal(max('opp'), 9);
  assert.deepEqual(halves.filter(h => h.runs === 9).map(h => `${h.g} ${h.half}`), ['12-05#e14c 3上']);
  assert.equal(max('us'), 5);
  assert.equal(halves.filter(h => h.side === 'us' && h.runs === 5).length, 2);
  const k18 = read('docs/KNOWN_ISSUES.md').split(/\r?\n/).find(l => l.includes('K-18'));
  assert.match(k18, /對手 9 分/);
  assert.match(k18, /我方 5 分（2 次/);
});

// ================================================================================================ R-S04
test('R-S04: gameSummary adds half runs as numbers (text runs do not join as strings)', () => {
  const {ti} = snapshot();
  const g = {id: 'g_txt', date: '2026-12-07', ourRole: '先攻', innings: [
    {inningNum: 1, topBottom: 'top', runs: '2', plateAppearances: []}, {inningNum: 1, topBottom: 'bottom', runs: '3', defensiveEvents: []}]};
  const s = ti.gameSummary(g);
  assert.equal(s.ourRuns[1], 2);
  assert.equal(s.oppRuns[1], 3);
});
test('R-S04: the shared award and the shared rank use one tie rule (equal at 2 decimals)', () => {
  const {ti, ctx} = snapshot();
  const recorded = ctx.isGameScoreRecorded;
  ctx.isGameScoreRecorded = () => true; // a made-up game without a score
  const row = (name, slot, o) => ({name, slot, pa: 3, ab: 3, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, kf: 0, dp: 0, ...o});
  const g = {id: 'g_tie', date: '2026-12-07', ourRole: '先攻', innings: []};
  // the same line twice: exactly equal scores; both share the award and the rank
  const m = ti.gameMvp(g, [row('P01', 1, {h: 2}), row('P02', 2, {h: 2}), row('P03', 3, {})]);
  ctx.isGameScoreRecorded = recorded;
  assert.deepEqual(m.tied.slice().sort(), ['P01', 'P02']);
  assert.ok(m.ranked.filter(r => m.tied.includes(r.name)).every(r => r.contributionRank === 1 && r.contributionTied));
  // on every snapshot game the award's tie list and the rank's tie flag agree
  const {snap} = snapshot();
  for (const x of snap.games) {
    const mv = ti.gameMvp(x, ti.gameSummary(x).rows);
    if (!mv) continue;
    const rankTied = mv.ranked.filter(r => r.contributionRank === 1).map(r => r.name).sort();
    assert.deepEqual(mv.tied.slice().sort(), rankTied, code(x));
  }
  assert.match(read('game-analysis.js'), /a\.mvp\.tied/, 'every co-MVP card is highlighted');
  assert.match(read('team-insights.js'), /mvp\.tied && mvp\.tied\.length \? mvp\.tied/, 'every co-MVP row on the share image');
});
test('R-S04: same-day order reads an edited game again (start cache keyed on the game object)', () => {
  const snap = loadSnapshot();
  const games = clone(snap.games);
  const p = page(games, snap.logs, snap.meta.officialCodes);
  const a = games.find(x => code(x) === '12-06#5d96'), b = games.find(x => code(x) === '12-06#861a');
  const order = () => p.ti.byGameOrder({date: a.date, key: a.id}, {date: b.date, key: b.id});
  assert.ok(order() < 0, '5d96 first');
  // a reload swaps in new objects; 5d96 now starts a day of milliseconds later than 861a
  const shift = clone(a);
  const later = S.gameStartMs(b) + 60000;
  for (const inn of shift.innings) for (const pa of inn.plateAppearances || []) if (/^play_\d+/.test(pa.playId)) pa.playId = pa.playId.replace(/^play_\d+/, m => `play_${Number(m.slice(5)) - S.gameStartMs(a) + later}`);
  for (const inn of shift.innings) for (const d of inn.defensiveEvents || []) if (/^def_\d+/.test(String(d.id || ''))) d.id = String(d.id).replace(/^def_\d+/, m => `def_${Number(m.slice(4)) - S.gameStartMs(a) + later}`);
  assert.ok(S.gameStartMs(shift) > S.gameStartMs(b), "the shifted copy starts later");
  p.ctx.allGames[p.ctx.allGames.indexOf(a)] = shift;
  assert.ok(order() > 0, 'the cache does not keep the old start');
});
test('R-S04: the compare page ranges read the same rows as the numbers beside them', () => {
  assert.match(read('app-stats.js'), /function compareRanges\(name\)[\s\S]{0,500}getFilteredLogs\(\)\.filter\(r => r\.name === name\)/);
});

// ================================================================================================ R-S01
test('R-S01: the wOBA scale 1.2 vs FanGraphs 2013 1.277 changes no MVP and no contribution order on the snapshot', () => {
  const snap = loadSnapshot();
  const W = require('../stats-weights.js');
  const run = scale => {
    const p = page(snap.games, snap.logs, snap.meta.officialCodes);
    p.ctx.StatsWeights = {...W, weightsFor: d => ({...W.weightsFor(d), scale})};
    p.ctx.isGameScoreRecorded = () => true; // compare every game's order, scored or not
    const out = {};
    for (const g of snap.games) {
      const m = p.ti.gameMvp(g, p.ti.gameSummary(g).rows);
      if (m) out[code(g)] = {mvp: m.tied.slice().sort().join('+'), order: m.ranked.map(r => `${r.name}:${r.contributionRank}`).join(',')};
    }
    return out;
  };
  const a = run(1.2), b = run(1.277);
  assert.ok(Object.keys(a).length >= 9, 'MVPs found');
  assert.deepEqual(b, a);
  // wOBA itself does not divide by the scale (only the MVP and the pitcher walk conversion read it)
  assert.ok(/scale: 1\.2, \/\/ wOBA points per run \(MLB 2013 wOBA scale 1\.277/.test(read('stats-weights.js')));
  assert.ok(read('index.html').includes('data-weights-scale-note'), 'the weights card says 1.2 is not the MLB value');
});

// ================================================================================================ R-S05 (storage invariants)
test('R-S05: splitting a paper season row into two rows changes no count, estimate or range', () => {
  const snap = loadSnapshot();
  const paper = snap.logs.filter(l => !/^log_(game|auto)_/.test(String(l.id || '')) && Number(l.pa) >= 10);
  assert.ok(paper.length > 0, 'paper season rows in the snapshot');
  for (const row of paper.slice(0, 5)) {
    const a = {...row, id: `${row.id}_a`}, b = {...row, id: `${row.id}_b`};
    for (const k of ['pa', 'ab', 'h1', 'h2', 'h3', 'hr', 'bb', 'sf', 'k']) { const v = Number(row[k]) || 0; a[k] = Math.floor(v / 2); b[k] = v - a[k]; }
    a.h = a.h1 + a.h2 + a.h3 + a.hr; b.h = Number(row.h) - a.h; // each part keeps H = 1B + 2B + 3B + HR
    const one = AC.addRow(AC.emptyCounts(), row, S);
    const two = AC.addRow(AC.addRow(AC.emptyCounts(), a, S), b, S);
    const round = o => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v)));
    assert.deepEqual(round(two), round(one), row.name);
    for (const key of ['avg', 'obp', 'k_pct', 'bb_pct']) assert.deepEqual(round(AC.item(key, two)), round(AC.item(key, one)), `${row.name} ${key}`);
    const ctx = appContext({games: [], official: snap.meta.officialCodes});
    const agg = rows => ctx.getAggregatedStats(rows).players.find(p => p.name === row.name);
    const p1 = agg([row]), p2 = agg([a, b]);
    for (const k of ['pa', 'ab', 'h', 'avg', 'obp', 'slg', 'woba', 'rc_3', 'bb_pct', 'k_pct']) assert.equal(round({v: p2[k]}).v, round({v: p1[k]}).v, `${row.name} ${k}`);
  }
});
test('R-S05: the order of games in the stored JSON changes no team result (records, attendance, MVP, pitcher order)', () => {
  const snap = loadSnapshot();
  const view = games => {
    const p = page(games, snap.logs, snap.meta.officialCodes);
    const mvp = {};
    for (const g of games) { const m = p.ti.gameMvp(g, p.ti.gameSummary(g).rows); mvp[code(g)] = m ? m.tied.slice().sort().join('+') : null; }
    const recs = p.tr.teamGameRecords().map(r => `${r.key}=${r.value}@${r.game ? code(r.game) : ''}`).sort();
    const lines = p.ti.playerGames('P12').map(x => x.key);
    return clone({mvp, recs, att: p.ti.attendance().games, lines}); // plain objects (vm arrays have another prototype)
  };
  const a = view(clone(snap.games)), b = view(clone(snap.games).reverse());
  for (const k of Object.keys(a)) assert.deepEqual(b[k], a[k], k);
});
