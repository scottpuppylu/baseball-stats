#!/usr/bin/env node
// WO-25 item 50: the data gate. Every metric that is computed but kept off the page for lack of data has one row here:
// threshold (stats-thresholds.js GATES, the single source), the current count read from existing data only, and a status
//   READY   count >= threshold (reported only; nothing goes back on the page without the director)
//   WAIT    the calculation is written, the count is short, the page stays off (PO-111)
//   BLOCKED the scorebook has no field to count it (PO-29/104: no new scorer input). G3: no row is BLOCKED any more
//           (C9 得點圈 moved to WO-30 research, C12 被長打 deleted under PO-125); the status stays for future rows.
// A row with watchBelow is a watch row: READY means "re-evaluate now" when the count drops below the threshold (C07).
// Usage: node scripts/data-gate.cjs [--games games.json --logs logs.json | --snapshot] [--write DATA_GATE.md]
// Without --games it reads the live data read-only (git show origin/data:data/games.json and data/logs.json); --snapshot
// reads the anonymous test snapshot (tests/fixtures/stats-snapshot) instead (WO-31 R-M07: never the test data by default).
// The scorebook rows of logs.json are rebuilt from games.json the way the page does (app-review.js buildGameLogs), so a
// stale stored log_game_* row never counts; paper / manual rows are kept as they are.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const S = require('../stats-core.js');
const T = require('../stats-thresholds.js');
const AC = require('../ability-card.js');

const G = T.gates;
const isOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const HITS = ['1H', '2H', '3H', 'HR'];

function status({threshold, count, blocked, watchBelow}) {
  if (blocked) return 'BLOCKED';
  if (watchBelow) return count !== null && count !== undefined && Number.isFinite(Number(count)) && Number(count) < Number(threshold) ? 'READY' : 'WAIT';
  return Number(count) >= Number(threshold) ? 'READY' : 'WAIT';
}

// The page's log list for these games: generated scorebook rows (buildGameLogs, runner outs and excluded games left out)
// plus every manual / paper row. The team roster is read from the stored logs (buildGameLogs writes no guest rows), so no
// player name is needed in this script.
function pageLogs(games, logs) {
  const {appContext, pageLogs: page} = require('../tests/helpers/stats-harness.cjs');
  const stored = (logs || []).filter(l => l && l.name);
  const official = stored.length ? [...new Set(stored.map(l => l.name))] : null;
  return page(appContext({games, official}), stored);
}

function gitShowJson(file) {
  const {execFileSync} = require('node:child_process');
  const text = execFileSync('git', ['show', `origin/data:${file}`], {cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe']});
  const v = JSON.parse(text);
  return Array.isArray(v) ? v : (v.games || v.logs || Object.values(v));
}

function loadData(opts = {}) {
  let games, logs;
  if (opts.games) { games = opts.games; logs = opts.logs || []; }
  else if (opts.snapshot) {
    const snap = require('../tests/helpers/stats-harness.cjs').loadSnapshot();
    games = snap.games; logs = snap.logs || [];
  } else {
    try { games = gitShowJson('data/games.json'); logs = gitShowJson('data/logs.json'); }
    catch (e) { throw new Error(`data-gate: cannot read origin/data (${String(e.message).split(String.fromCharCode(10))[0].trim()}); pass --games/--logs or --snapshot`); }
  }
  return {games, logs: pageLogs(games, logs)};
}

const excluded = g => !!(g.excludedFromLogs || g.isSimulated || /模擬|練習/.test(String(g.gameType || '')));
const ourPas = g => (g.innings || []).filter(i => isOurBat(g.ourRole, i.topBottom)).flatMap(i => i.plateAppearances || []);
const defEvents = g => (g.innings || []).filter(i => !isOurBat(g.ourRole, i.topBottom)).flatMap(i => i.defensiveEvents || []);
const isRunnerOut = S.isRunnerOutRecord; // RUNNER_OUT / OUT / isRunnerOut / play_runner_* (WO-31 R-M07)

// Split-half reliability (odd / even games in game order, Spearman, Spearman-Brown) of a per-player rate.
function splitHalf(games, stat, minGames = 4) {
  const per = new Map();
  for (const g of games.slice().sort(S.compareGameOrder)) {
    const byName = new Map();
    for (const p of ourPas(g)) if (!isRunnerOut(p)) { if (!byName.has(p.batterName)) byName.set(p.batterName, []); byName.get(p.batterName).push(p); }
    for (const [n, list] of byName) { if (!per.has(n)) per.set(n, []); per.get(n).push(list); }
  }
  const a = [], b = [];
  for (const lists of per.values()) {
    if (lists.length < minGames) continue;
    const odd = lists.filter((_, i) => i % 2 === 0).flat(), even = lists.filter((_, i) => i % 2 === 1).flat();
    const x = stat(odd), y = stat(even);
    if (Number.isFinite(x) && Number.isFinite(y)) { a.push(x); b.push(y); }
  }
  const r = a.length >= 3 ? S.spearman(a, b) : null;
  const sb = Number.isFinite(r) ? 2 * r / (1 + r) : null;
  return {n: a.length, r, sb};
}

function counts(data) {
  const games = data.games.filter(g => !excluded(g) && (g.innings || []).length);
  const trust = games.map(g => S.inningTrust(g, isOurBat));
  const complete = trust.filter(t => t.finalScoreComplete && t.sumsMatch).length;
  const seasons = new Set(games.filter(g => ourPas(g).length).map(g => AC.seasonOf(g.date)).filter(Boolean)).size;
  // per-batter counts from the electronic scorebook
  const bat = new Map();
  const pb = n => { if (!bat.has(n)) bat.set(n, {grounders: 0, located: 0}); return bat.get(n); };
  let tapped = 0, bipOuts = 0;
  for (const g of games) for (const p of ourPas(g)) {
    if (isRunnerOut(p)) continue;
    const b = pb(p.batterName);
    if (['GO', 'DP', 'FC'].includes(p.result)) b.grounders++;
    if (Number.isFinite(Number(p.x)) && p.x !== null && Number.isFinite(Number(p.y)) && p.y !== null && !['K', '界外K', 'BB'].includes(p.result)) b.located++;
    if (p.trajectorySource === 'tapped') tapped++;
    if (['GO', 'FO', 'LO', 'SF', 'DP', 'FC'].includes(p.result)) bipOuts++;
  }
  // per-batter totals from the page logs (paper rows included, as the radar uses them)
  const logTot = new Map();
  for (const l of data.logs || []) {
    if (!l || !l.name) continue;
    const t = logTot.get(l.name) || {pa: 0, k: 0, bip: 0};
    t.pa += +l.pa || 0; t.k += +l.k || 0; t.bip += +l.bip || 0; logTot.set(l.name, t);
  }
  const tot = [...logTot.values()];
  // pitchers
  const pit = new Map();
  for (const g of games) {
    const seen = new Set();
    for (const e of defEvents(g)) {
      const n = e.pitcher || g.pitcherName || '未知投手';
      const p = pit.get(n) || {bf: 0, apps: 0}; pit.set(n, p);
      if (['GO', 'FO', 'K', '界外K', 'DP', 'BB', 'HIT', 'E'].includes(e.type)) p.bf++;
      if (!seen.has(n)) { seen.add(n); p.apps++; }
    }
  }
  const solidPitchers = [...pit.entries()].filter(([n, p]) => n !== '未知投手' && p.bf >= T.pitcher.sampleSolidBf);
  const rankPitchers = [...pit.entries()].filter(([n, p]) => n !== '未知投手' && p.bf >= T.pitcher.rankTbf);
  const eGames = games.filter(g => defEvents(g).some(e => e.type === 'E')).length;
  const eEvents = games.reduce((a, g) => a + defEvents(g).filter(e => e.type === 'E').length, 0);
  const gamesPerBatter = new Map();
  for (const g of games) for (const n of new Set(ourPas(g).map(p => p.batterName))) gamesPerBatter.set(n, (gamesPerBatter.get(n) || 0) + 1);
  const bbk = list => { const pa = list.length; return pa ? (list.filter(p => p.result === 'BB').length - list.filter(p => p.result === 'K' || p.result === '界外K').length) / pa : NaN; };
  const ops = list => {
    const pa = list.length, bb = list.filter(p => p.result === 'BB').length, sf = list.filter(p => p.result === 'SF').length;
    const ab = pa - bb - sf, h = list.filter(p => HITS.includes(p.result)).length;
    const tb = list.reduce((a, p) => a + ({'1H': 1, '2H': 2, '3H': 3, HR: 4}[p.result] || 0), 0);
    return ab > 0 ? (h + bb) / (ab + bb + sf) + tb / ab : NaN; // site OBP: SF stays in the denominator
  };
  // C07: QAB without pitch count (QAB-A = (H+BB+SF)/PA) against OBP, per batter with PA >= 10 (ROOT_CAUSE §14).
  const qab = new Map();
  for (const g of games) for (const p of ourPas(g)) {
    if (isRunnerOut(p) || !p.result) continue;
    const q = qab.get(p.batterName) || {pa: 0, ob: 0, qa: 0}; qab.set(p.batterName, q);
    const ob = HITS.includes(p.result) || p.result === 'BB';
    q.pa++; q.ob += ob; q.qa += ob || p.result === 'SF';
  }
  const qList = [...qab.values()].filter(q => q.pa >= G.C07.minPa);
  const c07 = {n: qList.length, rho: qList.length >= 3 ? S.spearman(qList.map(q => q.qa / q.pa), qList.map(q => q.ob / q.pa)) : null};
  return {
    games: games.length, complete, c07, seasons, tapped, bipOuts, eGames, eEvents,
    maxGrounders: Math.max(0, ...[...bat.values()].map(b => b.grounders)),
    locatedBatters: [...bat.values()].filter(b => b.located >= T.batter.typeBip).length,
    pa30: tot.filter(t => t.pa >= 30).length,
    rateBip: tot.filter(t => t.bip >= T.batter.rateBip).length,
    kSplit: tot.filter(t => t.k >= T.batter.kSplitK).length,
    solidPitchers: solidPitchers.length, rankPitchers: rankPitchers.length,
    mainApps: solidPitchers.reduce((a, [, p]) => a + p.apps, 0),
    trendBatters: [...gamesPerBatter.values()].filter(n => n >= 2 * G.C04.window).length,
    c2: splitHalf(games, bbk), c10s: splitHalf(games, ops)
  };
}

// One row per gated metric. count: a number compared with threshold; note: plain text for DATA_GATE.md.
function rows(c) {
  const r = (id, metric, threshold, count, source, extra = {}) => ({id, metric, threshold, count, source, ...extra});
  // Spearman-Brown only for a positive split-half r; a negative r is shown as r itself (S-B is meaningless there).
  const rel = s => (Number.isFinite(s.r) ? Math.round((s.r > 0 ? s.sb : s.r) * 100) / 100 : -1);
  return [
    r('A29', '打者雙殺風險率 DP÷(GO＋DP＋FC)（近似）', G.A29.grounders, c.maxGrounders, '工單根因表；typeBip 同量級', {unit: '個人滾地球（最多者）'}),
    r('C03', '落點廣度 SSI＋團隊失分殘差', G.completeGames, c.complete, '工單根因表；G39', {unit: '完整比分場次'}),
    r('C11', 'OPS 與得分關係重驗', G.completeGames, c.complete, '工單根因表', {unit: '完整比分場次'}),
    r('A06', '創造分不變量（全隊加權＝實際得分率 ±15%）重驗；滿門檻前縮放值不上畫面', G.completeGames, c.complete, '第 51 項；總監 G2a 裁定 4', {unit: '完整比分場次'}),
    // WO-33: K-17 is the weights check against actual runs (docs/KNOWN_ISSUES.md K-17, G65); the lineup model's absolute
    // expected runs and calibration factor (G114 §5) were wrongly under this id and are their own row LINEUP-CAL now.
    r('K-17', '權重實得分驗證：每場預估得分對實際得分的 MAE（重做 WO-24 G1 權重驗證）', G.completeGames, c.complete, 'docs/KNOWN_ISSUES.md K-17；G65；WO-24 WEIGHTS_REPORT', {unit: '完整比分場次'}),
    r('LINEUP-CAL', '打線預期得分絕對值、校準係數', G.completeGames, c.complete, 'G114 §5', {unit: '完整比分場次'}),
    r('PRIOR', '先驗格點（留一場 log-loss）重跑', G.completeGames, c.complete, 'LINEUP_MODEL_REPORT §1b', {unit: '完整比分場次'}),
    r('C06', '門檻跨季 ICC', G.seasons, c.seasons, 'G54（跨季）', {unit: '電子場記季數'}),
    r('A27-Y', '留一年度驗證', G.seasons, c.seasons, '第 53 項', {unit: '電子場記季數'}),
    r('B3', '指數同季基準比較（上季彙總 vs 本季）', G.seasons, c.seasons, 'ALGO_ROOT_CAUSE B3', {unit: '電子場記季數'}),
    r('C01', '場記一致性 κ', G.C01.overlapGames, 0, '工單第 55 項；κ 要同一場兩份獨立紀錄', {unit: '雙場記重疊場次（場記沒有第二份紀錄的欄位，計 0）'}),
    r('C10', 'xStats 重啟監測（場記自點擊球）', G.C10.tapped, c.tapped, '工單第 58 項；C25', {unit: '型態來源＝自點的擊球'}),
    r('C3', '擊球品質', G.C10.tapped, c.tapped, '工單第 50 項；C25', {unit: '型態來源＝自點的擊球'}),
    r('B14', '被上壘拆分：被安打／保送／我方失誤（PO-122）', G.errorGames, c.eGames, 'PO-120／PO-122；5 場＝不是單場偶發的最小場數', {unit: `有 E 事件的場次（E 共 ${c.eEvents} 筆）`}),
    r('DEF-E', '球隊守備：每場失誤、每個場內球失誤、DER（安打／失誤拆分）（PO-122）', G.errorGames, c.eGames, 'PO-122 第 3 項', {unit: '有 E 事件的場次'}),
    r('E-RUNS', '失誤導致失分（每場、每投手、全隊，只給「至少 a、最多 b」）（PO-122）', G.errorGames, c.eGames, 'PO-122 第 2 項更正；OBR 9.16', {unit: '有 E 事件的場次'}),
    r('B17', '團隊 BABIP、DER', G.errorGames, c.eGames, 'ALGO_ROOT_CAUSE B17（DER 要分得出失誤）', {unit: '有 E 事件的場次'}),
    r('A12', '診斷、近況前後半季回測重跑', G.A12.pa30Batters, c.pa30, '第 23 項；10 人＝Spearman 區間約 ±.6', {unit: 'PA≥30 打者（或完整比分 ≥15 場）', alt: {threshold: G.completeGames, count: c.complete}}),
    r('A11b', '近況窗 5 場 vs 20 PA 誤報率比較', G.A12.pa30Batters, c.pa30, 'ALGO_ROOT_CAUSE A11b', {unit: 'PA≥30 打者'}),
    r('C05', '投手指標相關重算', G.C05.mainApps, c.mainApps, '第 32 項；n=20 時 |ρ|≥.45 才顯著', {unit: `主力投手（BF≥${T.pitcher.sampleSolidBf}）出賽場次`}),
    r('A25', '出局型態比例三版重跑', G.A25.bipOuts, c.bipOuts, 'LINEUP_MODEL_REPORT §2', {unit: '電子場記擊球出局'}),
    r('C2', '選球排名 (BB−K)/PA 穩定度', G.reliability, rel(c.c2), '工單第 50 項（.3）', {unit: `奇偶場信度 S-B（n=${c.c2.n}）`}),
    r('C10s', '穩定度（逐場 OPS 波動）', G.reliability, rel(c.c10s), '工單第 50 項（.3）＋G1 裁定 7（人數 ≥15）', {unit: `奇偶場信度 S-B（n=${c.c10s.n}）`, alt: {threshold: G.C10s.minN, count: c.c10s.n, both: true}}),
    r('C13', '投手評分（τ²>0 且 ρ≥.5）', G.pitcherPool, c.solidPitchers, '工單第 50 項；PR 底層 5 人', {unit: `BF≥${T.pitcher.sampleSolidBf} 投手`}),
    r('B14r', 'B14 名次梯隊（投手）', G.pitcherPool, c.solidPitchers, 'ALGO_ROOT_CAUSE B14', {unit: `BF≥${T.pitcher.sampleSolidBf} 投手`}),
    r('ICON-PR', '投手雷達 PR、投手卡分數', T.pitcher.minPool, c.rankPitchers, 'PO-114 底層 5 人；PO-123 20 BF', {unit: `BF≥${T.pitcher.rankTbf} 投手`}),
    r('D1', '能力分尺（τ 標準化）', G.pitcherPool, c.solidPitchers, 'ALGO_ROOT_CAUSE D1：τ≈0 的項尺會失效', {unit: `BF≥${T.pitcher.sampleSolidBf} 投手`}),
    r('B9', '三振細分比例（K≥10）依據重驗', T.pool.minRanked, c.kSplit, 'ALGO_ROOT_CAUSE B9；stats-thresholds kSplitK', {unit: `K≥${T.batter.kSplitK} 打者`}),
    r('rateBip', 'ISO／BABIP 等比率（個人擊球 ≥50 顆）', T.pool.minRanked, c.rateBip, 'stats-thresholds rateBip（G25）', {unit: `擊球≥${T.batter.rateBip} 打者（每人另有 eligible 旗標）`}),
    r('kSplitK', '界外／揮空三振比例', T.pool.minRanked, c.kSplit, 'stats-thresholds kSplitK（G37）', {unit: `K≥${T.batter.kSplitK} 打者（每人另有 ratioEligible）`}),
    r('C04', '成長趨勢（5 場窗，附區間）', T.pool.minRanked, c.trendBatters, 'R49／G13 窗口', {unit: `出賽≥${2 * G.C04.window} 場打者`}),
    r('C07', 'QAB（不需球數版 (H+BB+SF)/PA）與 OBP 的 Spearman：跌破門檻＝要重評', G.C07.rho, Number.isFinite(c.c07.rho) ? Math.round(c.c07.rho * 1000) / 1000 : null, 'G2a 裁定 7／G3 第 2 條；ROOT_CAUSE §14（G2a 量測 ρ=.99）', {unit: `PA≥${G.C07.minPa} 打者 n=${c.c07.n}；READY＝ρ<${G.C07.rho}，要重評 QAB 是否另立指標`, watchBelow: true}),
    r('RADAR5', '雷達第 5 軸候選：擊球方向三區熵（PO-121 未過）', G.RADAR5.batters, c.locatedBatters, 'PO-121；RADAR_AXES.md §5（S-B .30、ρ 標準）', {unit: `落點≥${T.batter.typeBip} 顆的打者`})
  ];
}

function list(opts) {
  const c = counts(loadData(opts));
  return rows(c).map(row => {
    let st = status(row);
    if (row.alt && st !== 'BLOCKED') {
      const altSt = status(row.alt);
      st = row.alt.both ? (st === 'READY' && altSt === 'READY' ? 'READY' : 'WAIT') : (st === 'READY' || altSt === 'READY' ? 'READY' : 'WAIT');
    }
    return {...row, status: st};
  });
}

function markdown(rowsList, when) {
  const head = `# WO-25 DATA_GATE（自動產生：scripts/data-gate.cjs）\n\n產生時間：${when}\n\n`
    + `READY ${rowsList.filter(r => r.status === 'READY').length}／WAIT ${rowsList.filter(r => r.status === 'WAIT').length}／BLOCKED ${rowsList.filter(r => r.status === 'BLOCKED').length}（共 ${rowsList.length} 列）。READY 只回報，不自動上架。\n\n`
    + '| ID | 指標 | 門檻 | 目前 | 計數單位 | 狀態 | 出處／原因 |\n|---|---|---|---|---|---|---|\n';
  return head + rowsList.map(r => `| ${r.id} | ${r.metric} | ${r.threshold}${r.alt ? `（或 ${r.alt.threshold}）` : ''} | ${r.count}${r.alt ? `（${r.alt.count}）` : ''} | ${r.unit || ''} | ${r.status} | ${r.blocked || r.source} |`).join('\n') + '\n';
}

// Gate rows whose READY means "re-run the research check" (scripts/research-rerun.cjs keys).
const RERUN = ['A12', 'C05', 'C11', 'C06', 'A27-Y', 'A06', 'K-17'];

module.exports = {list, status, counts, loadData, pageLogs, markdown, RERUN};

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const opts = arg('--games') ? {games: JSON.parse(fs.readFileSync(arg('--games'), 'utf8')), logs: arg('--logs') ? JSON.parse(fs.readFileSync(arg('--logs'), 'utf8')) : []} : {snapshot: process.argv.includes('--snapshot')};
  if (opts.games && !Array.isArray(opts.games)) opts.games = opts.games.games || Object.values(opts.games);
  if (opts.logs && !Array.isArray(opts.logs)) opts.logs = opts.logs.logs || Object.values(opts.logs);
  const out = list(opts);
  const ready = out.filter(r => r.status === 'READY');
  if (ready.length) console.log(`DATA GATE READY: ${ready.map(r => r.id).join(', ')}`);
  // Items 23/32/53/57/59: a READY research row re-runs its check right away (scripts/research-rerun.cjs).
  const rerun = ready.filter(r => RERUN.includes(r.id)).map(r => r.id);
  if (rerun.length) {
    const res = require('./research-rerun.cjs').run(loadData(opts));
    for (const id of rerun) console.log(`DATA GATE RERUN ${id}: ${JSON.stringify(res[id === 'A27-Y' ? 'A27' : id])}`);
  }
  const when = new Date().toLocaleString('sv-SE', {timeZone: 'Asia/Taipei'}).slice(0, 16) + '（台北）';
  const md = markdown(out, when);
  if (arg('--write')) fs.writeFileSync(path.resolve(arg('--write')), md);
  else process.stdout.write(md);
}
