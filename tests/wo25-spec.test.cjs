// WO-25 G1: tests written before the change (failing-first). Tests marked {todo: 'WO-25 G2…'} fail on the current
// code (base 8e9b34d) and are expected to pass once G2a/G2b land; node:test reports a failing todo without failing
// the run, so `npm test` stays green until the director locks them at G1 acceptance. Unmarked tests guard numbers
// that must not move. Players are codes (P01...), never names. Root causes: out\WO-25\ROOT_CAUSE.md.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const LM = require('../lineup-model.js');
const AC = require('../ability-card.js');
const {extract, appContext, snapshotContext, pageLogs} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const G2A = {todo: 'WO-25 G2a (failing-first, G1)'};
const G2B = {todo: 'WO-29 (PO-126: lineup model moved out of WO-25 G2b; failing-first, G1)'};
const EXPECTED_FAIL = {todo: 'WO-25 item 51 A06: expected-fail, reported to the director (RC overstates runs)'};
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const code = g => `${g.date.slice(5)}#${g.id.slice(-4)}`;

// ---- hand-made scorebook game (same shape as tests/wo24-spec.test.cjs) ------------------------------------------
let seq = 0;
const pa = (batter, result, extra = {}) => ({playId: `p${++seq}`, batterName: batter, result, runsScored: 0, ...extra});
const evt = (type, extra = {}) => ({id: `e${++seq}`, type, runs: 0, ...extra});
function makeGame(id, date, ourPas, defEvents = [evt('GO', {outsAdded: 1})], extra = {}) {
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
function insights(ctx, logs) {
  ctx.allLogs = logs;
  ctx.window = ctx;
  ctx.siteHooks = {after() {}};
  ctx.StatsWeights = require('../stats-weights.js');
  ctx.document = {getElementById: () => null, querySelectorAll: () => []};
  try { vm.runInContext(read('team-insights.js'), ctx); } catch (e) { /* init touches the page; the API is set first */ }
  return ctx.teamInsights;
}
let snapCache = null;
function snapshot() {
  if (snapCache) return snapCache;
  const {snap, logs} = snapshotContext();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat}});
  snapCache = {snap, logs, ti: insights(ctx, logs), ctx};
  return snapCache;
}

// ================================================================================================
// 甲 calculation fixes (G2a)
// ================================================================================================
test('[spec] item 1 B34: gameSummary counts DP from the plays, so the batter who hit into it loses MVP score', () => {
  const g = makeGame('g_dp', '2026-12-05', [
    pa('P01', '1H'), pa('P01', 'GO', {outsAdded: 1}), pa('P02', '1H'), pa('P02', 'DP', {outsAdded: 2})
  ], undefined, {finalScore: {us: 1, opp: 0}});
  g.innings[0].runs = 1;
  const ctx = appContext({games: [g], official: OFFICIAL, extra: {isInningOurBat}});
  const ti = insights(ctx, pageLogs(ctx, []));
  const rows = ti.gameSummary(g).rows;
  const p1 = rows.find(r => r.name === 'P01'), p2 = rows.find(r => r.name === 'P02');
  assert.equal(p2.dp, 1, 'gameSummary row carries dp from the DP result code');
  assert.ok(ti.mvpScore(p2, 0.3) < ti.mvpScore(p1, 0.3), 'same line, one DP more -> lower score');
});

test('[spec] item 2 B30: the pitcher totals skip the game excluded from stats, like the batter side', () => {
  const {snap} = snapshot();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat,
    document: {getElementById: () => null}}});
  ctx.window = ctx;
  ctx.baselinePitchingStats = []; // app-pitching.js top-level constant (always empty)
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  const list = ctx.getAggregatedPitcherStats();
  const bf = name => (list.find(p => p.name === name) || {tbf: 0}).tbf;
  assert.equal(bf('P09'), 55);
  assert.equal(bf('P12'), 54);
  assert.equal(bf('P14'), 14);
  assert.equal(bf('P02'), 0, 'P02 pitched only in the excluded practice game 10-16#d2d4');
});

test('[spec] item 3 A21: one school-year start (09-16) in the date ranges', () => {
  assert.ok(!/2025-09-01/.test(read('app-stats.js')), '114 學年 starts 2025-09-16 like the other years');
});
test('item 3 A21 guard: seasonOf boundaries 8/31, 9/1, 9/15, 9/16', () => {
  assert.equal(AC.seasonOf('2026-08-31'), AC.seasonOf('2026-09-15'));
  assert.equal(AC.seasonOf('2026-09-01'), AC.seasonOf('2026-09-15'));
  assert.notEqual(AC.seasonOf('2026-09-15'), AC.seasonOf('2026-09-16'));
});

test('[spec] item 4 B24: FC and E do not extend an on-base streak (game-analysis uses hits + BB only)', () => {
  const line = read('game-analysis.js').split('\n').find(l => /const REACH\s*=/.test(l)) || '';
  assert.ok(!/'FC'|'E'/.test(line), `REACH: ${line.trim()}`);
});

test('[spec] item 5a: the sign of 近況 diff matches the two numbers the card shows (P02, P14)', () => {
  const {ti, logs} = snapshot();
  for (const name of ['P02', 'P14']) {
    const f = ti.form(ti.playerGames(name, logs));
    assert.ok(f.diff > 0, `${name} is shown as 近況較佳`);
    assert.ok(f.recent.ops > f.season.ops, `${name}: recent ${f.recent.ops} must exceed the shown period OPS ${f.season.ops}`);
  }
});
test('[spec] item 5b: the game-log cumulative OPS and the sparkline end on the same value (P02, P14)', () => {
  const {ti, logs} = snapshot();
  for (const name of ['P02', 'P14']) {
    const games = ti.playerGames(name, logs);
    const f = ti.form(games);
    const tableLast = games[games.length - 1].toDate.ops;
    // WO-31 R-M09: the card's 逐場合計 (f.season) is the value the table and the sparkline end on; f.base is now the
    // 近況 baseline (games before the last 5), so it is checked against the cumulative line at that game instead.
    assert.ok(Math.abs(tableLast - f.season.ops) < 1e-9, `${name}: table ${tableLast} vs sparkline ${f.season.ops}`);
    const played = games.filter(g => !g.summary);
    assert.ok(played.length > 5, `${name} has more than 5 games`);
    const atBefore = played[played.length - 6].toDate.ops;
    assert.ok(Math.abs(atBefore - f.base.ops) < 1e-9, `${name}: 近況 baseline ${f.base.ops} = cumulative before the last 5 ${atBefore}`);
  }
});

// WO-31 (SWEEP-A24 explanation): the WO-25 guard recounted hits without leaving runner outs out, so it saw no difference
// and team-records.js kept reading the stored counter. Runner outs stored as 1H (play_runner_*) are not hits: the stored
// counter is 6 hits too high in five 09-20 halves, and every display recounts from the plays (team-records halfHits).
test('item 6 A24 guard (corrected in WO-31): innings[].hits vs hits recounted without runner outs', () => {
  const {snap} = snapshot();
  const HITS = new Set(['1H', '2H', '3H', 'HR']);
  const diff = [];
  for (const g of snap.games) for (const inn of g.innings || []) {
    if (!isInningOurBat(g.ourRole, inn.topBottom)) continue;
    const n = (inn.plateAppearances || []).filter(p => HITS.has(p.result) && !S.isRunnerOutRecord(p)).length;
    if ((inn.hits || 0) !== n) diff.push(`${code(g)} ${inn.inningNum} +${(inn.hits || 0) - n}`);
  }
  assert.deepEqual(diff, ['09-20#4922 1 +2', '09-20#4922 3 +1', '09-20#4922 4 +1', '09-20#2378 2 +1', '09-20#2378 4 +1']);
  assert.match(read('team-records.js'), /hits \+= halfHits\(inn\)/, 'team records recount from the plays');
});
test('[spec] item 6 A24: the player video skips games excluded from stats', () => {
  assert.ok(/excludedFromLogs/.test(read('spray3d.js')), 'spray3d collectPlays checks excludedFromLogs');
});

test('item 7 B36 guard: 09-19/09-20 strikeouts read back as 3 foul + 9 swinging, 0 unclassified', () => {
  const {logs} = snapshot();
  const rows = logs.filter(l => /^2026-09-(19|20)/.test(l.date || '') && l.gameId);
  const sum = k => rows.reduce((a, l) => a + (+l[k] || 0), 0);
  assert.equal(sum('k'), 12);
  assert.equal(sum('k_foul'), 3);
  assert.equal(sum('k') - sum('k_foul'), 9);
});

test('[spec] item 8 B04: same-day games follow the first event time (12-06: 5d96 before 861a)', () => {
  const {ti, logs} = snapshot();
  const keys = ti.playerGames('P01', logs).filter(g => g.date === '2026-12-06').map(g => String(g.key).slice(-4));
  // R72 (WO-25 G2a): copy the vm-realm array into this realm; deepStrictEqual compares prototypes. Expected value unchanged.
  assert.deepEqual([...keys], ['5d96', '861a']);
});

test('[spec] item 10 C09: GO/AO never shows the ground-ball count as a ratio when there are no fly outs', () => {
  for (const f of ['app-stats.js', 'app-review.js']) assert.ok(!/:\s*gbCount\.toFixed\(2\)/.test(read(f)), f);
});

// ================================================================================================
// 丙 radar axes, 丁 pitchers (G2a)
// ================================================================================================
test('[spec] item 26: radar axes are one shared list without wOBA/AVG/SLG/OBP (formula parts of another axis)', () => {
  const src = read('app-stats.js');
  assert.ok(!/'進攻產出 \(wOBA\)'/.test(src), 'wOBA is the card total, not an axis');
  assert.ok(!/'擊球率 \(AVG\)'/.test(src), 'AVG ≈ (1−K%)·BABIP is not an axis');
});

const wilson = (k, n, z) => {
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [c - h, c + h];
};
test('item 27 guard: Wilson hand check against PITCHER_FOCUS §3 (n=55)', () => {
  const pct = ([a, b]) => [Math.round(a * 1000) / 10, Math.round(b * 1000) / 10];
  assert.deepEqual(pct(wilson(2, 55, 1.96)), [1, 12.3]);
  assert.deepEqual(pct(wilson(2, 55, 1)), [1.8, 7.1]);
  assert.deepEqual(pct(wilson(6, 55, 1.96)), [5.1, 21.8]);
});
test('[spec] item 27: pitcher ranking uses only BB/BF and K/BF, with Wilson intervals; one more walk is never better', () => {
  assert.equal(typeof S.wilson, 'function', 'StatsCore.wilson');
  assert.deepEqual(S.wilson(2, 55, 0.95).map(v => Math.round(v * 1000) / 10), [1, 12.3]);
  assert.equal(typeof S.pitcherRankInputs, 'function', 'StatsCore.pitcherRankInputs');
  const a = S.pitcherRankInputs({bf: 50, bb: 5, k: 5}), b = S.pitcherRankInputs({bf: 51, bb: 6, k: 5});
  assert.deepEqual(Object.keys(a.rankBy).sort(), ['bbRate', 'kRate']);
  assert.ok(b.rankBy.bbRate > a.rankBy.bbRate);
});
test('[spec] item 15 B12/C26: strikeout split ratio only from 10 K, counts always', () => {
  assert.equal(typeof S.kSplit, 'function', 'StatsCore.kSplit');
  assert.equal(S.kSplit(9, 3, 6).ratioEligible, false);
  assert.equal(S.kSplit(10, 3, 7).ratioEligible, true);
  assert.deepEqual([S.kSplit(9, 3, 6).foul, S.kSplit(9, 3, 6).swing], [3, 6]);
});
test('item 34 guard: the MVP object carries no RBI field', () => {
  const {snap, ti, ctx} = snapshot();
  for (const g of snap.games) {
    const mvp = ti.gameMvp(g, ctx.buildGameLogs(g));
    if (mvp) assert.doesNotMatch(JSON.stringify(mvp), /"rbi"/i, code(g));
  }
});

// ================================================================================================
// 己 lineup model (G2b)
// ================================================================================================
test('[spec] item 35 R69: estimatePriorPa uses G−1 and N − Σn²/N (DerSimonian–Laird)', G2B, () => {
  // 10 hitters, 40 PA each, walk counts spread so the talent variance is positive.
  const bbs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const players = bbs.map((bb, i) => ({name: `P${String(i + 1).padStart(2, '0')}`, pa: 40, bb, k: 4, h: 10, h2: 2, h3: 0, hr: 0}));
  const N = 400, G = 10, p = bbs.reduce((a, b) => a + b) / N;
  const Q = bbs.reduce((a, b) => a + 40 * (b / 40 - p) ** 2, 0);
  const tau2 = (Q - (G - 1) * p * (1 - p)) / (N - (G * 40 * 40) / N);
  const want = Math.min(120, Math.max(20, p * (1 - p) / tau2));
  assert.ok(Math.abs(LM.estimatePriorPa(players).bb - want) < 1e-6, `bb prior ${LM.estimatePriorPa(players).bb} vs ${want}`);
});
test('[spec] item 35 C28: the lineup model and the ability card share one new-player shift constant', G2B, () => {
  assert.equal(LM.NEW_PLAYER_SHIFT, AC.NEW_PLAYER_SHIFT);
});

// ================================================================================================
// 辛 PO-119 items (G2a)
// ================================================================================================
test('[spec] item 51 A06: team weighted runs created equals the actual run rate (±15 %) on score-recorded games', EXPECTED_FAIL, () => {
  const {snap, logs, ctx} = snapshot();
  const ids = new Set(snap.games.filter(g => ctx.isGameScoreRecorded(g) && !g.excludedFromLogs).map(g => g.id));
  const rows = logs.filter(l => ids.has(l.gameId));
  const s = k => rows.reduce((a, l) => a + (+l[k] || 0), 0);
  const tb = s('h') + s('h2') + 2 * s('h3') + 3 * s('hr');
  const rc = (s('h') + s('bb')) * tb / (s('ab') + s('bb'));
  const runs = snap.games.filter(g => ids.has(g.id)).reduce((a, g) => a + g.finalScore.us, 0);
  assert.ok(Math.abs(rc / runs - 1) <= 0.15, `RC ${rc.toFixed(1)} vs runs ${runs}`);
});
test('[spec] item 50: the data gate lists every gated metric with threshold, count and WAIT/READY/BLOCKED', () => {
  const file = path.join(root, 'scripts', 'data-gate.cjs');
  assert.ok(fs.existsSync(file), 'scripts/data-gate.cjs');
  const gate = require(file);
  const ids = gate.list({snapshot: true}).map(r => r.id);
  // R72 (G2a_VERDICT, G3 item 1, director-authorised): C9 (得點圈) moved to WO-30 research and C12 (被長打) was deleted
  // under PO-125, so both rows left the WO-25 gate; C07 (QAB vs OBP watch row) joined it.
  for (const id of ['A29', 'C03', 'C11', 'C06', 'C01', 'C10', 'B14', 'A12', 'C05', 'K-17', 'C2', 'C3', 'C07', 'C13'])
    assert.ok(ids.includes(id), `data gate row ${id}`);
  assert.equal(gate.status({threshold: 25, count: 25}), 'READY');
  assert.equal(gate.status({threshold: 25, count: 24}), 'WAIT');
});
