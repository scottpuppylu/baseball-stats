// WO-27: the handoff documents must stay true. Every link, file and npm command they name has to exist, every site file has
// to be on the code map, and the yearly algorithm review prints a reminder (it never blocks a release).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const docs = ['README.md', 'AGENTS.md', ...fs.readdirSync(path.join(root, 'docs')).filter(f => f.endsWith('.md')).map(f => `docs/${f}`)];
const guides = ['README.md', 'AGENTS.md', 'docs/CODE_MAP.md', 'docs/MAINTENANCE.md'];

test('every link in the handoff documents points at a file that exists', () => {
  const missing = [];
  for (const doc of docs) for (const [, target] of read(doc).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)[^)]*\)/g)) {
    if (!fs.existsSync(path.join(root, path.dirname(doc), decodeURI(target)))) missing.push(`${doc} -> ${target}`);
  }
  assert.deepEqual(missing, []);
});

test('every file and npm command named in the guides exists', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  const missing = [];
  for (const doc of guides) {
    const text = read(doc);
    for (const [name] of text.matchAll(/(?:scripts|tests|docs|review-v2)\/[\w./-]+\.(?:cjs|js|css|md|py)|(?<![\w/.-])(?:ui|app|stats|player|team|game|lineup|scorebook|ability|local|escape)-[\w-]+\.(?:js|css)/g)) {
      if (!fs.existsSync(path.join(root, name))) missing.push(`${doc}: ${name}`);
    }
    for (const [, name] of text.matchAll(/npm run ([\w:]+)/g)) if (!scripts[name]) missing.push(`${doc}: npm run ${name}`);
  }
  assert.deepEqual(missing, []);
});

test('every script and style of the site is on the code map', () => {
  const map = read('docs/CODE_MAP.md');
  const files = fs.readdirSync(root).filter(f => /\.(js|css)$/.test(f));
  assert.deepEqual(files.filter(f => !map.includes(`\`${f}\``)), []);
});

test('the algorithm review is not overdue (reminder only)', t => {
  const [, day] = read('docs/MAINTENANCE.md').match(/上次檢查：(\d{4}-\d{2}-\d{2})/);
  const days = Math.floor((Date.now() - Date.parse(day)) / 864e5);
  if (days > 180) t.diagnostic(`提醒：距離上次檢查算法已經 ${days} 天，請照 docs/MAINTENANCE.md 安排下一次。`);
});
