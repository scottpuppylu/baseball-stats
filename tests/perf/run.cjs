// DD-32 one-line rerun (WO-17 G2, WO13-R11 / DD-32(2)). Exports the two commits, starts an isolated preview for each
// (tests/ui-preview-server.cjs, frozen fixtures, GitHub hosts aborted), runs tabload.cjs for N interleaved rounds and
// prints the analyze.cjs summary. Conditions: Chrome, 60 Hz, CPU 6x, 390x844 DPR 2, /?tabs&motion.
// Usage (one line):
//   node tests/perf/run.cjs --base 161907e --cur HEAD --tabs Profile,Records --reps 20 --rounds 3 --out <folder outside the repo> [--limit 10]
// --cur WORKTREE measures the working copy instead of a commit. Needs Playwright + Google Chrome (as npm test).
const {spawn, spawnSync, execFileSync} = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const root = path.resolve(__dirname, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', '161907e'), CUR = arg('cur', 'HEAD'), TABS = arg('tabs', 'Profile,Records');
const REPS = arg('reps', '20'), ROUNDS = +arg('rounds', '3'), CPU = arg('cpu', '6'), LIMIT = arg('limit', null);
const OUT = path.resolve(arg('out', path.join(os.tmpdir(), 'baseball-perf')));
if (OUT === root || OUT.startsWith(root + path.sep)) throw new Error('--out must be outside the repo');
fs.mkdirSync(OUT, {recursive: true});

function exportRef(ref) {
  if (ref === 'WORKTREE') return root;
  const sha = execFileSync('git', ['rev-parse', '--short', ref], {cwd: root, encoding: 'utf8'}).trim();
  const dir = path.join(OUT, `src-${sha}`);
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    fs.mkdirSync(dir, {recursive: true});
    const tarFile = path.join(OUT, `src-${sha}.tar`);
    execFileSync('git', ['archive', '--format=tar', '-o', tarFile, sha], {cwd: root});
    // Relative names + cwd: GNU tar (Git Bash) reads "D:\\..." as a remote host; bsdtar accepts both.
    execFileSync('tar', ['-xf', path.basename(tarFile), '-C', path.basename(dir)], {cwd: OUT});
    fs.rmSync(tarFile);
  }
  return dir;
}
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const {port} = s.address(); s.close(() => resolve(port)); }); });
async function preview(dir) {
  const port = await freePort();
  // The preview server of the measured commit serves that commit's files (fixtures included).
  const child = spawn(process.execPath, [path.join(dir, 'tests', 'ui-preview-server.cjs')], {cwd: dir, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
  await new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('preview timeout')), 15000); child.once('message', m => { if (m.type === 'ready') { clearTimeout(t); resolve(); } }); child.once('exit', c => reject(new Error(`preview exited ${c}`))); });
  return {port, child};
}
async function fps(port) {
  const {chromium} = require('playwright');
  const b = await chromium.launch({channel: 'chrome', headless: true});
  const p = await (await b.newContext({viewport: {width: 390, height: 844}})).newPage();
  await p.goto(`http://127.0.0.1:${port}/`);
  const v = await p.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  await b.close();
  return Math.round(v);
}
(async () => {
  const dirs = [exportRef(BASE), exportRef(CUR)];
  const servers = [];
  try {
    for (const d of dirs) servers.push(await preview(d));
    const hz = await fps(servers[1].port);
    console.log(`base ${BASE} :${servers[0].port}  cur ${CUR} :${servers[1].port}  rAF ${hz} Hz  CPU ${CPU}x  out ${OUT}`);
    if (hz < 55 || hz > 65) console.log(`warning: rAF ${hz} Hz is not 60 Hz; numbers are not comparable with DD-32`);
    const raws = [];
    for (let r = 1; r <= ROUNDS; r++) {
      const raw = path.join(OUT, `raw-round${r}.json`);
      execFileSync(process.execPath, [path.join(__dirname, 'tabload.cjs'), '--out', raw, '--reps', REPS, '--cpu', CPU, '--tabs', TABS, '--ports', `${servers[0].port},${servers[1].port}`], {stdio: ['ignore', 'ignore', 'inherit']});
      raws.push(raw);
    }
    const an = spawnSync(process.execPath, [path.join(__dirname, 'analyze.cjs'), ...(LIMIT ? ['--limit', LIMIT] : []), ...raws], {encoding: 'utf8'});
    const summary = an.stdout;
    if (an.status) process.exitCode = an.status; // 2 = close rule not met
    fs.writeFileSync(path.join(OUT, 'summary.md'), `base ${BASE} / cur ${CUR} / rAF ${hz} Hz / CPU ${CPU}x / ${ROUNDS}x${REPS}\n${summary}`);
    console.log(summary);
  } finally { for (const s of servers) s.child.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
