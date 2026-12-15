#!/usr/bin/env node
// WO-25 items 23 (A12), 32 (C05), 53 (A27), 57 (C06), 59 (C11): the research checks that must be re-run when the data
// gate says READY. Reads existing data only (no new scorer input, PO-29); player codes or names come from the input file.
//   A12  first half of the games (game order) predicts the second half: Spearman of per-batter OBP / wOBA, game bootstrap
//   C05  pitcher metrics per appearance (BF >= 5): Spearman of BB/BF, K/BF, on-base allowed, BIP out share, R/3
//   C11  OPS vs runs: team per game (complete-score games) and batter (OPS vs team runs scored on the batter's own PAs,
//        per PA). The scorebook does not record who crossed the plate (PO-29), so the batter level is the team's runs on
//        his PAs, only from games whose halves add up to the final score and halves whose per-PA runs are consistent
//        (StatsCore.halfTotalsTrusted / playRunsTrusted, PO-159; WO-31 R-M07).
//   C06  ICC(1) of batter OBP across seasons (paper season rows + scorebook rows; a trial while only one scorebook season exists)
//   A27  leave-one-game / leave-one-opponent: Spearman of each batter's OBP with and without the left-out part, and the
//        widest rank move; leave-one-season is the data-gate row A27-Y.
//   A06  (WO-33 COV-CA3) complete-score games: team BaseRuns (uncalibrated and the multiplier that reproduces the actual
//        runs, G72) against the actual runs; the old basic RC summed over players only as the A06 scaling input
//        (StatsCore.scaledRunsCreated, kept off screen, director G2a ruling 4). The team comparison is BaseRuns.
//   K-17 (WO-33, G65) weights checked against actual runs: per complete-score game, runs predicted from the weights
//        (FanGraphs wRC form with this team as the league, leave-one-game-out constants) vs a runs-per-PA baseline;
//        MAE of both and a game bootstrap of the MAE difference. docs/KNOWN_ISSUES.md K-17: redo the G1 check at 15 games.
// Intervals: 95% percentile bootstrap over whole games (seeded, so reruns on the same data give the same numbers).
// Usage: node scripts/research-rerun.cjs [--games games.json --logs logs.json | --snapshot] [--json out.json]
// Data loading is data-gate.cjs loadData: live origin/data by default, scorebook log rows rebuilt from games (R-M07).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const S = require('../stats-core.js');
const AC = require('../ability-card.js');
const W = require('../stats-weights.js');

const isOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const HITS = {'1H': 1, '2H': 2, '3H': 3, HR: 4};
const excluded = g => !!(g.excludedFromLogs || g.isSimulated || /模擬|練習/.test(String(g.gameType || '')));
const isRunnerOut = S.isRunnerOutRecord; // RUNNER_OUT / OUT / isRunnerOut / play_runner_* (WO-31 R-M07)
const ourPas = g => (g.innings || []).filter(i => isOurBat(g.ourRole, i.topBottom)).flatMap(i => i.plateAppearances || []).filter(p => !isRunnerOut(p));
const ourPasWhere = (g, keep) => (g.innings || []).filter(i => isOurBat(g.ourRole, i.topBottom) && keep(g, i)).flatMap(i => i.plateAppearances || []).filter(p => !isRunnerOut(p));

function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function quant(a, q) {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return null;
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
function boot(items, stat, reps = 2000, seed = 20261207) {
  const r = rng(seed), out = [];
  for (let b = 0; b < reps; b++) { const v = stat(items.map(() => items[Math.floor(r() * items.length)])); if (Number.isFinite(v)) out.push(v); }
  return out.length >= reps / 2 ? [quant(out, 0.025), quant(out, 0.975)] : null; // degenerate resamples -> no interval
}
const round = v => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);

// keep(g, inn): which of our halves count (default all). c11 passes the trusted-runs filter.
function batterLines(games, keep = null) {
  const v = W.VERSIONS[W.VERSIONS.length - 1].values;
  const m = new Map();
  for (const g of games) for (const p of (keep ? ourPasWhere(g, keep) : ourPas(g))) {
    const t = m.get(p.batterName) || {pa: 0, ab: 0, h: 0, tb: 0, bb: 0, sf: 0, runs: 0, w: 0};
    t.pa++; if (p.result !== 'BB' && p.result !== 'SF') t.ab++;
    if (HITS[p.result]) { t.h++; t.tb += HITS[p.result]; }
    if (p.result === 'BB') t.bb++; if (p.result === 'SF') t.sf++;
    t.runs += Number(p.runsScored) || 0;
    t.w += ({BB: v.bb, '1H': v.h1, '2H': v.h2, '3H': v.h3, HR: v.hr}[p.result]) || 0;
    m.set(p.batterName, t);
  }
  for (const t of m.values()) {
    t.obp = t.ab + t.bb + t.sf > 0 ? (t.h + t.bb) / (t.ab + t.bb + t.sf) : NaN; // site OBP (app-stats.js), no HBP
    t.ops = t.ab > 0 ? t.obp + t.tb / t.ab : NaN;
    t.woba = t.pa ? t.w / t.pa : NaN;
  }
  return m;
}

function a12(games, minPa = 5) {
  const ord = games.slice().sort(S.compareGameOrder), half = Math.floor(ord.length / 2);
  const A = ord.slice(0, half), B = ord.slice(half);
  const corr = (ga, gb, key) => { const x = batterLines(ga), y = batterLines(gb); const n = [...x.keys()].filter(k => y.has(k) && x.get(k).pa >= minPa && y.get(k).pa >= minPa); return S.spearman(n.map(k => x.get(k)[key]), n.map(k => y.get(k)[key])); };
  const nB = (() => { const x = batterLines(A), y = batterLines(B); return [...x.keys()].filter(k => y.has(k) && x.get(k).pa >= minPa && y.get(k).pa >= minPa).length; })();
  const bootPair = key => { const r = rng(7), out = []; for (let b = 0; b < 2000; b++) { const ra = A.map(() => A[Math.floor(r() * A.length)]), rb = B.map(() => B[Math.floor(r() * B.length)]); const v = corr(ra, rb, key); if (Number.isFinite(v)) out.push(v); } return [quant(out, 0.025), quant(out, 0.975)]; };
  return {games: ord.length, firstHalf: A.length, batters: nB, minPa,
    obp: {rho: round(corr(A, B, 'obp')), ci95: bootPair('obp').map(round)}, woba: {rho: round(corr(A, B, 'woba')), ci95: bootPair('woba').map(round)}};
}

function c05(games) {
  const apps = [];
  for (const g of games) {
    const m = new Map();
    for (const inn of g.innings || []) {
      if (isOurBat(g.ourRole, inn.topBottom)) continue;
      for (const e of inn.defensiveEvents || []) {
        const n = e.pitcher || g.pitcherName || '未知投手';
        const p = m.get(n) || {bf: 0, bb: 0, k: 0, h: 0, e: 0, bipOut: 0, outs: 0, runs: 0}; m.set(n, p);
        if (['GO', 'FO', 'K', '界外K', 'DP', 'BB', 'HIT', 'E'].includes(e.type)) p.bf++;
        if (e.type === 'BB') p.bb++; if (e.type === 'K' || e.type === '界外K') p.k++; if (e.type === 'HIT') p.h++; if (e.type === 'E') p.e++;
        if (['GO', 'FO', 'DP'].includes(e.type)) p.bipOut++;
        p.outs += Number(e.outsAdded) || 0; p.runs += Math.max(0, Number(e.runs) || 0);
      }
    }
    for (const [n, p] of m) if (n !== '未知投手' && p.bf >= 5) apps.push({bb: p.bb / p.bf, k: p.k / p.bf, onBase: (p.h + p.bb + p.e) / p.bf,
      bipOut: p.bipOut + p.h + p.e ? p.bipOut / (p.bipOut + p.h + p.e) : NaN, r3: p.outs ? 3 * p.runs / p.outs : NaN});
  }
  const keys = {bb: 'BB/BF', k: 'K/BF', onBase: '被上壘率（含守備）', bipOut: '場內出局比（含守備）', r3: 'R/3（含守備）'};
  const ks = Object.keys(keys), pairs = [];
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    const pts = apps.filter(a => Number.isFinite(a[ks[i]]) && Number.isFinite(a[ks[j]]));
    const st = l => S.spearman(l.map(a => a[ks[i]]), l.map(a => a[ks[j]]));
    pairs.push({a: keys[ks[i]], b: keys[ks[j]], n: pts.length, rho: round(st(pts)), ci95: (boot(pts, st) || [null, null]).map(round)});
  }
  return {appearances: apps.length, pairs};
}

function c11(games) {
  const complete = games.filter(g => { const t = S.inningTrust(g, isOurBat); return t.finalScoreComplete; });
  const team = complete.map(g => { const t = [...batterLines([g]).values()].reduce((a, b) => ({pa: a.pa + b.pa, ab: a.ab + b.ab, h: a.h + b.h, tb: a.tb + b.tb, bb: a.bb + b.bb, sf: a.sf + b.sf}), {pa: 0, ab: 0, h: 0, tb: 0, bb: 0, sf: 0});
    return {ops: (t.h + t.bb) / (t.ab + t.bb + t.sf) + t.tb / t.ab, runs: g.finalScore.us}; });
  const teamRho = S.spearman(team.map(t => t.ops), team.map(t => t.runs));
  // n games, exact one-sided permutation p for a perfect rank match (bootstrap degenerates at n = 4)
  const fact = n => (n <= 1 ? 1 : n * fact(n - 1));
  // Batter level: only games whose halves add up to the final and halves whose per-PA runs are consistent (PO-159).
  const runsGames = games.filter(g => S.halfTotalsTrusted(g, isOurBat));
  const keep = (g, inn) => S.playRunsTrusted(g, inn, isOurBat);
  const pl = gs => { const m = [...batterLines(gs, keep).values()].filter(t => t.pa >= 10 && Number.isFinite(t.ops)); return S.spearman(m.map(t => t.ops), m.map(t => t.runs / t.pa)); };
  const nPl = [...batterLines(runsGames, keep).values()].filter(t => t.pa >= 10).length;
  return {team: {games: team.length, rho: round(teamRho), permP: teamRho === 1 ? round(1 / fact(team.length)) : null},
    batter: {measure: '打者自己打席時的球隊得分／PA（場記沒記誰跑回本壘）', games: runsGames.length, batters: nPl, minPa: 10,
      rho: round(pl(runsGames)), ci95: (boot(runsGames, pl) || [null, null]).map(round)}};
}

function c06(logs) {
  const by = new Map();
  for (const l of logs || []) {
    if (!l || !l.name) continue;
    const s = AC.seasonOf(l.date); if (!s) continue;
    const k = l.name, t = by.get(k) || new Map(); by.set(k, t);
    const c = t.get(s) || {den: 0, on: 0}; t.set(s, c);
    c.den += (+l.ab || 0) + (+l.bb || 0) + (+l.sf || 0); c.on += (+l.h || 0) + (+l.bb || 0);
  }
  const seasons = [...new Set([...by.values()].flatMap(m => [...m.keys()]))].sort();
  const rows = [...by.values()].filter(m => seasons.every(s => m.has(s) && m.get(s).den >= 10))
    .map(m => seasons.map(s => m.get(s).on / m.get(s).den));
  const r = seasons.length >= 2 ? S.icc(rows) : null;
  return {seasons, batters: rows.length, minPaPerSeason: 10, icc: r ? round(r.icc) : null,
    limit: '上季只有紙本彙總、本季以電子場記為主，兩季量測方式不同；只算 OBP（紙本沒有逐打席型態）'};
}

function a27(games) {
  const full = batterLines(games);
  const keep = [...full.keys()].filter(k => full.get(k).pa >= 10);
  const rankOf = m => { const v = keep.filter(k => m.has(k) && Number.isFinite(m.get(k).obp)).sort((a, b) => m.get(b).obp - m.get(a).obp); return new Map(v.map((k, i) => [k, i + 1])); };
  const r0 = rankOf(full);
  const leave = groups => groups.map(([label, gs]) => {
    const m = batterLines(games.filter(g => !gs.includes(g)));
    const ks = keep.filter(k => m.has(k) && Number.isFinite(m.get(k).obp));
    const r1 = rankOf(m);
    return {left: label, games: gs.length, batters: ks.length, rho: round(S.spearman(ks.map(k => full.get(k).obp), ks.map(k => m.get(k).obp))),
      maxRankMove: Math.max(0, ...ks.map(k => Math.abs((r1.get(k) || 0) - (r0.get(k) || 0))))};
  });
  const byOpp = new Map();
  for (const g of games) { const o = g.opponent || g.opponentName || '未知'; if (!byOpp.has(o)) byOpp.set(o, []); byOpp.get(o).push(g); }
  const lg = leave(games.slice().sort(S.compareGameOrder).map(g => [g.date + '#' + String(g.id).slice(-4), [g]]));
  return {batters: keep.length, minPa: 10, leaveOneGame: {rhoMin: round(Math.min(...lg.map(x => x.rho).filter(Number.isFinite))), maxRankMove: Math.max(...lg.map(x => x.maxRankMove)), rows: lg},
    leaveOneOpponent: leave([...byOpp.entries()]), leaveOneSeason: 'data gate A27-Y（只有一個學年的電子場記）'};
}

// Team event totals of our PAs in a list of games (runner-out records left out).
function teamTotals(games) {
  const t = {pa: 0, ab: 0, h: 0, tb: 0, hr: 0, bb: 0, sf: 0, e: 0};
  for (const g of games) for (const p of ourPas(g)) {
    if (!p.result) continue;
    t.pa++;
    if (p.result !== 'BB' && p.result !== 'SF') t.ab++;
    if (HITS[p.result]) { t.h++; t.tb += HITS[p.result]; }
    if (p.result === 'HR') t.hr++;
    if (p.result === 'BB') t.bb++; if (p.result === 'SF') t.sf++; if (p.result === 'E') t.e++;
  }
  return t;
}
const completeGames = games => games.filter(g => S.inningTrust(g, isOurBat).finalScoreComplete);

function a06(games) {
  const done = completeGames(games);
  const runs = done.reduce((a, g) => a + (Number(g.finalScore && g.finalScore.us) || 0), 0);
  const t = teamTotals(done);
  const br = S.baseRuns(t);
  // Old basic RC per batter (app-stats.js: (H + BB) x TB / (AB + BB)), summed only to get the A06 scaling factor.
  const rc = [...batterLines(done).entries()].map(([name, b]) => ({name, rc: b.ab + b.bb > 0 ? (b.h + b.bb) * b.tb / (b.ab + b.bb) : 0}));
  const sc = S.scaledRunsCreated(rc, runs);
  return {games: done.length, pa: t.pa, runs,
    teamBaseRuns: round(br), teamBaseRunsRatio: runs ? round(br / runs) : null, baseRunsMult: round(S.BASERUNS_MULT),
    calibratedMult: round(S.baseRunsMultiplier(t, runs)),
    rcSum: sc ? round(sc.total) : null, rcScale: sc ? round(sc.k) : null,
    within15: sc ? Math.abs(sc.total / runs - 1) <= 0.15 : null,
    note: '全隊對照用 BaseRuns；個人 RC 加總只當 A06 縮放的輸入，不當全隊得分'};
}

function k17(games) {
  const W0 = W.VERSIONS[W.VERSIONS.length - 1], v = W0.values;
  const done = completeGames(games).slice().sort(S.compareGameOrder);
  const rows = done.map(g => {
    const t = teamTotals([g]);
    const h1 = t.h - [...ourPas(g)].filter(p => ['2H', '3H', 'HR'].includes(p.result)).length;
    const h2 = ourPas(g).filter(p => p.result === '2H').length, h3 = ourPas(g).filter(p => p.result === '3H').length;
    return {game: g.id, pa: t.pa, runs: Number(g.finalScore.us) || 0, w: v.bb * t.bb + v.h1 * h1 + v.h2 * h2 + v.h3 * h3 + v.hr * t.hr};
  });
  // Leave-one-game-out: the league wOBA and runs per PA come from the other complete games.
  const errs = rows.map((r, i) => {
    const o = rows.filter((_, j) => j !== i);
    const pa = o.reduce((a, x) => a + x.pa, 0), w = o.reduce((a, x) => a + x.w, 0), runs = o.reduce((a, x) => a + x.runs, 0);
    if (!pa || !r.pa) return null;
    const rpa = runs / pa, pred = ((r.w / r.pa - w / pa) / (W0.scale || 1.2) + rpa) * r.pa, naive = rpa * r.pa;
    return {game: r.game, runs: r.runs, pred: round(pred), naive: round(naive), errW: Math.abs(pred - r.runs), errN: Math.abs(naive - r.runs)};
  }).filter(Boolean);
  const mae = (list, k) => (list.length ? list.reduce((a, x) => a + x[k], 0) / list.length : NaN);
  return {games: errs.length, weights: W0.version, maeWeights: round(mae(errs, 'errW')), maeRunsPerPa: round(mae(errs, 'errN')),
    diffCi95: (errs.length >= 2 ? (boot(errs, l => mae(l, 'errW') - mae(l, 'errN')) || [null, null]) : [null, null]).map(round),
    rows: errs.map(e => ({game: e.game, runs: e.runs, pred: e.pred, naive: e.naive})),
    rule: '滿 15 場完整比分：權重 MAE 的差值區間整段 < 0 才算權重比「每打席平均得分」準（重做 G1）'};
}

// WO-33 COV-CA20 / G77: our balls in play with a batted-ball type tag vs without one, compared by game, by game result
// and by play result. Tagged = trajectory line/grounder/fly/popup in a game whose types are not the old editor's default
// (sprayChartArchive.excluded, WO-31 R-M08). A large gap in hit rate or game mix means the type shares describe a
// non-random part of the balls in play. Description only (no test of significance beyond the two Wilson ranges).
const TYPED = new Set(['line', 'grounder', 'fly', 'popup']);
function c20(games) {
  const cls = r => (HITS[r] ? '安打' : r === 'E' ? '失誤上壘' : r === 'FC' ? '野選' : r === 'SF' ? '高飛犧牲' : r === 'DP' ? '雙殺' : '出局');
  const side = () => ({bip: 0, hits: 0, byResult: {}, byGame: {}, byOutcome: {}});
  const out = {tagged: side(), untagged: side()};
  for (const g of games) {
    const archived = !!(g.sprayChartArchive && g.sprayChartArchive.excluded === true);
    const fs = g.finalScore || {}, done = S.inningTrust(g, isOurBat).finalScoreComplete;
    const outcome = !done ? '比分不完整' : (+fs.us > +fs.opp ? '勝' : +fs.us < +fs.opp ? '敗' : '和');
    for (const p of ourPas(g)) {
      const r = p.result;
      if (!r || r === 'K' || r === 'BB' || r === 'HR' || r === 'HBP') continue;
      const s = !archived && TYPED.has(p.trajectory) ? out.tagged : out.untagged;
      s.bip++; if (HITS[r]) s.hits++;
      const c = cls(r); s.byResult[c] = (s.byResult[c] || 0) + 1;
      s.byGame[g.id] = (s.byGame[g.id] || 0) + 1; s.byOutcome[outcome] = (s.byOutcome[outcome] || 0) + 1;
    }
  }
  for (const k of ['tagged', 'untagged']) {
    const s = out[k];
    s.hitRate = s.bip ? round(s.hits / s.bip) : null;
    s.hitRange = s.bip ? S.wilson(s.hits, s.bip, 0.95).map(round) : null;
    s.games = Object.keys(s.byGame).length;
  }
  out.share = out.tagged.bip + out.untagged.bip ? round(out.tagged.bip / (out.tagged.bip + out.untagged.bip)) : null;
  out.rangesOverlap = !!(out.tagged.hitRange && out.untagged.hitRange
    && out.tagged.hitRange[0] <= out.untagged.hitRange[1] && out.untagged.hitRange[0] <= out.tagged.hitRange[1]);
  return out;
}

function run(data) {
  const games = (data.games || []).filter(g => !excluded(g) && (g.innings || []).length);
  return {A12: a12(games), C05: c05(games), C11: c11(games), C06: c06(data.logs), A27: a27(games), A06: a06(games), 'K-17': k17(games), C20: c20(games)};
}

module.exports = {run, a12, c05, c11, c06, a27, a06, k17, c20, teamTotals};

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  let data;
  if (arg('--games')) {
    let games = JSON.parse(fs.readFileSync(arg('--games'), 'utf8')), logs = arg('--logs') ? JSON.parse(fs.readFileSync(arg('--logs'), 'utf8')) : [];
    if (!Array.isArray(games)) games = games.games || Object.values(games);
    if (!Array.isArray(logs)) logs = logs.logs || Object.values(logs);
    data = require('./data-gate.cjs').loadData({games, logs});
  } else data = require('./data-gate.cjs').loadData({snapshot: process.argv.includes('--snapshot')});
  const out = run(data);
  const text = JSON.stringify(out, null, 1);
  if (arg('--json')) fs.writeFileSync(path.resolve(arg('--json')), text); else process.stdout.write(text + '\n');
}
