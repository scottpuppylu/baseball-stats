// WO-17a leftovers (PO-153): the conversion / worked-example sentences and the 「成」 conversions beside a number are
// gone from every shipped page file. Ported from the unreleased wo-17a branch (tests/wo17a.test.cjs P2 list,
// a771628 + ffa8cd2); the old-radar and number-snapshot tests there are not ported.
// changelog.js keeps its history on purpose and is not scanned.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const SITE = fs.readdirSync(root).filter(f => (/\.js$/.test(f) || f === 'index.html') && f !== 'changelog.js');

const GONE = [
  ['R2', '例如 35 代表只有隊平均的三成五'], ['R3', '例如 75 就是贏過隊上七成半'], ['R4', '90 代表贏過隊上九成'], ['R4', '50 是隊上中間'],
  ['R5', '就是 70 左右'], ['R5', '「比隊平均低 3 成」'], ['R6', '比隊平均高約 1 成'], ['R8', '換成「100＝隊平均」'],
  ['R9', "'PR＝贏過隊上幾成的人'"], ['R9', '<span>PR＝贏過隊上幾成的人</span>'],
  ['R7', '比隊平均高 ${t} 成'], ['R7', '是隊平均的 ${'], ['R10/R11', '120 代表比隊平均高兩成'], ['R1', '120＝比隊平均好兩成'], ['PO-153', '好兩成'],
  ['R7-diag', '比隊平均高 ${tenths} 成'], ['R7-diag', '比隊平均低 ${tenths} 成']
];

test('the scan covers the page files', () => {
  for (const f of ['index.html', 'app-shell.js', 'app-stats.js', 'player-diagnostics.js', 'stats-core.js']) assert.ok(SITE.includes(f), f);
});

test('P2 (PO-153): the listed conversion / example sentences appear nowhere on the site (changelog history aside)', () => {
  const hits = [];
  for (const f of SITE) { const t = read(f); for (const [id, s] of GONE) if (t.includes(s)) hits.push(`${id} ${f}: ${s}`); }
  assert.deepEqual(hits, []);
});

test('R8: the ability tap layer has no extra note line under the raw wOBA', () => {
  const st = read('app-stats.js');
  assert.ok(!st.includes('ITEM_NOTE'));
  assert.ok(!st.includes('data-ability-item-note'));
});

test('D3: the radar contact axis hint is plain 「K%」 (no 「越低越好」 in stats-core)', () => {
  const S = require('../stats-core.js');
  const contact = S.RADAR_AXES.find(a => a.key === 'contact');
  assert.equal(contact.hint, 'K%');
  assert.equal(contact.lowerIsBetter, true);
  assert.ok(!read('stats-core.js').includes('越低越好'));
});

test('diagnosis: the attack index is shown as the number with the one baseline line (100＝隊平均), no 成', () => {
  const d = read('player-diagnostics.js');
  assert.ok(d.includes('攻擊指數 ${idx}（100＝隊平均，隊平均有算進他自己）。'));
  assert.ok(d.includes('觀察：攻擊指數 ${idx}（100＝隊平均）'));
  assert.ok(!/攻擊指數比隊平均[高低]/.test(d));
});
