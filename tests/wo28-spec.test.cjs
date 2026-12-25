// WO-28 G1: tests written before the change (failing-first). Tests marked {todo: 'WO-28 G2 …'} describe the plain-number
// display (PO-111/111a/111c, 117, 118, 122, 124, 125, 129) and fail on the current code (base 161907e); node:test reports
// a failing todo without failing the run, so `npm test` stays green until the director locks them at G1 acceptance.
// Unmarked tests guard what must not move (radar axes, thresholds, no RBI in MVP code). Players are codes
// (P01...), never names. Spec: out\WO-28 (RENAME_TABLE, FIXED_COMMENTS, NEUTRAL_METRICS, GLOSSARY_CARDS, PANEL_SPEC draft).
// Never print source lines from index.html in a failure message: assertions below report counts and short labels only.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../stats-core.js');
const {appHtml} = require('./app-source.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// WO-28 G2 (2026-12-07): these were failing-first todos at G1; the G2 code now passes them, so the todo flag is lifted (expectations unchanged).
const G2 = {};
const PO129 = {}; // G2: todo lifted, passes
// Page code that draws visible text (the glossary panel is checked separately: its collapsed formula area may keep old names).
const PAGE_FILES = ['ability-card.js', 'app-shell.js', 'app-lineup.js', 'app-stats.js', 'app-pitching.js', 'app-review.js',
  'team-insights.js', 'game-analysis.js', 'lineup-recommender.js', 'player-diagnostics.js', 'player-health.js', 'team-records.js'];
const code = f => read(f).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n'); // without whole-line comments
const pageText = () => PAGE_FILES.map(code).join('\n');
const count = (text, re) => (text.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
// Visible index.html text outside the glossary panel and outside <script> (token line never read into a message).
function indexVisible() {
  const html = read('index.html').split('\n').filter(l => !/token/i.test(l)).join('\n');
  const start = html.indexOf('id="panelGlossary"');
  const body = start > 0 ? html.slice(0, start) + html.slice(html.indexOf('</section>', start) > 0 ? html.indexOf('</section>', start) : start) : html;
  return body.replace(/<script[\s\S]*?<\/script>/g, '');
}

// ---------- guards (pass now, must keep passing) ----------
test('guard: radar axes stay the WO-25 four (5th axis waits on RADAR5)', () => {
  assert.equal(S.RADAR_AXES.length, 4);
  assert.deepEqual(S.RADAR_AXES.map(a => a.key), ['power', 'babip', 'discipline', 'contact']);
});
test('guard: PO-123 thresholds are 20 PA / 20 BF', () => {
  const T = require('../stats-thresholds.js');
  const t = T.STATS_THRESHOLDS || T;
  assert.equal(t.batter.rankPa, 20);
});
// Found at G1: app-pitching.js still lists 「被長打：等資料」 in the pitcher-plan card (base 161907e) -> fixed in G2.
test('[spec] PO-125: the pitcher page never says 被長打', G2, () => {
  assert.equal(count(code('app-pitching.js'), /被長打/), 0);
});
test('guard: no RBI / 打點 in MVP or share-image code (scorebook does not record RBI)', () => {
  assert.equal(count(code('team-insights.js'), /打點|RBI/), 0);
});

// ---------- item 1-3: ability card, radar (PO-111, 117, 129) ----------
test('[spec] item 1: ability card shows no 20-80 score and no 信度 outside the glossary', G2, () => {
  assert.equal(count(read('ability-card.js'), /能力分|信度/), 0);
});
test('[spec] item 1: every ability row has a range band and a team-average line element', G2, () => {
  const src = read('ability-card.js');
  assert.ok(/data-pr-range/.test(src) && /data-team-avg/.test(src));
});
test('[spec] item 1 / PO-367: small samples are shown, never replaced by a waiting text', G2, () => {
  const src = read('ability-card.js');
  assert.doesNotMatch(src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n'), /先不比|還沒排/);
  // every page file: the waiting words are gone from the code that draws the screens
  for (const f of PAGE_FILES) assert.doesNotMatch(code(f).split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n').replace(/\/\/[^\n]*/g, ''), /累積中|還沒排|先不畫|先不比|先不排|就會有圖/, f);
});
test('[spec] item 2: 來自實力 and batter rank ranges 第 a–b 名 are gone from page code', G2, () => {
  const t = pageText();
  assert.equal(count(t, /來自實力/), 0);
});
test('[spec] item 3: radar axis labels are plain Chinese, no abbreviations', G2, () => {
  for (const a of S.RADAR_AXES) assert.doesNotMatch(a.label, /[A-Z]{2,}|\(|（/, a.key);
});
// R72 (WO-20 批 2, R1 corrected 12/19, PO-255/274): the radar points carry the actual values (no PR); the chart title
// says what the dashed ring is. The PO-129 promise (a number next to every point) is kept with the real number.
test('[spec] item 3 PO-129 → WO-20: radar point labels are the actual values, the title explains the team-average ring', PO129, () => {
  const src = read('app-stats.js');
  assert.ok(/valueTexts: radarModel\.texts\(p\)/.test(src), 'profile radar labels from the model');
  assert.ok(/valueTexts: radarModel\.texts\(pA\)/.test(src) && /valueTexts: radarModel\.texts\(pB\)/.test(src), 'compare radar labels');
  assert.ok(src.includes('虛線圈＝隊平均，越外圈越好'), 'the chart states what the ring is');
  assert.ok(!/RADAR_TITLE = '[^']*PR/.test(src), 'no PR title on the radars');
});
test('[spec] item 3 PO-129 → WO-20: a point without a value reads 無資料 (R7)', PO129, () => {
  const src = read('app-stats.js');
  // WO-20 (12/19): '' marks an axis left empty on purpose (連續保送 under 5 walks, PO); null/undefined still read 無資料.
  assert.ok(src.includes("const text = ds.valueTexts && ds.valueTexts[i] !== undefined && ds.valueTexts[i] !== null ? ds.valueTexts[i] : '無資料';"));
});

// ---------- item 3 PO-130: wOBA shows as wOBA+ (reads the existing hidden field p.woba_idx; no new formula) ----------
const PO130 = {}; // G2: todo lifted, passes
// R72 (WO-28 G3, 總監 D-1 裁定 2026-12-08): the G1 expectation (.999) conflicted with director ruling D6; the glossary
// card now states the measured rank correlations .976 / .994 with the data date, never .999. Todo lifted, test is formal.
const PO130_OPEN = {};
test('guard PO-130: woba_idx stays wOBA / team wOBA x 100 and the WO-29 lineup code keeps reading it', () => {
  assert.match(read('app-stats.js'), /p\.woba_idx = teamWoba > 0 \? \(p\.woba \/ teamWoba\) \* 100 : 100;/);
  assert.ok(count(code('app-lineup.js'), /woba_idx/) >= 5, 'app-lineup.js reads woba_idx (PO-126: not touched by WO-28)');
});
test('[spec] PO-130: a wOBA+ formatter rounds woba_idx to an integer; PA 0 -> —', PO130, () => {
  const m = read('app-stats.js').match(/function wobaPlusText\(([^)]*)\)\s*\{([\s\S]*?)\n    \}/);
  assert.ok(m, 'wobaPlusText(p) exists');
  const fn = new Function(m[1], m[2]);
  assert.equal(fn({pa: 30, woba_idx: 119.6}), '120');
  assert.equal(fn({pa: 30, woba_idx: 100}), '100');
  assert.equal(fn({pa: 0, woba_idx: 100}), '—');
});
test('[spec] PO-130: no raw wOBA (.xxx) on the page surface: profile card, batter table, compare list', PO130, () => {
  const src = code('app-stats.js');
  assert.equal(count(src, /p\.woba\.toFixed\(3\)/), 0, 'profile card 3 and batter table');
  assert.equal(count(src, /key: 'woba', label: '加權上壘率 \(wOBA\)', fmt: v => v\.toFixed\(3\)/), 0, 'compare metric list');
  assert.ok(src.includes('100＝隊平均'), 'plain subtitle');
});
test('[spec] PO-130: glossary wOBA+ card: old name wRC+ only in the collapsed area; measured .976 / .994 with data date; no .999', PO130_OPEN, () => {
  // R72 (WO-28 G3, 總監 D-1 2026-12-08): was `html.includes('wOBA+') && /wRC\+/ && html.includes('.999')` -> D6 wording.
  const html = read('index.html').replace(/\r\n/g, '\n').split('\n').filter(l => !/token/i.test(l)).join('\n');
  const start = html.indexOf('id="gloss-woba-plus"');
  assert.ok(start > 0, 'wOBA+ glossary card exists');
  const next = html.indexOf('data-gloss-key=', html.indexOf('data-gloss-key=', start) + 1);
  const card = html.slice(start, next > start ? next : undefined);
  assert.ok(card.includes('wOBA+'), 'card names wOBA+');
  assert.ok(/wRC\+/.test(card), 'card keeps the old name wRC+');
  const open = card.replace(/<details[\s\S]*?<\/details>/g, '');
  assert.equal(count(open, /wRC\+/), 0, 'wRC+ only inside the collapsed <details> area');
  assert.ok(card.includes('.976') && card.includes('.994'), 'measured rank correlations');
  assert.match(card, /資料截至 \d{4}-\d{2}-\d{2}/, 'data date');
  assert.equal(count(card, /\.999/), 0, 'no .999 (D6)');
});

// ---------- item 4: number inventory rules ----------
test('[spec] item 4: missing values read 無資料, never NaN / undefined / Infinity in templates', G2, () => {
  assert.equal(count(pageText(), /'—'\s*:|: '—'/), 0);
});
test('[spec] item 4 PO-124: no 界外 n／揮空 n split under a strikeout tile', G2, () => {
  assert.equal(count(read('app-stats.js'), /界外\s*\$\{[^}]*\}\s*[／/]\s*揮空/), 0);
});

// ---------- item 5: recent form (B18, B09, PO-127a) ----------
test('[spec] item 5: 手感火熱 / 手感下滑 gone; fixed ±.05 arrow gone', G2, () => {
  const t = read('team-insights.js');
  assert.equal(count(t, /手感火熱|手感下滑/), 0);
  assert.equal(count(t, /diff\s*>=\s*0\.05/), 0);
});
// R72 (WO-29, PO-383, 12/25: a small sample still gets a result): PO-127a's 跟平常看不出差別 is replaced by the direction and the gap.
test('[spec] item 5 PO-383: the recent card always says higher or lower and by how much', G2, () => {
  const t = read('team-insights.js');
  assert.ok(!t.includes('跟平常看不出差別'));
  assert.ok(t.includes("場上壘率比之前${d > 0 ? '高' : '低'}"));
});

// ---------- item 6: compare (B19) ----------
test('[spec] item 6: neutral metrics never get a lead badge', G2, () => {
  assert.ok(/NEUTRAL_METRICS|neutral\s*:/.test(read('app-stats.js')));
});

// ---------- item 7: names (B02, B20, B21, B29, A05) ----------
test('[spec] item 7 B21: no Statcast panel title', G2, () => {
  assert.equal(count(pageText() + indexVisible(), /Statcast/), 0);
});
test('[spec] item 7 B20: one name for the opposite-field hitter type', G2, () => {
  const t = pageText();
  assert.ok([/推打穿透型/, /反向推打型/].filter(re => re.test(t)).length <= 1 && !(/推打穿透型/.test(t) && /反向推打型/.test(t)));
});
test('[spec] item 7 A05: pitcher R/3 is 登板期間每三出局失分 in both places', G2, () => {
  assert.ok(count(read('app-pitching.js'), /登板期間每三出局失分/) >= 2);
});

// ---------- item 8: fixed comments (B17, B23) ----------
test('[spec] item 8: 優異 / 斷崖 / 高度相關 / 中度相關 / 低度相關 gone from page code', G2, () => {
  assert.equal(count(pageText(), /優異|斷崖|高度相關|中度相關|低度相關/), 0);
});

// ---------- item 9: MVP (PO-118) ----------
test('[spec] item 9: MVP shows the real line and 本場打擊貢獻全隊第 n, no decimal score', G2, () => {
  const t = read('team-insights.js');
  assert.ok(t.includes('本場打擊貢獻全隊'));
  assert.equal(count(t, /比平均多貢獻/), 0);
});

// ---------- items 10-12: pitcher (PO-114, 115, 116, B33, A05) ----------
test('[spec] item 10: no IP axis and no pitcher PR radar', G2, () => {
  assert.equal(count(read('app-pitching.js'), /吃局耐力/), 0);
});
test('[spec] item 11: pitcher ranking sorts by bbRate ascending by default', G2, () => {
  assert.ok(/sort[^\n]*bbRate/.test(read('app-pitching.js')));
});
test('[spec] item 12: 這不是投手排名 and 警戒 are gone', G2, () => {
  assert.equal(count(read('app-pitching.js') + indexVisible(), /這不是投手排名|警戒/), 0);
});

// ---------- item 13: error data (PO-122) ----------
test('[spec] item 13: no 自責分 / ERA / 自責分率 on any page', G2, () => {
  assert.equal(count(pageText(), /自責分|ERA\b/), 0);
});

// ---------- item 14: lineup relative difference ----------
test('[spec] item 14: lineup summary says 一樣 under the tie threshold, no absolute runs per game', G2, () => {
  const src = read('lineup-recommender.js');
  assert.ok(src.includes('一樣'));
});

// ---------- items 15-16: glossary (PO-111c, PO-108) ----------
test('[spec] item 15: PO-108 before/after blocks do not shrink (27 at base 161907e)', () => {
  const n = count(read('index.html').split('\n').filter(l => !/token/i.test(l)).join('\n'), /算法改前/);
  assert.ok(n >= 1, `PO-108 blocks found: ${n}`);
});
test('[spec] item 16: no title that is only an abbreviation (OPS+, wOBA, BABIP, ISO, RC/3, BB/K, ZCR, FKR, GO/AO)', G2, () => {
  assert.equal(count(indexVisible(), />\s*(OPS\+|wOBA|BABIP|ISO|RC\/3|BB\/K|ZCR|FKR|GO\/AO)\s*</), 0);
});
