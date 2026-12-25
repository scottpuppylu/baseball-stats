// WO-33 S2: one regression test per KNOWN_ISSUES row (group S2) whose fix is already in the code. Each test is named
// test_ki_<row id>_<slug> and fails if that row's fix is reverted. Players are codes (P01...), never names.
// Row R72 is a process item (old tests pinned the old behaviour) and has no test here; see out\WO-33\s2\tests_S2.tsv.
// Source-text checks never print the matched text (index.html is only searched with fixed patterns).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const SW = require('../stats-weights.js');
const LM = require('../lineup-model.js');
const PH = require('../player-health.js');
const {appContext, pageLogs, extract} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const near = (a, b, d = 1e-9, msg) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) < d, msg || `${a} != ${b}`);
const plain = v => JSON.parse(JSON.stringify(v));
// Never use assert.match / doesNotMatch on page text: a failure would print the whole file.
const has = (text, re) => re.test(text);
const absent = (file, re) => assert.ok(!has(read(file), re), `${file} still contains ${re}`);
const present = (file, re) => assert.ok(has(read(file), re), `${file} lacks ${re}`);

// Files whose text reaches the page (code and markup); comments included, so patterns are chosen to hit only live names.
const PAGE_FILES = ['index.html', 'app-shell.js', 'app-lineup.js', 'app-media.js', 'app-stats.js', 'app-pitching.js', 'app-scorebook.js',
  'app-review.js', 'player-diagnostics.js', 'team-insights.js', 'team-records.js', 'ui-app.js', 'ui-comfort.js']
  .filter(f => fs.existsSync(path.join(root, f)));
const noneInPage = (re, files = PAGE_FILES) => { for (const f of files) absent(f, re); };
// Visible text: closed <details> bodies (algo-change notes, retired-metric reasons) are not on the surface.
const surface = t => t.replace(/<details[\s\S]*?<\/details>/g, '');

// ---- hand-made scorebook games (same shape as tests/wo24-spec.test.cjs) ------------------------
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
const rowsOf = g => ctxFor([g]).buildGameLogs(g);
function insights(games, logs, {weights = SW, extra = {}} = {}) {
  const ctx = ctxFor(games, extra);
  ctx.allLogs = logs;
  ctx.getFilteredLogs = () => logs;
  ctx.window = ctx;
  ctx.siteHooks = {after() {}};
  ctx.StatsWeights = weights;
  vm.runInContext(read('team-insights.js'), ctx);
  return ctx.teamInsights;
}
const row = extra => ({name: 'P01', slot: 1, pa: 1, ab: 1, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, dp: 0, ...extra});
const statsOf = (logs, games = []) => Object.fromEntries(ctxFor(games).getAggregatedStats(logs).players.map(p => [p.name, plain(p)]));
const logRow = (name, c = {}) => {
  const r = {id: `log_${++seq}`, name, date: '2026-10-01', tag: 'G1', pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, ...c};
  r.h1 = r.h - r.h2 - r.h3 - r.hr;
  return r;
};
function pitcherStats(games) {
  const ctx = ctxFor(games, {baselinePitchingStats: [], document: {getElementById: () => null}, window: {allGames: games}});
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  return Object.fromEntries(ctx.getAggregatedPitcherStats().map(p => [p.name, plain(p)]));
}
const pitchGame = (events, id = 'g1') => makeGame(id, '2026-10-01', [pa('P02', 'GO', {outsAdded: 1})],
  events.map(([type, extra = {}]) => evt(type, {pitcher: 'P01', ...extra})));

// ---- player diagnostics (same loader as tests/wo24-spec.test.cjs) -------------------------------
function diagnostics() {
  const ctx = {window: {}, StatsCore: S, AbilityCard: require('../ability-card.js'), ABILITY_PARAMS: require('../ability-params.js')};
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
const issueKeys = r => r.issues.map(i => i.key);

// ---- a stats-weights.js with one more (test) version appended, as a season refit would add it -----
const V2 = {version: 'test-v2', label: 'test v2', plain: 'test v2', date: '2027-01-01', method: 'test',
  values: {bb: 0.7, h1: 1.0, h2: 1.3, h3: 1.6, hr: 2.0, sf: 0.3, dp: -0.5}, scale: 1.0};
function weightsWithV2() {
  const src = read('stats-weights.js');
  const marker = '\n  ]);\n\n  const byDate';
  assert.ok(src.includes(marker), 'stats-weights.js: the VERSIONS list end moved; update the test helper');
  const ctx = vm.createContext({});
  vm.runInContext(src.replace(marker, `,\n    Object.freeze(${JSON.stringify(V2)})${marker}`), ctx);
  return ctx.StatsWeights;
}

// ================================================================================================
// Weights version file (stats-weights.js)
// ================================================================================================
test('test_ki_g05_weights_marked_borrowed_not_validated', () => {
  const v = SW.VERSIONS[0];
  assert.equal(v.borrowed, true);
  assert.equal(v.intervals, null, 'a borrowed version has no team interval');
  assert.ok(/借用/.test(v.method) && /G78 未過/.test(v.method), 'method says borrowed and that G78 did not pass');
  assert.ok(v.teamEstimate && v.teamEstimate.games > 0, 'the team estimate that failed validation is kept');
  present('index.html', /權重借用大聯盟 2013 年的比例/);
});

test('test_ki_g20_mvp_reads_dated_weights_version', () => {
  assert.equal(typeof SW.weightsFor, 'function');
  assert.equal(SW.weightsFor('2026-12-10').version, 'borrowed-mlb2013');
  const g = makeGame('g1', '2026-12-10', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H'), pa('P03', 'GO', {outsAdded: 1})]);
  const mvp = insights([g], []).gameMvp(g, rowsOf(g));
  assert.ok(mvp, 'expected an MVP');
  assert.equal(mvp.weightsVersion, SW.weightsFor(g.date).version);
  assert.equal(mvp.weightsLabel, SW.weightsFor(g.date).label);
});

test('test_ki_g32_blend_rates_and_scale_to_obp_invariant', () => {
  // 100 team PA with 10 walks, prior 5 % walks over 400 pseudo-PA: (10 + 400 x .05) / 500 = .06.
  near(SW.blendRates({pa: 100, bb: 10}, {bb: 0.05}, 400).bb, 0.06, 1e-12);
  near(SW.blendRates({pa: 0}, {bb: 0.05}, 400).bb, 0.05, 1e-12, 'no team PA -> the prior');
  // scaleToObp: the scaled weights applied to the team counts give the times on base (league wOBA = OBP).
  const t = {ab: 80, bb: 10, sf: 2, h1: 20, h2: 6, h3: 2, hr: 3};
  const w = SW.scaleToObp(SW.CURRENT.values, t);
  const on = t.h1 + t.h2 + t.h3 + t.hr + t.bb;
  near(w.bb * t.bb + w.h1 * t.h1 + w.h2 * t.h2 + w.h3 * t.h3 + w.hr * t.hr, on, 1e-9);
  near(w.h2 / w.h1, SW.CURRENT.values.h2 / SW.CURRENT.values.h1, 1e-12, 'the ratios are kept');
  assert.equal(typeof SW.markovLinearWeights, 'function', 'the derivation helper stays for the season refit');
});

test('test_ki_g78_weights_label_and_values_mlb2013', () => {
  const v = SW.CURRENT;
  assert.ok(/借用/.test(v.label));
  for (const [k, x] of Object.entries({bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10})) near(v.values[k], x, 1e-12, k);
  const shown = SW.versionText();
  assert.ok(shown.startsWith('得分權重：'));
  assert.ok(!shown.includes(v.version), 'the page line shows no version code (PO-111)');
});

test('test_ki_algo_a20_frozen_dated_version_file', () => {
  assert.ok(Object.isFrozen(SW.VERSIONS) && SW.VERSIONS.every(v => Object.isFrozen(v) && Object.isFrozen(v.values)));
  for (const v of SW.VERSIONS) {
    for (const k of ['version', 'label', 'date', 'method', 'values', 'scale']) assert.ok(v[k] !== undefined, `${v.version}.${k}`);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(v.date));
  }
  const byDate = [...SW.VERSIONS].sort((a, b) => a.date.localeCompare(b.date));
  assert.equal(SW.CURRENT, byDate[byDate.length - 1]);
  assert.equal(SW.weightsFor('2020-01-01'), byDate[0], 'games before the first version use the first one');
  assert.equal(SW.weightsFor(null), byDate[0]);
});

test('test_ki_cov_ca31_new_version_keeps_original_by_date', () => {
  const W = weightsWithV2();
  assert.equal(W.VERSIONS.length, SW.VERSIONS.length + 1);
  assert.equal(W.weightsFor('2026-12-10').version, 'borrowed-mlb2013', 'old date -> original version');
  assert.equal(W.weightsFor('2027-03-01').version, 'test-v2', 'new date -> recalculated version');
  assert.deepEqual(plain(W.weightsFor('2026-12-10').values), plain(SW.CURRENT.values), 'the original stays unchanged');
  assert.equal(W.CURRENT.version, 'test-v2');
});

test('test_ki_cov_d65_old_game_mvp_unchanged_after_new_version', () => {
  const W = weightsWithV2();
  const old = makeGame('g1', '2026-12-10', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H'), pa('P03', 'GO', {outsAdded: 1})]);
  const later = makeGame('g2', '2027-02-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H'), pa('P03', 'GO', {outsAdded: 1})]);
  const before = insights([old], []).gameMvp(old, rowsOf(old));
  const after = insights([old, later], [], {weights: W}).gameMvp(old, rowsOf(old));
  assert.equal(after.weightsVersion, 'borrowed-mlb2013');
  assert.equal(after.name, before.name);
  near(after.score, before.score, 1e-12, 'a new version never rescored the old game');
  const next = insights([old, later], [], {weights: W}).gameMvp(later, rowsOf(later));
  assert.equal(next.weightsVersion, 'test-v2');
  assert.ok(Math.abs(next.score - before.score) > 1e-6, 'the new game reads the new weights');
});

// ================================================================================================
// Game MVP (team-insights.js)
// ================================================================================================
test('test_ki_g19_sf_has_weight_and_mvp_value', () => {
  const v = SW.CURRENT.values;
  assert.ok(v.sf > 0 && v.sf < v.h1, `sf ${v.sf} must be worth something but less than a single`);
  const ti = insights([], []);
  assert.ok(ti.mvpScore(row({ab: 0, sf: 1}), 0.45) > ti.mvpScore(row({}), 0.45), 'SF beats a plain out');
});

test('test_ki_algo_a19_sf_scores_exactly_sf_weight', () => {
  const ti = insights([], []);
  assert.ok(SW.CURRENT.values.sf > 0, 'SF is worth runs in the weights');
  // An SF plate appearance is left out of the "average PA" term, so its score is the version's sf value for any baseline.
  for (const base of [0.3, 0.6]) near(ti.mvpScore(row({ab: 0, sf: 1}), base), SW.CURRENT.values.sf, 1e-12, `base ${base}`);
});

test('test_ki_cov_d63_sf_value_read_from_version_in_game_mvp', () => {
  const ti = insights([], []);
  const custom = {version: 'x', label: 'x', scale: 1.2, values: {...SW.CURRENT.values, sf: 0.3}};
  near(ti.mvpScore(row({ab: 0, sf: 1}), 0.5, custom), 0.3, 1e-12, 'mvpScore reads sf from the weights it is given');
  const g = makeGame('g1', '2026-10-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', 'SF', {runsScored: 1, outsAdded: 1})]);
  const rows = rowsOf(g);
  const p02 = rows.find(r => r.name === 'P02');
  assert.equal(p02.sf, 1, 'the scorebook SF becomes sf 1 in the game row');
  const mvp = insights([g], []).gameMvp(g, rows);
  assert.ok(SW.weightsFor(g.date).values.sf > 0);
  near(mvp.ranked.find(r => r.name === 'P02').score, SW.weightsFor(g.date).values.sf, 1e-12);
});

test('test_ki_algo_a17a_strikeout_scores_like_other_out', () => {
  const ti = insights([], []);
  for (const base of [0.3, 0.45]) near(ti.mvpScore(row({k: 1}), base), ti.mvpScore(row({}), base), 1e-12, 'K vs GO');
  absent('team-insights.js', /K_COST/);
});

test('test_ki_g53_mvp_is_batting_award_without_pitcher', () => {
  // P01 pitches the whole game and never bats; the award goes to a batter and is named as a batting award.
  const g = makeGame('g1', '2026-10-01', [pa('P02', 'HR', {runsScored: 1}), pa('P03', '1H'), pa('P04', 'GO', {outsAdded: 1})],
    [evt('K', {pitcher: 'P01', outsAdded: 1}), evt('K', {pitcher: 'P01', outsAdded: 1}), evt('K', {pitcher: 'P01', outsAdded: 1})]);
  const mvp = insights([g], []).gameMvp(g, rowsOf(g));
  assert.equal(mvp.award, '單場最佳打者（MVP）');
  assert.equal(mvp.name, 'P02');
  assert.ok(mvp.ranked.every(r => r.pa > 0 && r.name !== 'P01'), 'a pitcher without PA is never rated');
  assert.deepEqual(plain(mvp.actual), {pa: 1, ab: 1, h: 1, h2: 0, h3: 0, hr: 1, bb: 0, sf: 0, k: 0});
});

test('test_ki_g82_no_pregame_data_falls_back_to_team_average', () => {
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H'), pa('P03', 'GO', {outsAdded: 1})]);
  const mvp = insights([g], []).gameMvp(g, rowsOf(g));
  assert.equal(mvp.baselineKind, 'team-average');
  near(mvp.baseline, (2.10 + 0.89) / 3, 1e-9, 'the average of this game\'s own batters');
});

test('test_ki_cov_cr3_15_baseline_pregame_only_else_team_average', () => {
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H'), pa('P03', 'GO', {outsAdded: 1})]);
  const rows = rowsOf(g);
  assert.equal(insights([g], []).gameMvp(g, rows).baselineKind, 'team-average');
  const earlier = {id: 'l0', gameId: 'g0', date: '2026-01-01', name: 'P04', pa: 10, ab: 10, h: 2, h2: 0, h3: 0, hr: 0, bb: 0};
  const mvp = insights([g], [earlier]).gameMvp(g, rows);
  assert.equal(mvp.baselineKind, 'pre-game');
  near(mvp.baseline, (0.89 * 2) / 10, 1e-9);
});

test('test_ki_r19_mvp_baseline_has_no_leak_from_own_same_day_or_later', () => {
  const g = makeGame('g1', '2026-03-01', [pa('P01', 'HR', {runsScored: 1}), pa('P02', '1H')]);
  const rows = rowsOf(g);
  const mk = (id, gameId, date, h) => ({id, gameId, date, name: 'P04', pa: 10, ab: 10, h, h2: 0, h3: 0, hr: 0, bb: 0});
  const own = rows.map(r => ({...r, gameId: 'g1', date: '2026-03-01'}));
  const logs = [...own, mk('a', 'g0', '2026-01-01', 2), mk('b', 'g1b', '2026-03-01', 9), mk('c', 'g2', '2026-05-01', 9),
    {id: 'sum', date: '2026-12-31', tag: '114年度總數據', name: 'P05', pa: 40, ab: 40, h: 30, h2: 0, h3: 0, hr: 0, bb: 0}];
  near(insights([g], logs).teamWobaBaseline(g), (0.89 * 2) / 10, 1e-9, 'only the earlier game counts');
});

test('test_ki_algo_a21_unrecorded_score_no_mvp_same_day_excluded', () => {
  const plays = () => [pa('P01', '1H'), pa('P02', 'GO', {outsAdded: 1})];
  const unrecorded = makeGame('g1', '2026-04-01', plays()); // no runs anywhere: an unflagged 0:0
  assert.equal(insights([unrecorded], []).gameMvp(unrecorded, rowsOf(unrecorded)), null, 'no MVP without a recorded score');
  const kept = makeGame('g1', '2026-04-01', plays(), undefined, {scoreTracked: true}); // a real 0:0
  const mvp = insights([kept], []).gameMvp(kept, rowsOf(kept));
  assert.ok(mvp && mvp.name === 'P01', 'a scorer-confirmed 0:0 still gets its MVP');
  // A doubleheader's other game (same date) is not in this game's baseline, in either direction.
  const other = {id: 'o', gameId: 'g1b', date: '2026-04-01', name: 'P04', pa: 4, ab: 4, h: 4, h2: 0, h3: 0, hr: 4, bb: 0};
  assert.equal(insights([kept], [other]).gameMvp(kept, rowsOf(kept)).baselineKind, 'team-average');
});

// ================================================================================================
// 近況 baseline (team-insights.js form)
// ================================================================================================
test('test_ki_algo_a11a_form_baseline_excludes_season_summary', () => {
  const day = i => `2026-10-${String(10 + i).padStart(2, '0')}`;
  const games = [1, 2, 3, 4, 5, 6, 7].map(i => logRow('P01', {date: day(i), tag: `G${i}`, gameId: `g${i}`, pa: 4, ab: 4, h: i <= 2 ? 0 : 2}));
  const summary = logRow('P01', {date: '2026-01-01', tag: '114年度總數據', pa: 40, ab: 40, h: 30});
  const logs = [summary, ...games];
  const ti = insights([], logs);
  const f = ti.form(ti.playerGames('P01', logs));
  assert.equal(f.played.length, 7);
  assert.equal(f.season.pa, 28, 'season = the 7 single games, not the 40-PA summary row');
  assert.equal(f.base.pa, 8, 'baseline = the 2 games before the last 5');
  assert.equal(f.base.h, 0);
});

// ================================================================================================
// Batter stats (app-stats.js getAggregatedStats) and removed batter metrics
// ================================================================================================
test('test_ki_g01_bb_pct_replaces_sdi_as_discipline_axis', () => {
  const axis = S.RADAR_AXES.find(a => a.key === 'discipline');
  assert.equal(axis.field, 'bb_pct');
  assert.equal(axis.label, '選球');
  assert.ok(!S.RADAR_AXES.some(a => /sdi/i.test(a.field)));
  const p = statsOf([logRow('P01', {pa: 10, ab: 8, bb: 2, h: 2, k: 1})]).P01;
  near(p.bb_pct, 0.2, 1e-12);
  near(S.radarValue(p, axis), 0.2, 1e-12);
});

test('test_ki_r14_sdi_removed', () => {
  const p = statsOf([logRow('P01', {pa: 10, ab: 8, bb: 2, h: 2, k: 3, k_swing: 1, k_foul: 2})]).P01;
  assert.equal(p.sdi, undefined, 'no SDI field');
  noneInPage(/\bSDI\b|\bsdi\b/);
});

test('test_ki_r13_ops_plus_and_woba_index_named_for_their_formula', () => {
  const s = statsOf([logRow('P01', {pa: 4, ab: 4, h: 2}), logRow('P02', {pa: 4, ab: 4, h: 0})]);
  // P01: OBP .5 + SLG .5 = 1.0; team OBP .25 + SLG .25 = .5 -> 200. wOBA .445 vs team .2225 -> 200.
  near(s.P01.ops_plus, 200, 1e-9);
  near(s.P02.ops_plus, 0, 1e-9);
  near(s.P01.woba_idx, 200, 1e-9);
  assert.equal(s.P01.wrc_plus, undefined);
  const shell = read('app-shell.js');
  assert.ok(shell.includes('ops_plus: { card: "ops-plus", title: "攻擊指數（100＝隊平均）", formula: "攻擊指數 = 自己的 OPS ÷ 全隊 OPS × 100"'));
  assert.ok(shell.includes('woba_idx: { card: "woba-plus", title: "綜合打擊指數 (wOBA+)", formula: "wOBA+ = wOBA ÷ 全隊 wOBA × 100"'));
});

test('test_ki_algo_a2b_wrc_plus_off_pages', () => {
  const p = statsOf([logRow('P01', {pa: 4, ab: 4, h: 2}), logRow('P02', {pa: 4, ab: 4, h: 1})]).P01;
  assert.equal(p.wrc_plus, undefined);
  assert.ok(Number.isFinite(p.woba_idx), 'the same number stays only as the hidden legacy input');
  noneInPage(/wRC\+|wrc_plus/, PAGE_FILES.filter(f => f !== 'index.html'));
  assert.ok(!has(surface(read('index.html')), /wRC\+/), 'wRC+ only inside closed details (rename note, retired card)');
});

test('test_ki_r16_luck_factor_removed', () => {
  const p = statsOf([logRow('P01', {pa: 10, ab: 10, h: 4, bip: 8, ld: 4, gb: 2, fb: 2})]).P01;
  for (const k of ['luck_factor', 't_avg', 'xba']) assert.equal(p[k], undefined, k);
  noneInPage(/luck_factor|運氣因子|運氣極佳|Unlucky|luckRegressionChart|luckSampleBadge/);
});

test('test_ki_r21_xstats_fields_and_defaults_gone_from_display', () => {
  const p = statsOf([logRow('P01', {pa: 10, ab: 10, h: 4, bip: 8, ld: 4, gb: 2, fb: 2})]).P01;
  for (const k of ['xba', 'xslg', 'xwoba', 't_woba', 't_slg']) assert.equal(p[k], undefined, k);
  absent('app-stats.js', /XSTAT_DEFAULTS|getBattedBallRates/);
});

test('test_ki_r26_no_result_from_batted_ball_type', () => {
  // The batted-ball type stays descriptive: the share is shown, no hit/base estimate is made from it.
  const p = statsOf([logRow('P01', {pa: 10, ab: 10, h: 4, bip: 8, ld: 4, gb: 2, fb: 2})]).P01;
  near(p.ld_pct, 0.5, 1e-12);
  assert.ok(!Object.keys(p).some(k => /^x(ba|slg|woba|hits?)$/i.test(k)), 'no expected-result field');
  // Residual kept on purpose (PO-99, until the lineup rebuild): the hidden lineup_xwoba feeds only the legacy lineup
  // score; it is never shown. Pin that it stays out of every other page file.
  noneInPage(/lineup_xwoba/, PAGE_FILES.filter(f => !['app-stats.js', 'app-lineup.js'].includes(f)));
  absent('app-stats.js', /xBases|p\.xba =|p\.xwoba =|p\.xslg =/);
});

test('test_ki_algo_a9_expected_stats_and_luck_off_pages', () => {
  noneInPage(/\bxBA\b|\bxSLG\b|\bxwOBA\b|\bxba\b|\bxslg\b|\bxwoba\b/);
  // The scatter is gone; only its hook name stays in app-stats.js (a comment and the siteHooks call).
  assert.ok(!has(read('index.html'), /運氣迴歸|luckRegressionChart/));
  assert.ok(!has(read('app-stats.js'), /getElementById\('luckRegressionChart'\)/));
});

test('test_ki_r74_roe_fc_dp_counted_in_game_rows_and_totals', () => {
  const g = makeGame('g1', '2026-10-01', [pa('P01', 'E'), pa('P01', 'FC', {outsAdded: 1}), pa('P01', 'DP', {outsAdded: 2}), pa('P02', '1H')]);
  const r = rowsOf(g).find(x => x.name === 'P01');
  assert.deepEqual([r.roe, r.fc, r.dp], [1, 1, 1]);
  const s = statsOf(rowsOf(g), [g]).P01;
  assert.deepEqual([s.roe, s.fc, s.dp], [1, 1, 1]);
});

test('test_ki_r31_old_runner_out_records_not_plate_appearances', () => {
  const runner = {playId: 'play_runner_1700000000000', batterName: 'P01', result: '1H', runsScored: 0};
  assert.equal(S.isRunnerOutRecord(runner), true, 'an old runner-out record is known by its id, whatever its result');
  assert.equal(S.batterOuts({...runner, result: 'GO', outsAdded: 1}), 0);
  const g = makeGame('g1', '2026-10-01', [pa('P01', '1H'), runner, pa('P02', 'GO', {outsAdded: 1})]);
  const snapshot = JSON.stringify(g);
  const r = rowsOf(g).find(x => x.name === 'P01');
  assert.equal(r.pa, 1);
  assert.equal(r.h, 1);
  assert.equal(JSON.stringify(g), snapshot, 'the stored record is read, not rewritten');
});

test('test_ki_r32_archived_spray_coordinates_not_used', () => {
  const plays = () => [pa('P01', '1H', {trajectory: 'line', x: 0.2, y: 0.4, battingSide: 'R'})];
  const live = rowsOf(makeGame('g1', '2026-10-01', plays())).find(r => r.name === 'P01');
  assert.equal(live.pull, 1, 'a right-handed hit to the left side is pulled');
  const archived = rowsOf(makeGame('g1', '2026-10-01', plays(), undefined, {sprayChartArchive: {excluded: true}})).find(r => r.name === 'P01');
  assert.deepEqual([archived.pull, archived.cent, archived.oppo], [0, 0, 0], 'archived estimated coordinates give no direction');
});

test('test_ki_r50_pull_and_oppo_follow_batting_side', () => {
  assert.equal(PH.direction({x: 0.2, battingSide: 'R'}), 'pull');
  assert.equal(PH.direction({x: 0.8, battingSide: 'R'}), 'oppo');
  assert.equal(PH.direction({x: 0.8, battingSide: 'L'}), 'pull');
  assert.equal(PH.direction({x: 0.2, battingSide: 'L'}), 'oppo');
  assert.equal(PH.direction({x: 0.5, battingSide: 'L'}), 'cent');
  assert.equal(PH.direction({x: 0.2}), null, 'unknown side -> no direction guessed');
  present('app-shell.js', /pull_pct: \{[^\n]*左打者是右邊/);
});

// ================================================================================================
// Pitcher stats (app-pitching.js getAggregatedPitcherStats, stats-core.js)
// ================================================================================================
test('test_ki_r01_go_share_instead_of_go_ao', () => {
  const p = pitcherStats([pitchGame([['GO', {outsAdded: 1}], ['GO', {outsAdded: 1}], ['GO', {outsAdded: 1}]])]).P01;
  near(p.goPct, 1, 1e-12, 'GO 3, FO 0 -> 100 %, not "3"');
  assert.equal(p.goAo, undefined);
  absent('app-pitching.js', /p\.fo > 0 \? p\.go \/ p\.fo/);
});

test('test_ki_algo_a13b_go_share_excludes_double_plays', () => {
  assert.equal(S.goShare(3, 0), 1);
  assert.equal(S.goShare(0, 0), null);
  near(S.goShare(1, 3), 0.25, 1e-12);
  const p = pitcherStats([pitchGame([['GO', {outsAdded: 1}], ['FO', {outsAdded: 1}], ['DP', {outsAdded: 2}]])]).P01;
  near(p.goPct, 0.5, 1e-12, 'GO / (GO + FO); the DP is not added');
});

test('test_ki_r10_zcr_is_one_minus_walk_rate', () => {
  const p = pitcherStats([pitchGame([['BB'], ['GO', {outsAdded: 1}], ['K', {outsAdded: 1}], ['HIT'], ['FO', {outsAdded: 1}]])]).P01;
  near(p.bbRate, 1 / 5, 1e-12);
  near(p.zcr, 1 - p.bbRate, 1e-12, 'one number seen two ways');
  noneInPage(/好球帶?好投率/);
});

test('test_ki_r11_fkr_is_foul_share_of_strikeouts_only', () => {
  const p = pitcherStats([pitchGame([['K', {outsAdded: 1}], ['界外K', {outsAdded: 1}], ['GO', {outsAdded: 1}]])]).P01;
  near(p.fkr, 1 / 2, 1e-12, 'K_foul / K_total');
  const code = read('app-pitching.js');
  assert.ok(!/pitcherPr\('fkr'\)/.test(code) && !/currentP\.fkr\s*>=/.test(code), 'no rank and no verdict on FKR');
  noneInPage(/誘殺|誘陷/);
});

test('test_ki_g103_fkr_named_foul_k_share', () => {
  present('index.html', /<span class="font-bold text-white text-sm">界外K占比 \(FKR，只描述\)<\/span>/);
  present('app-pitching.js', /界外K占比/);
  noneInPage(/界外K誘陷/);
});

test('test_ki_cov_ca34_fkr_formula_denominator_all_strikeouts', () => {
  present('index.html', /FKR = 界外K \/ \(界外K \+ 揮空K \+ 未分類K\)/);
  const p = pitcherStats([pitchGame([['K', {outsAdded: 1}], ['界外K', {outsAdded: 1}], ['界外K', {outsAdded: 1}], ['K', {outsAdded: 1}]])]).P01;
  near(p.fkr, p.k_foul / p.k_total, 1e-12);
  near(p.fkr, 0.5, 1e-12);
});

test('test_ki_algo_a8_fkr_not_ranked', () => {
  assert.ok(!('fkr' in S.FIXED_SCALE), 'FKR has no ranking scale');
  const code = read('app-pitching.js');
  assert.ok(!/sort\([^\n]*fkr/.test(code), 'no list sorted by FKR');
  assert.ok(!/pitcherPr\('fkr'\)/.test(code));
});

test('test_ki_r12_sfip_replaced_by_numbers_including_hits', () => {
  const g = makeGame('g1', '2026-10-01', [pa('P03', 'GO', {outsAdded: 1})], [
    ...['HIT', 'HIT', 'HIT'].map(t => evt(t, {pitcher: 'P01'})), ...[1, 2, 3].map(() => evt('K', {pitcher: 'P01', outsAdded: 1})),
    ...[1, 2, 3].map(() => evt('GO', {pitcher: 'P02', outsAdded: 1})), ...[1, 2, 3].map(() => evt('K', {pitcher: 'P02', outsAdded: 1}))]);
  const s = pitcherStats([g]);
  // Same K and BB; the old index ignored hits and scored both alike. The on-base allowed now separates them.
  near(s.P01.onBase, 0.5, 1e-12);
  near(s.P02.onBase, 0, 1e-12);
  assert.equal(s.P01.sFip, undefined);
  noneInPage(/sFIP|sFip|神級壓制/);
});

test('test_ki_g31_pitcher_on_base_monotone', () => {
  near(S.pitcherOnBase({bf: 10, h: 2, bb: 1}), 0.3, 1e-12);
  let last = -1;
  for (let h = 0; h <= 6; h++) { const v = S.pitcherOnBase({bf: 10, h, bb: 1}); assert.ok(v > last, `h ${h}`); last = v; }
  last = -1;
  for (let bb = 0; bb <= 6; bb++) { const v = S.pitcherOnBase({bf: 10, h: 1, bb}); assert.ok(v > last, `bb ${bb}`); last = v; }
});

test('test_ki_algo_b5_pitcher_on_base_row_and_unranked', () => {
  assert.equal(S.pitcherOnBase({h: 1, bb: 1}), null, 'no batters faced -> no value');
  assert.equal(S.FIXED_SCALE.onBase.ranked, false);
  const p = pitcherStats([pitchGame([['BB'], ['GO', {outsAdded: 1}], ['HIT'], ['K', {outsAdded: 1}], ['FO', {outsAdded: 1}], ['HIT']])]).P01;
  near(p.onBase, (2 + 1) / 6, 1e-12, '(H + BB) / BF');
});

test('test_ki_r18_bip_out_rate_counts_double_play_once', () => {
  const p = pitcherStats([pitchGame([['GO', {outsAdded: 1}], ['DP', {outsAdded: 2}], ['HIT']])]).P01;
  // Outs (1 + 2) over balls in play (GO + DP + H = 3), not over GO + 2 x DP + H = 4.
  near(p.bipOutPct, 3 / 3, 1e-12);
});

test('test_ki_g38_one_out_share_never_above_one', () => {
  const p = pitcherStats([pitchGame([['DP', {outsAdded: 2}], ['DP', {outsAdded: 2}], ['HIT']])]).P01;
  near(p.bipOutPct, 4 / 3, 1e-12, 'outs per ball in play can exceed 1');
  near(p.bipOneOutPct, 2 / 3, 1e-12, '(GO + FO + DP) / BIP');
  assert.ok(p.bipOneOutPct <= 1);
});

test('test_ki_algo_d5_retired_metrics_name_their_replacements', () => {
  const html = read('index.html');
  const cards = ['retired-weighted-runs', 'retired-discipline'].map(k => {
    const at = html.indexOf(`data-gloss-key="${k}"`);
    assert.ok(at > 0, `retired card ${k}`);
    return html.slice(at, html.indexOf('</details>', at));
  });
  assert.ok(cards[0].includes('綜合打擊'), 'wRC+ -> 綜合打擊指數');
  assert.ok(cards[1].includes('保送率') && cards[1].includes('三振率'), 'discipline index -> BB% and K%');
  const retired = html.slice(html.indexOf('data-retired-section'));
  assert.ok(retired.includes('場內安打率'), 'expected stats -> BABIP');
  assert.ok(retired.includes('被上壘率'), 'sFIP -> on-base allowed');
  // The replacements exist in code.
  assert.ok(S.RADAR_AXES.some(a => a.field === 'bb_pct') && S.RADAR_AXES.some(a => a.field === 'babip'));
  assert.equal(typeof S.pitcherOnBase, 'function');
  present('app-stats.js', /p\.woba_idx =/);
});

// ================================================================================================
// Player diagnostics (player-diagnostics.js)
// ================================================================================================
test('test_ki_g47_diagnosis_ignores_removed_expected_stats', () => {
  const D = diagnostics();
  const base = player({pa: 40, ab: 40, k: 4, h: 14, bip: 34, fb: 10, ld: 12, gb: 12, ops_plus: 100});
  const withX = {...base, xba: 0.15, t_avg: 0.6, xwoba: 0.2, luck_factor: 0.45};
  const a = plain(D.diagnose(base, TEAM)), b = plain(D.diagnose(withX, TEAM));
  assert.deepEqual(b, a, 'old expected-stat fields change nothing');
  assert.equal(b.luck, undefined);
  const text = JSON.stringify(b);
  assert.ok(!/約多 [\d.]+ 支安打|運氣/.test(text));
  absent('player-diagnostics.js', /p\.xba|p\.t_avg|luck_factor/);
});

test('test_ki_g70_triggers_need_sample_and_speak_as_observation', () => {
  const D = diagnostics();
  assert.deepEqual({...D.TRIGGER}, {pa: 20, bip: 25});
  const low = D.diagnose(player({pa: 19, ab: 19, k: 12, h: 3, bip: 30, fb: 28, ld: 1, gb: 1}), TEAM);
  assert.equal(low.issues.length, 0, 'PA 19: nothing triggers, however extreme');
  const high = D.diagnose(player({pa: 60, ab: 60, k: 25, h: 20, bip: 30, fb: 26, ld: 2, gb: 2}), TEAM);
  assert.ok(high.issues.length > 0);
  assert.ok(high.issues.every(i => i.title.startsWith('觀察：')), JSON.stringify(high.issues.map(i => i.title)));
});

test('test_ki_algo_b13_bip_gate_for_batted_ball_axes_only', () => {
  const D = diagnostics();
  const r = D.diagnose(player({pa: 40, ab: 40, k: 20, h: 8, bip: 24, fb: 22, ld: 1, gb: 1}), TEAM);
  assert.ok(!issueKeys(r).some(k => ['air', 'gb', 'ld'].includes(k)), 'BIP 24: no batted-ball issue');
  assert.ok(issueKeys(r).includes('k'), 'the per-PA K axis is read at PA 40');
  const r2 = D.diagnose(player({pa: 40, ab: 40, k: 3, h: 18, bip: 37, fb: 33, ld: 2, gb: 2}), TEAM);
  assert.ok(issueKeys(r2).includes('air'), 'BIP 37: the fly-ball axis is read');
});

test('test_ki_r24_archetype_follows_sample_and_triggers', () => {
  const D = diagnostics();
  const low = D.diagnose(player({pa: 19, ab: 19, k: 12, h: 3, bip: 30, fb: 28, ld: 1, gb: 1}), TEAM);
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
  assert.equal(low.archetype.label, '目前 19 打席', 'too few PA: the count, no type label');
  assert.equal(low.reliability.level, 'low');
  const kHeavy = D.diagnose(player({pa: 60, ab: 60, k: 25, h: 20, bip: 30, fb: 10, ld: 10, gb: 10}), TEAM);
  assert.equal(kHeavy.archetype.label, '三振風險型');
  assert.ok(issueKeys(kHeavy).includes('k'), 'the label matches a triggered issue');
});

test('test_ki_r64_diagnosis_uses_card_shrunk_rate_and_sample_gate', () => {
  const D = diagnostics();
  const AC = require('../ability-card.js'), AP = require('../ability-params.js');
  const p = player({pa: 60, ab: 60, k: 25, h: 20, bip: 30, fb: 26, ld: 2, gb: 2});
  const r = D.diagnose(p, TEAM);
  near(r.shrunk.k, AC.betaPosterior(p.k, p.pa, TEAM.k, AP.items.k_pct.tau2).mean, 1e-9, 'score and text read the card\'s shrunk K%');
  const tiny = D.diagnose(player({pa: 10, ab: 10, k: 8, h: 1, bip: 5, fb: 5}), TEAM);
  assert.equal(tiny.issues.length, 0, 'BIP 5 / PA 10 no longer triggers');
});

// ================================================================================================
// Score records (stats-core.js scoreCheck, app-review.js editor)
// ================================================================================================
test('test_ki_r2_n1_unrecorded_score_flagged_not_zero_zero', () => {
  const game = extra => ({id: 'gx', ourRole: '先攻', finalScore: {us: 0, opp: 0}, innings: [], ...extra});
  const unflagged = S.scoreCheck(game({}), isInningOurBat);
  assert.equal(unflagged.tracked, false);
  assert.equal(unflagged.reason, 'zero-zero-unrecorded');
  assert.equal(S.scoreCheck(game({scoreTracked: false, finalScore: {us: 3, opp: 1}}), isInningOurBat).reason, 'flagged-untracked');
  assert.equal(S.scoreCheck(game({scoreTracked: true}), isInningOurBat).tracked, true, 'a confirmed 0:0 is a real score');
  const ctx = ctxFor([]);
  assert.equal(ctx.isGameScoreRecorded(game({})), false);
});

test('test_ki_r63_editor_save_does_not_turn_blank_score_into_zero_zero', () => {
  const run = (scoreUs, scoreOpp) => {
    const fields = {editGameOpponent: 'T1', editGameDate: '2026-10-01', editGameTag: '', editGamePitcher: 'P01', editGameScoreUs: scoreUs, editGameScoreOpp: scoreOpp};
    const document = {getElementById: id => (id in fields ? {value: fields[id]} : null)};
    const ctx = ctxFor([], {document});
    vm.runInContext(extract('applyReviewFormToGame'), ctx);
    const game = {id: 'g1', date: '2026-10-01', ourRole: '先攻', finalScore: {us: 0, opp: 0}, innings: []};
    ctx.applyReviewFormToGame(game);
    return {game: plain(game), recorded: ctx.isGameScoreRecorded(game)};
  };
  const blank = run('', '');
  assert.equal(blank.game.scoreTracked, undefined, 'saving other fields leaves the score unrecorded');
  assert.equal(blank.recorded, false);
  const typed = run('0', '0');
  assert.equal(typed.game.scoreTracked, true, 'typing 0 and 0 records a real 0:0');
  assert.equal(typed.recorded, true);
  const scored = run('5', '');
  assert.equal(scored.game.scoreTracked, true);
  assert.deepEqual(scored.game.finalScore, {us: 5, opp: 0});
});

// ================================================================================================
// Scorebook spot input (app-scorebook.js, scorebook-v2.js)
// ================================================================================================
test('test_ki_r62_hits_get_no_automatic_field_spot', () => {
  absent('scorebook-v2.js', /HIT_SPOT/);
  const code = read('app-scorebook.js');
  const start = code.indexOf('window.selectOutcome = function(outc) {');
  assert.ok(start > 0);
  const body = code.slice(start, code.indexOf('\n    };', start));
  assert.ok(!/selectFieldPosition\(/.test(body), 'selectOutcome never picks a spot for a hit');
  assert.ok(/clearFieldSpot\(\)/.test(body), 'a catcher / bases spot is cleared, not replaced');
});

test('test_ki_r2_n4_play_input_location_defaults_to_null', () => {
  const code = read('app-scorebook.js');
  const blocks = code.match(/currentPlayInput = window\.currentPlayInput = \{[\s\S]*?\n\s*\};/g) || [];
  assert.equal(blocks.length, 2, 'the initial input and the reset after each plate appearance');
  for (const b of blocks) {
    assert.ok(/location: null,/.test(b) && /x: null,/.test(b) && /y: null,/.test(b), 'no default spot or coordinates');
    assert.ok(!/location: '2B'/.test(b));
  }
  present('scorebook-v2.js', /Object\.assign\(window\.currentPlayInput, \{location: null, x: null, y: null\}\)/);
});

// ================================================================================================
// Lineup model game length (lineup-recommender.js, lineup-model.js)
// ================================================================================================
const TEAM_RATES = {bb: 0.115, k: 0.07, s1: 0.29, s2: 0.10, s3: 0.035, hr: 0.03, gbShare: 0.45, puShare: 0.10, prior: {...LM.PRIOR_PA}};
test('test_ki_sweep_b43_history_calibrated_as_60_minute_games', () => {
  const src = read('lineup-recommender.js');
  const consts = src.match(/  const GAME_MINUTES = [^\n]*\n  const HISTORY_FORMAT = [^\n]*\n/);
  assert.ok(consts, 'GAME_MINUTES / HISTORY_FORMAT lines');
  const ctx = vm.createContext({});
  vm.runInContext(`${consts[0]}\nthis.out = {GAME_MINUTES, HISTORY_FORMAT};`, ctx);
  assert.equal(ctx.out.GAME_MINUTES, 60);
  assert.deepEqual(plain(ctx.out.HISTORY_FORMAT), {timeLimit: 60, rule: 'noNewInning', maxInnings: 7});
  assert.equal(LM.DEFAULTS.timeLimit, 60);
  // A saved old 90-minute setting is ignored.
  const fn = src.slice(src.indexOf('  function loadSettings() {'), src.indexOf('\n  }\n', src.indexOf('  function loadSettings() {')) + 4);
  const lctx = vm.createContext({JSON, Math, Number, localStorage: {getItem: () => JSON.stringify({timeLimit: 90, maxInnings: 7})}});
  vm.runInContext(`${consts[0]}const SETTINGS_KEY = 'k';\n${fn}\nthis.s = loadSettings();`, lctx);
  assert.equal(lctx.s.timeLimit, 60);
  // The calibrated pace depends on the format: 60 minutes gives a faster pace than the old 90.
  const t60 = LM.calibrateMinutesPerPa(TEAM_RATES, ctx.out.HISTORY_FORMAT, 10, 3.75);
  const t90 = LM.calibrateMinutesPerPa(TEAM_RATES, {...ctx.out.HISTORY_FORMAT, timeLimit: 90}, 10, 3.75);
  assert.ok(t60 < t90, `${t60} vs ${t90}`);
});

test('test_ki_sweep_b44_no_90_minute_wording_on_site', () => {
  const files = [...fs.readdirSync(root).filter(f => /\.(js|html)$/.test(f)),
    ...(fs.existsSync(path.join(root, 'review-v2')) ? fs.readdirSync(path.join(root, 'review-v2')).filter(f => /\.(js|html)$/.test(f)).map(f => `review-v2/${f}`) : [])];
  assert.ok(files.length > 10);
  for (const f of files) absent(f, /90\s*分鐘/);
  present('lineup-recommender.js', /\$\{HISTORY_FORMAT\.timeLimit\} 分鐘賽制/);
});

// ---------------------------------------------------------------------------------------------- WO-40 sweep
test('test_ki_wo40_two_games_on_one_day_follow_their_start', () => {
  const g = (id, start) => ({id, date: '2026-12-06', innings: [{topBottom: 'top', plateAppearances: [{playId: `play_${start}_a`}], defensiveEvents: []}]});
  const noon = Date.UTC(2026, 11, 6, 4), first = g('z', noon), second = g('a', noon + 3600000); // ids in the other order
  assert.deepEqual([second, first].sort(S.compareGames).map(x => x.id), ['z', 'a']);
  assert.deepEqual([first, second].sort((a, b) => -S.compareGames(a, b)).map(x => x.id), ['a', 'z'], 'newest first');
  // No page sorts games by id alone any more.
  for (const f of ['ui-app.js', 'app-review.js', 'game-analysis.js', 'review-v2/review-core.js', 'scorebook-v2.js']) absent(f, /localeCompare\(String\([ab]\.date[^\n]*String\([ab]\.id/);
});

test('test_ki_wo40_no_at_bat_is_no_rate_and_index_is_whole', () => {
  for (const f of ['team-insights.js', 'team-records.js', 'lineup-recommender.js', 'player-diagnostics.js']) absent(f, /isFinite\((value|v|x)\) \? \1 : 0\)\.toFixed\(3\)/);
  absent('app-stats.js', /ops_plus, 1\)/);
  present('app-stats.js', /\['woba_idx', 'rc3_idx', 'ops_plus'\]\.includes\(key\)\) return String\(Math\.round/);
  noneInPage(/攻擊指數（隊平均(＝100| 100)）|100 = 全隊平均/);
});
