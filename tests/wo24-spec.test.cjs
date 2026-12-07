// WO-24 G1: tests written before the change. The tests marked [spec] fail on the current code (base 8eac6d1) and
// pass once G2 lands; unmarked tests guard behaviour that must not move. Players are codes (P01...), never names.
// G1 result (out\WO-24\WEIGHTS_REPORT.md): G78 did not pass, so the weights stay MLB 2013 labelled 「借用」 and the
// version file carries that; the derivation helpers are still shipped so the season refit can rerun them.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const LM = require('../lineup-model.js');
const AC = require('../ability-card.js');
const AP = require('../ability-params.js');
const {appContext, pageLogs} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const near = (a, b, d = 1e-9, msg) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) < d, msg || `${a} != ${b}`);
const weightsModule = () => {
  const file = path.join(root, 'stats-weights.js');
  assert.ok(fs.existsSync(file), 'stats-weights.js (weights version file + derivation helpers, WO-24 item 5) is missing');
  return require(file);
};
const MLB_2013 = {bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10};

// ---- hand-made scorebook games (same shape as tests/wo22-stats.test.cjs) ------------------------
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
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const ctxFor = (games, extra = {}) => appContext({games, official: OFFICIAL, extra: {isInningOurBat, ...extra}});
function insights(games, logs, extra = {}) {
  const ctx = ctxFor(games, extra);
  ctx.allLogs = logs;
  ctx.window = ctx;
  ctx.siteHooks = {after() {}};
  if (fs.existsSync(path.join(root, 'stats-weights.js'))) ctx.StatsWeights = require('../stats-weights.js');
  vm.runInContext(read('team-insights.js'), ctx);
  return ctx.teamInsights;
}
const row = extra => ({name: 'P01', slot: 1, pa: 1, ab: 1, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, dp: 0, ...extra});

// ================================================================================================
// 甲 Weights (items 2–5; G32, G78, G20)
// ================================================================================================
test('[spec] item 5: a weights version file with version, snapshot commit, date, method, values and intervals', () => {
  const W = weightsModule();
  assert.ok(Array.isArray(W.VERSIONS) && W.VERSIONS.length >= 1, 'VERSIONS list');
  for (const v of W.VERSIONS) {
    for (const k of ['version', 'snapshotCommit', 'date', 'method', 'values']) assert.ok(v[k] !== undefined && v[k] !== '', `${v.version}: ${k}`);
    assert.ok('intervals' in v, `${v.version}: intervals (null allowed only when borrowed)`);
    for (const k of ['bb', 'h1', 'h2', 'h3', 'hr', 'sf']) assert.ok(Number.isFinite(v.values[k]), `${v.version}: value ${k}`);
    if (v.borrowed) {
      for (const k of Object.keys(MLB_2013)) near(v.values[k], MLB_2013[k], 1e-12, `borrowed ${k}`);
      assert.match(v.method, /借用/);
    } else {
      for (const k of Object.keys(MLB_2013)) near(v.values[k] * 10, Math.round(v.values[k] * 10), 1e-9, `team weight ${k} rounded to 0.1`);
    }
  }
});
test('[spec] item 5: weightsFor(date) returns the version in force on that date; future versions never apply backwards', () => {
  const W = weightsModule();
  const first = W.VERSIONS[0];
  assert.equal(W.weightsFor('1900-01-01').version, first.version);
  assert.equal(W.weightsFor(first.date).version, first.version);
  const sorted = [...W.VERSIONS].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  assert.equal(W.weightsFor('9999-12-31').version, sorted[sorted.length - 1].version);
});
test('[spec] G19 / A19: the weights carry a sacrifice fly worth more than an out and less than a single', () => {
  const W = weightsModule();
  for (const v of W.VERSIONS) assert.ok(v.values.sf > 0 && v.values.sf < v.values.h1, `${v.version}: sf ${v.values.sf}`);
});
test('[spec] G32: MLB 2013 event rates fed to the Markov derivation reproduce the MLB 2013 weight ratios (±0.1 of 1B)', () => {
  const W = weightsModule();
  // MLB 2013 per-PA rates (league totals, HBP folded into BB, batted outs split 44/44/12 ground/fly/pop)
  const pa = 185092, outs = 166070 - 42093 - 36710;
  const rates = {bb: 16176 / pa, s1: 28438 / pa, s2: 8222 / pa, s3: 772 / pa, hr: 4661 / pa, k: 36710 / pa,
    go: 0.44 * outs / pa, fo: (0.44 * outs + 1213) / pa, po: 0.12 * outs / pa};
  const w = W.markovLinearWeights(rates, LM.ADVANCE);
  for (const k of ['bb', 'h2', 'h3', 'hr']) near(w[k] / w.h1, MLB_2013[k] / MLB_2013.h1, 0.1, `${k}/1B ${(w[k] / w.h1).toFixed(3)} vs ${(MLB_2013[k] / MLB_2013.h1).toFixed(3)}`);
});
test('[spec] G32: scaled to the team, team wOBA equals team OBP', () => {
  const W = weightsModule();
  const t = {pa: 128, ab: 99, bb: 25, h1: 33, h2: 3, h3: 2, hr: 2, sf: 4};
  const w = W.scaleToObp(MLB_2013, t);
  const woba = (w.bb * t.bb + w.h1 * t.h1 + w.h2 * t.h2 + w.h3 * t.h3 + w.hr * t.hr) / (t.ab + t.bb + t.sf);
  const obp = (t.h1 + t.h2 + t.h3 + t.hr + t.bb) / (t.ab + t.bb + t.sf);
  near(woba, obp, 1e-12);
});

// ================================================================================================
// 丁 MVP (items 11–13; A17a, A19, A21, G28, G82, G48)
// ================================================================================================
test('[spec] A17a: a strikeout costs the same as any other batted out (no extra K penalty)', () => {
  const ti = insights([], []);
  near(ti.mvpScore(row({k: 1}), 0.45), ti.mvpScore(row({}), 0.45), 1e-12, 'K vs GO');
});
test('[spec] G28: a double play scores below a single out', () => {
  const ti = insights([], []);
  assert.ok(ti.mvpScore(row({dp: 1}), 0.45) < ti.mvpScore(row({}), 0.45));
});
test('G28: the SF case beats the GO case', () => {
  const ti = insights([], []);
  assert.ok(ti.mvpScore(row({ab: 0, sf: 1}), 0.45) > ti.mvpScore(row({}), 0.45));
});
test('[spec] item 11: the MVP reports the weights version in force on the game date', () => {
  const g = makeGame('g1', '2026-12-05', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H')]);
  const ti = insights([g], pageLogs(ctxFor([g]), []));
  const mvp = ti.gameMvp(g, ctxFor([g]).buildGameLogs(g));
  assert.ok(mvp, 'expected an MVP');
  assert.equal(mvp.weightsVersion, weightsModule().weightsFor('2026-12-05').version);
});
test('[spec] G48 + item 5: adding a later game changes neither the earlier MVP nor its weights version', () => {
  const g1 = makeGame('g1', '2026-01-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', 'K', {outsAdded: 1}), pa('P02', '1H')]);
  const g2 = makeGame('g2', '2026-02-01', [pa('P03', 'HR', {runsScored: 1}), pa('P03', 'HR', {runsScored: 1})]);
  const rows1 = ctxFor([g1]).buildGameLogs(g1);
  const before = insights([g1], pageLogs(ctxFor([g1]), [])).gameMvp(g1, rows1);
  const after = insights([g1, g2], pageLogs(ctxFor([g1, g2]), [])).gameMvp(g1, rows1);
  assert.equal(after.name, before.name);
  near(after.score, before.score, 1e-12);
  assert.ok(before.weightsVersion, 'weights version on the MVP');
  assert.equal(after.weightsVersion, before.weightsVersion);
});
test('[spec] G82: with no pre-game data the baseline is the team average and says so', () => {
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H'), pa('P03', 'GO', {outsAdded: 1})]);
  const ti = insights([g], []); // no logs dated before the game
  const mvp = ti.gameMvp(g, ctxFor([g]).buildGameLogs(g));
  assert.ok(mvp, 'expected an MVP');
  assert.equal(mvp.baselineKind, 'team-average');
});
test('[spec] item 11: the baseline uses only pre-game data (the game\'s own rows are not in it)', () => {
  const old = {id: 'log_old', gameId: 'g0', date: '2026-01-01', name: 'P04', pa: 10, ab: 10, h: 2, h2: 0, h3: 0, hr: 0, bb: 0};
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'HR', {runsScored: 1}), pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H')]);
  const rows = ctxFor([g]).buildGameLogs(g);
  const ti = insights([g], [...rows.map(r => ({...r, gameId: 'g1', date: '2026-03-01'})), old]);
  near(ti.teamWobaBaseline(g), (0.89 * 2) / 10, 1e-9, 'baseline = pre-game logs only');
  assert.equal(ti.gameMvp(g, rows).baselineKind, 'pre-game');
});
test('[spec] G28: the baseline follows the stats-exclude switch (reads the analysis logs when the page provides them)', () => {
  const a = {id: 'l1', gameId: 'g0', date: '2026-01-01', name: 'P04', pa: 4, ab: 4, h: 0, h2: 0, h3: 0, hr: 0, bb: 0};
  const b = {id: 'l2', gameId: 'g0', date: '2026-01-01', name: 'P05', pa: 4, ab: 4, h: 4, h2: 0, h3: 0, hr: 4, bb: 0};
  const g = makeGame('g1', '2026-03-01', [pa('P01', '1H')]);
  const ti = insights([g], [a, b], {getAnalysisLogs: () => [a]}); // P05 switched off by the page
  near(ti.teamWobaBaseline(g), 0, 1e-12);
});
test('[spec] item 11: an exact tie names both players', () => {
  // G2 (R72): a third batter with an out, so the team-average baseline (G82, no pre-game data) is below the two home runs;
  // with only the two tied batters the baseline equals their score and nobody is above it.
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', 'HR', {runsScored: 1}), pa('P03', 'GO', {outsAdded: 1})]);
  const ti = insights([g], []);
  const mvp = ti.gameMvp(g, ctxFor([g]).buildGameLogs(g));
  assert.ok(mvp && Array.isArray(mvp.tied), 'tied list');
  assert.deepEqual([...mvp.tied].sort(), ['P01', 'P02']);
});
test('item 11: a player with 0 PA is never the MVP', () => {
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'GO', {outsAdded: 1})]);
  const ti = insights([g], []);
  const mvp = ti.gameMvp(g, [{name: 'P02', slot: 2, pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, k: 0}, ...ctxFor([g]).buildGameLogs(g)]);
  assert.ok(!mvp || mvp.name !== 'P02');
});
test('[spec] PO-105: the award is named 「單場最佳打者（MVP）」', () => {
  const files = ['team-insights.js', 'game-analysis.js', 'app-review.js'].filter(f => fs.existsSync(path.join(root, f)));
  assert.ok(files.some(f => read(f).includes('單場最佳打者（MVP）')));
});

// ================================================================================================
// 丙 Diagnosis (items 9–10; B13, B6, R64)
// ================================================================================================
function diagnostics() {
  const ctx = {window: {}, StatsCore: S, AbilityCard: AC, ABILITY_PARAMS: AP};
  vm.createContext(ctx);
  vm.runInContext(read('player-diagnostics.js'), ctx);
  return ctx.window.PlayerDiagnostics;
}
function player(c) {
  const p = {name: 'P01', pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, k_swing: 0, k_foul: 0, bip: 0, ld: 0, gb: 0, fb: 0, pu: 0, pull: 0, cent: 0, oppo: 0, ...c};
  const tb = p.h + p.h2 + 2 * p.h3 + 3 * p.hr;
  p.avg = p.ab ? p.h / p.ab : 0; p.obp = p.pa ? (p.h + p.bb) / p.pa : 0; p.slg = p.ab ? tb / p.ab : 0;
  p.ops = p.obp + p.slg; p.iso = p.slg - p.avg; p.k_pct = p.pa ? p.k / p.pa : 0; p.bb_pct = p.pa ? p.bb / p.pa : 0;
  for (const t of ['ld', 'gb', 'fb', 'pu', 'pull', 'cent', 'oppo']) p[`${t}_pct`] = p.bip ? p[t] / p.bip : 0;
  p.tracked = p.bip > 0; p.ops_plus = p.ops_plus ?? 100;
  return p;
}
const TEAM = {k: 0.08, bb: 0.11, iso: 0.26, avg: 0.47, ld: 0.35, gb: 0.28, air: 0.36, bip: 200, rates: null, qualified: []};
test('B6: the diagnosis prior keeps the old values {k 20, bb 30, iso 40, bip 6}', () => {
  assert.deepEqual({...diagnostics().PRIOR}, {k: 20, bb: 30, iso: 40, bip: 6});
});
test('[spec] B13: below PA 20 nothing triggers, however extreme', () => {
  const r = diagnostics().diagnose(player({pa: 19, ab: 19, k: 12, h: 3, bip: 30, fb: 28, ld: 1, gb: 1}), TEAM);
  assert.equal(r.issues.length, 0, JSON.stringify(r.issues.map(i => i.key)));
});
// G2 (R72, director G1 ruling 3): BIP >= 25 applies to the batted-ball axes only; the per-PA axes (K, BB, ISO) need PA >= 20.
test('[spec] B13 / 衝突裁定 1 / ruling 3: below BIP 25 no batted-ball axis triggers; the per-PA K axis still can', () => {
  const r = diagnostics().diagnose(player({pa: 40, ab: 40, k: 20, h: 8, bip: 24, fb: 22, ld: 1, gb: 1}), TEAM);
  assert.equal(r.issues.filter(i => ['air', 'gb', 'ld'].includes(i.key)).length, 0, JSON.stringify(r.issues.map(i => i.key)));
  assert.ok(r.issues.some(i => i.key === 'k'), 'K at PA 40 is read on its own denominator');
  const r2 = diagnostics().diagnose(player({pa: 40, ab: 40, k: 3, h: 18, bip: 37, fb: 33, ld: 2, gb: 2}), TEAM);
  assert.ok(r2.issues.some(i => i.key === 'air'), 'at BIP 37 the fly-ball axis is read');
});
test('[spec] B13: a clear deviation at PA 60 / BIP 30 triggers, worded as an observation', () => {
  const r = diagnostics().diagnose(player({pa: 60, ab: 60, k: 25, h: 20, bip: 30, fb: 26, ld: 2, gb: 2}), TEAM);
  const k = r.issues.find(i => i.key === 'k');
  assert.ok(k, 'K issue');
  assert.match(k.title, /觀察/);
});
test('[spec] R64: the score and the text read the same shrunk value as the ability card', () => {
  const D = diagnostics();
  const p = player({pa: 60, ab: 60, k: 25, h: 20, bip: 30, fb: 26, ld: 2, gb: 2});
  const r = D.diagnose(p, TEAM);
  const card = AC.betaPosterior(p.k, p.pa, TEAM.k, AP.items.k_pct.tau2);
  assert.ok(r.shrunk && Number.isFinite(r.shrunk.k), 'diagnose exposes its shrunk rates');
  near(r.shrunk.k, card.mean, 1e-9);
});
test('[spec] item 10 / G54: with everyone at the team average, each axis false-triggers at most 10% (PA 20/40/60)', () => {
  const D = diagnostics();
  let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const binom = (n, q) => { let c = 0; for (let i = 0; i < n; i++) if (rnd() < q) c++; return c; };
  for (const PA of [20, 40, 60]) {
    const hits = {}; const N = 2000;
    for (let i = 0; i < N; i++) {
      const bip = binom(PA * 2, 0.33); // generous BIP so the batted-ball axes are exercised too
      const ld = binom(bip, TEAM.ld), gb = binom(bip - ld, TEAM.gb / (1 - TEAM.ld));
      const ab = PA - binom(PA, TEAM.bb), h = binom(ab, TEAM.avg), x = binom(h, 0.3);
      const p = player({pa: PA, ab, k: binom(PA, TEAM.k), bb: PA - ab, h, h2: x, bip, ld, gb, fb: bip - ld - gb});
      for (const issue of D.diagnose(p, TEAM).issues) hits[issue.key] = (hits[issue.key] || 0) + 1;
    }
    for (const [axis, n] of Object.entries(hits)) assert.ok(n / N <= 0.10, `PA ${PA} axis ${axis}: ${(100 * n / N).toFixed(1)}%`);
  }
  assert.ok(D.TRIGGER && D.TRIGGER.pa === 20 && D.TRIGGER.bip === 25, 'trigger thresholds exported (PA 20, BIP 25)');
});
test('[spec] G47 / A9: no "about X more hits" and no luck reading in the diagnosis', () => {
  const D = diagnostics();
  const team = {...TEAM, rates: {line: {hit: 0.8}, fly: {hit: 0.1}, grounder: {hit: 0.2}, popup: {hit: 0.02}}};
  const p = player({pa: 60, ab: 60, k: 2, h: 15, bip: 40, fb: 30, ld: 5, gb: 5, xba: 0.6, t_avg: 0.25});
  const text = JSON.stringify(D.diagnose(p, team));
  assert.doesNotMatch(text, /約多 [\d.]+ 支安打|運氣/);
});

// ================================================================================================
// 乙 Removals (item 7) and the pitcher page (item 8)
// ================================================================================================
test('[spec] item 7: removed metrics leave no trace in the page code, glossary or README (grep 0)', () => {
  const files = ['index.html', 'README.md', 'docs/STATS_FORMULAS.md', ...fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'changelog.js')];
  const patterns = [/\bxBA\b/, /\bxSLG\b/, /\bxwOBA\b/, /\bxba\b/, /\bSDI\b/, /\bsdi\b/, /sFIP/, /神級壓制/, /運氣因子/, /teamRcPer3/, /約多 \$\{/];
  const hits = [];
  for (const f of files) {
    const text = read(f);
    for (const re of patterns) if (re.test(text)) hits.push(`${f}: ${re}`);
  }
  assert.deepEqual(hits, []);
});
test('[spec] item 8 / G31: pitcher on-base allowed only gets worse when hits allowed go up', () => {
  assert.equal(typeof S.pitcherOnBase, 'function', 'StatsCore.pitcherOnBase');
  for (let bf = 1; bf <= 30; bf++) for (let bb = 0; bb <= Math.min(bf, 5); bb++) for (let h = 0; h + bb < bf; h++) {
    assert.ok(S.pitcherOnBase({bf, h: h + 1, bb}) >= S.pitcherOnBase({bf, h, bb}), `bf ${bf} bb ${bb} h ${h}`);
  }
});
