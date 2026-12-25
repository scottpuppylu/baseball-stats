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

// WO-27: the handoff documents must stay true. Every link, file and npm command they name has to exist, every site file has
// to be on the code map, and the yearly algorithm review prints a reminder (it never blocks a release).
const handoffRoot = path.resolve(__dirname, '..');
const readDoc = f => fs.readFileSync(path.join(handoffRoot, f), 'utf8');
const docs = ['README.md', 'AGENTS.md', ...fs.readdirSync(path.join(handoffRoot, 'docs')).filter(f => f.endsWith('.md')).map(f => `docs/${f}`)];
const guides = ['README.md', 'AGENTS.md', 'docs/CODE_MAP.md', 'docs/MAINTENANCE.md'];

test('every link in the handoff documents points at a file that exists', () => {
  const missing = [];
  for (const doc of docs) for (const [, target] of readDoc(doc).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)[^)]*\)/g)) {
    if (!fs.existsSync(path.join(handoffRoot, path.dirname(doc), decodeURI(target)))) missing.push(`${doc} -> ${target}`);
  }
  assert.deepEqual(missing, []);
});

test('every file and npm command named in the guides exists', () => {
  const scripts = JSON.parse(readDoc('package.json')).scripts;
  const missing = [];
  for (const doc of guides) {
    const text = readDoc(doc);
    for (const [name] of text.matchAll(/(?:scripts|tests|docs|review-v2)\/[\w./-]+\.(?:cjs|js|css|md|py)|(?<![\w/.-])(?:ui|app|stats|player|team|game|lineup|scorebook|ability|local|escape)-[\w-]+\.(?:js|css)/g)) {
      if (!fs.existsSync(path.join(handoffRoot, name))) missing.push(`${doc}: ${name}`);
    }
    for (const [, name] of text.matchAll(/npm run ([\w:]+)/g)) if (!scripts[name]) missing.push(`${doc}: npm run ${name}`);
  }
  assert.deepEqual(missing, []);
});

test('every script and style of the site is on the code map', () => {
  const map = readDoc('docs/CODE_MAP.md');
  const files = fs.readdirSync(handoffRoot).filter(f => /\.(js|css)$/.test(f));
  assert.deepEqual(files.filter(f => !map.includes(`\`${f}\``)), []);
});

test('the algorithm review is not overdue (reminder only)', t => {
  const [, day] = readDoc('docs/MAINTENANCE.md').match(/上次檢查：(\d{4}-\d{2}-\d{2})/);
  const days = Math.floor((Date.now() - Date.parse(day)) / 864e5);
  if (days > 180) t.diagnostic(`提醒：距離上次檢查算法已經 ${days} 天，請照 docs/MAINTENANCE.md 安排下一次。`);
});
