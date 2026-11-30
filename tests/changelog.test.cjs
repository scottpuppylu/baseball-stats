const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {CHANGELOG, ROADMAP, dateOf} = require('../changelog.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
test('every release adds a changelog entry for the header version, newest first', () => {
  const badge = html.match(/>(v\d{6}\.\d{4})</)[1];
  assert.equal(CHANGELOG[0].v, badge, 'add an entry for the new version at the top of changelog.js');
  assert.equal(new Set(CHANGELOG.map(e => e.v)).size, CHANGELOG.length, 'versions are unique');
  for (const entry of CHANGELOG) {
    assert.match(entry.v, /^v\d{4}(\d{2})?\.\d{4}$/, entry.v);
    assert.ok(dateOf(entry.v), entry.v);
    assert.ok(entry.items.length && entry.items.every(item => typeof item === 'string' && item.trim()), entry.v);
  }
  const dated = CHANGELOG.map(e => dateOf(e.v));
  assert.deepEqual(dated, [...dated].sort().reverse(), 'entries are ordered newest first');
});
test('the changelog script is loaded by the page', () => {
  assert.match(html, /<script src="changelog\.js"><\/script>/);
});
test('the roadmap (接下來要做的事) lists 3–6 plain items, each marked 進行中 or 接下來', () => {
  assert.ok(Array.isArray(ROADMAP) && ROADMAP.length, 'ROADMAP must not be empty: update it with every release');
  assert.ok(ROADMAP.length >= 3 && ROADMAP.length <= 6, `3–6 items, got ${ROADMAP.length}`);
  for (const item of ROADMAP) {
    assert.ok(['進行中', '接下來'].includes(item.status), `status must be 進行中 or 接下來: ${JSON.stringify(item)}`);
    assert.ok(typeof item.text === 'string' && item.text.trim(), 'every item has a sentence');
    assert.ok(item.text.length <= 80, `one short sentence: ${item.text}`);
    // Written for team members: no internal ticket numbers, process names or contact details.
    assert.doesNotMatch(item.text, /(PO|WO|OD|DD|KI|B)-?\d|總監|工單|Worker|gate|@|https?:/i, item.text);
  }
  assert.equal(new Set(ROADMAP.map(item => item.text)).size, ROADMAP.length, 'items are unique');
});
