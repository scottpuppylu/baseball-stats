// WO-25 G2a: tests for the calculation changes that tests/wo25-spec.test.cjs does not already lock.
// PO-120 (E key), PO-122 (error bounds, B14 split, DER split), PO-123/123a (thresholds), items 11, 14, 16-19, 25, 51-60.
// Players are codes (P01...), never names. Old games (no E) must give the same numbers as before WO-25.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const TH = require('../stats-thresholds.js');
const {extract, appContext, snapshotContext} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const code = g => `${g.date.slice(5)}#${g.id.slice(-4)}`;
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

let seq = 0;
const evt = (type, extra = {}) => ({id: `e${++seq}`, type, runs: 0, pitcher: 'P01', ...extra});
const pa = (batter, result, extra = {}) => ({playId: `p${++seq}`, batterName: batter, result, runsScored: 0, ...extra});
function gameWith(defEvents, id = 'g_e') {
  return {
    id, date: '2026-12-05', ourRole: '先攻', opponent: 'T1', pitcherName: 'P01',
    lineup: [{name: 'P02', slot: 1}],
    innings: [
      {inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [pa('P02', 'GO', {outsAdded: 1})], defensiveEvents: []},
      {inningNum: 1, topBottom: 'bottom', runs: defEvents.reduce((a, e) => a + (e.runs || 0), 0),
        hits: defEvents.filter(e => e.type === 'HIT').length, plateAppearances: [], defensiveEvents: defEvents}
    ],
    finalScore: {us: 0, opp: defEvents.reduce((a, e) => a + (e.runs || 0), 0)}
  };
}
function pitcherAgg(games, official = ['P01', 'P02', 'P03']) {
  const ctx = appContext({games, official, extra: {isInningOurBat, document: {getElementById: () => null}}});
  ctx.window = ctx;
  ctx.baselinePitchingStats = [];
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  return ctx.getAggregatedPitcherStats();
}

// ---------------------------------------------------------------------------------------------- PO-123 / PO-123a
test('PO-123/123a: one threshold source; 19 not ranked, 20 ranked + small sample, 39 small, 40 solid (PA and BF)', () => {
  assert.equal(TH.batter.rankPa, 20);
  assert.equal(TH.pitcher.rankTbf, 20);
  assert.equal(TH.batter.sampleSolidPa, 40);
  assert.equal(TH.pitcher.sampleSolidBf, 40);
  assert.equal(TH.batter.careerRankPa, 40, 'career team records keep 40 PA (MIN_RATE_PA)');
  for (const kind of ['PA', 'BF']) {
    const f = n => S.sampleFlag(n, kind);
    assert.deepEqual([f(19).ranked, f(19).smallSample], [false, false], `${kind} 19`);
    assert.deepEqual([f(20).ranked, f(20).smallSample], [true, true], `${kind} 20`);
    assert.deepEqual([f(39).ranked, f(39).smallSample], [true, true], `${kind} 39`);
    assert.deepEqual([f(40).ranked, f(40).smallSample], [true, false], `${kind} 40`);
  }
  // Pitcher ranking input follows the same constant.
  assert.equal(S.pitcherRankInputs({bf: 19, bb: 1, k: 1}).eligible, false);
  const at20 = S.pitcherRankInputs({bf: 20, bb: 1, k: 1});
  assert.deepEqual([at20.eligible, at20.smallSample], [true, true]);
});

test('PO-123: a ranked pitcher gets a rank range, never a single rank', () => {
  const rows = [{bf: 55, bb: 9, k: 6}, {bf: 54, bb: 5, k: 8}, {bf: 22, bb: 2, k: 1}].map(c => S.pitcherRankInputs(c));
  const ranks = S.pitcherRankIntervals(rows, 'bbRate', true);
  assert.equal(ranks.length, 3);
  for (const r of ranks) assert.ok(Number.isInteger(r.rankLo) && Number.isInteger(r.rankHi) && r.rankLo <= r.rankHi, `range ${JSON.stringify(r)}`);
  assert.ok(ranks.some(r => r.rankLo < r.rankHi), 'overlapping intervals share a rank range (e.g. 第 1～3 名)');
});

// ---------------------------------------------------------------------------------------------- PO-120 E key
test('PO-120: the E key is one cell on DEF_PAD, 0 outs, not a hit; every scorer table knows it', () => {
  const sb = read('scorebook-v2.js');
  assert.match(sb, /\['E', '失誤', '我方失誤上壘', 'E', 0\]/, 'DEF_PAD row exactly as PO-120');
  assert.match(read('scorebook-input.js'), /E: '我方失誤'/, 'DEF_NAME (WO-21a: shared with review in scorebook-input.js)');
  assert.match(read('app-scorebook.js'), /'E': '我方失誤，打者上壘'/, 'recordDefenseEvent desc');
  assert.match(read('review-v2/review-edit.js'), /'E'/, 'review editor type list');
  assert.ok(read('app-review.js').includes('<option value="E" ${evt.type === ' + "'E'" + ' ?'), 'legacy review option');
  // Undo / recount only touch hits for HIT, so E never changes inn.hits.
  assert.match(sb, /ref\.type === 'HIT'\) at\.inn\.hits/);
  assert.match(read('app-scorebook.js'), /if \(eventType === 'HIT'\) curInning\.hits/);
  // Nothing new is mandatory: the E key has no sheet (only off codes open one).
  assert.ok(!/E[^\n]*pa-submit/.test(sb.split('\n').filter(l => /'E'/.test(l)).join('\n')), 'no sheet for E');
});

test('PO-120: pitcher totals count E as a batter faced, not a hit, not a walk; old games unchanged', () => {
  const base = [evt('BB'), evt('HIT'), evt('GO', {outsAdded: 1}), evt('FO', {outsAdded: 1}), evt('K', {outsAdded: 1})];
  const old = pitcherAgg([gameWith(base.map(e => ({...e})), 'g_old')]).find(p => p.name === 'P01');
  const withE = pitcherAgg([gameWith([...base.slice(0, 2), evt('E'), ...base.slice(2)].map(e => ({...e})), 'g_new')]).find(p => p.name === 'P01');
  assert.equal(withE.tbf, old.tbf + 1, 'E is one more batter faced');
  assert.equal(withE.hits, old.hits, 'E is not a hit');
  assert.equal(withE.bb, old.bb, 'E is not a walk');
  assert.equal(withE.errors, 1, 'E counted as our error');
  assert.equal(old.errors || 0, 0);
  assert.equal(withE.outs ?? withE.ip, old.outs ?? old.ip, 'E adds no out');
});

test('PO-120: the snapshot (all games before the E key) has no E and the pitcher BF stay as locked in item 2', () => {
  const {snap} = snapshotContext();
  const anyE = snap.games.some(g => (g.innings || []).some(i => (i.defensiveEvents || []).some(e => e.type === 'E')));
  assert.equal(anyE, false);
  const list = pitcherAgg(snap.games, snap.meta.officialCodes);
  const bf = name => (list.find(p => p.name === name) || {tbf: 0}).tbf;
  assert.deepEqual([bf('P09'), bf('P12'), bf('P14')], [55, 54, 14]);
  assert.ok(list.every(p => !(p.errors > 0)), 'no errors in old games');
});

// ---------------------------------------------------------------------------------------------- PO-122
test('PO-122: error-run bounds (OBR 9.16 reconstruction): (a) 0-0, (b) 2-2, (c) 0-1', () => {
  const out = t => evt(t, {outsAdded: t === 'DP' ? 2 : 1});
  // (a) E, then three outs: no run.
  assert.deepEqual(pick(S.errorRunBounds([evt('E'), out('GO'), out('GO'), out('GO')])), {min: 0, max: 0});
  // (b) E, two real outs (the E is the reconstructed 3rd out), then 2 runs: both unearned for sure.
  assert.deepEqual(pick(S.errorRunBounds([evt('E'), out('GO'), out('FO'), evt('RUN', {runs: 2})])), {min: 2, max: 2});
  // (c) E, one out, then a run before the reconstructed 3rd out: at least 0, at most 1.
  assert.deepEqual(pick(S.errorRunBounds([evt('E'), out('GO'), evt('RUN', {runs: 1})])), {min: 0, max: 1});
  // No E: always 0-0 (old games give the same numbers as before: nothing).
  assert.deepEqual(pick(S.errorRunBounds([evt('HIT'), evt('RUN', {runs: 1}), out('GO')])), {min: 0, max: 0});
  // No E but a run recorded after the third out (a PO-103-style scorebook slip): still earned, 0-0.
  assert.deepEqual(pick(S.errorRunBounds([out('GO'), out('GO'), out('GO'), evt('RUN', {runs: 1})])), {min: 0, max: 0});
  assert.deepEqual({...S.errorRunBoundsByPitcher([out('GO', {pitcher: 'P01'}), out('GO', {pitcher: 'P01'}), out('GO', {pitcher: 'P01'}), evt('RUN', {runs: 1, pitcher: 'P01'})]).P01}, {min: 0, max: 0, runs: 1, errors: 0});
  // Per pitcher and per team add up.
  const by = S.errorRunBoundsByPitcher([evt('E', {pitcher: 'P01'}), out('GO'), evt('RUN', {runs: 1, pitcher: 'P03'})]);
  assert.equal(by.P03.max, 1);
  const team = S.sumBounds([{min: 0, max: 1, runs: 1, errors: 1}, {min: 2, max: 2, runs: 2, errors: 1}]);
  assert.deepEqual(team, {min: 2, max: 3, runs: 3, errors: 2});
  // Never one earned-run number or ERA in the code.
  assert.doesNotMatch(read('stats-core.js'), /\bERA\b\s*[:=]|earnedRuns\s*[:=]/);
  function pick(b) { return {min: b.min, max: b.max}; }
});

test('PO-122: B14 split (hits + walks + errors) and DER split into hit vs error, each with intervals', () => {
  const s = S.onBaseSplit({bf: 40, h: 8, bb: 5, e: 2});
  assert.equal(s.total.count, 15);
  assert.ok(close(s.hits.rate + s.walks.rate + s.errors.rate, s.total.rate));
  for (const k of ['hits', 'walks', 'errors', 'total']) assert.ok(s[k].ci95[0] <= s[k].rate && s[k].rate <= s[k].ci95[1], k);
  const d = S.defenseEfficiency([evt('GO'), evt('FO'), evt('HIT'), evt('E'), evt('K'), evt('BB'), evt('DP')]);
  assert.equal(d.bip, 5, 'balls in play: GO FO HIT E DP');
  assert.ok(close(d.der + (d.hitRate ?? d.hits / d.bip) + (d.errorRate ?? d.errors / d.bip), 1), JSON.stringify(d));
  // No E: the error part is 0 and DER is the old outs / BIP.
  const old = S.defenseEfficiency([evt('GO'), evt('HIT')]);
  assert.equal(old.errors, 0);
  assert.equal(old.der, 0.5);
});

// ---------------------------------------------------------------------------------------------- items 11, 14, 16-19
function agg(logs, games = []) {
  const ctx = appContext({games, official: null, extra: {isInningOurBat}});
  return ctx.getAggregatedStats(logs);
}
const row = (name, f) => ({id: `r${++seq}`, name, date: '2026-10-01', pa: 0, h: 0, bb: 0, sf: 0, k: 0, ...f});

test('item 11 (B31): a row that kept only an H total does not move the team SLG or wOBA baselines', () => {
  const typed = [row('P01', {pa: 10, h: 4, h1: 2, h2: 1, h3: 0, hr: 1, bb: 1}), row('P02', {pa: 8, h: 2, h1: 2, h2: 0, h3: 0, hr: 0, bb: 2})];
  const a = agg(typed);
  const b = agg([...typed, row('P03', {pa: 5, h: 3})]);
  assert.ok(close(a.teamSlg, b.teamSlg), `teamSlg ${a.teamSlg} vs ${b.teamSlg}`);
  assert.ok(close(a.teamWoba, b.teamWoba), `teamWoba ${a.teamWoba} vs ${b.teamWoba}`);
  const p1a = a.players.find(p => p.name === 'P01'), p1b = b.players.find(p => p.name === 'P01');
  assert.ok(close(p1a.woba_idx, p1b.woba_idx), 'another player\'s index unchanged');
  const p3 = b.players.find(p => p.name === 'P03');
  assert.equal(p3.slg, null, 'the untyped player keeps SLG unknown (G95)');
  // Snapshot: no untyped rows, so the real numbers do not move.
  const {logs} = snapshotContext();
  assert.equal(logs.filter(l => !S.hitParts(l).known).length, 0);
});

test('item 14 (B32): rateEligible / typeEligible read stats-thresholds.js, boundary 49/50 and 24/25', () => {
  const src = read('app-stats.js');
  assert.match(src, /STATS_THRESHOLDS\.batter : \{rateBip: 50, typeBip: 25\}/);
  assert.match(src, /p\.rateEligible = StatsCore\.rateEligible\(p\.bipCount, TB\.rateBip\)/);
  // WO-31 R-M08: the type gate counts typed balls only (the 4 default-line-drive games are left out)
  assert.match(src, /p\.typeEligible = StatsCore\.rateEligible\(p\.typeBip, TB\.typeBip\)/);
  assert.equal(S.rateEligible(49, TH.batter.rateBip), false);
  assert.equal(S.rateEligible(50, TH.batter.rateBip), true);
  assert.equal(S.rateEligible(24, TH.batter.typeBip), false);
  assert.equal(S.rateEligible(25, TH.batter.typeBip), true);
  const a = agg([row('P01', {pa: 60, h: 15, h1: 15, h2: 0, h3: 0, hr: 0, k: 9, bip: 24, gb: 24})]);
  const p = a.players[0];
  assert.equal(p.bipCount, 51);
  assert.deepEqual([p.rateEligible, p.typeEligible], [true, false]);
});

test('item 16 (B05): source from saved data, the same import twice counts once, type coverage by source', () => {
  assert.equal(S.logSource({id: 'log_game_x_1'}), 'scorebook');
  assert.equal(S.logSource({id: 'a', gameId: 'g1'}), 'scorebook');
  assert.equal(S.logSource({id: 'manual_1'}), 'paper');
  const rows = [row('P01', {pa: 4, h: 1, h1: 1}), row('P02', {pa: 3, bb: 1})];
  const twice = [...rows, ...rows.map(r => ({...r}))];
  assert.equal(S.dedupeLogs(twice).length, 2);
  assert.deepEqual(agg(S.dedupeLogs(twice)).players.map(p => p.pa), agg(rows).players.map(p => p.pa));
  assert.match(read('app-stats.js'), /StatsCore\.dedupeLogs\(/, 'the page filter dedupes');
  const {snap} = snapshotContext();
  const cov = S.typeCoverage(snap.logs);
  assert.ok(cov.share !== null && cov.share >= 0 && cov.share <= 1);
  assert.equal(cov.bySource.paper.typed, 0, 'paper rows carry no batted-ball types');
});

test('item 17 (B06): the team OBP / SLG agree across the aggregate, the raw rows, the player rows and the pages that read them', () => {
  const {logs} = snapshotContext();
  const a = agg(logs);
  const s = k => logs.reduce((t, l) => t + (Number(l[k]) || 0), 0);
  const parts = logs.map(l => S.hitParts(l));
  const h = parts.reduce((t, p) => t + p.h, 0), tb = parts.reduce((t, p) => t + p.h1 + 2 * p.h2 + 3 * p.h3 + 4 * p.hr, 0);
  const ab = logs.reduce((t, l) => t + Math.max(0, (+l.pa || 0) - (+l.bb || 0) - (+l.sf || 0)), 0);
  assert.ok(close(a.teamObp, (h + s('bb')) / (ab + s('bb') + s('sf'))), 'team OBP = raw rows (CSV columns)');
  assert.ok(close(a.teamSlg, tb / ab), 'team SLG = raw rows');
  const P = a.players, sp = k => P.reduce((t, p) => t + p[k], 0);
  assert.ok(close(a.teamObp, (sp('h') + sp('bb')) / (sp('ab') + sp('bb') + sp('sf'))), 'team OBP = sum of the player rows (leaderboard denominators)');
  // Pages: dashboard card, scatter plot average line and lineup baseline all read the same aggregate fields.
  const stats = read('app-stats.js'), lineup = read('app-lineup.js');
  // R72 WO-28 G3 (D-09, PO-124): the overview tile keeps one number; OBP / SLG moved into its tap layer (same aggregate).
  assert.match(stats, /上壘率 \$\{NUM\(agg\.teamObp\)\}＋長打率 \$\{NUM\(agg\.teamSlg\)\}/);
  assert.match(stats, /let xAvg = agg\.teamObp, yAvg = agg\.teamSlg;/);
  assert.match(lineup, /obp: Number\(agg\.teamObp\) \|\| 0, slg: Number\(agg\.teamSlg\) \|\| 0/);
});

test('item 18 (A04): removing or doubling any one player moves the team OBP only by that player\'s weighted gap', () => {
  const {logs} = snapshotContext();
  const all = agg(logs);
  const den = p => p.ab + p.bb + p.sf;
  const total = all.players.reduce((t, p) => t + den(p), 0);
  for (const p of all.players) {
    if (!(den(p) > 0)) continue;
    const without = agg(logs.filter(l => l.name !== p.name));
    const doubled = agg([...logs, ...logs.filter(l => l.name === p.name).map(l => ({...l, id: l.id + '_x2'}))]);
    const w = den(p) / total, gap = Math.abs((p.obp ?? 0) - without.teamObp);
    assert.ok(Math.abs(all.teamObp - without.teamObp) <= w * gap + 1e-9, `remove ${p.name}`);
    assert.ok(Math.abs(doubled.teamObp - all.teamObp) <= gap + 1e-9, `double ${p.name}`);
    assert.ok(p.paShare > 0 && p.paShare < 1, 'paShare column');
  }
});

test('item 19 (B27): per-game inning trust; PO-103 four games untrusted by inning, final score still counts', () => {
  const {snap} = snapshotContext();
  const table = snap.games.map(g => ({g: code(g), ...S.inningTrust(g, isInningOurBat)}));
  assert.equal(table.length, snap.games.length);
  for (const t of table) assert.ok(typeof t.inningsTrusted === 'boolean' && typeof t.reason === 'string', JSON.stringify(t));
  const trusted = table.filter(t => t.inningsTrusted).map(t => t.g);
  // A game flagged by inning (PO-103) can still have a complete final score.
  assert.ok(table.every(t => !t.inningsTrusted || t.finalScoreComplete));
  // G1 verdict 6: the four PO-103 games (12-05 x2, 12-06 x2) keep a complete final score but their innings are untrusted.
  const po103 = table.filter(t => /^game_2026120[56]_/.test(t.id));
  assert.equal(po103.length, 4);
  for (const t of po103) {
    assert.equal(t.finalScoreComplete, true, `${t.g} final score counts`);
    assert.equal(t.inningsTrusted, false, `${t.g} innings untrusted`);
    assert.match(t.reason, /PO-103/);
  }
  // 0:0 games have no final score; 10-31 is the OD-31 override; 10-16 fails the runner check. None is trusted today.
  assert.deepEqual(trusted, [], `trusted ${trusted}`);
});

// ---------------------------------------------------------------------------------------------- items 25, 26
test('item 25: a new scorebook record says whether the trajectory was tapped (optional field, old records load)', () => {
  const sb = read('scorebook-v2.js');
  assert.match(sb, /trajectorySource = pa\.trajPicked \? 'tapped' : 'default'/);
  const gate = require('../scripts/data-gate.cjs');
  const c10 = gate.list({snapshot: true}).find(r => r.id === 'C10');
  assert.equal(c10.status, 'WAIT', 'no tapped records yet');
});

test('item 26 / PO-121: four radar axes from one constant; no axis is a formula part of another', () => {
  assert.deepEqual(S.RADAR_AXES.map(a => a.field), ['iso', 'babip', 'bb_pct', 'k_pct']);
  assert.ok(!S.RADAR_AXES.some(a => /avg|woba|slg|obp/i.test(a.field)));
  assert.match(read('player-diagnostics.js'), /StatsCore\.RADAR_AXES/);
  assert.match(read('app-stats.js'), /StatsCore\.RADAR_AXES\.map/);
  const gate = require('../scripts/data-gate.cjs');
  assert.ok(gate.list({snapshot: true}).some(r => r.id === 'RADAR5'), 'the failed 5th axis is a gate row');
});

// ---------------------------------------------------------------------------------------------- items 51-60
test('item 51 (A06): team-normalised runs created sums to the actual runs (scaling kept off screen)', () => {
  const {snap, logs} = snapshotContext();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat}});
  const ids = new Set(snap.games.filter(g => ctx.isGameScoreRecorded(g) && !g.excludedFromLogs).map(g => g.id));
  const rows = logs.filter(l => ids.has(l.gameId));
  const a = agg(rows);
  const runs = snap.games.filter(g => ids.has(g.id)).reduce((t, g) => t + g.finalScore.us, 0);
  const sc = S.scaledRunsCreated(a.players.map(p => ({name: p.name, rc: p.rc})), runs);
  assert.ok(sc && sc.k > 0 && sc.k < 1, `RC overstates runs, so the factor is below 1 (k=${sc && sc.k})`);
  assert.ok(close(sc.rows.reduce((t, r) => t + r.rcScaled, 0), runs, 1e-6), 'team sum = actual runs');
  assert.equal(S.scaledRunsCreated([], 3), null);
});

test('item 54 (A29): DP risk = DP / ground-ball chances, Wilson interval, approximate flag', () => {
  const r = S.dpRisk([pa('P01', 'GO', {outsAdded: 1, outsAtEnd: 1}), pa('P01', 'DP', {outsAdded: 2, outsAtEnd: 2}),
    pa('P01', 'GO', {outsAdded: 1, outsAtEnd: 3}), pa('P01', '1H')]);
  assert.deepEqual([r.dp, r.chances], [1, 2], 'a ground ball with 2 outs already is no DP chance');
  assert.ok(r.approximate && r.ci95[0] <= r.rate && r.rate <= r.ci95[1]);
});

test('item 55 (C01): Cohen kappa hand check (po .7, pe .5 -> .4)', () => {
  const pairs = [...Array(4).fill(['H', 'H']), ...Array(3).fill(['E', 'E']), ...Array(2).fill(['H', 'E']), ['E', 'H']];
  const k = S.kappa(pairs);
  assert.ok(close(typeof k === 'number' ? k : k.kappa, 0.4, 1e-12), JSON.stringify(k));
  assert.equal(S.kappa([]), null);
});

test('item 56 (C03): spray spread (SSI) and the team runs residual', () => {
  assert.ok(S.ssi([-30, 0, 30]).ssi > S.ssi([0, 1, 2]).ssi, 'spread across fields > one field');
  assert.ok(close(S.ssi([-30, 0, 30]).ssi, 1), 'even spread = 1');
  assert.equal(S.sprayAngle(0.5, 0.5) === 0 || Math.abs(S.sprayAngle(0.5, 0.5)) < 1e-9, true, 'centre line is 0°');
  const r = S.runsResidual([{runs: 2, onBase: 0.3}, {runs: 4, onBase: 0.4}, {runs: 6, onBase: 0.5}]);
  assert.ok(r.rows.every(x => Math.abs(x.residual) < 1e-9), 'a perfect line leaves no residual');
});

test('item 57 (C06): ICC is 1 for identical seasons and near 0 for unrelated ones', () => {
  const same = S.icc([[0.3, 0.3], [0.4, 0.4], [0.5, 0.5]]);
  assert.ok(close(typeof same === 'number' ? same : same.icc, 1, 1e-9), JSON.stringify(same));
  assert.equal(S.icc([[1, 2]]), null);
});

test('item 58 (C10) / item 59 (C11) / item 60 (C04): gate rows and the growth trend interval', () => {
  const gate = require('../scripts/data-gate.cjs');
  const ids = gate.list({snapshot: true}).map(r => r.id);
  for (const id of ['C10', 'C11', 'C04', 'C03', 'C06', 'C01', 'A29']) assert.ok(ids.includes(id), id);
  const few = S.growthTrend([{pa: 4, on: 2}], 5);
  assert.equal(few.insufficient, true);
  const games = Array.from({length: 10}, (_, i) => ({pa: 4, on: i < 5 ? 1 : 3}));
  const t = S.growthTrend(games, 5);
  assert.ok(t.diff > 0 && t.ci95[0] < t.diff && t.diff < t.ci95[1]);
});

// ---------------------------------------------------------------------------------------------- item 50 data gate
test('item 50: the data gate runs inside npm test; READY rows print at the top', () => {
  const gate = require('../scripts/data-gate.cjs');
  const rows = gate.list({snapshot: true});
  const ready = rows.filter(r => r.status === 'READY');
  if (ready.length) console.log(`\n*** DATA GATE READY (${ready.length}): ${ready.map(r => r.id).join(', ')} — report to the director ***\n`);
  for (const r of rows) {
    assert.ok(r.id && r.metric !== undefined && r.threshold !== undefined && r.count !== undefined, JSON.stringify(r));
    assert.ok(['READY', 'WAIT', 'BLOCKED'].includes(r.status), r.id);
  }
  // Thresholds come from stats-thresholds.js (one source).
  assert.equal(rows.find(r => r.id === 'A29').threshold, TH.gates.A29.grounders);
  assert.equal(rows.find(r => r.id === 'C03').threshold, TH.gates.completeGames);
  for (const id of ['DEF-E', 'E-RUNS']) assert.ok(rows.some(r => r.id === id), id);
});

test('G3 items 1-2: no BLOCKED row, C9/C12 gone, C07 watches QAB-A vs OBP and calls for re-evaluation below .9', () => {
  const gate = require('../scripts/data-gate.cjs');
  const rows = gate.list({snapshot: true});
  assert.equal(rows.filter(r => r.status === 'BLOCKED').length, 0);
  assert.ok(!rows.some(r => r.id === 'C9' || r.id === 'C12'));
  const c07 = rows.find(r => r.id === 'C07');
  assert.equal(c07.threshold, TH.gates.C07.rho);
  assert.ok(c07.count > 0.9 && c07.count <= 1, `snapshot rho ${c07.count}`);
  assert.equal(c07.status, 'WAIT');
  assert.equal(gate.status({threshold: 0.9, count: 0.89, watchBelow: true}), 'READY');
  assert.equal(gate.status({threshold: 0.9, count: 0.9, watchBelow: true}), 'WAIT');
  assert.equal(gate.status({threshold: 0.9, count: null, watchBelow: true}), 'WAIT');
});

// ---------------------------------------------------------------------------------------------- item 12 PK20
test('item 12 (PK20): the review editor blocks a DP/SF after 2 outs and a half over 3 outs; normal edits pass', () => {
  const ctx = appContext({games: [], extra: {isInningOurBat}});
  vm.runInContext(extract('reviewOutsProblems'), ctx);
  const half = (pas, defs = []) => ({ourRole: '先攻', innings: [
    {inningNum: 1, topBottom: 'top', plateAppearances: pas, defensiveEvents: []},
    {inningNum: 1, topBottom: 'bottom', plateAppearances: [], defensiveEvents: defs}]});
  const o = (result, outsAdded) => ({result, outsAdded});
  const d = (type, outsAdded) => ({type, outsAdded});
  // Scenario 1: 2 outs, then DP / SF.
  assert.equal(ctx.reviewOutsProblems(half([o('K', 1), o('GO', 1), o('DP', 2)])).length >= 1, true, 'DP after 2 outs');
  assert.match(ctx.reviewOutsProblems(half([o('K', 1), o('GO', 1), o('SF', 1)]))[0], /高飛犧牲打/);
  assert.match(ctx.reviewOutsProblems(half([], [d('K', 1), d('K', 1), d('DP', 2)]))[0], /雙殺/);
  // Scenario 2: more than 3 outs in the half (only outsAdded is summed).
  assert.match(ctx.reviewOutsProblems(half([o('K', 1), o('GO', 1), o('FO', 1), o('K', 1)])).join(), /超過 3 出局/);
  // Normal edits: no problem.
  assert.deepEqual([...ctx.reviewOutsProblems(half([o('K', 1), o('DP', 2)], [d('GO', 1), d('E', 0), d('FO', 1), d('K', 1)]))], []); // vm realm: spread into a local array
  assert.deepEqual([...ctx.reviewOutsProblems(half([o('1H', 0), o('SF', 1), o('GO', 1), o('K', 1)]))], []); // vm realm: spread into a local array
  // Save path tries the edit on a copy and only blocks problems the edit adds.
  const src = read('app-review.js').split(String.fromCharCode(13)).join('');
  assert.ok(src.includes('const added = reviewOutsProblems(draft).filter(p => !before.has(p));'));
  assert.ok(src.indexOf('applyReviewFormToGame(draft)') < src.indexOf('applyReviewFormToGame(game);\n\n      localCache'));
});

// ---------------------------------------------------------------------------------------------- items 23/32/53/57/59 re-run
test('items 23/32/53/57/59: the research re-run script runs on the snapshot, is seeded, and the gate rows point to it', () => {
  const rr = require('../scripts/research-rerun.cjs');
  const gate = require('../scripts/data-gate.cjs');
  const data = gate.loadData({snapshot: true});
  const a = rr.run(data), b = rr.run(data);
  assert.deepEqual(a, b, 'same data -> same numbers (seeded bootstrap)');
  assert.ok(a.A12.games > 0 && Number.isFinite(a.A12.obp.rho) && a.A12.obp.ci95.length === 2);
  assert.ok(a.C05.pairs.length === 10 && a.C05.pairs.every(p => p.n === a.C05.appearances));
  assert.equal(a.C11.team.games, 4, 'four complete-score games');
  assert.ok(a.C06.seasons.length >= 1 && typeof a.C06.limit === 'string');
  assert.ok(a.A27.leaveOneGame.rows.length === a.A12.games && a.A27.leaveOneOpponent.length >= 1);
  const ids = gate.list({snapshot: true}).map(r => r.id);
  for (const id of gate.RERUN) assert.ok(ids.includes(id), id);
});

// ---------------------------------------------------------------------------------------------- item 31 A28
test('item 31 (A28): walk-free complete halves with a Wilson interval; auxiliary, never a ranking input', () => {
  const clean = [evt('GO', {outsAdded: 1}), evt('HIT'), evt('FO', {outsAdded: 1}), evt('K', {outsAdded: 1})];
  const walk = [evt('BB'), evt('GO', {outsAdded: 1}), evt('FO', {outsAdded: 1}), evt('K', {outsAdded: 1})];
  const short = [evt('GO', {outsAdded: 1})]; // not a complete half: does not count either way
  const p = pitcherAgg([gameWith(clean, 'g_a'), gameWith(walk, 'g_b'), gameWith(short, 'g_c')]).find(x => x.name === 'P01');
  assert.deepEqual([p.walkFree.walkFree, p.walkFree.halves], [1, 2]);
  assert.equal(p.walkFree.rate, 0.5);
  assert.ok(p.walkFree.ci95[0] < 0.5 && 0.5 < p.walkFree.ci95[1]);
  assert.deepEqual([p.walkFree.auxiliary, p.walkFree.ranked], [true, false]);
  assert.deepEqual(Object.keys(p.rankInputs.rankBy).sort(), ['bbRate', 'kRate'], 'A28 is not a ranking input');
  assert.equal(S.walkFreeShare(0, 0).rate, null);
});

// ---------------------------------------------------------------------------------------------- item 28 PO-114
test('item 28 (PO-114): fixed scale, team average, range, rank among main pitchers, earlier vs later, insufficient', () => {
  const half = (bb, k, tag) => [...Array(bb)].map(() => evt('BB', {tag}))
    .concat([...Array(k)].map(() => evt('K', {outsAdded: 1, tag})))
    .concat([...Array(Math.max(0, 3 - k))].map(() => evt('GO', {outsAdded: 1, tag})));
  // P01: 4 games of 3 complete halves; walks only late. P02: one short game (under drawTbf).
  const games = [];
  for (let i = 0; i < 4; i++) {
    const evs = [].concat(...[0, 1, 2, 3, 4].map(() => half(i < 2 ? 0 : 2, 1)));
    const g = gameWith(evs, `g_fs${i}`); g.date = `2026-11-0${i + 1}`; games.push(g);
  }
  const g5 = gameWith([evt('BB', {pitcher: 'P02'}), evt('GO', {outsAdded: 1, pitcher: 'P02'})], 'g_fs5'); g5.date = '2026-11-09';
  games.push(g5);
  const list = pitcherAgg(games);
  const p1 = list.find(p => p.name === 'P01').fixedScale, p2 = list.find(p => p.name === 'P02').fixedScale;
  const bb = p1.metrics.bbRate;
  assert.deepEqual([bb.scaleLo, bb.scaleHi], [S.FIXED_SCALE.bbRate.lo, S.FIXED_SCALE.bbRate.hi], 'same fixed bounds for everyone');
  assert.deepEqual([p2.metrics.bbRate.scaleLo, p2.metrics.bbRate.scaleHi], [bb.scaleLo, bb.scaleHi]);
  assert.ok(close(bb.value, 20 / 80), `P01 BB/BF ${bb.value}`);
  assert.ok(bb.range[0] < bb.value && bb.value < bb.range[1], 'Wilson range around the value');
  // WO-31 R-M14 (PO-161 i): the team line leaves the pitcher himself out - P01's team average is P02's 1 BB / 2 BF
  assert.ok(close(bb.teamAvg, 1 / 2), 'team average = team totals minus this pitcher');
  assert.ok(close(p2.metrics.bbRate.teamAvg, 20 / 80), 'and P02 sees P01 only');
  assert.equal(bb.rank, null, 'one main pitcher: no 「1 人中第 1」');
  const two = S.pitcherFixedScale([
    {name: 'A', tbf: 55, bb: 5, k_total: 2, hits: 21, outs: 30, runs: 12, gameLines: []},
    {name: 'B', tbf: 54, bb: 13, k_total: 6, hits: 13, outs: 32, runs: 12, gameLines: []},
    {name: 'C', tbf: 19, bb: 0, k_total: 9, hits: 0, outs: 19, runs: 0, gameLines: []}]);
  // WO-31 R-M03 (PO-161 b): pitcher ranks use the batters' Bonferroni rule (z = normInv(1 - 0.05 / (2(n-1))), se of the
  // difference). 5/55 vs 13/54: difference .150 > 1.96 x .070, so the two are told apart (the old rule said 1-2).
  // R72 (WO-29, PO-383): place = the order by the number alone, added beside the range.
  assert.deepEqual(two.A.metrics.bbRate.rank, {rankLo: 1, rankHi: 1, n: 2, place: 1}, '主力 n 人中第幾 among rankTbf pitchers');
  assert.deepEqual(two.B.metrics.bbRate.rank, {rankLo: 2, rankHi: 2, n: 2, place: 2});
  const close2 = S.pitcherFixedScale([
    {name: 'A', tbf: 55, bb: 9, k_total: 2, hits: 21, outs: 30, runs: 12, gameLines: []},
    {name: 'B', tbf: 54, bb: 13, k_total: 6, hits: 13, outs: 32, runs: 12, gameLines: []}]);
  assert.deepEqual(close2.A.metrics.bbRate.rank, {rankLo: 1, rankHi: 2, n: 2, place: 1}, 'overlapping pitchers share a range');
  assert.equal(two.C.metrics.bbRate.rank, null, 'under rankTbf: listed, not ranked');
  assert.equal(p1.mainPitcher, true);
  assert.equal(bb.trend.insufficient, false);
  assert.deepEqual([bb.trend.early.value, bb.trend.early.games, bb.trend.late.games], [0, 2, 2]);
  assert.ok(bb.trend.late.value > 0 && bb.trend.separated === true, 'walks only late: the halves separate');
  // per-3 rate: Byar range, fixed scale; defence-dependent metrics are never ranked
  const r3 = p1.metrics.bbPer3;
  assert.ok(close(r3.value, 20 * 3 / 60));
  assert.ok(r3.range[0] < r3.value && r3.value < r3.range[1]);
  assert.equal(p1.metrics.rPer3.rank, null);
  assert.equal(p1.metrics.onBase.defenseDependent, true);
  assert.equal(p1.metrics.onBase.rank, null);
  // short data: whole card insufficient with one reason; the PR's 5-pitcher pool is untouched
  assert.equal(p2.insufficient, true);
  assert.match(p2.reason, /未滿 15 人/);
  assert.ok(Object.values(p2.metrics).every(m => m.insufficient && m.reason && m.rank === null));
  assert.equal(p2.metrics.bbRate.trend.insufficient, true);
  assert.equal(TH.pitcher.minPool, 5);
  // off-scale value is flagged, not stretched
  const wild = S.pitcherFixedScale([{name: 'X', tbf: 20, bb: 0, k_total: 0, hits: 0, outs: 3, runs: 12, gameLines: []}]).X;
  assert.equal(wild.metrics.rPer3.offScale, true);
  // Byar 95 % for 0 events ≈ 3.69 (exact Poisson upper bound)
  const zero = S.pitcherFixedScale([{name: 'Z', tbf: 30, bb: 0, k_total: 0, hits: 0, outs: 3, runs: 0, gameLines: []}]).Z;
  assert.ok(Math.abs(zero.metrics.bbPer3.range[1] - 3.67) < 0.05, `${zero.metrics.bbPer3.range[1]}`);
});

// ---------------------------------------------------------------------------------------------- item 9 A22
test('item 9 (A22): compare-page wins kept (no root cause, PO-99): shared single games only, summaries out, ties not won', () => {
  const src = read('team-insights.js');
  const body = src.slice(src.indexOf('function renderCompareGameLog'), src.indexOf('function renderCompareGameLog') + 2500);
  assert.match(body, /const timeline = keys\.filter\(k => !all\.get\(k\)\.summary\)/, 'season-summary rows never compared');
  assert.match(body, /const shared = timeline\.filter\(k => byKeyA\.has\(k\) && byKeyB\.has\(k\)\)/, 'only games both played');
  assert.match(body, /if \(diff > 0\) winsA\+\+; else if \(diff < 0\) winsB\+\+;/, 'equal OPS is a tie, not a win');
});

// ---------------------------------------------------------------------------------------------- item 13 A30
test('item 13 (A30): goAo / sWhip gone from the pitcher rows; the GO% comment matches G112 A13a', () => {
  const src = read('app-pitching.js');
  assert.doesNotMatch(src, /sWhip/);
  assert.doesNotMatch(src, /\bgoAo\s*[,:=]/, 'no goAo value (the goAoEl element id stays)');
  assert.match(src, /DP is not added \(A13a\)/);
  const p = pitcherAgg([gameWith([evt('GO', {outsAdded: 1}), evt('FO', {outsAdded: 1}), evt('K', {outsAdded: 1})], 'g_a30')]).find(x => x.name === 'P01');
  assert.ok(!('goAo' in p) && !('sWhip' in p));
  assert.equal(p.goPct, 0.5);
});

// ---------------------------------------------------------------------------------------------- item 29 B15 / G83
test('item 29 (B15): complete defensive halves counted; an event with no pitcher goes to 未知投手 and never ranks', () => {
  const full = [evt('GO', {outsAdded: 1}), evt('FO', {outsAdded: 1}), evt('K', {outsAdded: 1})];
  const mixed = [evt('GO', {outsAdded: 1}), evt('FO', {outsAdded: 1, pitcher: 'P02'}), evt('K', {outsAdded: 1})];
  const g3 = gameWith([evt('BB', {pitcher: undefined}), evt('GO', {outsAdded: 1, pitcher: undefined})], 'g_unk');
  g3.pitcherName = '';
  const list = pitcherAgg([gameWith(full, 'g_f'), gameWith(mixed, 'g_m'), g3]);
  const p1 = list.find(p => p.name === 'P01'), unk = list.find(p => p.name === '未知投手');
  assert.equal(p1.fullHalves, 1, 'a half with a pitching change is not complete');
  assert.ok(close(p1.rPer3, 0));
  assert.ok(unk, 'unknown-pitcher row kept (G83)');
  assert.deepEqual([unk.unknown, unk.tbf, unk.bb], [true, 2, 1]);
  assert.equal(unk.fixedScale, null, 'the unknown row gets no fixed-scale card');
});

// ---------------------------------------------------------------------------------------------- item 34
test('item 34: the MVP carries the actual line and a shared 「本場打擊貢獻全隊第 n」; no RBI anywhere', () => {
  const {snap, logs} = snapshotContext();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat}});
  ctx.allLogs = logs; ctx.window = ctx; ctx.siteHooks = {after() {}};
  ctx.StatsWeights = require('../stats-weights.js');
  ctx.document = {getElementById: () => null, querySelectorAll: () => []};
  try { vm.runInContext(read('team-insights.js'), ctx); } catch (e) { /* init touches the page; the API is set first */ }
  let seen = 0;
  for (const g of snap.games) {
    const m = ctx.teamInsights.gameMvp(g, ctx.buildGameLogs(g));
    if (!m) continue;
    seen++;
    assert.deepEqual(Object.keys(m.actual).sort(), ['ab', 'bb', 'h', 'h2', 'h3', 'hr', 'k', 'pa', 'sf'], code(g));
    assert.equal(m.contributionRank, 1, `${code(g)} the MVP is first`);
    assert.equal(m.contributionOf, m.ranked.length);
    for (const r of m.ranked) {
      const same = m.ranked.filter(x => Math.round(x.score * 100) === Math.round(r.score * 100));
      assert.equal(r.contributionRank, m.ranked.indexOf(same[0]) + 1, 'equal scores share the rank');
      assert.equal(r.contributionTied, same.length > 1);
    }
    assert.doesNotMatch(JSON.stringify(m), /"rbi"/i);
  }
  assert.ok(seen >= 4, `MVPs checked: ${seen}`);
});
