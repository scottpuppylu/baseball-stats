// WO-22 rev 3 (G2): the 21 inventory fixes outside the core formulas, one boundary case each.
// Pure functions run in a vm context with the page's own source (tests/helpers/stats-harness.cjs); the page-module
// fixes (game analysis, records, review v2) are exercised in the browser by tests/ui-wo22-fixes.cjs.
// Players are codes (P01...), never names.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fc = require('fast-check');
const {appContext, extract} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const OFFICIAL = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'P09', 'P10', 'P11', 'P12', 'P13'];
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const ctx = (games = [], extra = {}) => appContext({games, official: OFFICIAL, extra: {isInningOurBat, ...extra}});
// vm results are arrays of another realm: compare them as plain JSON.
const eq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);
const run = (c, names) => { for (const n of names) vm.runInContext(extract(n), c); return c; };

// ---- A05: batting order boundaries ------------------------------------------------------------
let seq = 0;
const pa = (batter, slot, result = 'GO') => ({playId: `p${++seq}`, batterName: batter, slot, result, runsScored: 0});
const gameOf = (lineup, pas, extra = {}) => ({id: `g${++seq}`, date: '2026-11-01', ourRole: '先攻', lineup,
  innings: [{inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: pas, defensiveEvents: []}], finalScore: {us: 0, opp: 0}, ...extra});
for (const n of [9, 10, 11, 12]) {
  test(`A05: a ${n}-batter lineup keeps every starter once, in slot order`, () => {
    const lineup = OFFICIAL.slice(0, n);
    const order = ctx().getGameOrderedBatters(gameOf(lineup, lineup.map((b, i) => pa(b, i + 1))));
    eq(order.filter(r => !r.isSub).map(r => r.name), lineup);
    eq(order.filter(r => !r.isSub).map(r => r.slot), lineup.map((_, i) => i + 1));
    assert.equal(new Set(order.map(r => r.name)).size, order.length, 'nobody twice');
  });
}
test('A05: a substitute who batted with no slot is still listed once, after the starters', () => {
  const lineup = OFFICIAL.slice(0, 9);
  const pas = [...lineup.map((b, i) => pa(b, i + 1)), {playId: 'x1', batterName: 'P13', result: '1H', runsScored: 0}];
  const order = ctx().getGameOrderedBatters(gameOf(lineup, pas));
  const sub = order.filter(r => r.name === 'P13');
  assert.equal(sub.length, 1);
  assert.equal(sub[0].isSub, true);
  assert.equal(order.at(-1).name, 'P13');
});
test('A05: a substitution record puts the substitute right after the starter of that slot', () => {
  const lineup = OFFICIAL.slice(0, 9);
  const order = ctx().getGameOrderedBatters(gameOf(lineup, lineup.map((b, i) => pa(b, i + 1)), {substitutions: [{slot: 3, inPlayer: 'P12', outPlayer: 'P03'}]}));
  const i = order.findIndex(r => r.name === 'P03');
  assert.equal(order[i + 1].name, 'P12');
  assert.equal(order[i + 1].isSub, true);
});
test('property A05: every batter who has a plate appearance appears exactly once', () => {
  fc.assert(fc.property(fc.integer({min: 1, max: 13}), fc.array(fc.tuple(fc.integer({min: 0, max: 12}), fc.option(fc.integer({min: 1, max: 14}), {nil: undefined})), {maxLength: 30}),
    (n, plays) => {
      const lineup = OFFICIAL.slice(0, n);
      const order = ctx().getGameOrderedBatters(gameOf(lineup, plays.map(([b, slot]) => pa(OFFICIAL[b], slot))));
      const names = order.map(r => r.name);
      assert.equal(new Set(names).size, names.length);
      for (const [b] of plays) assert.ok(names.includes(OFFICIAL[b]));
      for (const name of lineup) assert.ok(names.includes(name));
    }), {numRuns: 200, seed: 22});
});

// ---- A10: K split ----------------------------------------------------------------------------
const SC = require('../stats-core.js');
const log = (name, extra) => ({id: `l${++seq}`, name, date: '2026-11-01', pa: 4, ab: 4, h: 1, bb: 0, k: 2, ...extra});
const kSplit = l => { const p = ctx().getAggregatedStats([l]).players[0]; return [p.k_swing, p.k_foul, p.k_unc]; };
// R72 (G114 A10): these four were [swing, foul] = [2,0], [2,0], [2,0], [1,1] (missing swing imputed as K - 界外K);
// G114 forbids the guess, so the strikeouts not marked foul are 未分類K: [swing, foul, unclassified].
test('A10 (G114): a log with no K split (k_swing missing, null or empty) shows its strikeouts not marked foul as 未分類K', () => {
  eq(kSplit(log('P01', {})), [0, 0, 2]);
  eq(kSplit(log('P01', {k_swing: null})), [0, 0, 2]);
  eq(kSplit(log('P01', {k_swing: ''})), [0, 0, 2]);
  eq(kSplit(log('P01', {k_swing: null, k_foul: 1})), [0, 1, 1]);
});
test('A10: a recorded 0 swinging K stays 0 (before: 0 fell back to all strikeouts)', () => {
  eq(kSplit(log('P01', {k_swing: 0, k_foul: 2})), [0, 2, 0]); // R72: third element (k_unc) added, values unchanged
  eq(kSplit(log('P01', {k_swing: '1', k_foul: 1})), [1, 1, 0]);
});
test('G114: a paper row with K 5 and 界外K 0 (no swing field) shows 揮空 0、未分類 5; the legacy discipline number keeps its old value', () => {
  const p = ctx().getAggregatedStats([log('P01', {pa: 20, ab: 18, bb: 2, k: 5, k_foul: 0, k_swing: undefined})]).players[0];
  eq([p.k, p.k_foul, p.k_swing, p.k_unc], [5, 0, 0, 5]);
  assert.equal(SC.kSplitText(p.k, p.k_foul, p.k_swing), '合計5／界外0／揮空0／未分類5');
  assert.equal(SC.kSplitText(p.k, p.k_foul, p.k_swing, false), '界外0／揮空0／未分類5');
  // R72 (WO-24 G2): SDI left the pages (R51 #12); the legacy lineup reads the same number as the hidden lineup_disc.
  assert.equal(p.lineup_disc, (2 - 0 - 2 * 5) / 20); // PO-99: 未分類K keeps the weight it had before G114
  assert.equal(p.sdi, undefined);
  const mixed = ctx().getAggregatedStats([log('P01', {k: 3, k_foul: 2, k_swing: 1}), log('P01', {k: 5, k_foul: 0})]).players[0];
  assert.equal(SC.kSplitText(mixed.k, mixed.k_foul, mixed.k_swing), '合計8／界外2／揮空1／未分類5');
});

// ---- G113: strikeouts are always shown split ----------------------------------------------------
test('G113: a batter with 界外K 2 and 揮空K 1 is shown as 合計3／界外2／揮空1', () => {
  const p = ctx().getAggregatedStats([log('P01', {k: 3, k_foul: 2, k_swing: 1})]).players[0];
  assert.equal(SC.kSplitText(p.k, p.k_foul, p.k_swing), '合計3／界外2／揮空1');
  assert.equal(SC.kSplitText(p.k, p.k_foul, p.k_swing, false), '界外2／揮空1');
});
test('G114: a missing swinging count is not guessed; the rest of K shows as 未分類K', () => {
  eq(SC.kParts(3, 2, null), {total: 3, foul: 2, swing: 0, unclassified: 1}); // R72: was swing 1, unclassified 0 (K - 界外K imputed)
  eq(SC.kParts(5, 0, undefined), {total: 5, foul: 0, swing: 0, unclassified: 5});
  eq(SC.kParts(4, 1, 1), {total: 4, foul: 1, swing: 1, unclassified: 2});
  assert.equal(SC.kSplitText(4, 1, 1), '合計4／界外1／揮空1／未分類2');
  assert.equal(SC.kSplitText(0, 0, 0), '合計0／界外0／揮空0');
});
test('G113: every screen that shows strikeouts goes through kSplitText', () => {
  // R72 WO-28 G3 (D-06, NUMBER_INVENTORY 135): the game logs and the compare table keep one strikeout number, so
  // team-insights.js no longer calls kSplitText (was 4); the split stays in the tap layers and the glossary.
  // R72 WO-28 G3 (D-05, NUMBER_INVENTORY 122): the diagnosis strikeout sentence keeps the count only (was 1).
  const sites = {'app-stats.js': 2, 'app-pitching.js': 2, 'game-analysis.js': 2, 'review-v2/review-core.js': 1, /* 12/24: both tables use kCell */ 'team-insights.js': 0, 'player-diagnostics.js': 0,
    'app-review.js': 2, 'team-records.js': 1};
  for (const [f, n] of Object.entries(sites)) assert.equal((read(f).match(/kSplitText\(/g) || []).length, n, f);
});

// ---- A55 / C15 / G15: summary leaders ---------------------------------------------------------
const leadersCtx = () => run(vm.createContext({Math, Number, window: {}}), ['statMissing', 'summaryLeaders']);
test('A55: nobody leads home runs when nobody has hit one', () => {
  const L = leadersCtx().summaryLeaders;
  eq(L([{hr: 0}, {hr: 0}], p => p.hr, 0, true), []);
  eq(L([], p => p.hr, 0, true), []);
});
test('A55: values equal at the shown precision share the title; a missing value never leads', () => {
  const L = leadersCtx().summaryLeaders;
  const a = {n: 'P01', avg: 0.4004}, b = {n: 'P02', avg: 0.4001}, c = {n: 'P03', avg: 0.399}, d = {n: 'P04', avg: null};
  eq(L([a, b, c, d], p => p.avg, 3).map(p => p.n), ['P01', 'P02']);
  eq(L([d], p => p.avg, 3), []);
  eq(L([{n: 'P05', avg: 0}], p => p.avg, 3).map(p => p.n), ['P05'], 'a real .000 can lead a rate');
});
test('property A55: every leader has the best shown value and nobody with that value is left out', () => {
  const L = leadersCtx().summaryLeaders;
  fc.assert(fc.property(fc.array(fc.option(fc.double({min: 0, max: 2, noNaN: true}), {nil: null}), {maxLength: 15}), vals => {
    const list = vals.map((v, i) => ({i, v}));
    const lead = L(list, p => p.v, 3);
    const shown = list.filter(p => p.v !== null).map(p => Number(p.v.toFixed(3)));
    if (!shown.length) return eq(lead, []);
    const best = Math.max(...shown);
    eq(lead.map(p => p.i), list.filter(p => p.v !== null && Number(p.v.toFixed(3)) === best).map(p => p.i));
  }), {numRuns: 300, seed: 55});
});
test('C15: the home page leader card shows a tie as 「N 人並列」 and goes through summaryLeaders', () => {
  const src = read('ui-app.js');
  assert.match(src, /人並列/);
  assert.match(src, /summaryLeaders\(/);
});

// ---- B116: plate appearances outside the official roster --------------------------------------
test('B116: PAs by batters outside the roster are counted (not silently lost), runner outs excluded', () => {
  const c = ctx();
  run(c, ['countOffRosterPa']);
  const g = gameOf(['P01', 'P02'], [pa('P01', 1, '1H'), pa('X99', 2, 'GO'), pa('X99', 2, 'BB'), {playId: 'r', batterName: 'X99', result: 'RUNNER_OUT', isRunnerOut: true}, {playId: 'n', batterName: '', result: 'GO'}]);
  assert.equal(c.countOffRosterPa(g), 3);
  const logs = c.buildGameLogs(g);
  eq(logs.map(l => l.name).sort(), ['P01']);
  assert.equal(c.buildGameLogs.offRoster[g.id] >= 2, true);
});

// ---- R63: an unrecorded score shows as empty boxes, never as 0 ---------------------------------
test('R63: the review editor shows an unrecorded score as empty, a recorded one as its number', () => {
  const c = ctx();
  run(c, ['scoreShownInEditor']);
  const blank = {id: 'a', innings: [], finalScore: {us: 0, opp: 0}};
  assert.equal(c.scoreShownInEditor(blank, 'us'), '');
  assert.equal(c.scoreShownInEditor({id: 'b', innings: []}, 'us'), '', 'a missing finalScore no longer throws');
  const real00 = {...blank, scoreTracked: true};
  assert.equal(c.scoreShownInEditor(real00, 'us'), '0');
  const scored = gameOf(['P01'], [{...pa('P01', 1, 'HR'), runsScored: 1}], {finalScore: {us: '1', opp: 0}});
  scored.innings[0].runs = 1;
  assert.equal(c.scoreShownInEditor(scored, 'us'), '1');
});
test('R63: the editor writes scoreTracked:true only when both scores were typed in', () => {
  const src = read('app-review.js');
  assert.match(src, /placeholder="未記錄"/);
  assert.match(src, /scoreTracked = true/);
  assert.match(read('app-scorebook.js'), /scoreTracked: true/);
});

// ---- C#6: a real 0 index is kept (WO-23 R72: field renamed wrc_plus -> woba_idx, same number) ---------------------------------------------------------------
test('C#6: the lineup tools keep a real 0 woba_idx and use 100 only when it is missing', () => {
  const line = read('app-lineup.js').split('\n').find(l => l.includes('const wrcOrNeutral ='));
  const w = vm.runInNewContext(`(${line.trim().replace('const wrcOrNeutral =', '').replace(/;$/, '')})`, {Number});
  assert.equal(w({woba_idx: 0}), 0);
  assert.equal(w({woba_idx: '0'}), 0);
  assert.equal(w({woba_idx: 87.5}), 87.5);
  assert.equal(w({woba_idx: null}), 100);
  assert.equal(w({}), 100);
  assert.equal(w(null), 100);
  assert.doesNotMatch(read('app-lineup.js'), /woba_idx \|\| 100/);
});

// ---- B155: a triple play can be recorded -------------------------------------------------------
test('B155: both review editors allow 3 outs on one defensive event', () => {
  const v2 = read('review-v2/review-edit.js');
  assert.match(v2, /state\.outsAddedMax = 3;/);
  assert.match(v2, /stepper\('outsAdded', state\.outsAdded, 3, '出局'\)/);
  assert.doesNotMatch(v2, /stepper\('outsAdded', state\.outsAdded, 2,/);
  assert.match(read('app-review.js'), /id="edit_def_outs_[^\n]*max="3"/);
});

// ---- B142: cached review summaries carry the algorithm version ---------------------------------
test('B142: the review cache key carries the algorithm version, and the id is still read before "|"', () => {
  const src = read('review-v2/review-cache.js');
  const algo = src.match(/const ALGO_VERSION = '([^']+)';/);
  assert.ok(algo, 'ALGO_VERSION');
  assert.match(src, /const keyOf = game => `\$\{game\.id\}\|\$\{ALGO_VERSION\}\.\$\{version\(game\)\}`;/);
  assert.match(src, /const idOfKey = key => key\.slice\(0, key\.indexOf\('\|'\)\);/);
});

// ---- PO-103 (c): half-inning consistency check (read only) ------------------------------------
test('PO-103: a half-inning with more runners than runs + runner outs + 3 left on base is flagged, the record untouched', () => {
  const SCc = require('../stats-core.js');
  const ourBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
  const pa = r => ({result: r, runsScored: 0});
  const half = (tb, results, runs) => ({inningNum: 2, topBottom: tb, runs, plateAppearances: results.map(pa)});
  // 4 on (3 singles and a walk), 0 runs, 0 runner outs: 4 > 3 -> flagged
  const bad = {ourRole: '先攻', innings: [half('top', ['1H', 'FO', '1H', '1H', 'BB', 'FO', 'FO'], 0)]};
  const before = JSON.stringify(bad);
  assert.deepEqual(SCc.halfInningCheck(bad, ourBat), [{inning: 2, topBottom: 'top', pa: 7, onBase: 4, runs: 0, runnerOuts: 0}]);
  assert.equal(JSON.stringify(bad), before, 'read only');
  // the same with one runner-out button press: 4 − 0 = 3 + 1, possible -> not flagged
  assert.deepEqual(SCc.halfInningCheck({ourRole: '先攻', innings: [half('top', ['1H', 'FO', '1H', '1H', 'OUT', 'BB', 'FO'], 0)]}, ourBat), []);
  // an FC and a DP each remove a runner
  assert.deepEqual(SCc.halfInningCheck({ourRole: '先攻', innings: [half('top', ['1H', '1H', '1H', 'FC', 'BB', 'DP'], 0)]}, ourBat), []);
  // a run brings it back in range; the opponent's half (defence) is never checked
  assert.deepEqual(SCc.halfInningCheck({ourRole: '先攻', innings: [half('top', ['1H', '1H', '1H', 'BB', 'FO', 'FO', 'FO'], 1)]}, ourBat), []);
  assert.deepEqual(SCc.halfInningCheck({ourRole: '後攻', innings: [half('top', ['1H', '1H', '1H', '1H', '1H'], 0)]}, ourBat), []);
  assert.deepEqual(SCc.halfInningCheck(null, ourBat), []);
});

test('WO-21: recordChecks marks only plays that cannot fit what came before them', () => {
  const S = require('../stats-core.js');
  const ourBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
  // '2H+1' = a double with one run; outs as the scorebook writes them
  const OUTS = {K: 1, FO: 1, GO: 1, LO: 1, SF: 1, FC: 1, DP: 2, OUT: 1};
  const game = (final, ...halves) => ({ourRole: '先攻', scoreTracked: true, finalScore: {us: final, opp: 0}, innings: halves.map((h, i) => ({inningNum: i + 1, topBottom: 'top', runs: 0,
    plateAppearances: h.split(' ').map(x => { const [r, n] = x.split('+'); return {result: r, runsScored: Number(n) || 0, outsAdded: OUTS[r] || 0}; })}))});
  const texts = (...a) => S.recordChecks(game(...a), ourBat).rows.map(r => `${r.inning}#${r.index + 1} ${r.text}`);
  assert.deepEqual(texts(2, 'K FC HR+1 1H+1'), ['1#2 壘上沒有人，卻記野手選擇']);
  assert.deepEqual(texts(5, '1H BB K 1H 2H+1 BB 2H+4 SF LO'), ['1#5 二壘安打，壘上 3 人：至少 2 分，卻記 1 分', '1#8 前一棒記 4 分後，壘上沒有人，卻記高飛犧牲打']);
  assert.deepEqual(texts(1, '1H+1 1H 1H SF K'), ['1#4 高飛犧牲打，壘上 2 人：至少 1 分，卻記 0 分']);
  assert.deepEqual(texts(5, '1H FO+3 BB+2'), ['1#2 壘上最多 1 人，卻記 3 分', '1#3 壘上最多 0 人，卻記 2 分']);
  // possible, so never marked: the batter comes home on a bad throw, a runner is out on the play, a normal inning, no runs written at all
  assert.deepEqual(texts(3, 'BB BB 3H+3 K K K'), []);
  assert.deepEqual(texts(3, '1H 1H 2H OUT HR+3 K K'), []);
  assert.deepEqual(texts(4, '1H 1H 2H+1 SF+1 1H+1 HR+1 K K', 'BB 1H DP K').filter(x => x.startsWith('2')), []);
  assert.deepEqual(texts(4, '1H 2H SF K K'), [], 'runs were not written for this game');
  assert.equal(S.recordChecks(game(4, '1H 2H SF K K'), ourBat).total, '每一棒的得分加起來 0 分，終場是 4 分');
  assert.equal(S.recordChecks(game(1, '1H 1H 1H 1H 1H+1 K K K'), ourBat).total, '照每一棒算至少 2 分，終場卻是 1 分');
  assert.equal(S.recordChecks(game(1, 'HR+1 K K K'), ourBat).total, '');
  const g = game(1, 'HR+1 K K K'); const before = JSON.stringify(g); S.recordChecks(g, ourBat);
  assert.equal(JSON.stringify(g), before, 'read only');
  assert.deepEqual(S.recordChecks(null, ourBat).rows, []);
});

test('PO-103: both review line scores carry the small 「逐局得分可能不準，終場為準。」 note when the score is recorded', () => {
  assert.match(read('review-v2/review-core.js'), /\$\{s\.scored && [^}]*\? INNING_NOTE : ''\}/);
  assert.match(read('review-v2/review-core.js'), /逐局得分可能不準，終場為準。/);
  assert.match(read('app-review.js'), /\$\{scoreRecorded \? '<p class="text-\[11px\] text-slate-400">逐局得分可能不準，終場為準。<\/p>' : ''\}/);
});
