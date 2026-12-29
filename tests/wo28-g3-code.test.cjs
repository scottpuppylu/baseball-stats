// WO-28 G3 code fixes (總監 D-2 / D-3 / D-4 and the KNOWN_ISSUES PA 0 line, 2026-12-08). Display only: no calculation
// or constant changes. D-1 lives in tests/wo28-spec.test.cjs. Players are codes (P09 55 BF, P12 54 BF, P14 14 BF on the
// anonymised snapshot), never names.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const TH = require('../stats-thresholds.js');
const W = require('../stats-weights.js');
const AC = require('../ability-card.js');
const {extract, appContext, snapshotContext} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
// A two-space-indented function inside an IIFE (review-core.js, team-insights.js).
function fn2(src, name) {
  const start = src.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, `function ${name} exists`);
  const end = src.indexOf('\n  }', start);
  return src.slice(start, end + 4);
}
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// ---------- D-2: v2 review MVP card (review-v2/review-core.js) ----------
function teamInsightsStub() {
  const ti = read('team-insights.js');
  const ctx = vm.createContext({Math, Number, String});
  vm.runInContext(fn2(ti, 'mvpCounts') + '\n' + fn2(ti, 'mvpLineText') + '\n' + fn2(ti, 'mvpRankText') + '\n'
    + ti.match(/ {2}const mvpText = [^\n]+/)[0].trim().replace(/^const /, 'var '), ctx);
  return {mvpText: ctx.mvpText, mvpRankText: ctx.mvpRankText};
}
function reviewCtx(cacheStore) {
  const src = read('review-v2/review-core.js');
  const ctx = vm.createContext({window: {teamInsights: teamInsightsStub()}, esc, keepTogether: t => esc(t), scoreChart: () => '<svg></svg>',
    INNING_NOTE: '', summarize: g => ({id: g.id, mvp: {name: 'P09', line: 'x', rank: '本場打擊貢獻全隊第 1', tags: []}, moments: []}),
    cache: {get: () => cacheStore.value, put: (g, s) => { cacheStore.value = s; cacheStore.puts++; }}});
  vm.runInContext('var ' + src.match(/const (who = \(name[^\n]+)/)[1] + '\n' + fn2(src, 'mvpSummary') + '\n' + fn2(src, 'summaryPanel') + '\n' + fn2(src, 'summaryOf'), ctx);
  return ctx;
}
const MVP = {name: 'P09', line: 'old', tags: ['猛打賞（3 安）'], score: 1.2345, contributionRank: 1, contributionTied: false,
  actual: {pa: 4, ab: 3, h: 3, h2: 1, h3: 0, hr: 0, bb: 1, sf: 0, k: 0}};

test('D-2: the v2 MVP card writes 「本場打擊貢獻全隊第 n」 under the actual line; no decimal score, no RBI', () => {
  const ctx = reviewCtx({value: null, puts: 0});
  const m = ctx.mvpSummary(MVP);
  assert.equal(m.rank, '本場打擊貢獻全隊第 1');
  assert.equal(m.line, '3 打數 3 安打、1 二壘安打、1 保送、壘打數 4');
  const html = ctx.summaryPanel({opponent: 'X'}, {mvp: m, moments: [], scored: true});
  assert.match(html, /<span class="v2r-mvp-line">3 打數 3 安打、1 二壘安打、1 保送、壘打數 4<\/span><span class="v2r-mvp-rank">本場打擊貢獻全隊第 1<\/span><span class="v2r-mvp-tags">猛打賞（3 安）<\/span>/);
  assert.match(html, /<button type="button" class="fc-who" data-fc-player="P09">P09<\/button>/); // PO-366: a name opens that person's page
  const card = html.slice(0, html.indexOf('</div>'));
  assert.doesNotMatch(card, /1\.23|打點|RBI|\d\.\d{2}/);
});

test('D-2: a shared rank reads 「並列第 n」, the same text as game analysis / team-insights', () => {
  const ctx = reviewCtx({value: null, puts: 0});
  const ti = teamInsightsStub();
  const tied = {...MVP, contributionRank: 2, contributionTied: true};
  assert.equal(ctx.mvpSummary(tied).rank, '本場打擊貢獻全隊並列第 2');
  assert.equal(ctx.mvpSummary(tied).rank, ti.mvpRankText(tied));
  // No teamInsights (should not happen on the page): the card still renders, without a rank line.
  const bare = vm.createContext({window: {}});
  vm.runInContext(fn2(read('review-v2/review-core.js'), 'mvpSummary'), bare);
  assert.deepEqual(JSON.parse(JSON.stringify(bare.mvpSummary(MVP))), {name: 'P09', line: 'old', rank: '', tags: ['猛打賞（3 安）']});
});

test('D-2: a summary cached before the rank line existed is rebuilt once; a current one is reused', () => {
  const store = {value: {id: 1, mvp: {name: 'P09', line: 'x', tags: []}}, puts: 0};
  const ctx = reviewCtx(store);
  assert.equal(ctx.summaryOf({id: 1}).mvp.rank, '本場打擊貢獻全隊第 1');
  assert.equal(store.puts, 1);
  ctx.summaryOf({id: 1});
  assert.equal(store.puts, 1, 'second read uses the rebuilt cache');
  const noMvp = {value: {id: 2, mvp: null}, puts: 0};
  reviewCtx(noMvp).summaryOf({id: 2});
  assert.equal(noMvp.puts, 0, 'a game without MVP is not rebuilt');
});

test('D-2: the game line opponent name keeps width (min 5em, row wraps) instead of an ellipsis or a 0-px box (ui-comfort.css G3 block beats ui-v2.css)', () => {
  const css = read('ui-comfort.css');
  const block = css.slice(css.indexOf('/* WO-28 G3 code */'));
  assert.ok(block.length > 20, 'G3 block at the end of ui-comfort.css');
  assert.match(block, /\.v2r-cur, \.v2r-gitem \{ flex-wrap: wrap;/);
  assert.match(block, /\.v2r-cur \.v2r-gopp, \.v2r-gitem \.v2r-gopp \{ flex: 1 1 5em; min-width: 5em; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; \}/);
  assert.doesNotMatch(block, /:has\(/);
});

// ---------- D-3: rc / h / hr are direction-neutral on the compare page ----------
test('D-3: rc, h, hr are in NEUTRAL_METRICS and marked neutral; the lead badge has no colour for them', () => {
  const src = read('app-stats.js');
  // R72 (WO-29, PO-383): the badge names the higher one with the gap; what D-3 protects is that neutral rows are not coloured.
  const ctx = vm.createContext({Object});
  vm.runInContext(src.match(/ {4}const NEUTRAL_METRICS = [^\n]+/)[0].replace('const ', 'var '), ctx);
  vm.runInContext(extract('compareLead'), ctx);
  for (const key of ['rc', 'h', 'hr']) {
    assert.ok(ctx.NEUTRAL_METRICS.includes(key), key);
    assert.match(src, new RegExp(`\\{ key: '${key}', label: '[^']+', fmt: [^}]+, neutral: true \\}`), `${key} row is neutral`);
  }
  assert.equal(ctx.compareLead({key: 'avg', fmt: v => v.toFixed(3)}, 0.4, 0.3).lead, 'a', 'a non-neutral rate still compares');
  // Neutral rows keep the plain slate colour: the better / worse colours are set only for verdict a / b.
  const body = src.slice(src.indexOf('} = compareLead(m, valA, valB);'));
  assert.match(body, /const plainCell = 'font-mono text-slate-300 tabular-nums'/);
  for (const side of ['a', 'b']) assert.match(body, new RegExp(`lead === '${side}' && !m\\.neutral \\? 'font-mono text-(?:sky|amber)-400 [^']+' : plainCell;`));
  assert.match(body, /lead === 'same' \|\| m\.neutral \? 'text-slate-400'/, 'the badge too');
  assert.match(src, /director ruling D-3/);
});

// ---------- D-4: pitcher card six points (app-pitching.js) ----------
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const FNS = ['defaultOutsForDefenseEvent', 'getAggregatedPitcherStats', 'pitcherControllable', 'pitcherThresholds', 'pitcherErrorGate',
  'pitcherErrorSplitHtml', 'pitcherBarHtml', 'pitcherPlaceOfAll', 'pitcherRankText', 'pitcherRankPlain', 'pitcherMetricRowHtml', 'pitcherHalfCounts', 'pitcherCardHtml', 'pitcherOverviewHtml'];
function pitcherCtx() {
  const {snap} = snapshotContext();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat, escHtml: esc,
    STATS_THRESHOLDS: TH, StatsWeights: W, AbilityCard: AC, document: {getElementById: () => null}}});
  ctx.window = ctx;
  ctx.baselinePitchingStats = [];
  for (const f of FNS) vm.runInContext(extract(f), ctx);
  return ctx;
}
const byName = (list, n) => list.find(p => p.name === n);
const surface = html => html.slice(0, html.indexOf('<template') >= 0 ? html.indexOf('<template') : html.length);

test('D-4 ①: the rank is written once - on the card 保送率 bar, not again under the overview main number', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const p = byName(list, 'P09');
  const ov = surface(ctx.pitcherOverviewHtml(p, ctx.pitcherControllable(p), {list, gate: {ready: false, waitText: 'x'}}));
  assert.doesNotMatch(ov, /主力 \d+ 人中|分不出先後|名次/);
  const card = ctx.pitcherCardHtml(p, {list});
  // WO-20 G3 (DVZ-71): the card no longer repeats 保送率; its rank moved to the overview tile's detail layer (still once).
  const full = ctx.pitcherOverviewHtml(p, ctx.pitcherControllable(p), {list, gate: {ready: false, waitText: 'x'}});
  const bbRow = full.slice(full.indexOf('data-pitcher-bb-rank'));
  assert.doesNotMatch(card, /data-pitcher-row="bbRate"/);
  // R72 (WO-28 G3 fix2, OD-33 A-34/36/48): a range covering both main pitchers reads 先不排名 (still written once, on the card).
  // WO-31 R-M03: the 保送率 ranks now use the batters' Bonferroni rule; P09 and P12 are apart, so it is one place.
  // R72 (WO-29, PO-383, 12/25: a small sample still gets a result): one place by the number; the range luck allows follows in the tap layer.
  assert.match(bbRow, /主力 2 人中第 1 名</);
  assert.match(card, /主力 2 人中第 2 名（把運氣算進去，大約第 1～2 名）/, 'an overlapping metric says so');
  // 15-19 BF: 「先不排名」 also once (card), not on the overview.
  const mid = {...byName(list, 'P14'), tbf: 17, fixedScale: {...p.fixedScale, insufficient: false}};
  const ovMid = surface(ctx.pitcherOverviewHtml(mid, ctx.pitcherControllable(mid), {list}));
  assert.doesNotMatch(ovMid, /才排名次/);
  assert.match(ctx.pitcherCardHtml(mid, {list}), /全部 \d+ 位投手中第 \d+ 名（他面對 17 位打者）/); // PO-383: placed among everyone
});

test('D-4 ②: a place is one number; the tap layer adds the range only when its two ends differ, never 「第 a～a 名」', () => {
  const ctx = pitcherCtx();
  assert.equal(ctx.pitcherRankText({rankLo: 2, rankHi: 2, n: 5, place: 2}), '主力 5 人中第 2 名');
  // R72 (WO-28 G3 fix2, LAYMAN_R2 §8-2): one main pitcher → nobody to compare with.
  assert.equal(ctx.pitcherRankText({rankLo: 1, rankHi: 1, n: 1, place: 1}), '主力只有 1 人，沒有人可比');
  assert.equal(ctx.pitcherRankText({rankLo: 2, rankHi: 3, n: 5, place: 2}), '主力 5 人中第 2 名');
  assert.equal(ctx.pitcherRankPlain({rankLo: 2, rankHi: 3, n: 5, place: 2}), '主力 5 人中第 2 名（把運氣算進去，大約第 2～3 名）');
  for (let lo = 1; lo <= 6; lo++) assert.doesNotMatch(ctx.pitcherRankPlain({rankLo: lo, rankHi: lo, n: 6, place: lo}), /第 (\d+)～\1 名/);
});

test('D-4 ③: the card says what each threshold decides (15 = bars and 跟自己比, 20 = ranked); constants unchanged', () => {
  assert.equal(TH.pitcher.drawTbf, 15);
  assert.equal(TH.pitcher.rankTbf, 20);
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const card = ctx.pitcherCardHtml(byName(list, 'P09'), {list});
  const p09 = byName(list, 'P09'), ov = ctx.pitcherOverviewHtml(p09, ctx.pitcherControllable(p09), {list}); // 總監 12/24: it opens in 細項
  assert.match(ov.slice(ov.indexOf('<template')), /data-pitcher-thresholds>名次先排面對滿 20 位打者的投手，面對較少的接著往下排。/);
  const trend = card.slice(card.indexOf('data-pitcher-trend'));
  assert.match(trend, /只跟自己比：把出賽照日期分成前後兩半/);
});

test('D-4 ④: the overview walk-rate bar starts at the team average, right = better; the run conversion stays in the detail layer', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const p = byName(list, 'P09');
  const ctl = ctx.pitcherControllable(p);
  const ov = surface(ctx.pitcherOverviewHtml(p, ctl, {list}));
  const bb = p.fixedScale.metrics.bbRate;
  // WO-31 R-M04 (PO-161 c): the main number is the walk rate itself on its fixed scale (0 … scaleHi); the 0.575-based
  // conversion moved to the detail layer, labelled 借用、相對出局, and is never shown as runs on the surface.
  // PO 12/24: no scale ends any more; one bar from the team average (middle), fewer walks = better = right.
  const lower = bb.value < bb.teamAll;
  assert.match(ov, new RegExp(`fl-vsavg-fill ${lower ? 'is-above' : 'is-below'}" style="left:${lower ? '50\\.0' : '[\\d.]+'}%`));
  assert.ok(ov.includes(`data-team-avg="${+bb.teamAll.toFixed(4)}" style="left:50.0%"`), 'team line in the middle');
  assert.ok(!/ 分（|換算/.test(ov), 'no run value on the surface');
  const full = ctx.pitcherOverviewHtml(p, ctl, {list});
  const conv = (full.match(/<li data-walk-conv>[^<]*<\/li>/) || [''])[0];
  assert.ok(conv.includes('借用、相對出局') && conv.includes(ctl.bbRun.toFixed(3)) && conv.includes('不是實際失分'), conv);
  assert.ok(full.indexOf('data-walk-conv') > full.indexOf('<template'), 'conversion only in the detail layer');
});

test('PO 12/24: batter and pitcher bars share one drawing (team average in the middle), no range band on the surface', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const card = ctx.pitcherCardHtml(byName(list, 'P09'), {list});
  assert.ok((card.match(/class="fl-vsavg"/g) || []).length >= 6);
  assert.doesNotMatch(card, /wo28p-r68|wo28p-r95|淡色帶/);
  assert.match(card, /大約 [^"]*（有 95% 把握）/, 'the range opens in the tap layer');
  assert.doesNotMatch(read('app-stats.js'), /淡色帶/);
  assert.doesNotMatch(read('app-pitching.js'), /range68|wilson\([^)]*0\.68\)/);
});

test('D-4 ⑥: tablet and desktop (≥768px) open the pitcher detail layer in the middle; the phone keeps the bottom sheet', () => {
  const css = read('ui-comfort.css');
  const block = css.slice(css.indexOf('/* WO-28 G3 code */'));
  assert.match(block, /@media \(min-width: 768px\) \{ \.ui-touch-detail\.wo28p-detail \{ top: 50%; bottom: auto; transform: translate\(-50%, -50%\); \} \}/);
  assert.match(css, /\.ui-touch-detail \{ bottom: calc\(86px \+ env\(safe-area-inset-bottom\)\); \}/, 'phone rule unchanged');
});

// ---------- KNOWN_ISSUES: PA 0 in the custom chart reads 「—」 (woba_idx itself unchanged) ----------
function chartCtx() {
  const ctx = vm.createContext({Math, Number, String, NO_DATA: '無資料', RATE_KEYS: ['avg', 'obp', 'slg', 'iso', 'babip', 'woba', 'seca', 'ops'],
    statMissing: v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v))});
  for (const f of ['statFix', 'wobaPlusText', 'formatMetric', 'customChartValue', 'customChartText', 'customChartName']) vm.runInContext(extract(f), ctx);
  return ctx;
}
test('PA 0: the custom chart drops the woba_idx point / bar and writes 「—」; other players and keys are untouched', () => {
  const ctx = chartCtx();
  const zero = {name: 'P20', pa: 0, woba_idx: 0, avg: 0};
  const one = {name: 'P09', pa: 30, woba_idx: 119.6, avg: 0.3};
  assert.equal(ctx.customChartValue(zero, 'woba_idx'), null, 'Chart.js skips null: no point at 0');
  assert.equal(ctx.customChartValue(one, 'woba_idx'), 119.6);
  assert.equal(ctx.customChartValue(zero, 'avg'), 0, 'other keys unchanged');
  assert.equal(ctx.customChartText('woba_idx', null, 0), '—');
  assert.equal(ctx.customChartText('woba_idx', 0, 0), '—');
  assert.equal(ctx.customChartText('woba_idx', 119.6, 30), '120');
  assert.equal(ctx.customChartText('avg', 0.3, 30), '.300'); // 總監 12/24 (REVIEW 20): no leading zero
  assert.equal(ctx.customChartName(zero, ['woba_idx']), 'P20（—）', 'bar-chart axis label');
  assert.equal(ctx.customChartName(zero, ['avg']), 'P20');
  assert.equal(ctx.customChartName(one, ['woba_idx']), 'P09');
});
test('PA 0: renderCustomChart reads every plotted value through customChartValue; woba_idx and the WO-29 reader stay', () => {
  const src = read('app-stats.js');
  const body = src.slice(src.indexOf('function renderCustomChart(agg) {'), src.indexOf('function renderSummaryTable(agg)'));
  assert.doesNotMatch(body, /: d\[[xyz]Key\]|=> d\[[xyz]Key\]\)/, 'no raw d[key] in plotted data');
  // WO-20 圖表段 (DVZ dual-axis removal): the double-axis branch is gone, so the six remaining reads cover every plotted value.
  assert.ok((body.match(/customChartValue\(d, [xyz]Key\)/g) || []).length >= 6);
  assert.match(src, /p\.woba_idx = teamWoba > 0 \? \(p\.woba \/ teamWoba\) \* 100 : 100;/, 'calculation unchanged');
});

// ---------- WO-28 G3 code round 2 (A / B / C D-01~D-14 / D names / E perf). Display only. ----------
const SITE_FILES = () => fs.readdirSync(root).filter(f => /\.(js|html)$/.test(f) && !['changelog.js', 'app-scorebook.js', 'scorebook-v2.js', 'scorebook-input.js', 'scorebook-lineup.js'].includes(f))
  .concat(fs.readdirSync(path.join(root, 'review-v2')).filter(f => /\.js$/.test(f)).map(f => `review-v2/${f}`));

test('A1: 「連續上壘」 is renamed 「連續有上壘的場數」; the old word stays only in the glossary before/after block or as 「連續上壘（場）」', () => {
  for (const f of SITE_FILES()) {
    const src = read(f).replace(/<details class="fl-algo"[\s\S]*?<\/details>/g, '').replace(/連續上壘（場）/g, '');
    assert.equal((src.match(/連續上壘/g) || []).length, 0, f);
  }
  assert.match(read('team-insights.js'), /streakCell\('連續有上壘的場數'/);
  assert.match(read('team-insights.js'), /\['連續有', '上壘'\]/);
  assert.match(read('team-records.js'), /'最長連續有上壘的場數'[\s\S]*'進行中：連續有上壘的場數'/);
});

test('A2: unrankedText says the plate appearances; logic unchanged', () => {
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
  assert.equal(S.unrankedText(7, 20), '只有 7 打席');
  // R72 WO-28 G3 director ruling 4: 「部分項目未排名（…）」 (PA already met, pool too small) is back to the cba9cbf wording;
  // every other 「未排名（」 stays gone.
  assert.doesNotMatch((read('stats-core.js') + read('app-stats.js')).replace(/部分項目未排名（/g, ''), /未排名（/);
});

test('B: the recent-form opponent line has no trailing 「・」', () => {
  const ti = read('team-insights.js');
  const line = ti.match(/const opponentLines = [^\n]+/)[0];
  assert.doesNotMatch(line, /・/);
  const ctx = vm.createContext({esc});
  vm.runInContext(line.replace(/^const /, 'var '), ctx);
  const html = ctx.opponentLines({opponents: '對手 A、對手 B', rule: '最近 5 場'});
  assert.doesNotMatch(html, /・\s*</);
  assert.equal(html, '<span class="block">對手 A、對手 B</span><span class="block">最近 5 場</span>');
});

test('D-02 / D-03 / D-09 / D-13: leaderboard and summary helpers exist; RC/3 sub-numbers live in the tap layer', () => {
  const st = read('app-stats.js');
  for (const n of ['leaderboardPlaces', 'leaderboardMinPaText', 'flDivergeBar', 'flMeterBar', 'ballCount', 'hitTypeLabels', 'chartAccumNote', 'dualSprayTiles', 'dualSprayLine']) assert.match(st, new RegExp(`function ${n}\\(`), n);
  assert.match(st, /data-rc3-detail/);
  assert.match(st, /`每 3 出局估計得分指數 \$\{/); // R72 (WO-53): one list of numbers, the detail opens from its row
  const ctx = vm.createContext({});
  vm.runInContext(extract('hitTypeLabels'), ctx);
  assert.deepEqual([...ctx.hitTypeLabels({h1: 3, h2: 2, h3: 0, hr: 1})], ['一壘安打 3', '二壘安打 2', '三壘安打 0', '全壘打 1']);
});

test('D-04 / D-06 / D-07: compare h2h words, one K number per game row, team record text, plain image strings', () => {
  const ti = read('team-insights.js');
  assert.doesNotMatch(ti, /data-k-split/, 'game logs keep one strikeout number');
  assert.equal((ti.match(/data-game-k>/g) || []).length, 3);
  const ctx = vm.createContext({Math, Number, String, esc, COLORS: {a: 'A', b: 'B'}});
  for (const n of ['recordText', 'h2hLine', 'sharedText']) vm.runInContext(ti.match(new RegExp(`const ${n} = [^\\n]+`))[0].replace(/^const /, 'var '), ctx);
  // R72 (WO-28 G3 fix2, OD-33 A-25 / PO-134): the record always names ties (「x 勝 y 敗 z 和」).
  assert.equal(ctx.recordText({w: 3, l: 2, t: 0, rs: 40, ra: 30}), '3 勝 2 敗 0 和；得 40 分、失 30 分');
  assert.match(ctx.h2hLine({h: 3, ab: 8, hr: 1, bb: 2, k: 1}), /^3 安打／8 打數、1 全壘打、2 保送、1 三振$/);
  // R72 (WO-28 G3 fix1, LAYMAN_R1 §6-8): raw OPS is now called 整體攻擊 (OPS); 攻擊指數 is kept for the 100-based OPS+ only.
  // R72 (WO-20 G3, KI-AUD1215-05): the Latin abbreviation 「(OPS)」 is gone from the screen text.
  assert.equal(ctx.sharedText('P01', 'P02', 2, 1, 1).replace(/<[^>]+>/g, ''), '單場整體攻擊較高：P01 2 場、P02 1 場、一樣 1 場');
  assert.doesNotMatch(ti, /'以隊平均為基準'/);
  assert.match(ti, /這場比分待確認/);
  assert.doesNotMatch(read('game-analysis.js'), /（以隊平均為基準）/);
  assert.match(read('game-analysis.js'), /影片長 /);
});

test('D-10 / PO-367: spray studio and review tiles list shares with counts, never folded', () => {
  const st = read('app-stats.js');
  assert.doesNotMatch(st, /data-accum="(?:studio|dual|team)-direction"/);
  assert.match(st, /data-team-ld-note/);
  const rv = read('app-review.js');
  assert.match(rv, /data-review-spray-counts/);
  assert.match(rv, /data-review-gbfb>滾地 \$\{gbCount\}、飛球 \$\{fbCount\}</);
});

test('D-14: no 「四壞」 on screen (comments and scorebook files excepted)', () => {
  for (const f of SITE_FILES()) {
    const code = read(f).split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    assert.equal((code.match(/四壞/g) || []).length, 0, f);
  }
});

test('D-05: diagnostics speak in plain observation sentences; no ● level; sample badge with counts; direction waits for rateBip', () => {
  const pd = read('player-diagnostics.js');
  const ctx = {window: {}, StatsCore: S, STATS_THRESHOLDS: TH};
  vm.createContext(ctx);
  vm.runInContext(pd, ctx);
  const D = ctx.window.PlayerDiagnostics;
  assert.doesNotMatch(pd, /'●'\.repeat/);
  assert.doesNotMatch(pd.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n'), /收縮後|界外K 占三振|隊內 OPS 比/);
  const rel = D.reliability({pa: 12, bip: 4});
  assert.equal(rel.label, '紀錄還少（12 打席、4 顆有型態的擊球）');
  assert.match(D.reliability({pa: 30, bip: 4}).label, /^紀錄還不多/);
  assert.match(D.reliability({pa: 30, bip: 4}).note, /記了型態的擊球有 4 顆/);
  assert.match(D.reliability({pa: 30, bip: 30}).label, /^紀錄夠多/);
  const mk = (name, c) => {
    const p = {name, pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, k_swing: 0, k_foul: 0, bip: 0, ld: 0, gb: 0, fb: 0, pu: 0, pull: 0, cent: 0, oppo: 0, ops_plus: 100, ...c};
    const tb = p.h + p.h2 + 2 * p.h3 + 3 * p.hr;
    Object.assign(p, {avg: p.ab ? p.h / p.ab : 0, obp: p.pa ? (p.h + p.bb) / p.pa : 0, slg: p.ab ? tb / p.ab : 0, k_pct: p.pa ? p.k / p.pa : 0, bb_pct: p.pa ? p.bb / p.pa : 0, tracked: p.bip > 0});
    p.iso = p.slg - p.avg; p.ops = p.obp + p.slg;
    for (const t of ['ld', 'gb', 'fb', 'pu', 'pull', 'cent', 'oppo']) p[`${t}_pct`] = p.bip ? p[t] / p.bip : 0;
    return p;
  };
  const RATES = {line: {hit: 0.9, tb: 1.3}, grounder: {hit: 0.2, tb: 0.21}, fly: {hit: 0.15, tb: 0.3}, popup: {hit: 0.02, tb: 0.02}};
  const base = Array.from({length: 8}, (_, i) => mk(`P0${i}`, {pa: 40, ab: 36, h: 19, h2: 4, h3: 1, hr: 1, bb: 4, k: 3, bip: 12, ld: 7, gb: 2, fb: 3, pull: 5, cent: 4, oppo: 3}));
  const kp = mk('P20', {pa: 40, ab: 38, h: 15, bb: 2, k: 8, k_swing: 2, k_foul: 6, bip: 10, ld: 6, gb: 2, fb: 2, pull: 9, cent: 1, oppo: 0, bipCount: 10, rateEligible: false});
  const r = D.analyze({players: [...base, kp]}, RATES).results.find(x => x.name === 'P20');
  const k = r.issues.find(x => x.key === 'k');
  assert.match(k.title, /^觀察：三振率 \d+%（大約 \d+%～\d+%），隊平均 \d+%$/);
  assert.doesNotMatch(k.evidence, /界外\d|合計/);
  assert.ok(r.insights.some(x => x.title.includes('界外')));
  const dir = r.insights.find(x => /擊球方向/.test(x.title));
  assert.equal(dir.title, '擊球方向：拉打 90%、中間 10%、推打 0%');
  assert.match(dir.text, /拉打 9、中間 1、推打 0 球/);
  assert.ok(!r.insights.some(x => /幾乎都往拉打方向/.test(x.title)), 'no direction conclusion below rateBip');
});

// R72 (WO-29, PO-138 A-42): the lineup page now says 「生涯 n 打席」, the same word as the player page.
test('D-08: the lineup page says 「生涯 n 打席」 (display string only)', () => {
  const ln = read('app-lineup.js');
  assert.doesNotMatch(ln, /歷史 ?PA|歷史 \$\{|歷史 14/);
  assert.match(ln, /data-hist-pa>生涯 \$\{pa\} 打席</);
  assert.match(ln, /MIN_ATTENDANCE_PA/, 'threshold code untouched');
});

test('D-11 / PO-367: the pitcher foul-strikeout share is shown from the first strikeout, with its counts', () => {
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
  const src = read('app-pitching.js');
  assert.match(src, /次三振裡 \$\{p\.k_foul \|\| 0\} 次，只描述，不排名）/);
  assert.match(src, /data-fkr-cell>\$\{p\.k_total > 0 \?/);
  assert.equal(S.kSplit(9, 6, 3).ratioEligible, false);
  assert.equal(S.kSplit(10, 6, 4).ratioEligible, true);
});

test('D names: Contact% is 「沒被三振的打數比例」 everywhere on screen; the spray / defence panel title is plain', () => {
  for (const f of SITE_FILES()) {
    const code = read(f).split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l) && !/舊名：|顯示改前／改後/.test(l)).join('\n');
    assert.equal((code.match(/不被三振率|擊球掌握率|擊球掌握 [×(]/g) || []).length, 0, f);
  }
  const html = read('index.html');
  assert.match(html, /data-team-spray-title>全隊擊球方向與防守站位試算</);
  assert.doesNotMatch(html, /防守佈陣推演實驗室/);
});

// R72 (WO-38, PO-367): 樣本還不多（n 打席） -> n 打席.
test('E (perf): the 「n 打席」 hint sits beside the title on the same row, not inside the serif <h3>', () => {
  const st = read('app-stats.js');
  assert.match(st, /<span class="ab-hint" data-ability-hint>\$\{card\.pa\} 打席<\/span>/);
  assert.match(st, /<\/h3>\$\{hint\}<\/div>/);
  // G3 round 2 (G3_VERIFY 9): the card is titled 能力長條, the same name the glossary card uses.
  const h3 = st.match(/<h3 class="text-sm font-bold text-white">能力長條[^\n]*<\/h3>/)[0];
  assert.doesNotMatch(h3, /hint|樣本還不多/);
  const css = read('ui-comfort.css');
  assert.match(css.slice(css.lastIndexOf('WO-28 G3 code 第 2 輪')), /\.ability-card \[data-ability-hint\] \{ white-space: nowrap; font-family: inherit; \}/);
});
test('WO-20 圖表段 DVZ-66 (supersedes D-01 tile 6): 「攻擊指數最高」 shows the index itself with a bar from 100, no 「成」 sentence', () => {
  const st = read('app-stats.js');
  assert.ok(st.includes("label: '攻擊指數最高', val: topWrc ? String(Math.round(topWrc.ops_plus)) : NO_DATA"));
  assert.ok(st.includes("chart: topWrc ? flVsTeamBar(topWrc.ops_plus, 100, v => String(Math.round(v)), '攻擊指數') : ''")); // PO-327: same bar as the player tiles
  assert.ok(!/比隊平均高 \$\{|隊平均的 \$\{/.test(st), 'no conversion sentence left (PO-153)');
  const src = st.slice(st.indexOf('function flDivergeBar('), st.indexOf('// A value bar from 0'));
  const fn = new Function('statMissing', `${src}; return flDivergeBar;`)(v => v == null || !Number.isFinite(Number(v)));
  assert.match(fn(130, '攻擊指數'), /is-above[\s\S]*left:50%;width:15%[\s\S]*▲/);
  assert.match(fn(80, '攻擊指數'), /is-below[\s\S]*left:40%;width:10%[\s\S]*▼/);
  assert.match(fn(100), /等於隊平均 100/);
  assert.equal(fn(null), '');
});

test('PO-367: the leaderboard has no waiting note', () => {
  const st = read('app-stats.js');
  assert.ok(!st.includes('data-leaderboard-waiting') && !st.includes('（目前最多的人）'));
});

// ---------- WO-28 G3 fix1: layman round 1 fixes (LAYMAN_R1_COMPARE.md section A + 盤點表以外). Display only. ----------
test('fix1 §5-9: ability-card range text never shows a lower end below 0 (bbk keeps its sign); the range itself is unchanged', () => {
  assert.equal(AC.rangeText({key: 'avg', range: [-0.05, 0.3]}), '.000～.300');
  assert.equal(AC.rangeText({key: 'k_pct', range: [-0.01, 0.2]}), '.000～.200');
  assert.equal(AC.rangeText({key: 'bbk', range: [-0.2, 0.5]}), '-.200～.500');
  const it = {key: 'avg', range: [-0.05, 0.3]};
  AC.rangeText(it);
  assert.deepEqual(it.range, [-0.05, 0.3], 'display clamp only');
});

test('fix1 §2-4: raw OPS is 整體攻擊 (OPS); 攻擊指數 names only the 100-based OPS+ on pages and glossary titles', () => {
  const html = read('index.html').split('\n').filter(l => !/token/i.test(l)).join('\n');
  assert.match(html, /<span class="font-bold text-white text-sm">整體攻擊 \(OPS\)<\/span>/);
  assert.match(html, /<span class="font-bold text-white text-sm">攻擊指數 \(OPS\+\)<\/span>/);
  assert.doesNotMatch(html, /整體攻擊指數/);
  for (const f of ['app-stats.js', 'app-lineup.js', 'team-insights.js', 'ui-app.js', 'app-shell.js', 'player-diagnostics.js'])
    assert.doesNotMatch(read(f), /整體攻擊指數|單場攻擊指數/, `${f}: 攻擊指數 is not used for raw OPS`);
  assert.match(read('app-shell.js'), /攻擊指數 = 自己的 OPS ÷ 全隊 OPS × 100/);
});

test('fix1 glossary: no internal codes (PO-xx / WO-xx / D-xx / G-xx) in visible glossary text', () => {
  const html = read('index.html');
  const start = html.indexOf('id="panelGlossary"');
  assert.ok(start > 0);
  const body = html.slice(start).split('\n').filter(l => !/token/i.test(l) && !/^\s*\/\//.test(l)).join('\n')
    .replace(/<script[^]*?<\/script>/g, '').replace(/<!--[^]*?-->/g, '').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(body, /\b(PO|WO|D|G)-\d+/);
  assert.doesNotMatch(body, /慢壘診斷 3\.0/);
});

test('fix1 §14-2: correlation text has a plain strength phrase and none of the banned spec-8 labels', () => {
  const src = read('app-stats.js');
  const start = src.indexOf('function correlationText(');
  assert.ok(start > 0);
  const body = src.slice(start, src.indexOf('\n    }', start));
  assert.match(body, /關係很明顯/);
  assert.doesNotMatch(body, /高度相關|中度相關|低度相關/);
});

// R72 WO-28 G3 audit (PO-137): innings are back to the 10.2 form (ipDisplay); 「N 局又 M 個出局」 and ipPlain are gone. Was:
// ipPlain(32) === '10 局又 2 個出局'. The open-range sentence (§8-2) is unchanged.
test('fix1 §8-2 (§8-1 reverted by PO-137): pitcher innings read 10.2 again; PO-383: no 還分不出先後', () => {
  const src = read('app-pitching.js');
  assert.doesNotMatch(src, /ipPlain|局又/);
  assert.match(src, /<li>投 \$\{p\.ipDisplay\} 局（\$\{p\.outs \|\| 0\} 出局）<\/li>/);
  assert.match(src, /data-ip-cell>\$\{p\.tracked \? p\.ipDisplay : /);
  assert.doesNotMatch(src, /還分不出先後/);
  // R72 (WO-28 G3 fix2, PO-132/137): the 界外三振 rule line is no longer on the pitcher page; it lives in the glossary only.
  assert.doesNotMatch(src, /界外三振＝兩好球後打界外就算三振（本隊規則）/);
});

test('fix1 milestone: the empty milestone line gives career hits, HR and the next hit mark', () => {
  const ti = read('team-insights.js');
  const ctx = vm.createContext({Math, Number});
  vm.runInContext(ti.match(/ {2}const HIT_MILESTONES = [^\n]+/)[0].trim().replace(/^const /, 'var ') + '\n' + fn2(ti, 'milestoneEmptyText'), ctx);
  const t = ctx.milestoneEmptyText([{stats: {h: 20, hr: 0}, summary: true}, {stats: {h: 4, hr: 0}}]);
  // R72 (WO-28 G3 fix2, LAYMAN_R2 §6-8): sentence shortened; same facts (next mark, current hits, summary caveat).
  assert.equal(t, '還沒有里程碑。下一個：第 25 支安打（目前 24 支）或首支全壘打。年度彙總的安打沒有日期，不算里程碑。');
  assert.equal(ctx.milestoneEmptyText([{stats: {h: 3, hr: 1}}]), '還沒有里程碑。下一個：第 10 支安打（目前 3 支）。');
  const tr = read('team-records.js');
  // R72 (WO-28 G3 fix2): `games` was not defined in renderProfileRecords (the career section stayed empty); it now passes the player's career games.
  assert.match(tr, /teamInsights\.milestoneEmptyText\(teamInsights\.playerGames\(name, /, 'career card uses the same line (fix1 changed the wrong file)');
  assert.doesNotMatch(tr, /尚未達成里程碑（首支全壘打、第 10 支安打起算）/);
});

test('fix1 盤點表以外: game counts name their denominator; attendance default follows the roster; plain notes are present', () => {
  const ti = read('team-insights.js');
  // R72 (WO-28 G3 fix2, OD-33 A-25 / PO-134): batting uses every game with batting records (its own sentence); the record
  // counts only the score-confirmed games; the other games are 比分未確認 (no win/loss, no MVP).
  assert.match(ti, /全隊本期有打擊紀錄的 \$\{games\.length\} 場/);
  assert.match(ti, /data-team-bat-range>打擊數字用本期有打擊紀錄的全部 \$\{games\.length\} 場。/);
  assert.match(ti, /data-team-record>戰績（比分確認的 \$\{scored\.length\} 場）：\$\{recordText\(record\)\}/);
  // R72 (WO-28 G3 fix2 A-25): 「其餘 n 場」讀起來像打擊的 n 場之外的剩下，改成「本期另有 n 場」，和「打擊數字用…全部 n 場」分開。
  assert.match(ti, /data-team-unconfirmed>本期另有 \$\{unconfirmed\} 場比分未確認，不算勝負、不選 MVP/);
  assert.match(ti, /場記上每一場都算，含只記比分的/);
  const lu = read('app-lineup.js');
  assert.match(lu, /rosterKey !== attendanceRosterKey/);
  assert.match(lu, /const MIN_ATTENDANCE_PA = 14;/, 'default rule unchanged');
  assert.match(lu, />本期還沒上場</);
  const tr = read('team-records.js');
  assert.match(tr, /'出賽場數'/);
  // R72 WO-28 G3 audit (PO-137): the 猛打賞／多轟場 definitions are gone; was assert.match(tr, /猛打賞＝單場 3 安以上/).
  assert.doesNotMatch(tr, /猛打賞＝|多轟場＝/);
  assert.match(tr, /「未分類」＝舊紀錄沒分界外三振或揮空三振/);
  // R72 (WO-28 G3 fix2, PO-133/137 不用): the 打席 definition and the rate hints are back to the cba9cbf wording.
  assert.match(tr, /比率類需滿 \$\{MIN_RATE_PA\} 打席。/);
  assert.doesNotMatch(tr, /打席＝上場打擊次數/);
  assert.match(read('player-diagnostics.js'), /const ARCHETYPE_WHY = \{/);
  assert.match(read('index.html'), /data-leaderboard-footnote/);
});

test('fix1 §4-2 phone compare table keeps both players\' value columns', () => {
  const js = read('ui-comfort.js');
  const src = js.slice(js.indexOf('const keyRank = label => {'), js.indexOf('const headerLabels'));
  const keyRank = vm.runInNewContext(`const KEY_COLUMNS = ['領先優勢']; (${src.slice(src.indexOf('label =>'), src.lastIndexOf('};') + 1)})`);
  assert.equal(keyRank('#4 P06'), -1);
  assert.equal(keyRank('P #4 P06'), -1, 'avatar initial before the jersey still counts as a player column');
  assert.equal(keyRank('領先優勢'), 0);
  assert.equal(keyRank('#'), 100);
  const css = read('ui-comfort.css');
  assert.match(css, /@media \(max-width: 767.98px\) \{ #compareHeadA > div, #compareHeadB > div \{ flex-direction: column; gap: 2px; \} \}/);
});

test('fix1 run-all follow-ups: footer plain line skips the glossary and follows the footer; long accum text may wrap', () => {
  const js = read('ui-comfort.js');
  assert.match(js, /footerWhy\.hidden = key === 'Glossary';/);
  assert.match(js, /footerHost\.append\(weightsFooter\); if \(footerWhy\) footerHost\.append\(footerWhy\);/);
  assert.match(read('index.html'), /<p [^>]*data-weights-footer-why>得分權重＝每種安打、保送平均值幾分；/);
  assert.match(read('ui-comfort.css'), /span\[data-accum\]\.font-sans\.font-normal \{ white-space: normal !important; \}/);
});

test('fix1 profile rate row: the ISO / BABIP note lines wrap inside their card', () => {
  // R72 (WO-53, PO-438): the numbers are one list; every row is a button with its value, the team's value and a tap note.
  const st = read('app-stats.js');
  for (const name of ['打擊率', '上壘率', '長打率', '整體攻擊', '攻擊指數', '長打力', '場內安打率', '三振率', '保送率', '綜合打擊指數', '每 3 出局估計得分']) assert.ok(st.includes(`['${name}', `), name);
  assert.match(read('ui-comfort.css'), /\[data-pf-rate-row\] > span \{ white-space: normal !important; min-width: 0; \}/);
});

test('fix1 profile 打數 definition wraps inside the basic-totals box', () => {
  // R72 (WO-28 G3 fix2, OD-33 A-05 不用 / PO-137): the 打數 definition is gone (readers know 打數); the box sizing stays.
  assert.doesNotMatch(read('app-stats.js'), /data-ab-def>/);
  assert.match(read('ui-comfort.css'), /\[data-ab-def\] \{ white-space: normal !important; \}/);
  assert.match(read('app-stats.js'), /data-ab-box>\$\{p\.pa\} 打席/);
  assert.match(read('ui-comfort.css'), /\[data-ab-box\] \{ min-width: 0 !important; flex: 0 1 auto !important; \}/);
});

test('fix2 OD-33 A-26: the team game table 上場 head says it counts substitutes (rule line says 先發 10 人)', () => {
  const ti = read('team-insights.js');
  assert.match(ti, /data-team-onfield>上場<span class="block text-\[9px\] font-normal text-slate-500">含替補<\/span>/);
  assert.match(ti, /本隊規則：先發 10 人都打擊、也都守備/);
});

// ---------- WO-28 G3 audit (總監驗收 569ab01): B1, B2, PO-137 revert ----------
test('audit B1: the ISO leaderboard ranks by plate appearances, not by the 50-ball rateBip flag', () => {
  const st = read('app-stats.js');
  assert.doesNotMatch(st, /LEADERBOARD_WAIT/); // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
  // On the snapshot: players with 20+ PA but under 50 balls in play used to make the whole ISO board 「還沒排」.
  const {ctx, logs} = snapshotContext();
  const agg = ctx.getAggregatedStats(logs);
  const need = TH.batter.rankPa;
  const eligible = agg.players.filter(p => p.pa >= need && p.iso !== null && Number.isFinite(Number(p.iso)));
  assert.ok(eligible.length >= 1, 'someone has 20+ PA');
  assert.ok(eligible.some(p => p.rateEligible === false), 'the snapshot has the B1 case: 20+ PA, under 50 balls in play');
  const pctx = vm.createContext({StatsCore: S, RATE_KEYS: ['avg', 'obp', 'slg', 'iso', 'babip', 'woba', 'seca', 'ops']});
  vm.runInContext(extract('shownDecimals') + '\n' + extract('leaderboardPlaces'), pctx);
  const ranked = eligible.slice().sort((a, b) => b.iso - a.iso);
  const places = pctx.leaderboardPlaces(ranked, 'iso', false);
  assert.equal(places.length, ranked.length, 'every 20+ PA player gets a place');
  assert.equal(places[0].lo, 1);
  assert.match(places[0].short, /^第 1(～\d+)? 名$/);
  // The rendered value cell shows the ISO number (formatVal) for a ranked row, not the 「滿 50 顆才算」 cell.
  // R72 WO-20 批 2 (DVZ leaderboard bars): the ranked cell is the number plus a bar after it; the number is still formatVal.
  assert.ok(st.includes('`${formatVal(p[realKey], realKey)}${lbBar(p)'));
});

test('audit B2: the compare card period line says what its number is (single games only, no season summary)', () => {
  const ti = read('team-insights.js');
  const ctx = vm.createContext({});
  vm.runInContext(fn2(ti, 'seasonHeadText'), ctx);
  const games = [{summary: false}, {summary: false}, {summary: false}, {summary: false}, {summary: true}];
  const played = games.filter(g => !g.summary);
  const withSummary = ctx.seasonHeadText(games, played, {pa: 9});
  assert.match(withSummary, /^本期 4 場・逐場合計（9 打席，<span style="white-space:nowrap">不含年度彙總）<\/span>$/);
  assert.doesNotMatch(withSummary, /＋年度彙總/);
  assert.equal(ctx.seasonHeadText(played, played, {pa: 9}), '本期 4 場・9 打席');
  // The number is form().season (single games), the same baseline as the 近況 comparison; the label no longer claims more.
  const card = fn2(ti, 'compareCard');
  assert.match(card, /data-h2h-season>\$\{seasonHeadText\(games, played, season\)\}/);
  assert.doesNotMatch(card, /＋年度彙總/);
  assert.match(ti, /const season = played\.length \? statsFor\(played\.flatMap\(g => g\.logs\)\) : /, 'form() unchanged');
});

test('audit PO-137: basic baseball words are not explained on screen (reverted wording stays out)', () => {
  const banned = {
    'app-pitching.js': [/局又/, /個出局）<\/li>/],
    'app-stats.js': [/OPS，上壘率＋長打率/, /sub: '上壘率＋長打率'/, /打席扣掉保送和高飛犧牲打/, /打進場內的球有幾成變安打/,
      /長打力（長打率－打擊率）/, />越高越好<\/span>/, /打席，越高越好）/, /拉打＝打向自己這一側/, /保送次數－三振次數/, /和攻擊指數算法不同/],
    'ability-card.js': [/保送減三振/],
    'game-analysis.js': [/已經 2 人出局時還打出安打/],
    'team-insights.js': [/開賽就在打線/, /中途才上場/, /先發＝開賽時就排在打線裡/, /＋年度彙總'\s*:\s*''\}・\$\{season\.pa\}/],
    'team-records.js': [/猛打賞＝/, /多轟場＝/],
    'ui-app.js': [/上場打擊次數，含保送/],
    'app-lineup.js': [/各棒整體攻擊 \(OPS\) 平均/]
  };
  for (const [f, list] of Object.entries(banned)) {
    const src = read(f);
    for (const re of list) assert.doesNotMatch(src, re, `${f}: ${re}`);
  }
  // Kept: A-41's 「其餘出局是三振等」 layer, the A-04/07 index line, and the σ sentence without 「(OPS)」.
  assert.match(read('app-pitching.js'), /另外 \$\{rest\} 個是三振、雙殺、跑壘出局等，不算在這個比例。/);
  // WO-20 G3 order red line (no English abbreviation on screen): the index line keeps its meaning without 「OPS」.
  assert.match(read('app-stats.js'), /攻擊指數＝自己的整體攻擊 ÷ 全隊整體攻擊 × 100/);
  assert.match(read('app-lineup.js'), /OPS 最高的一棒 \$\{[^\n]+最低 \$\{[^\n]+數字越大，高低差越多/); // R72 (WO-29, PO-138 C-04): with something to compare to
  assert.match(read('ability-card.js'), /bbk: '保送比三振多多少'/);
  // A-24 (PO-137 不改): the team recent card keeps the slash-line header.
  assert.match(read('team-insights.js'), /全隊近 \$\{recentGames\.length\} 場（\$\{recent\.pa\} 打席）<\/span><span class="ui-pair-unit">AVG \/ OBP \/ SLG<\/span>/);
  assert.match(read('game-analysis.js'), /title: `兩出局後的安打 \$\{clutch\.length\} 支`/);
});

test('director ruling 2 / PO-367: ISO and BABIP are always written; BABIP carries its balls', () => {
  const st = read('app-stats.js');
  assert.doesNotMatch(st, /RATE_GATED|TYPE_GATED/);
  assert.doesNotMatch(st, /rateFix\(p, 'iso'\)|rateFixCell\(p, 'iso'\)/);
  assert.match(st, /\['長打力', p\.iso, axis\('iso'\), r3,/);
  assert.match(st, /<td class="p-3 font-mono tabular-nums">\$\{statFix\(p\.iso, 3\)\}<\/td>/);
  assert.match(st, /rateFix\(p, 'babip'\)/);
  assert.doesNotMatch(read('index.html'), /純長打率同此規則/);
  assert.doesNotMatch(read('stats-thresholds.js'), /\/\/ ISO, BABIP, LD% need 50/);
  assert.equal(TH.batter.rateBip, 50, 'threshold value unchanged');
});

test('director rulings 4/5: 「未排名」 wording restored; no 越高／越低越好 on standard stats', () => {
  const st = read('app-stats.js');
  assert.match(st, /有的項目還沒有紀錄/); // PO-367
  assert.doesNotMatch(st, /部分項目先不比/);
  for (const f of ['app-stats.js', 'app-shell.js', 'app-pitching.js', 'index.html']) {
    const lines = read(f).split('\n').filter(l => /越[高低]越好/.test(l) && !/token/i.test(l));
    // R72 WO-52 (PO-434): the pitcher comparison names the direction of each row (r.low), because its bars point both ways.
    // Kept on purpose: our own metrics (保送估計讓對手多得幾分, 場內出局數比) and 「沒有越高越好」 (no direction).
    for (const l of lines) assert.ok(/沒有越高越好|walkRuns|場內出局數比|投手平均換到幾個出局|r\.low === undefined/.test(l), `${f}: ${l.trim().slice(0, 80)}`);
  }
});
