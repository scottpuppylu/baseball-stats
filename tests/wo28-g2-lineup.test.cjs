// WO-28 G2 lineup area: PO-131 (60-minute games), item 14 (relative runs, 一樣 under 0.05), B11, C13, item 8 / B17.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const MY_FILES = ['lineup-recommender.js', 'app-lineup.js', 'lineup-model.js'];
const count = (text, re) => (text.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;

function relativeRunsText() {
  const src = read('lineup-recommender.js');
  const m = src.match(/function relativeRunsText\(d, other\) \{[\s\S]*?\n {2}\}/);
  assert.ok(m, 'relativeRunsText is defined in lineup-recommender.js');
  return new Function(`${m[0].replace(/^ {2}/gm, '')}; return relativeRunsText;`)();
}

test('item 14: under 0.05 runs per game reads 一樣, 0.05 and above shows the difference', () => {
  const f = relativeRunsText();
  assert.equal(f(0.049, '基準打序'), '和基準打序一樣');
  assert.equal(f(-0.049, '基準打序'), '和基準打序一樣');
  assert.equal(f(0, '基準打序'), '和基準打序一樣');
  assert.equal(f(0.05, '基準打序'), '比基準打序每場多約 0.05 分');
  assert.equal(f(-0.05, '基準打序'), '比基準打序每場少約 0.05 分');
  assert.equal(f(0.237, '模型找到的打序'), '比模型找到的打序每場多約 0.24 分');
  assert.equal(f(null, '基準打序'), '無資料');
  assert.equal(f(NaN, '基準打序'), '無資料');
});

test('item 14: the lineup page shows no absolute runs per game and never says 推薦 for a tie', () => {
  const src = read('lineup-recommender.js');
  assert.match(src, /一樣/);
  assert.equal(count(src, /分／場|分\/場/), 0, 'no absolute runs-per-game unit');
  assert.equal(count(src, /差不多好的打序/), 0, 'D5: near-equal lineup list moved to WO-29');
  assert.match(src, /const NEAR_TIE = 0\.02;/, 'NEAR_TIE model constant unchanged');
});

test('PO-131: every game is 60 minutes; the game-time input is gone and saved values are ignored', () => {
  const rec = read('lineup-recommender.js');
  assert.match(rec, /const GAME_MINUTES = 60;/);
  assert.match(rec, /HISTORY_FORMAT = \{timeLimit: GAME_MINUTES/);
  assert.match(rec, /const timeLimit = GAME_MINUTES;/);
  assert.equal(count(rec, /lineupSimTime/), 0);
  assert.equal(count(rec, /9[0] 分鐘/), 0);
  const model = require('../lineup-model.js');
  assert.equal(model.DEFAULTS.timeLimit, 60);
});

test('B11 / C13: 依本人數據 and 最差排法 are gone', () => {
  for (const f of MY_FILES) {
    assert.equal(count(read(f), /依本人數據/), 0, f);
    assert.equal(count(read(f), /最差排法/), 0, f);
  }
});

test('item 8 / B17: no judgement words or dash placeholders in the lineup files', () => {
  const banned = /優異|斷崖|高度相關|中度相關|低度相關|來自實力|自責分|ERA|Statcast/;
  for (const f of MY_FILES) {
    assert.equal(count(read(f), banned), 0, f);
    assert.equal(count(read(f), /'—'\s*:|: '—'/), 0, f);
  }
});

test('guard PO-126 / PO-130: app-lineup.js still reads woba_idx', () => {
  assert.ok(count(read('app-lineup.js'), /woba_idx/) >= 5);
});
