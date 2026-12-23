// CI (push to main): when this push changes only test files, rerun just what did not pass last time.
// PO 2026-12-21: 「你就不能單獨修沒過的那項量沒過的那項嗎，為甚麼每次重新推上測試都要先全部重測」
// Rule: find the latest finished `tests` run on main; if its commit is an ancestor of this one and every file changed since
// then is a test file under tests/ (not tests/helpers/, run-all.cjs or the preview server), the site the deploy builds is
// byte-for-byte what that run tested. Then UI_ONLY = every browser test that did not show ✔ in that run's summary, plus
// every test file changed since. Unit tests always run. Anything else (site files, scripts, workflow, packages, no usable
// earlier run) leaves UI_ONLY unset and the full suite runs. run-all carries the earlier passes into its summary, so the
// next push can chain from this run the same way.
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const sh = (cmd, args) => execFileSync(cmd, args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
const full = why => { console.log(`完整測試：${why}`); process.exit(0); };
const sha = process.env.GITHUB_SHA, runId = process.env.GITHUB_RUN_ID, repo = process.env.GITHUB_REPOSITORY;
if (!sha || !repo || !process.env.GITHUB_ENV) full('不在線上測試環境');
let runs;
try { runs = JSON.parse(sh('gh', ['run', 'list', '-R', repo, '-w', 'tests', '-b', 'main', '-e', 'push', '-L', '15', '--json', 'databaseId,headSha,status'])); }
catch (e) { full('讀不到之前的測試紀錄'); }
const prev = runs.find(r => String(r.databaseId) !== String(runId) && r.status === 'completed' && r.headSha !== sha);
if (!prev) full('找不到之前完成的測試');
try { sh('git', ['merge-base', '--is-ancestor', prev.headSha, sha]); } catch (e) { full(`上次測的 ${prev.headSha.slice(0, 7)} 不在這次的歷史裡`); }
const changed = sh('git', ['diff', '--name-only', prev.headSha, sha]).split('\n').filter(Boolean);
const testOnly = f => /^tests\/[^/]+$/.test(f) && !/^tests\/(run-all|ui-preview-server)\.cjs$/.test(f);
const other = changed.filter(f => !testOnly(f));
if (other.length) full(`這次改到測試以外的檔案（${other.slice(0, 5).join('、')}${other.length > 5 ? '…' : ''}）`);
let log;
try { log = sh('gh', ['run', 'view', String(prev.databaseId), '-R', repo, '--log']); } catch (e) { full('讀不到上次的測試紀錄'); }
// one summary per parallel group (WO-36); a group that died has none, so its tests simply count as not passed
const summary = log.split('結果：').slice(1).filter(part => /\d+\/\d+ 通過/.test(part)).map(part => part.slice(0, part.search(/\d+\/\d+ 通過/))).join('\n');
if (!summary) full('上次的測試沒有跑完');
const passed = new Set([...summary.matchAll(/\s✔ ([a-z0-9-]+)\s/g)].map(m => m[1]));
const all = JSON.parse(sh(process.execPath, ['tests/run-all.cjs', '--list']));
const changedTests = changed.map(f => f.replace(/^tests\/|\.cjs$/g, '')).filter(n => all.includes(n));
const only = all.filter(n => !passed.has(n) || changedTests.includes(n));
console.log(`只改了測試檔（${changed.join('、') || '無'}）；沿用 ${prev.headSha.slice(0, 7)}（第 ${prev.databaseId} 次）的通過紀錄 ${all.length - only.length} 項，這次重跑 ${only.length} 項：${only.join('、') || '（只跑單元測試）'}`);
fs.appendFileSync(process.env.GITHUB_ENV, `UI_ONLY=${only.join(',') || '-'}\nUI_CARRY_FROM=${prev.headSha.slice(0, 7)}\n`);
