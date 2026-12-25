// WO-33 s2: regression tests for the rows WO-33 part 2 fixes or binds (D-KI-WO33). Each test is named
// test_ki_<row id>_<slug> after its KNOWN_ISSUES.md row. Players are codes (P01...), never names.
// Numbers pinned on the fixed snapshot (tests/fixtures) are the before/after tables of out\WO-33\s2\WO33S2_TASK_REPORT.md.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const S = require('../stats-core.js');
const A = require('../ability-card.js');
const SW = require('../stats-weights.js');
const {appContext, extract} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const near = (a, b, d = 1e-9, msg) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) < d, msg || `${a} != ${b}`);

let seq = 0;
const pa = (batter, result, extra = {}) => ({playId: `p${++seq}`, batterName: batter, result, runsScored: 0, ...extra});
const evt = (type, extra = {}) => ({id: `e${++seq}`, type, runs: 0, ...extra});
function makeGame(id, ourPas, {defEvents = [evt('GO', {outsAdded: 1})], us = null} = {}) {
  const usRuns = us ?? ourPas.reduce((a, p) => a + (p.runsScored || 0), 0);
  const oppRuns = defEvents.reduce((a, e) => a + (e.runs || 0), 0);
  return {
    id, date: '2026-10-01', ourRole: '先攻', opponent: 'T1', pitcherName: 'P01',
    lineup: [...new Set(ourPas.map(p => p.batterName))].map((name, i) => ({name, slot: i + 1})),
    innings: [
      {inningNum: 1, topBottom: 'top', runs: usRuns, hits: 0, plateAppearances: ourPas, defensiveEvents: []},
      {inningNum: 1, topBottom: 'bottom', runs: oppRuns, hits: 0, plateAppearances: [], defensiveEvents: defEvents}
    ],
    finalScore: {us: usRuns, opp: oppRuns}
  };
}
const OFFICIAL = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08'];
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const ctxFor = (games, extra = {}) => appContext({games, official: OFFICIAL, extra: {isInningOurBat, ...extra}});
const rowsOf = g => ctxFor([g]).buildGameLogs(g);
function insights(games, logs) {
  const ctx = ctxFor(games);
  ctx.allLogs = logs; ctx.getFilteredLogs = () => logs; ctx.window = ctx; ctx.siteHooks = {after() {}}; ctx.StatsWeights = SW;
  vm.runInContext(read('team-insights.js'), ctx);
  return ctx.teamInsights;
}
// One batter's game rows: h singles, d doubles, r homers, w walks, o outs, k strikeouts (each a scorebook game row).
const gameRow = (i, {h = 0, d = 0, r = 0, w = 0, o = 0, k = 0, sf = 0} = {}) => ({
  id: `log_game_g${i}_P01`, gameId: `g${i}`, name: 'P01', date: `2026-10-${String(i + 1).padStart(2, '0')}`,
  pa: h + d + r + w + o + k + sf, ab: h + d + r + o + k, h: h + d + r, h1: h, h2: d, h3: 0, hr: r, bb: w, sf, k});
// The research re-run as the data gate runs it (simulated / excluded games left out by run()).
const snapshotRun = () => require('../scripts/research-rerun.cjs').run(require('../scripts/data-gate.cjs').loadData({snapshot: true}));

// ---------------------------------------------------------------------------------------------- intervals (G79)
test('test_ki_g79_ops_range_whole_game_bootstrap', () => {
  const rows = [gameRow(1, {h: 2, o: 2}), gameRow(2, {d: 1, o: 3}), gameRow(3, {w: 1, o: 3}), gameRow(4, {h: 1, r: 1, o: 2}),
    gameRow(5, {o: 4}), gameRow(6, {h: 1, w: 1, k: 2})];
  const r = A.opsRange(rows, S);
  assert.equal(r.method, 'game-bootstrap');
  assert.equal(r.games, 6);
  const c = rows.reduce((acc, x) => A.addRow(acc, x, S), A.emptyCounts());
  const ops = (c.h + c.bb) / (c.ab + c.bb + c.sf) + (c.h + c.h2 + 2 * c.h3 + 3 * c.hr) / c.ab;
  near(r.value, ops, 1e-12, 'point value = OBP + SLG of the totals');
  assert.ok(r.range[0] <= r.value && r.value <= r.range[1], 'the range holds the point value');
  assert.deepEqual(A.opsRange(rows, S), r, 'seeded: same rows -> same range');
  // A paper row (season summary) is added to every draw, never resampled, and is not a game.
  const paper = {id: 'log_paper_1', name: 'P01', pa: 20, ab: 18, h: 6, h1: 5, h2: 1, h3: 0, hr: 0, bb: 2, sf: 0, k: 3};
  const withPaper = A.opsRange([...rows, paper], S);
  assert.equal(withPaper.games, 6);
  const cp = [...rows, paper].reduce((acc, x) => A.addRow(acc, x, S), A.emptyCounts());
  near(withPaper.value, (cp.h + cp.bb) / (cp.ab + cp.bb + cp.sf) + (cp.h + cp.h2 + 2 * cp.h3 + 3 * cp.hr) / cp.ab, 1e-12);
  assert.ok(withPaper.range[0] <= withPaper.value && withPaper.value <= withPaper.range[1], 'the paper row is in every draw');
  // Under 5 game rows: no range (only the value); unknown hit types: no OPS at all (like SLG, G95).
  const few = A.opsRange(rows.slice(0, 4), S);
  assert.equal(few.range, null);
  assert.equal(few.method, 'too-few-games');
  assert.equal(A.opsRange([{id: 'log_game_x', gameId: 'x', name: 'P01', pa: 4, ab: 4, h: 2, k: 0}], S), null);
});

test('test_ki_cov_ca11_slg_iso_keep_event_range_ops_by_game', () => {
  // ROOT_CAUSE_ROUND2 A6: SLG shows no between-game correlation (deff 0.94) -> SLG/ISO keep the event-distribution
  // (normal) range (PO-99); OBP does (deff 1.28) -> OBP and OPS are resampled by game.
  assert.equal(A.ITEMS.slg.kind, 'normal');
  assert.ok(!A.ITEMS.slg.bootstrap && !A.ITEMS.iso.bootstrap);
  assert.equal(A.ITEMS.obp.bootstrap, true);
  // Few homers: the count is returned with the range (G79 「HR ≤2 支主導」 has no numeric rule; the page decides).
  const rows = [1, 2, 3, 4, 5].map(i => gameRow(i, {h: 1, o: 3, r: i === 3 ? 1 : 0}));
  const r = A.opsRange(rows, S);
  assert.equal(r.hr, 1);
  assert.equal(r.fewHr, true);
  assert.equal(A.opsRange([1, 2, 3, 4, 5].map(i => gameRow(i, {h: 1, o: 3})), S).fewHr, false);
});

test('test_ki_algo_c4_babip_range', () => {
  // BABIP = (H - HR) / (AB - K - HR + SF); range by game from 5 games, Wilson below; luck and skill noted together.
  const rows = [gameRow(1, {h: 2, o: 2, k: 1}), gameRow(2, {d: 1, r: 1, o: 2}), gameRow(3, {o: 3, sf: 1}), gameRow(4, {h: 1, o: 2}),
    gameRow(5, {h: 1, o: 3, k: 1})];
  const r = A.babipRange(rows, S);
  const c = rows.reduce((acc, x) => A.addRow(acc, x, S), A.emptyCounts());
  near(r.value, (c.h - c.hr) / (c.ab - c.k - c.hr + c.sf));
  assert.equal(r.method, 'game-bootstrap');
  assert.ok(r.range[0] <= r.value && r.value <= r.range[1]);
  assert.equal(r.note, '運氣的成分也很大'); // R72 (WO-29, PO-383): was 分不出運氣與實力; the caution stays, the shrug goes
  const few = A.babipRange(rows.slice(0, 2), S);
  assert.equal(few.method, 'fallback');
  const c2 = rows.slice(0, 2).reduce((acc, x) => A.addRow(acc, x, S), A.emptyCounts());
  assert.deepEqual(few.range, A.wilson(c2.h - c2.hr, c2.ab - c2.k - c2.hr + c2.sf));
  assert.equal(A.babipRange([gameRow(1, {k: 3})], S), null, 'no ball in play -> no BABIP');
});

// ---------------------------------------------------------------------------------------------- R/3 (ALGO-C16)
const pitcher = (name, outs, runs) => ({name, tbf: outs + runs + 2, bb: 1, k_total: 1, hits: runs, outs, runs, rateOuts: outs, rateRuns: runs, gameLines: []});
test('test_ki_algo_c16_r3_reverse_shrinkage', () => {
  const list = [pitcher('P01', 30, 8), pitcher('P02', 30, 10), pitcher('P03', 5, 0), pitcher('P04', 3, 7)];
  const fx = S.pitcherFixedScale(list);
  for (const p of list) {
    const m = fx[p.name].metrics.rPer3, sh = m.shrunk;
    near(m.value, 3 * p.runs / p.outs, 1e-12, 'the raw R/3 is unchanged');
    assert.ok(sh && sh.lowerIsBetter === true && sh.ranked === false, 'data only: no rank, lower is better');
    const lo = Math.min(m.value, m.teamAvg), hi = Math.max(m.value, m.teamAvg);
    assert.ok(sh.value >= lo - 1e-12 && sh.value <= hi + 1e-12, `${p.name}: shrunk between raw and team average`);
    assert.ok(sh.range[0] <= sh.value && sh.value <= sh.range[1]);
  }
  // More outs -> more weight on the pitcher's own rate.
  assert.ok(fx.P01.metrics.rPer3.shrunk.weight > fx.P04.metrics.rPer3.shrunk.weight);
  // Fewer than 3 pitchers or no spread between pitchers: no estimate.
  assert.equal(S.pitcherFixedScale(list.slice(0, 2)).P01.metrics.rPer3.shrunk, null);
  const same = S.pitcherFixedScale([pitcher('P01', 30, 10), pitcher('P02', 30, 10), pitcher('P03', 30, 10)]);
  assert.equal(same.P01.metrics.rPer3.shrunk, null);
});

// ---------------------------------------------------------------------------------------------- runs (COV-CA3 / K-17 / G65)
test('test_ki_cov_ca3_team_baseruns_not_sum_of_rc', () => {
  // BaseRuns (Smyth; G72): A = H + BB - HR + E, B = (1.4 TB - 0.6 H - 3 HR + 0.1 BB) x mult, C = AB - H - E, D = HR.
  const t = {h: 10, bb: 4, hr: 1, e: 1, ab: 30, tb: 15};
  const B = (1.4 * 15 - 0.6 * 10 - 3 + 0.4) * S.BASERUNS_MULT;
  near(S.baseRuns(t), 14 * B / (B + 19) + 1);
  const mult = S.baseRunsMultiplier(t, 5);
  near(S.baseRuns(t, mult), 5, 1e-9, 'the calibrated multiplier reproduces the actual runs');
  assert.equal(S.baseRunsMultiplier(t, 0.5), null, 'runs at or below HR cannot be calibrated');
  // On the snapshot: the team comparison is BaseRuns; the summed individual RC only feeds the A06 scaling (never shown).
  const a = snapshotRun().A06;
  assert.equal(a.games, 4);
  assert.equal(a.runs, 14);
  near(a.teamBaseRuns, 23.119, 1e-3);
  near(a.calibratedMult, 0.429, 1e-3);
  near(a.rcSum * a.rcScale, a.runs, 0.05, 'scaledRunsCreated is connected: scaled sum = actual runs');
  assert.equal(a.within15, false);
});

test('test_ki_k17_gate_row_is_weights_check', () => {
  const gate = require('../scripts/data-gate.cjs');
  const rows = gate.list({snapshot: true});
  const k17 = rows.find(r => r.id === 'K-17'), cal = rows.find(r => r.id === 'LINEUP-CAL');
  assert.ok(k17 && /權重實得分驗證/.test(k17.metric), 'K-17 is the weights-vs-runs check');
  assert.ok(cal, 'the lineup calibration keeps its own gate row');
  assert.ok(gate.RERUN.includes('K-17') && gate.RERUN.includes('A06'));
});

test('test_ki_g65_weights_vs_actual_runs_mae', () => {
  const k = snapshotRun()['K-17'];
  assert.equal(k.games, 4, 'four complete-score games on the snapshot (15 needed, K-17)');
  assert.equal(k.weights, SW.VERSIONS[SW.VERSIONS.length - 1].version);
  near(k.maeWeights, 0.431, 1e-3);
  near(k.maeRunsPerPa, 2.885, 1e-3);
  assert.equal(k.diffCi95.length, 2);
  assert.ok(k.rows.every(r => Number.isFinite(r.pred) && Number.isFinite(r.naive)));
});

// ---------------------------------------------------------------------------------------------- facets (G109)
test('test_ki_g109_each_facet_has_replacement_or_owner', () => {
  // Every facet of the old formulas: replaced (the key exists) or bound to a gate row / order (the owner exists).
  const gateIds = require('../scripts/data-gate.cjs').list({snapshot: true}).map(r => r.id);
  const replaced = {
    '綜合打擊': () => A.ITEMS.woba, '長打': () => A.ITEMS.slg && A.ITEMS.iso, '少被三振': () => A.ITEMS.k_pct,
    '上壘': () => A.ITEMS.obp, '選球': () => A.ITEMS.bb_pct && A.ITEMS.bbk, 'BABIP': () => A.babipRange,
    '控球': () => S.FIXED_SCALE.bbRate, '三振（投手）': () => S.FIXED_SCALE.kRate, '壓制上壘': () => S.FIXED_SCALE.onBase,
    '失分控制': () => S.FIXED_SCALE.rPer3 && S.rPer3Shrunk, '投手可控表現': () => /投手可控表現/.test(read('app-pitching.js')), '抓出局（全隊 DER）': () => S.defenseEfficiency
  };
  for (const [facet, has] of Object.entries(replaced)) assert.ok(has(), facet);
  // 創造分 (K-15): waits for the K-17 check at 15 complete-score games.
  assert.ok(gateIds.includes('K-17'), '創造分 -> K-17');
});

// ---------------------------------------------------------------------------------------------- R71
test('test_ki_r71_mvp_singles_clamped', () => {
  const ti = insights([], []);
  const w = {scale: 1.2, values: {bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10, sf: 0.15, dp: -0.5}};
  // An old row whose extra-base parts exceed H: singles are 0, never -1.
  const bad = {pa: 2, h: 1, h2: 1, h3: 1, hr: 0, bb: 0, sf: 0, dp: 0};
  near(ti.mvpScore(bad, 0, w), (1.27 + 1.62) / 1.2);
  const ok = {pa: 2, h: 2, h2: 1, h3: 0, hr: 0, bb: 0, sf: 0, dp: 0};
  near(ti.mvpScore(ok, 0, w), (0.89 + 1.27) / 1.2);
});

// ---------------------------------------------------------------------------------------------- shrinkage (G48 / COV-B116)
test('test_ki_cov_b116_shrinkage_between_raw_and_mean', () => {
  const m = 0.3, tau2 = 0.004;
  for (const [x, n] of [[0, 5], [3, 5], [9, 20], [20, 40], [40, 60]]) {
    const post = A.betaPosterior(x, n, m, tau2), raw = x / n;
    assert.ok(post.mean >= Math.min(raw, m) - 1e-12 && post.mean <= Math.max(raw, m) + 1e-12, `${x}/${n}`);
  }
  // n -> infinity: the raw rate; n -> 0: the prior (n = 0 itself gives no estimate, the page shows 無資料).
  near(A.betaPosterior(400000, 1000000, m, tau2).mean, 0.4, 1e-3);
  near(A.betaPosterior(0, 1e-9, m, tau2).mean, m, 1e-9);
  assert.equal(A.betaPosterior(0, 0, m, tau2), null);
  // Normal version (per-AB values): v -> infinity gives the prior, v -> 0 the raw value.
  near(A.normalPosterior(0.5, 1e9, 0.3, 0.01).mean, 0.3, 1e-6);
  near(A.normalPosterior(0.5, 1e-9, 0.3, 0.01).mean, 0.5, 1e-6);
  const mid = A.normalPosterior(0.5, 0.01, 0.3, 0.01).mean;
  assert.ok(mid > 0.3 && mid < 0.5);
});

test('test_ki_g48_shrinkage_metamorphic_and_event_value_monotonic', () => {
  // Metamorphic: more of the same rate moves the estimate toward the raw rate, never past it.
  const m = 0.3, tau2 = 0.004;
  let prev = m;
  for (const n of [5, 10, 20, 40, 80, 160]) {
    const e = A.betaPosterior(0.5 * n, n, m, tau2).mean;
    assert.ok(e > prev && e < 0.5, `n=${n}`);
    prev = e;
  }
  // Event values: BB < 1B < 2B < 3B < HR in every weight version; turning a single into a double raises the score.
  for (const v of SW.VERSIONS) {
    const x = v.values;
    assert.ok(x.bb < x.h1 && x.h1 < x.h2 && x.h2 < x.h3 && x.h3 < x.hr, v.version);
  }
  const ti = insights([], []);
  const one = {pa: 4, h: 1, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, dp: 0}, two = {...one, h2: 1};
  assert.ok(ti.mvpScore(two, 0.3) > ti.mvpScore(one, 0.3));
  assert.ok(ti.mvpScore({...one, bb: 1, pa: 5}, 0.3) > ti.mvpScore({...one, pa: 5}, 0.3), 'a walk beats an out');
});

// ---------------------------------------------------------------------------------------------- hand cases (G92)
test('test_ki_g92_hand_cases_bases_loaded_walk_force_third_out_hit_and_error', () => {
  // 滿壘保送: three singles, then a walk that forces a run in: PA, no AB, BB, no out, the run counts.
  const walk = makeGame('g_bbw', [pa('P01', '1H'), pa('P02', '1H'), pa('P03', '1H'), pa('P04', 'BB', {runsScored: 1}),
    pa('P05', 'K', {outsAdded: 1}), pa('P06', 'K', {outsAdded: 1}), pa('P07', 'GO', {outsAdded: 1})]);
  const p4 = rowsOf(walk).find(r => r.name === 'P04');
  assert.deepEqual([p4.pa, p4.ab, p4.bb, p4.h, p4.outs], [1, 0, 1, 0, 0]);
  assert.equal(S.inningTrust(walk, isInningOurBat).finalScoreComplete, true);
  assert.equal(walk.finalScore.us, 1);
  assert.deepEqual(S.halfInningCheck(walk, isInningOurBat), []);
  // 兩出局封殺不得分: bases loaded, two out, the third out is a force: no run, the batter is charged the out, no hit.
  const force = makeGame('g_force', [pa('P01', '1H'), pa('P02', '1H'), pa('P03', '1H'), pa('P04', 'K', {outsAdded: 1}),
    pa('P05', 'K', {outsAdded: 1}), pa('P06', 'FC', {outsAdded: 1, runsScored: 0})]);
  const p6 = rowsOf(force).find(r => r.name === 'P06');
  assert.deepEqual([p6.pa, p6.ab, p6.h, p6.fc, p6.outs], [1, 1, 0, 1, 1]);
  assert.equal(force.finalScore.us, 0);
  assert.deepEqual(S.halfInningCheck(force, isInningOurBat), [], 'three left on base after a force out is consistent');
  // 安打＋失誤分開: a single is a hit only; reaching on an error is not a hit and not on base, and charges no out.
  const he = makeGame('g_he', [pa('P01', '1H'), pa('P02', 'E', {outsAdded: 0}), pa('P03', 'GO', {outsAdded: 1}),
    pa('P04', 'GO', {outsAdded: 1}), pa('P05', 'GO', {outsAdded: 1})]);
  const r = rowsOf(he), p1 = r.find(x => x.name === 'P01'), p2 = r.find(x => x.name === 'P02');
  assert.deepEqual([p1.h, p1.h1, p1.roe], [1, 1, 0]);
  assert.deepEqual([p2.pa, p2.ab, p2.h, p2.roe, p2.outs], [1, 1, 0, 1, 0]);
  const c = A.addRow(A.emptyCounts(), p2, S);
  assert.equal(A.ITEMS.obp.x(c), 0, 'ROE stays out of OBP (DD-31)');
});

// ---------------------------------------------------------------------------------------------- tags (COV-CA20 / G77)
test('test_ki_cov_ca20_tagged_vs_untagged_distribution', () => {
  const rr = require('../scripts/research-rerun.cjs');
  const g1 = makeGame('g_t1', [pa('P01', '1H', {trajectory: 'line'}), pa('P02', 'GO', {outsAdded: 1, trajectory: 'grounder'}),
    pa('P03', 'FO', {outsAdded: 1}), pa('P04', 'K', {outsAdded: 1}), pa('P05', 'BB'), pa('P06', '1H'), pa('P07', 'FO', {outsAdded: 1, trajectory: 'fly'})]);
  const c = rr.c20([g1]);
  assert.deepEqual([c.tagged.bip, c.tagged.hits, c.untagged.bip, c.untagged.hits], [3, 1, 2, 1], 'K and BB are not balls in play');
  assert.deepEqual(c.tagged.byResult, {安打: 1, 出局: 2});
  near(c.share, 0.6, 1e-3);
  // The old editor's default types (archived games) count as untagged (WO-31 R-M08).
  const c2 = rr.c20([{...g1, sprayChartArchive: {excluded: true}}]);
  assert.equal(c2.tagged.bip, 0);
});

test('test_ki_g77_tag_sample_bias_analysis', () => {
  const c = snapshotRun().C20;
  // Snapshot: 102 tagged vs 73 untagged balls in play; untagged sit mostly in games without a complete score.
  assert.deepEqual([c.tagged.bip, c.untagged.bip], [102, 73]);
  near(c.tagged.hitRate, 0.402, 1e-3);
  near(c.untagged.hitRate, 0.534, 1e-3);
  assert.equal(c.rangesOverlap, true);
  assert.ok(c.untagged.byOutcome['比分不完整'] > c.untagged.bip / 2);
});

// ---------------------------------------------------------------------------------------------- version (G87)
test('test_ki_g87_metric_definition_version', () => {
  assert.match(S.METRIC_VERSION, /^\d{4}-\d{2}-\d{2}\.[a-z0-9]+$/);
  assert.equal(S.metricVersionText('borrowed-mlb2013'), `指標定義 ${S.METRIC_VERSION}／權重 borrowed-mlb2013`);
  for (const k of S.METRIC_DEFINITIONS) assert.equal(typeof S[k], 'function', k);
  // Changing a definition function without a new METRIC_VERSION fails here: bump the version, then this fingerprint.
  const fp = crypto.createHash('sha256').update(S.METRIC_DEFINITIONS.map(k => S[k].toString().replace(/\r\n/g, '\n')).join('\n')).digest('hex').slice(0, 16);
  assert.deepEqual({version: S.METRIC_VERSION, fp}, {version: '2026-12-15.wo33', fp: 'da9aea9d4732c273'});
});
