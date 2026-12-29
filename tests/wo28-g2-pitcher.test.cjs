// WO-28 G2 pitcher zone: the pitcher card (item 10), the ranking table order (item 11), the observation lines (item 12),
// the PO-122 error gate (item 13) and the overview main number (B40 / PO-125). Display only; the numbers come from the
// app's own aggregation on the anonymised snapshot (P09 55 BF, P12 54 BF, P14 14 BF). Players are codes, never names.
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
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const escHtml = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
const FNS = ['defaultOutsForDefenseEvent', 'getAggregatedPitcherStats', 'pitcherControllable', 'pitcherThresholds', 'pitcherErrorGate',
  'pitcherErrorSplitHtml', 'pitcherBarHtml', 'pitcherPlaceOfAll', 'pitcherRankText', 'pitcherRankPlain', 'pitcherMetricRowHtml', 'pitcherHalfCounts', 'pitcherCardHtml', 'pitcherOverviewHtml'];

function pitcherCtx(games) {
  const {snap} = snapshotContext();
  const ctx = appContext({games: games || snap.games, official: snap.meta.officialCodes, extra: {isInningOurBat, escHtml,
    STATS_THRESHOLDS: TH, StatsWeights: W, AbilityCard: AC, document: {getElementById: () => null}}});
  ctx.window = ctx;
  ctx.baselinePitchingStats = [];
  for (const f of FNS) vm.runInContext(extract(f), ctx);
  return ctx;
}
const byName = (list, n) => list.find(p => p.name === n);
const gameWithE = (id, extra = {}) => ({id, date: '2026-12-08', ourRole: '先攻', ...extra,
  innings: [{inningNum: 1, topBottom: 'bottom', defensiveEvents: [{type: 'E', pitcher: 'P01'}]}]});

test('item 13 (PO-122, D8): the page counts E games like data-gate.cjs; constant date with its source', () => {
  const ctx = pitcherCtx();
  const src = read('app-pitching.js');
  assert.match(src, /ERROR_KEY_SINCE = '2026-12-07'; \/\/ .*WO-25 launch date/);
  const wait = ctx.pitcherErrorGate([gameWithE('a'), gameWithE('b'), gameWithE('c', {excludedFromLogs: true}), gameWithE('d', {gameType: '練習賽'}), gameWithE('e', {isSimulated: true})]);
  assert.deepEqual([wait.ready, wait.n, wait.need], [false, 2, TH.gates.errorGames]);
  assert.equal(wait.waitText, '從 12 月 7 日加了失誤鍵才開始記，目前有 2 場');
  const ready = ctx.pitcherErrorGate(Array.from({length: TH.gates.errorGames}, (_, i) => gameWithE(`g${i}`)));
  assert.equal(ready.ready, true);
});

test('item 13: synthetic gate states - WAIT renders no numbers, READY renders the split, bounds and team defence', () => {
  const ctx = pitcherCtx();
  const p = {onBaseSplit: S.onBaseSplit({bf: 40, h: 8, bb: 4, e: 2}), errorRuns: {min: 1, max: 3}};
  const team = S.defenseEfficiency([{type: 'GO'}, {type: 'FO'}, {type: 'HIT'}, {type: 'E'}]);
  const wait = ctx.pitcherErrorSplitHtml(p, {ready: false, n: 0, waitText: '從 12 月 7 日加了失誤鍵才開始記，目前還沒有紀錄'}, team);
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text. From the first game with an error recorded the split is drawn, with the since-when line above it.
  const early = ctx.pitcherErrorSplitHtml(p, {ready: false, n: 1, waitText: 'x'}, team);
  assert.match(early, /data-gate-wait/); assert.match(early, /我方失誤 2 次（5\.0%/);
  assert.match(wait, /data-gate-wait/);
  assert.doesNotMatch(wait, /data-gate-ready|%|至少|被安打/);
  const ready = ctx.pitcherErrorSplitHtml(p, {ready: true}, team);
  assert.match(ready, /data-gate-ready/);
  assert.match(ready, /被安打 8 次（20\.0%/);
  assert.match(ready, /我方失誤 2 次（5\.0%/);
  assert.match(ready, /至少 1 分、最多 3 分/);
  assert.match(ready, /全隊守備：打進場的球有 50\.0% 變成出局/);
  assert.doesNotMatch(ready + wait, /自責分|ERA\b/);
});

test('item 10: pitcher card - 保送率 first and large, rows 4-7 collapsed, team-average line, ranges and rank ranges', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const html = ctx.pitcherCardHtml(byName(list, 'P09'), {list, gate: {ready: false, waitText: 'x'}, team: null});
  const rows = [...html.matchAll(/data-pitcher-row="(\w+)"/g)].map(m => m[1]);
  // WO-20 G3 (D-DATAVIZ DVZ-71): 保送率 is shown once, as the overview's main number, so the card starts at 平均每局保送.
  // 總監 12/24: 平均每局保送 is the same thing per inning, so it opens the 看更多 list.
  assert.deepEqual(rows, ['kRate', 'bbPer3', 'onBase', 'bipOut', 'rPer3', 'goFo']);
  // DVZ-70: one line under each bar; the range and the rank open in the tap layer.
  assert.match(html, /data-pitcher-row="kRate" data-touch-detail="三振率：大約 [^"]*（有 95% 把握）。主力 2 人中第 \d 名/);
  // R72 WO-28 G3 director ruling 5: standard stats no longer carry 「越高／越低越好」 (PO-137); the hint row stays.
  assert.doesNotMatch(html, /保送率<small>越低越好|越高越好/);
  const more = html.indexOf('<details class="wo28p-more-box" data-pitcher-more>');
  assert.ok(more > html.indexOf('data-pitcher-row="kRate"') && more < html.indexOf('data-pitcher-row="onBase"'), 'rows 4-7 sit inside a closed details');
  assert.doesNotMatch(html.slice(more, more + 80), /\bopen\b/);
  assert.match(html, /登板期間每三出局失分<small>結果，含守備與運氣<\/small>/);
  // PO 12/24: one key line; every bar starts at the team average in the middle, better to the right.
  assert.match(html, /fl-vsavg-key"[^>]*><span>← 比較差<\/span><span>隊平均<\/span><span>比較好 →</);
  const fsP = byName(list, 'P09').fixedScale.metrics.kRate; // 總監 12/24: one 隊平均 on the page, himself included (teamAll)
  assert.match(html, new RegExp(`data-team-avg="${+fsP.teamAll.toFixed(4)}"`));
  const bar = key => html.slice(html.indexOf(`data-pitcher-row="${key}"`)).match(/fl-vsavg-fill ([\w-]+)" style="left:([\d.]+)%;width:([\d.]+)%/);
  const kHigh = fsP.value > fsP.teamAll;
  assert.equal(bar('kRate')[1], kHigh ? 'is-above' : 'is-below');
  assert.equal(kHigh ? bar('kRate')[2] : (Number(bar('kRate')[2]) + Number(bar('kRate')[3])).toFixed(1), '50.0', 'the bar starts at the team average');
  const obP = byName(list, 'P09').fixedScale.metrics.onBase;
  assert.equal(bar('onBase')[1], obP.value < obP.teamAll ? 'is-above' : 'is-below', 'fewer on base = better = right');
  assert.equal(bar('goFo')[1], 'is-flat', 'a style is neither good nor bad');
  assert.ok((html.match(/data-range="[\d.]+,[\d.]+"/g) || []).length >= 6, 'ranges drawn');
  // PO-123: always a range, n = pitchers at 20 BF; the others are counted as 樣本不足.
  // R72 (WO-28 G3 fix2, OD-33 A-34/36/48): with 2 main pitchers the range covers both, so the card says 先不排名 and why.
  // R72 (WO-29, PO-383, 12/25: a small sample still gets a result): the place by the number, then the range luck allows (PO-123's range).
  assert.match(html, /主力 2 人中第 2 名（把運氣算進去，大約第 1～2 名）/);
  // WO-31 R-M03 (PO-161 b): pitcher ranks use the batters' Bonferroni rule, so a clear gap gives one place, as for
  // batters (wo23-ability 「clear gaps give a single rank」). P09 5/55 vs P12 13/54 BB: apart -> 第 1 名; the K rate
  // above still overlaps and keeps 先不排名. Before WO-31 both read 1～2.
  // WO-20 G3 (DVZ-71): the 保送率 rank now sits once in the overview tile's detail layer (the card no longer repeats it).
  const p09 = byName(list, 'P09');
  const ov = ctx.pitcherOverviewHtml(p09, ctx.pitcherControllable(p09), {list, gate: {ready: false, waitText: 'x'}});
  assert.match(ov.slice(ov.indexOf('<template')), /主力投手 2 人（面對滿 20 位打者），另有 2 位面對的打者較少/); // 總監 12/24: in 細項, not on the card
  assert.match(ov, /data-pitcher-bb-rank>保送率名次：主力 2 人中第 1 名</);
  assert.equal((html.match(/中第 \d 名(?!（把運氣算進去)/g) || []).length, 0, 'every place on the card carries its range (the rates overlap)');
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text. The batters faced are written instead of 樣本還不多.
  assert.doesNotMatch(ov, /樣本還不多/);
  const p30 = {...p09, tbf: 30};
  assert.match(ctx.pitcherOverviewHtml(p30, ctx.pitcherControllable(p30), {list}), /面對 30 位打者/);
});

test('item 10 / PO-367 / PO-383: bars from the first batter faced; under 20 placed among everyone, 20+ among the main pitchers', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const p14 = byName(list, 'P14');
  const short = ctx.pitcherCardHtml(p14, {list});
  assert.match(short, /data-tier="bars"/);
  assert.match(short, /wo28p-bar/);
  assert.match(short, /全部 \d+ 位投手中第 \d+ 名（他面對 14 位打者）/);
  assert.match(ctx.pitcherCardHtml({name: 'x', games: 1, tbf: 0}, {list}), /data-pitcher-short>出賽 \d+、出局 \d+、保送 \d+、三振 \d+。/);
  const ov = ctx.pitcherOverviewHtml(p14, ctx.pitcherControllable(p14), {list, gate: {ready: false, waitText: 'x'}});
  assert.match(ov.slice(0, ov.indexOf('<template')), /wo28p-val[^>]*>\d/);
  // A 17 BF pitcher (synthetic: the same rows with BF lifted into the 15-19 band through fixedScale).
  const mid = {...p14, tbf: 17, fixedScale: {...byName(list, 'P09').fixedScale, insufficient: false}};
  const midHtml = ctx.pitcherCardHtml(mid, {list});
  assert.match(midHtml, /data-tier="bars"/);
  assert.match(midHtml, /wo28p-bar/);
  assert.match(midHtml, /全部 \d+ 位投手中第 \d+ 名（他面對 17 位打者）/);
  assert.doesNotMatch(midHtml, /第 \d～\d 名/);
});

// R72 (WO-29, PO-383, 12/25: a small sample still gets a result): the text is the place by the number, the range opens under it.
test('item 10 / PO-383: rank text is one place; the PO-123 range follows in the tap text', () => {
  const ctx = pitcherCtx();
  assert.equal(ctx.pitcherRankText({rankLo: 1, rankHi: 2, n: 2, place: 1}), '主力 2 人中第 1 名');
  assert.equal(ctx.pitcherRankPlain({rankLo: 1, rankHi: 5, n: 5, place: 4}), '主力 5 人中第 4 名（把運氣算進去，大約第 1～5 名）');
  assert.equal(ctx.pitcherRankPlain({rankLo: 2, rankHi: 3, n: 5, place: 3}), '主力 5 人中第 3 名（把運氣算進去，大約第 2～3 名）');
  assert.equal(ctx.pitcherRankPlain(null), '');
  assert.equal(ctx.pitcherRankText(null), '');
});

test('B40 / PO-125: overview has one main number; the rest is in the tap / keyboard detail layer; no 被長打', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats();
  const p = byName(list, 'P09');
  const html = ctx.pitcherOverviewHtml(p, ctx.pitcherControllable(p), {list, gate: {ready: false, waitText: '還沒有紀錄'}});
  const visible = html.slice(0, html.indexOf('<template'));
  assert.equal((visible.match(/data-pitcher-row=/g) || []).length, 1, 'one main indicator on the surface');
  // WO-31 R-M04: the one main number is 保送率 (was 保送估計讓對手多得幾分).
  assert.match(visible, /<span class="wo28p-title">保送率<small>保送 ÷ 面對打者<\/small><\/span>/);
  assert.doesNotMatch(visible, /多得幾分|借用/);
  assert.match(visible, /<button type="button" class="wo28p-open" aria-haspopup="dialog"/, 'a real button: keyboard and touch');
  assert.doesNotMatch(visible, /（範圍|ZCR＝|拒絕自爆/);
  const detail = html.slice(html.indexOf('<template'));
  // R72 (WO-28 G3 fix2, OD-33 A-39/40): the two in-play out shares get clearly different names (雙殺算 2 個出局／雙殺只算 1 次);
  // 被上壘率（含守備） stays as it was (A-35/38 dropped, PO-137).
  for (const s of ['保送率', '三振率', '被上壘率（含守備）', '雙殺算 2 個出局', '雙殺只算 1 次', '界外K占比', '我方失誤：還沒有紀錄']) assert.ok(detail.includes(s), s);
  const src = read('app-pitching.js');
  const code = src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  assert.equal((code.match(/被長打/g) || []).length, 0);
  assert.doesNotMatch(src, /xbh:/);
  assert.doesNotMatch(src, /自責分|\bERA\b/, 'not even in comments');
});

test('WO-57: 場內被安打率 counts hits over batted balls from the events; walks, strikeouts and errors stay out', () => {
  const half = (evs, inningNum = 1) => ({inningNum, topBottom: 'bottom', defensiveEvents: evs.map(([type, outsAdded = 0, runs = 0]) => ({type, outsAdded, runs, pitcher: 'P01'}))});
  const line = innings => byName(pitcherCtx([{id: 'g1', date: '2026-10-04', ourRole: '先攻', pitcherName: 'P01', innings}]).getAggregatedPitcherStats(), 'P01');
  // 2 hits, a double play, a grounder, a fly: 2 of 5 batted balls. 3 walks, 1 strikeout and our error change nothing.
  const p = line([half([['HIT', 0, 1], ['BB'], ['DP', 2], ['HIT', 0, 1], ['GO', 1]]), half([['BB'], ['BB'], ['E'], ['K', 1], ['FO', 1]], 2)]);
  assert.equal(p.bip, 5); assert.ok(Math.abs(p.bipHitPct - 0.4) < 1e-12, String(p.bipHitPct));
  assert.equal(line([half([['BB'], ['K', 1], ['BB']])]).bipHitPct, null, 'nobody put a ball in play: no number, not 0%');
});

test('items 10-12: no radar, no IP axis; table sorted by 保送率 low to high; below-threshold rows carry no rank', () => {
  const src = read('app-pitching.js');
  // WO-20 (PO-259/273, R2 radar rules): the pitcher page has a radar again, on actual values against the team average
  // (保送率／穩定性／每局失分／場內被安打率 since WO-57; no PR, no 投球局 axis), so only the radar ban is lifted.
  assert.doesNotMatch(src, /吃局耐力|這不是投手排名|警戒/);
  assert.doesNotMatch(src, /label: '(?:投球局|局數|吃局)/);
  // WO-57 (PO-442): one hit rate site-wide, over batted balls; hits over every batter faced looked better the more he walked.
  for (const f of ['app-pitching.js', 'ui-app.js', 'index.html']) assert.doesNotMatch(read(f), /(?<!場內)被安打率/, f);
  assert.doesNotMatch(read('ui-app.js') + src, /\.hits(?: \|\| 0\))? \/ (?:p|a|b|x)\.tbf/);
  assert.match(src, /pList\.filter\(isRanked\)\.sort\(\(a, b\) => a\.fixedScale\.metrics\.bbRate\.value - b\.fixedScale\.metrics\.bbRate\.value\)/);
  // R72 (WO-38, KI-G4-PITCH-RANK-MESSY): the places are written once, in the ranking above; the full table repeats none of them.
  assert.doesNotMatch(src, /data-rank-text/);
  assert.match(read('ui-app.js'), /const rank = k \? `\$\{k\.place\}`/);
  // 14 cells per row, as the header (structure unchanged).
  const body = src.slice(src.indexOf('tbody.innerHTML = tableRows.map'), src.indexOf("}).join('');", src.indexOf('tbody.innerHTML = tableRows.map')));
  assert.equal((body.match(/<td /g) || []).length, 14);
  assert.ok((src.match(/登板期間每三出局失分/g) || []).length >= 2, 'A05 name in the card and the table');
  for (const w of ['優異', '斷崖', '高度相關', '中度相關', '低度相關', '來自實力', 'Statcast', '極限好球帶', '重度滾地球型', '高拋飛球型']) assert.ok(!src.includes(w), w);
  assert.doesNotMatch(src, /'—'\s*:|: '—'/);
});

// ---------- WO-58 (PO-443): two pitchers side by side ----------
test('WO-58: the comparison table says who is better, and the ten-batter bars name who gets more outs', () => {
  const ctx = pitcherCtx();
  const list = ctx.getAggregatedPitcherStats(), a = byName(list, 'P09'), b = byName(list, 'P12');
  for (const f of ['compareLead', 'pitcherCompareRows']) vm.runInContext(extract(f), ctx);
  const rows = ctx.pitcherCompareRows(a, b, {by: {P09: {walks: 7, consec: 0, runRate: 0, usual: .1, runValue: -.1}, P12: {walks: 12, consec: 3, runRate: .25, usual: .24, runValue: .01}}});
  const at = label => rows.find(r => r.label === label);
  for (const l of ['保送率', '穩定性', '每局保送', '無保送半局', '每局失分', '場內被安打率', '被上壘率', '三振率', '滾地出局比例', '登板場數', '投球局數', '面對打者', '保送', '被安打', '三振', '失分']) assert.ok(at(l), l);
  assert.equal(at('保送率').lead, a.bbRate < b.bbRate ? 'a' : 'b', 'fewer walks is better');
  assert.equal(at('三振率').lead, a.kPct > b.kPct ? 'a' : 'b', 'more strikeouts is better');
  assert.equal(at('穩定性').lead, 'a'); assert.match(at('穩定性').textA, /0%/); assert.match(at('穩定性').textB, /25%/);
  for (const r of rows.filter(r => !r.group && !r.neutral)) assert.doesNotMatch(r.leadText, /[高低]/, `${r.label}: never 高／低 for a number with a good side`);
  for (const l of ['面對打者', '保送', '失分', '滾地出局比例']) assert.ok(at(l).neutral, `${l} is a total or a style, not better or worse`);
  const {FLCharts} = (() => { const box = {module: {exports: {}}}; box.globalThis = box; vm.runInNewContext(read('ui-charts.js'), box); return box; })();
  const ev = (name, s) => [...s].map(k => ({name, kind: k, type: {o: 'GO', w: 'BB', h: 'HIT', f: 'FO'}[k]})).map(r => ({...r, kind: r.kind === 'f' ? 'o' : r.kind}));
  const two = [...ev('A', 'oooooowhhh'), ...ev('B', 'ffffwwwhhh')];
  assert.match(FLCharts.pitching.versus(two, 'A', 'B'), /每 10 個打者，A多解決 2 個/);
  assert.match(FLCharts.pitching.versus(two, 'B', 'A'), /每 10 個打者，A多解決 2 個/, 'the order of the two does not matter');
  assert.match(FLCharts.pitching.outs(two, 'A', 'B'), /A多半靠滾地，B多半靠高飛/);
  assert.equal(FLCharts.pitching.versus(two, 'A', 'C'), '');
});
