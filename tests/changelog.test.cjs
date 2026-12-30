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

// WO-26: 開發里程碑. Scores come only from the listed checks, every milestone is a real release, and nothing internal or personal shows.
test('the milestone data adds up: ten checks a measure, real releases, scores recomputed, no names or ticket numbers', () => {
  const {STAGES, METRICS, state, score, now} = require('../milestones.js');
  const ids = STAGES.map(s => s.id), measured = METRICS.filter(m => m.checks);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(METRICS.length, 9); assert.equal(measured.length, 8);
  const released = STAGES.filter(s => s.v);
  assert.ok(released.every(s => CHANGELOG.some(c => c.v === s.v)), 'every milestone names a version in changelog.js');
  assert.deepEqual(released.map(s => s.v), released.map(s => s.v).sort(), 'oldest first');
  assert.equal(now, released.length - 1, 'planned milestones come last');
  for (const m of measured) {
    assert.equal(m.checks.length, 10, m.name);
    for (const [text, from, proof, more = {}] of m.checks) {
      assert.ok(text && proof, `${m.name}: every check has evidence or says what is missing`);
      for (const id of [from, more.lost, more.back, more.plan].filter(Boolean)) assert.ok(ids.includes(id), `${m.name}: ${text}: ${id}`);
      assert.ok(!more.lost || more.why, `${text}: a score that goes down says why`);
      if (from) assert.ok(STAGES.find(s => s.id === from).v, `${text}: only a released milestone can make it true`);
    }
  }
  for (const s of released) assert.ok(s.shot && fs.existsSync(path.join(__dirname, '..', 'assets', 'milestones', `${s.id}.webp`)), `${s.day}: a picture of that release`);
  STAGES.forEach((s, i) => {
    assert.ok(s.name && s.did && s.why && s.hard, s.id);
    const eight = measured.map(m => m.checks.filter(c => ['yes', 'plan'].includes(state(c, i))).length * 10);
    assert.deepEqual(measured.map(m => score(m, i)), eight);
    assert.equal(score(METRICS[0], i), Math.round(eight.reduce((a, b) => a + b, 0) / 8));
  });
  const words = JSON.stringify([STAGES.map(s => [s.name, s.did, s.why, s.hard]), measured.map(m => m.checks.map(c => [c[0], c[2], c[3]?.why || '']))]);
  assert.doesNotMatch(words, /(PO|WO|OD|DD|KI)-?\d|總監|工單|gate|https?:/i);
  const players = fs.readdirSync(path.join(__dirname, 'fixtures', 'data')).filter(f => f.endsWith('.json')).flatMap(f => [...fs.readFileSync(path.join(__dirname, 'fixtures', 'data', f), 'utf8').matchAll(/"(?:name|playerName)"\s*:\s*"([一-鿿]{2,4})"/g)].map(m => m[1]));
  assert.deepEqual([...new Set(players)].filter(name => words.includes(name)), [], 'no player names');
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

// The exhibition under the chart: short labels, every release in exactly one hall, every picture on disk, nothing internal.
test('the exhibition covers every release once, keeps its labels short and has every picture', () => {
  const {STAGES, INTRO, WALL, DAYS, HALLS, ANNEX, STORE, EXIT, now} = require('../milestones.js'), size = t => [...t].length;
  const pic = id => fs.existsSync(path.join(__dirname, '..', 'assets', 'milestones', `${id}.webp`));
  const inHall = v => HALLS.filter(h => v.slice(1, 7) >= h.from && v.slice(1, 7) <= h.to).length;
  assert.deepEqual(CHANGELOG.filter(c => inHall(c.v) !== 1).map(c => c.v), [], 'each release is in one hall');
  assert.ok(size(INTRO.text) <= 120, 'the entrance is one short paragraph');
  for (const h of [...HALLS, ANNEX]) {
    assert.ok(h.name && h.days && STAGES.some(s => s.id === h.stage), h.name);
    assert.ok(size(h.text) <= 130, `${h.name}: ${size(h.text)} characters`);
    assert.ok(h.works.length >= 2 && h.works.some(w => w.img || w.cut), `${h.name}: something to look at`);
    for (const w of h.works) {
      assert.ok(w.name && w.text && size(w.text) <= 50, `${h.name}: ${w.name}: ${size(w.text)} characters`);
      assert.ok(w.num || [].concat(w.img || w.cut).every(pic), `${h.name}: ${w.name}: the picture exists`);
    }
  }
  assert.ok(WALL.shots.length === 8 && WALL.shots.every(([id]) => pic(id)));
  assert.equal(DAYS.web.length, DAYS.bot.length);
  assert.ok(STORE.items.length >= 6 && STORE.items.every(i => i.length === 3 && i.every(Boolean)), 'what was taken away says when and why');
  assert.match(STAGES[now].name + EXIT.name, /維護期/, 'the story ends where the project is');
  assert.doesNotMatch(JSON.stringify({INTRO, WALL, HALLS, ANNEX, STORE, EXIT}), /(PO|WO|OD|DD|KI)-?\d|總監|工單|commit|bug/i);
});
