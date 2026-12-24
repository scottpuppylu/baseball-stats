// WO-28 G2 glossary (item 15 + 16 + SWEEP): every glossary card opens with one plain sentence, keeps formulas in a
// closed 「公式與算法」 block, never loses a PO-108 before/after block, and states the numbers the code uses.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../stats-thresholds.js');
const AP = require('../ability-params.js');

const root = path.join(__dirname, '..');
// index.html carries a credential line; it is dropped before anything is read or compared.
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html').split('\n').filter(l => !/token/i.test(l)).join('\n');
const gloss = html.slice(html.indexOf('id="panelGlossary"'), html.indexOf('id="panelHealth"'));
const text = s => s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<')
  .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cards = gloss.split(/(?=<div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1\.5 shadow-sm)/).slice(1)
  .map(chunk => ({key: (chunk.match(/data-gloss-key="([^"]+)"/) || [])[1], html: chunk, text: text(chunk),
    retired: /^<div[^>]*data-retired/.test(chunk)}));
const card = key => { const c = cards.find(x => x.key === key); assert.ok(c, `card ${key}`); return c; };
const lead = c => text((c.html.match(/<p class="text-slate-100" data-fl-lead>([\s\S]*?)<\/p>/) || [])[1] || '');
const outsideDetails = h => h.replace(/<details class="fl-(?:more|algo)"[\s\S]*?<\/details>/g, '');
const shell = read('app-shell.js');

test('R1: every card has exactly one plain first sentence without abbreviations, formulas or Latin letters', () => {
  // G3 round 2 戊: card count baseline changed because the glossary keeps only our own metrics (r, fielding, dh, runner-out removed; 45 -> 41)
  assert.ok(cards.length >= 41, `cards ${cards.length}`);
  for (const c of cards) {
    assert.equal((c.html.match(/data-fl-lead/g) || []).length, 1, c.key);
    const l = lead(c);
    assert.ok(l.length >= 12, `${c.key}: lead too short`);
    assert.doesNotMatch(l, /[A-Za-z]/, `${c.key}: lead has Latin letters: ${l}`);
    assert.doesNotMatch(l, /[=÷×]/, `${c.key}: lead has a formula`);
  }
});

test('R2: formulas and terms sit in a closed 「公式與算法」 block (retired cards: 「縮寫與下架原因」; no <details open>)', () => {
  for (const c of cards) {
    const label = c.retired ? '縮寫與下架原因' : '公式與算法';
    assert.equal(c.html.split(`<details class="fl-more">`).length - 1, 1, c.key);
    assert.ok(c.html.includes(`<summary>${label}</summary>`), `${c.key}: summary ${label}`);
    assert.doesNotMatch(c.html, /<details[^>]*\sopen[\s>]/, `${c.key}: a details block is open`);
    assert.doesNotMatch(outsideDetails(c.html), /公式：|英文：|縮寫：/, `${c.key}: formula outside the closed block`);
  }
});

test('R3: PO-108 before/after blocks only grow (>= 27), each closed with a version stamp', () => {
  const blocks = gloss.match(/<details class="fl-algo" data-algo-change>[\s\S]*?<\/details>/g) || [];
  assert.ok(blocks.length >= 27, `blocks ${blocks.length}`);
  for (const b of blocks) assert.match(b, /v\d{6}\.\d{4}/);
});

test('R4: renamed metrics carry a 顯示改前／改後 line', () => {
  for (const k of ['woba-plus', 'rc3', 'contact', 'batted', 'spray', /* R72 (WO-20 G3, 總監 12/19): PR card removed */ 'ability-bars', 'mvp', 'pitch-per3', 'go-pct'])
    assert.ok(card(k).html.includes('顯示改前／改後'), k);
});

test('R5: card numbers equal the code constants', () => {
  assert.equal(T.batter.rankPa, 20);
  assert.ok(card('ability-bars').text.includes(`滿 ${T.batter.rankPa} 打席`), 'ranking pool = rankPa'); // R72 (WO-20 G3): PR card → 能力長條
  assert.ok(card('foul-k').text.includes(`滿 ${T.batter.kSplitK} 次`), 'K split from kSplitK');
  assert.ok(card('woba-plus').text.includes('wOBA+ = wOBA ÷ 全隊 wOBA × 100'));
  assert.ok(card('zcr').text.includes('1 − 保送率'), 'ZCR = 1 − BB rate');
  const f = read('docs/STATS_FORMULAS.md');
  const rel = [...Object.entries(AP.items), ...Object.entries(AP.pitcherItems || {})].filter(([, v]) => v && Number.isFinite(v.reliability));
  assert.ok(rel.length >= 8, 'reliability items');
  for (const [k, v] of rel) assert.ok(f.includes(v.reliability.toFixed(3).replace(/^0/, '')), `STATS_FORMULAS reliability ${k}`);
});

test('R6: STATS_FORMULAS documents the first-sentence rule; every ⓘ link points at an existing card', () => {
  assert.match(read('docs/STATS_FORMULAS.md'), /## 名詞卡第一句規則/);
  const keys = new Set(cards.map(c => c.key));
  const links = [...shell.matchAll(/card: "([^"]+)"/g)].map(m => m[1]);
  assert.ok(links.length >= 15);
  for (const k of links) assert.ok(keys.has(k), `ⓘ target ${k}`);
  assert.match(shell, /window\.openGlossaryCard = function\(key\)/);
  assert.match(shell, /data-gloss-link="\$\{info\.card\}"/);
});

test('SWEEP: B08 / A03 / A05 / A10 / C20 / ranges / recent N / BB rate / PO-130 wording', () => {
  // R72 (WO-28 G2 round 2, PO-132): the B08 notes now carry the PO's rule; the TODO(F1) markers are gone
  const notes = gloss.match(/<p class="text-slate-300" data-fl-note="B08">[^<]*<\/p>/g) || [];
  assert.equal(notes.length, (gloss.match(/data-fl-note="B08"/g) || []).length);
  assert.ok(notes.length >= 1);
  for (const n of notes) assert.ok(n.includes('本隊正式比賽 1 好 1 壞開局') && n.includes('兩好球後的界外球＝三振'), 'B08 rule sentences');
  assert.equal((gloss.match(/TODO\(F1\)/g) || []).length, 0, 'F1 closed');
  assert.ok(card('bb-k').text.includes('所以三振裡有「界外三振」一類，和 MLB 不同、不能直接比'), 'F2 on the strikeout card');
  assert.doesNotMatch(gloss, /最快 ?2 ?球/, 'withdrawn by the PO');
  assert.ok(card('sf-dp').text.includes('+0.15 是刻意'), 'A03');
  assert.ok(card('ops').text.includes('OPS 會高估上壘率低的長打者'), 'A10');
  assert.ok(card('ops').text.includes('N＝5'), 'recent N');
  assert.ok(card('pitch-per3').text.includes('登板期間每三出局失分') && card('pitch-per3').text.includes('不追究跑者是誰放上壘的'), 'A05');
  assert.ok(card('ability-bars').text.includes('範圍寬代表紀錄還少'));
  assert.match(lead(card('pitch-bb')), /最重要/, 'BB rate first sentence says why');
  for (const c of cards.filter(x => x.retired)) assert.doesNotMatch(lead(c), /[A-Za-z]/, `C20 ${c.key}`);
  const w = card('woba-plus');
  assert.ok(w.text.includes('.976') && w.text.includes('.994') && w.text.includes('2026-12-06'), 'PO-130 measured values');
  assert.match(w.html, /<details class="fl-algo"[\s\S]*wRC\+[\s\S]*<\/details>/, 'old name inside the before/after block');
  assert.doesNotMatch(outsideDetails(w.html), /wRC\+/);
});

test('item 16: banned words are gone from index.html and app-shell.js', () => {
  for (const word of ['Statcast', '這不是投手排名', '警戒', '90 分鐘']) {
    assert.ok(!html.includes(word), `index.html ${word}`);
    assert.ok(!shell.includes(word), `app-shell.js ${word}`);
  }
  for (const word of ['優異', '斷崖', '高度相關', '中度相關', '低度相關', '來自實力', '自責分', 'ERA'])
    assert.ok(!shell.includes(word), `app-shell.js ${word}`);
  assert.doesNotMatch(shell, /'—'\s*:|: '—'/);
});
