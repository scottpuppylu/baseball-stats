// `npm test`: unit tests, then every browser test against its own fresh isolated preview and Chrome.
// A fresh preview per test keeps one test's simulated writes from leaking into the next.
// Needs Google Chrome installed (tests use Playwright's `chrome` channel); never writes data/*.json.
const {spawn, spawnSync} = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
// Defense in depth: never persist a credential or its legacy declaration if a failing assertion quotes page source.
const redact = value => String(value).replace(/const GITHUB_TOKEN = [^;]*;/g, 'const GITHUB_TOKEN = [REDACTED];')
  .replace(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED]');
// A failing browser test: keep its error message as well as the tail, so CI shows what actually failed
// (the last 12 lines alone are usually the stack and hide the assertion's message).
function failureDetail(text) {
  const lines = text.trim().split('\n');
  const first = lines.findIndex(line => /Error|assert|✖|not ok/i.test(line));
  if (lines.length <= 60 || first < 0) return redact(lines.slice(-60).join('\n'));
  const head = lines.slice(first, first + 30);
  const tail = lines.slice(Math.max(first + 30, lines.length - 12));
  return redact([...head, ...(first + 30 < lines.length - 12 ? ['…'] : []), ...tail].join('\n'));
}

const root = path.resolve(__dirname, '..');
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const allBrowserTests = ['ui-delight', 'ui-section-tabs', 'ui-data-protection', 'ui-section-jump', 'ui-spray3d', 'ui-app-shell', 'ui-changelog', 'ui-local-cache', 'ui-player-health', 'ui-scorebook-lineup', 'ui-pwa', 'ui-pwa-slow', 'ui-pwa-update', 'ui-pwa-migration', 'ui-apple-webkit', 'ui-pwa-rollback', 'ui-startup', 'ui-workflows', 'ui-audit-fixes', 'ui-audit-fixes-2', 'ui-data-safety', 'ui-round3', 'spray-archive-browser', 'ui-insights', 'ui-lineup', 'ui-data-fixes', 'ui-review-fixes', 'ui-records', 'ui-responsive', 'ui-mobile-comfort', 'ui-avatar', 'ui-avatar-menu', 'ui-tablet', 'ui-v2-parity', 'ui-v2-b4', 'ui-v2-ready', 'ui-v2-look', 'ui-v2-art', 'ui-v2-lineup-access', 'ui-v2-premium', 'ui-v2-review', 'ui-v2-lineup-rec', 'ui-v2-po52', 'ui-v2-legacy-gaps', 'ui-v2-two-out-block', 'ui-wo21a-scorer-parity', 'ui-wo21a-review-input', 'ui-wo22-fixes', 'ui-wo25-e-key', 'ui-wo28-fixes', 'ui-wo17-g2', 'ui-wo20-color', 'ui-wo20-g2', 'ui-wo20-glass', 'ui-ki-regressions', 'ui-wo20-route',]
;
// `node tests/run-all.cjs --list` prints the full list (scripts/ci-only-failed.cjs reads it) and exits.
if (process.argv[2] === '--list') { console.log(JSON.stringify(allBrowserTests)); process.exit(0); }
// CI only (scripts/ci-only-failed.cjs): UI_ONLY = the tests to rerun when a push changes only test files ('-' = none);
// every other test shows as passed, carried from the earlier run UI_CARRY_FROM that passed it with the same site files.
const onlyEnv = process.env.UI_ONLY ? process.env.UI_ONLY.split(',').filter(n => n && n !== '-') : null;
// `node tests/run-all.cjs ui-avatar ui-tablet` runs only the named browser tests (the unit tests always run).
const selected = allBrowserTests
  .filter(name => process.argv.length <= 2 || process.argv[2].startsWith('--') || process.argv.slice(2).includes(name))
  .filter(name => !onlyEnv || onlyEnv.includes(name));
// WO-36 (PO 2026-12-21, CI <= 15 min): UI_SHARD=2/5 runs the second of five groups of about equal time (tests/shard-weights.json,
// seconds per test on CI; an unknown test counts 45). Every test lands in exactly one group; the unit tests run in group 1.
const [shard, shards] = (process.env.UI_SHARD || '1/1').split('/').map(Number);
if (!(shard >= 1 && shard <= shards)) { console.error(`bad UI_SHARD: ${process.env.UI_SHARD}`); process.exit(1); }
// Tests that launch WebKit share as few groups as their time needs, so the other groups skip installing it.
const usesWebkit = name => { try { return /\bwebkit\b[^\n]*require\('playwright'\)|\bwebkit\.launch/.test(fs.readFileSync(path.join(__dirname, `${name}.cjs`), 'utf8')); } catch { return false; } };
function splitTests(names, count) {
  const weights = JSON.parse(fs.readFileSync(path.join(__dirname, 'shard-weights.json'), 'utf8'));
  const groups = Array.from({length: count}, (_, i) => ({names: [], load: i ? 0 : weights.unit || 30}));
  const time = list => list.reduce((sum, n) => sum + (weights[n] || 45), 0), wk = names.filter(usesWebkit);
  const wkGroups = groups.slice(-Math.max(1, Math.min(count, Math.ceil(time(wk) / (time(names) / count) - 0.1))));
  const order = (a, b) => usesWebkit(b) - usesWebkit(a) || (weights[b] || 45) - (weights[a] || 45) || (a < b ? -1 : 1);
  for (const name of [...names].sort(order)) {
    const g = (usesWebkit(name) ? wkGroups : groups).reduce((low, x) => (x.load < low.load ? x : low));
    g.names.push(name);
    g.load += weights[name] || 45;
  }
  return groups;
}
if (process.argv[2] === '--shards') { console.log(JSON.stringify(splitTests(allBrowserTests, Number(process.argv[3]) || shards))); process.exit(0); }
const mine = splitTests(selected, shards)[shard - 1].names;
const browserTests = selected.filter(name => mine.includes(name));
// `--needs-webkit`: yes when this group runs a test that launches WebKit (test.yml installs it only then).
if (process.argv[2] === '--needs-webkit') { console.log(browserTests.some(usesWebkit) ? 'yes' : 'no'); process.exit(0); }
// WO-17 G2 (PK23c): a listed test file that does not exist is an error, not a silent skip (a rename used to drop it).
const missingTests = allBrowserTests.filter(name => !fs.existsSync(path.join(__dirname, `${name}.cjs`)));
if (missingTests.length) { console.error(`browser test file missing: ${missingTests.join(', ')}`); process.exit(1); }

// Windows can allocate port 2049 for listen(0); Fetch/Chrome reject it even when the preview is healthy.
// Probe an unprivileged high port instead of a browser-restricted service port.
// Windows also keeps excluded port ranges (netsh ... show excludedportrange); listen() there fails with EACCES, so treat it like a busy port.
const reserved = new Set();
async function freePort() {
  for (let attempt = 0; attempt < 40; attempt++) {
    const port = crypto.randomInt(20000, 30000);
    if (reserved.has(port)) continue;
    const available = await new Promise((resolve, reject) => {
      const server = net.createServer();
      server.once('error', error => ['EADDRINUSE', 'EACCES'].includes(error.code) ? resolve(false) : reject(error));
      server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (available) { reserved.add(port); return port; }
  }
  throw new Error('No available browser-safe test port');
}

async function waitFor(url) {
  let detail = '';
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(2000)});
      if (response.ok) return;
      detail = `HTTP ${response.status}`;
    } catch (error) { detail = error.cause?.code || error.cause?.message || error.name; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`endpoint did not become ready: ${url} (${detail})`);
}

function startPreview(port) {
  const child = spawn(process.execPath, [path.join('tests', 'ui-preview-server.cjs')], {
    cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
  let diagnostics = '';
  child.stderr.on('data', chunk => { diagnostics = redact((diagnostics + chunk).slice(-4000)); });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`preview startup handshake timed out: ${diagnostics}`)), 10000);
    child.once('message', message => {
      if (message.type === 'ready' && message.port === port) { clearTimeout(timer); resolve(); }
    });
    child.once('error', error => { clearTimeout(timer); reject(new Error(`preview process: ${error.code}`)); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}: ${diagnostics}`)); });
  });
  return {child, ready, diagnostics: () => diagnostics};
}

function run(args, env) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, {cwd: root, env: {...process.env, ...env}, stdio: ['ignore', 'pipe', 'pipe']});
    let text = '';
    child.stdout.on('data', chunk => { text += chunk; });
    child.stderr.on('data', chunk => { text += chunk; });
    child.on('close', code => resolve({code, text: redact(text)}));
  });
}

// KI-CI-WK-CRASH: the CI machine's WebKit process sometimes dies in the middle of a test (no check failed; the page is just
// gone). Only that, only in a test that uses WebKit, only once: the test runs again from the start on a fresh server and the
// result line says so. A failed check, or a second crash, still fails.
const engineDied = (name, text) => usesWebkit(name) && !/AssertionError|ERR_ASSERTION/.test(text) && /Page crashed|Target crashed|Target page, context or browser has been closed/.test(text);
if (process.argv[2] === '--engine-died') { console.log(engineDied(process.argv[3], fs.readFileSync(0, 'utf8')) ? 'yes' : 'no'); process.exit(0); }

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const results = [];
  // WO-17 G2 (R60): every step's wall time goes to timings.json in the output folder (CI time budget, slowest tests).
  const timings = [], started = Date.now();
  const timed = (name, t0) => timings.push({name, ms: Date.now() - t0});
  let t0 = Date.now();
  if (shard === 1) {
  const units = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.cjs')).map(f => path.join('tests', f));
  console.log(`▶ unit tests (${units.length} files)`);
  const unit = spawnSync(process.execPath, ['--test', ...units], {cwd: root, encoding: 'utf8'});
  unit.stdout = redact(unit.stdout);
  unit.stderr = redact(unit.stderr);
  const summary = (unit.stdout.match(/^(?:ℹ|#) (tests|pass|fail) \d+$/gm) || []).join(', ');
  results.push({name: 'unit', ok: unit.status === 0, detail: summary});
  timed('unit', t0);
  if (unit.status !== 0) console.log(unit.stdout.split('\n').filter(l => /✖|Error|expected|actual/.test(l)).slice(0, 30).join('\n'));
  }

  const queue = [...browserTests], again = new Set();
  while (queue.length) {
    const name = queue.shift();
    t0 = Date.now();
    const port = await freePort(), cdpPort = await freePort();
    const preview = startPreview(port);
    let browser;
    try {
      await preview.ready;
      await waitFor(`http://127.0.0.1:${port}/`);
      browser = await chromium.launch({channel: 'chrome', headless: true, args: [`--remote-debugging-port=${cdpPort}`]});
      await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
      console.log(`▶ ${name}`);
      const {code, text} = await run([path.join('tests', `${name}.cjs`)], {
        UI_PREVIEW_URL: `http://127.0.0.1:${port}`, UI_CDP_URL: `http://127.0.0.1:${cdpPort}`, UI_QA_OUTPUT: output
      });
      const last = text.trim().split('\n').slice(-1)[0] || '';
      if (code !== 0 && !again.has(name) && engineDied(name, text)) { again.add(name); queue.unshift(name); console.log(`${name}：蘋果引擎當掉，重跑一次`); }
      else results.push({name, ok: code === 0, detail: code === 0 ? `${again.has(name) ? '（蘋果引擎當掉一次，重跑後通過）' : ''}${last.slice(0, 140)}` : failureDetail(text)});
    } catch (error) {
      results.push({name, ok: false, detail: redact(error.message + (preview.diagnostics() ? `\n${preview.diagnostics()}` : ''))});
    } finally {
      if (browser) await browser.close().catch(() => {});
      preview.child.kill();
    }
    timed(name, t0);
  }
  if (onlyEnv && shard === 1) for (const name of allBrowserTests) if (!onlyEnv.includes(name)) results.push({name, ok: true, detail: `沿用 ${process.env.UI_CARRY_FROM || '上次'} 的通過紀錄（這次只改測試檔）`});
  fs.writeFileSync(path.join(output, 'timings.json'), JSON.stringify({totalMs: Date.now() - started, at: new Date().toISOString(), steps: timings}, null, 1));

  console.log('\n結果：');
  for (const r of results) console.log(`${r.ok ? '✔' : '✖'} ${r.name}  ${r.ok ? r.detail : `\n${r.detail}`}`);
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} 通過；截圖與報告：${output}`);
  process.exitCode = failed ? 1 : 0;
})().catch(error => { console.error(error); process.exitCode = 1; });
