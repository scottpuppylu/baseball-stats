// WO-17 G2: the shared escape (K07), the stage-only release builder (K06) and the run-all guards (PK23c, R60).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {test} = require('node:test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

test('K07: escapeHtml escapes the five characters and turns null/undefined into an empty string', () => {
  const esc = require('../escape-html.js');
  assert.equal(esc('<img src=x onerror="a">&\''), '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
  assert.equal(esc(12.5), '12.5');
  assert.equal(esc('淡江 P01'), '淡江 P01');
});

test('K07: escapeHtml gives the same output as every `value ?? \'\'` copy in the site files', () => {
  const esc = require('../escape-html.js');
  const samples = ['<b>"x"</b>', "it's & co", null, undefined, 7, '一般文字'];
  const files = ['game-analysis.js', 'lineup-recommender.js', 'player-diagnostics.js', 'player-health-ui.js', 'scorebook-v2.js', 'team-insights.js', 'team-records.js', 'ui-app.js', 'ui-delight.js', 'review-v2/review-core.js'];
  for (const file of files) {
    const line = read(file).split('\n').find(l => /const esc = value => String\(value \?\? ''\)|const esc = s => String\(s \?\? ''\)/.test(l));
    assert.ok(line, file);
    const copy = new Function(`${line.trim()}; return esc;`)();
    for (const s of samples) assert.equal(esc(s), copy(s), `${file}: ${s}`);
  }
});

test('K07: the page loads the shared escape before the statistics and app scripts', () => {
  const html = read('index.html');
  const at = html.indexOf('<script src="escape-html.js"></script>');
  assert.ok(at > 0 && at < html.indexOf('<script src="stats-core.js"></script>'));
});

test('K06: building the release with --stage writes only into the stage folder; the source checkout is unchanged', () => {
  const status = () => execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {cwd: root, encoding: 'utf8'});
  const hash = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
  const before = status(), html = hash('index.html'), sw = hash('sw.js');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'wo17-stage-'));
  try {
    const out = JSON.parse(execFileSync(process.execPath, [path.join(root, 'scripts', 'build-pwa.cjs'), '--stage', stage], {cwd: root, encoding: 'utf8'}));
    assert.equal(out.staged, true);
    assert.equal(status(), before, 'git status unchanged');
    assert.equal(hash('index.html'), html);
    assert.equal(hash('sw.js'), sw);
    for (const file of ['index.html', 'sw.js', 'app-stats.js', 'ui-theme.css', 'assets/bg-overview.webp', 'data/games.json', '.nojekyll']) assert.ok(fs.existsSync(path.join(stage, file)), file);
    const built = require('../scripts/build-pwa.cjs').build(file => fs.readFileSync(path.join(root, file)));
    assert.equal(out.version, built.version);
    assert.ok(fs.readFileSync(path.join(stage, 'index.html'), 'utf8').includes(`<meta name="baseball-release" content="${built.version}">`));
    assert.ok(!fs.readFileSync(path.join(stage, 'sw.js'), 'utf8').includes('const RELEASE = null;'));
    for (const [file, bytes] of built.files) assert.ok(Buffer.compare(fs.readFileSync(path.join(stage, file)), bytes) === 0, file);
  } finally { fs.rmSync(stage, {recursive: true, force: true}); }
});

test('PK23c / R60: run-all fails on a listed test file that is missing and writes per-step timings', () => {
  const src = read('tests/run-all.cjs');
  assert.ok(!/\.filter\(name => fs\.existsSync/.test(src), 'no silent skip of missing files');
  assert.match(src, /browser test file missing/);
  assert.match(src, /timings\.json/);
  const listed = src.match(/const allBrowserTests = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  for (const name of listed) assert.ok(fs.existsSync(path.join(__dirname, `${name}.cjs`)), name);
});

test('WO-36: the CI groups cover every browser test exactly once, stay even, and match the workflow', () => {
  const node = args => JSON.parse(require('node:child_process').execFileSync(process.execPath, ['tests/run-all.cjs', ...args], {cwd: path.join(__dirname, '..'), encoding: 'utf8'}));
  const yml = read('.github/workflows/test.yml'), count = yml.match(/shard: \[([^\]]+)\]/)[1].split(',').length;
  assert.match(yml, new RegExp(`UI_SHARD: \\$\\{\\{ matrix\\.shard \\}\\}/${count}\\b`));
  const groups = node(['--shards', String(count)]);
  assert.deepEqual(groups.flatMap(g => g.names).sort(), node(['--list']).sort());
  const loads = groups.map(g => g.load);
  assert.ok(Math.max(...loads) <= Math.min(...loads) * 1.3, loads.join(' '));
  assert.ok(Math.max(...loads) <= 780, `a group runs ${Math.max(...loads)} s; CI must stay under 15 minutes: add a group`);
});

test('KI-CI-WK-CRASH: only a dead WebKit process earns one more run; a failed check never does', () => {
  const ask = (name, text) => require('node:child_process').execFileSync(process.execPath, [require('node:path').join(__dirname, 'run-all.cjs'), '--engine-died', name], {input: text, encoding: 'utf8'}).trim();
  const gone = 'page.waitForFunction: Target page, context or browser has been closed';
  assert.equal(ask('ui-scorebook-lineup', gone), 'yes');
  assert.equal(ask('ui-tablet', gone), 'no', 'a Chrome-only test');
  assert.equal(ask('ui-scorebook-lineup', `AssertionError [ERR_ASSERTION]: 1 == 2\n${gone}`), 'no', 'a failed check');
  assert.equal(ask('ui-scorebook-lineup', 'page.click: Timeout 15000ms exceeded.'), 'no', 'a timeout');
});
