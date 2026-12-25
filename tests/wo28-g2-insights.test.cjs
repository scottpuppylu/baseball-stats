// WO-28 G2 insights (recent form / MVP / records / review): display-layer boundary tests. Players are codes, never names.
// item 5 (B18/B09/PO-127a): comparison only when recent PA >= 15 AND Wilson on-base ranges do not overlap (touching = overlap).
// item 9 (PO-118): one MVP formatter (website + share image); D8: error note only when the page-side gate count is READY.
// B39: same-day games read 「第 n 場」; .ui-touch-detail opens by keyboard.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {appContext} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n'); // checkouts may be CRLF (autocrlf)
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');

function loadInsights(games = []) {
  const ctx = appContext({games, official: ['P01', 'P02', 'P03'], extra: {isInningOurBat}});
  ctx.allLogs = [];
  ctx.window = ctx;
  ctx.siteHooks = {after() {}};
  ctx.StatsWeights = require('../stats-weights.js');
  ctx.document = {getElementById: () => null, querySelectorAll: () => []};
  // The file's first-render block needs the whole page (getAnalysisAgg etc.) and logs one caught error; the sandbox drops it.
  ctx.console = {...console, error: (...a) => { if (!/\[team-insights\] init/.test(String(a[0]))) console.error(...a); }};
  try { vm.runInContext(read('team-insights.js'), ctx); } catch (e) { /* init touches the page; the API is set first */ }
  return {ti: ctx.teamInsights, ctx};
}
const line = (pa, onBase, ab = pa) => ({pa, ab, h: onBase, bb: 0, obp: onBase / pa});

// ---------------- item 5: recent form ----------------
// R72 (WO-29, PO-383, 12/25: a small sample still gets a result): the sentence always gives the direction and the gap; `separated`
// (15 PA and apart ranges) stays in the data.
test('item 5: every window says higher or lower; separated still needs 15 PA and apart ranges', () => {
  const {ti} = loadInsights();
  assert.equal(ti.FORM_MIN_PA, 15);
  const base = line(200, 60); // .300
  const r14 = ti.formCompare(line(14, 13), base, 5);
  assert.equal(r14.separated, false, '14 PA: below the floor');
  assert.match(r14.text, /^近 5 場上壘率比之前高 \.\d{3}$/);
  const r15 = ti.formCompare(line(15, 14), base, 5);
  assert.equal(r15.separated, true, '15 PA and apart ranges');
  // WO-31 R-M09: the baseline is the games before the last 5, so the sentence says 之前 (was 本期).
  assert.match(r15.text, /^近 5 場上壘率比之前高 \.\d{3}$/);
  const low = ti.formCompare(line(30, 0), line(200, 120), 5);
  assert.equal(low.separated, true);
  assert.match(low.text, /比之前低 \.600/);
});

test('item 5: overlapping ranges still give the gap, touching ends are not separated, no hot/cold word, no arrow', () => {
  const {ti, ctx} = loadInsights();
  const r = ti.formCompare(line(15, 6), line(200, 60), 5); // .400 vs .300, Wilson ranges overlap
  assert.equal(r.separated, false);
  assert.equal(r.text, '近 5 場上壘率比之前高 .100');
  assert.equal(ti.formCompare(line(10, 3), line(200, 60), 5).text, '近 5 場上壘率和之前一樣');
  // touching ends count as overlap: fake ranges obp ± .1 -> .6 vs .4 meet at .5
  const real = ctx.StatsCore;
  ctx.StatsCore = {...real, wilson: (k, n) => [k / n - 0.1, k / n + 0.1]};
  try {
    assert.equal(ti.formCompare(line(20, 12), line(20, 8), 5).separated, false, 'touching = overlap');
    assert.equal(ti.formCompare(line(20, 13), line(20, 8), 5).separated, true, 'a gap = apart');
  } finally { ctx.StatsCore = real; }
  const src = read('team-insights.js');
  assert.doesNotMatch(src, /手感火熱|手感下滑/);
  assert.doesNotMatch(src, /[↑↓]\s*\$\{/, 'no ±.05 arrow');
});

// ---------------- item 9: MVP formatter ----------------
test('item 9: MVP line lists real stats, omits zero items, keeps 壘打數, no RBI, no decimals', () => {
  const {ti} = loadInsights();
  const t = ti.mvpLineText({ab: 4, h: 3, h2: 1, h3: 0, hr: 1, bb: 1, sf: 1, k: 1});
  assert.equal(t, '4 打數 3 安打、1 二壘安打、1 全壘打、1 保送、1 高飛犧牲打、1 三振、壘打數 7');
  assert.doesNotMatch(t, /三壘安打|打點|RBI|\d\.\d/);
  assert.equal(ti.mvpLineText({ab: 3, h: 1}), '3 打數 1 安打、壘打數 1');
  assert.equal(ti.mvpLineText({ab: 0, h: 0, bb: 2}), '2 保送', 'zero 打數 / 安打 left out');
  assert.equal(ti.mvpLineText(null), '');
});

test('item 9: sub line is the contribution rank, 並列 when shared; the image and the card use mvpText', () => {
  const {ti} = loadInsights();
  assert.equal(ti.mvpRankText({contributionRank: 1}), '本場打擊貢獻全隊第 1');
  assert.equal(ti.mvpRankText({contributionRank: 1, tied: ['P01', 'P02']}), '本場打擊貢獻全隊並列第 1');
  assert.equal(ti.mvpRankText({contributionRank: 3, contributionTied: true}), '本場打擊貢獻全隊並列第 3');
  assert.equal(ti.mvpRankText({}), '');
  const mt = ti.mvpText({actual: {ab: 2, h: 2}, contributionRank: 1});
  assert.deepEqual({...mt}, {line: '2 打數 2 安打、壘打數 2', rank: '本場打擊貢獻全隊第 1'});
  const src = read('team-insights.js');
  assert.match(src, /function drawGameImage[\s\S]*?mvpText\(mvp\)/, 'share image reads the same formatter');
  assert.match(read('game-analysis.js'), /mvpText\(/, 'website card reads the same formatter');
});

// ---------------- D8: error-run note gate ----------------
let seq = 0;
function errGame(date, events) {
  return {id: `g${++seq}`, date, ourRole: '先攻', status: 'finished',
    innings: [{inningNum: 1, topBottom: 'top', plateAppearances: [], defensiveEvents: []},
      {inningNum: 1, topBottom: 'bottom', plateAppearances: [], defensiveEvents: events}]};
}
const withE = () => [{type: 'E'}, {type: 'RUN', runs: 1}, {type: 'GO', outsAdded: 1}];

test('D8: before 5 error games since 2026-12-07 the note is empty; at 5 it shows bounds', () => {
  const {ti} = loadInsights();
  assert.equal(ti.ERROR_KEY_SINCE, '2026-12-07');
  const four = [1, 2, 3, 4].map(i => errGame(`2026-12-${String(7 + i).padStart(2, '0')}`, withE()));
  const old = errGame('2026-12-06', withE());
  const clean = errGame('2026-12-20', [{type: 'GO', outsAdded: 1}]);
  assert.equal(ti.errorGateCount([...four, old, clean]), 4, 'old game and E-free game do not count');
  assert.equal(ti.errorGateReady([...four, old, clean]), false);
  assert.equal(ti.errorRunNote(four[0], [...four, old, clean]), '', 'WAIT -> nothing shown');
  const five = [...four, errGame('2026-12-07', withE())];
  assert.equal(ti.errorGateReady(five), true);
  assert.match(ti.errorRunNote(four[0], five), /^失誤導致失分：(\d+ 分|至少 \d+ 分、最多 \d+ 分)$/);
  assert.equal(ti.errorRunNote(clean, five), '', 'a game without E has no note');
});

// ---------------- B39: records ----------------
test('B39: two games on one day read 第 1／2 場 in game order; one game a day gets no number', () => {
  const src = read('team-records.js');
  const grab = name => {
    const i = src.indexOf(`  function ${name}(`);
    const j = src.indexOf('\n  }\n', i);
    return src.slice(i, j + 4);
  };
  const ctx = vm.createContext({TI: {byGameOrder: (a, b) => (a.key < b.key ? -1 : 1)}, Map});
  vm.runInContext(grab('dayOrder'), ctx);
  vm.runInContext(src.match(/  const gameNumberText = [^\n]+/)[0].replace('const ', 'globalThis.'), ctx);
  const list = [{single: [{key: 'b', date: '2026-12-01'}, {key: 'c', date: '2026-12-02'}]}, {single: [{key: 'a', date: '2026-12-01'}]}];
  const order = vm.runInContext('dayOrder', ctx)(list);
  assert.equal(ctx.gameNumberText(order, 'a'), '第 1 場');
  assert.equal(ctx.gameNumberText(order, 'b'), '第 2 場');
  assert.equal(ctx.gameNumberText(order, 'c'), '');
  assert.doesNotMatch(grab('singleCard'), /truncate/, 'the event name is never cut');
  assert.match(grab('singleCard'), /data-touch-detail=/);
});

test('B39: .ui-touch-detail opens from the keyboard (Enter/Space on the trigger) and Esc closes it', () => {
  const src = read('ui-comfort.js');
  assert.match(src, /DETAIL_TRIGGER\s*=\s*'\[data-touch-detail\]'/);
  assert.match(src, /'Escape'[\s\S]{0,200}closeDetail\(true\)/);
  assert.match(src, /'Enter'[\s\S]{0,80}' '/);
  assert.match(src, /window\.uiTouchDetail\s*=/);
});

// ---------------- global bans in this area's files ----------------
test('bans: the insights files carry none of the banned words', () => {
  const banned = ['優異', '斷崖', '高度相關', '中度相關', '低度相關', '來自實力', '自責分', '手感火熱'];
  for (const f of ['team-insights.js', 'game-analysis.js', 'team-records.js', 'app-review.js']) {
    const s = read(f);
    for (const w of banned) assert.ok(!s.includes(w), `${f}: ${w}`);
    assert.doesNotMatch(s, /'—'\s*:|: '—'/, `${f}: dash fallback`);
    const code = s.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    assert.doesNotMatch(code, /\bERA\b|Statcast/, `${f}: ERA / Statcast in code`);
  }
});

// WO-38: the numbers behind the at-a-glance charts (ui-charts.js).
test('charts: ten trips always add up to ten, and fewer than ten are shown as they are', () => {
  const {FLCharts} = loadCharts();
  assert.deepEqual({...FLCharts.perTen({h: 26, w: 3, o: 23}, ['h', 'w', 'o'])}, {h: 5, w: 1, o: 4});
  assert.deepEqual({...FLCharts.perTen({h: 1, w: 0, o: 6}, ['h', 'w', 'o'])}, {h: 1, w: 0, o: 6});
  assert.equal(FLCharts.perTen({}, ['h', 'w', 'o']), null);
});
test('charts: a new high beats every earlier game, totals-only games included; a tie is not one', () => {
  const {FLCharts} = loadCharts();
  const pa = (name, result) => ({batterName: name, result, slot: 1});
  const game = (id, date, list) => ({id, date, opponent: 'X', innings: [{inningNum: 1, plateAppearances: list}]});
  const rows = FLCharts.plateRows([
    game('a', '2026-01-01', [pa('P1', '1H'), pa('P2', '1H')]),
    game('b', '2026-01-02', [pa('P1', '1H'), pa('P2', '2H'), pa('P2', '1H')]),
    game('c', '2026-01-03', [pa('P1', '1H'), pa('P1', 'HR'), pa('P2', '1H'), pa('P2', '1H')])
  ]);
  const html = FLCharts.charts.news(rows, 'c');
  assert.match(html, /這場寫下 1 項新高/);
  assert.match(html, /data-fc-player="P1"/);
  assert.doesNotMatch(html, /P2/); // 2 again: a tie
  assert.equal(FLCharts.charts.news(rows, 'c', [], name => (name === 'P1' ? [3] : [])), ''); // an older game had 3
  assert.equal(FLCharts.charts.news(rows, 'c', [{label: '單場安打', unit: '支', now: 4, before: [2, 4]}], () => [9]), '');
});
test('charts: batted balls per ten, and with few balls the counts themselves', () => {
  const {FLCharts} = loadCharts(), p = (name, typeLd, typeGb, typeFb, typePu) => ({name, typeLd, typeGb, typeFb, typePu});
  const html = FLCharts.charts.balls(p('P1', 10, 5, 5, 0), p('P2', 2, 10, 8, 0));
  assert.match(html, /每 10 球，P1多 4 球平飛/);
  assert.match(html, /P1（20 球）/);
  assert.match(html, /P2（20 球）/);
  assert.match(FLCharts.charts.balls(p('P1', 1, 2, 0, 0), p('P2', 2, 10, 8, 0)), /P1 3 球有 1 球平飛，P2 20 球有 2 球平飛/);
  assert.match(FLCharts.charts.balls(p('P1', 5, 5, 0, 0), p('P2', 5, 5, 0, 0)), /平飛球：P1 50%，P2 50%/); // R72 (WO-29, PO-383): the two numbers
  assert.equal(FLCharts.charts.balls(p('P1', 0, 0, 0, 0), p('P2', 0, 0, 0, 0)), '');
});
test('versus: a part that only rounds apart is not named in the title (WO-29)', () => {
  const {FLCharts} = loadCharts();
  const side = (name, x, h, w, o) => [['HR', 'h', x], ['1B', 'h', h], ['BB', 'w', w], ['GO', 'o', o]].flatMap(([result, kind, n]) => Array.from({length: n}, () => ({name, result, kind})));
  // walks: 2 of 43 (4.7%) and 3 of 61 (4.9%) round to 0 and 1 of ten
  const html = FLCharts.charts.versus([...side('P1', 5, 16, 2, 20), ...side('P2', 26, 15, 3, 17)], 'P1', 'P2');
  const title = html.match(/fc-title">([^<]*)/)[1];
  assert.match(title, /P2多 \d 支長打/);
  assert.doesNotMatch(title, /保送/);
});
function loadCharts() {
  const vm = require('node:vm'), ctx = {};
  ctx.globalThis = ctx;
  vm.runInNewContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'ui-charts.js'), 'utf8'), ctx);
  return ctx.window || ctx;
}
test('ten: both bars share one base, and reaching on an error is not an out (WO-29)', () => {
  const {FLCharts} = loadCharts();
  const side = (name, list) => list.flatMap(([result, kind, n]) => Array.from({length: n}, () => ({name, result, kind})));
  const html = FLCharts.charts.ten([...side('P1', [['1B', 'h', 2], ['E', 'o', 1], ['GO', 'o', 4]]), ...side('P2', [['1B', 'h', 30], ['GO', 'o', 30]])], 'P1');
  const bars = [...html.matchAll(/aria-label="([^"]*)"/g)].map(m => m[1]);
  assert.equal(bars[0], '安打 2 次、失誤 1 次、出局 4 次');
  assert.equal([...bars[1].matchAll(/(\d+) 次/g)].reduce((a, m) => a + Number(m[1]), 0), 7, 'the team is also cut into 7');
  assert.match(html, /全隊也換算成每 7 次上場/);
});
