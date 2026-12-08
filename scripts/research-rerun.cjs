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

function run(data) {
  const games = (data.games || []).filter(g => !excluded(g) && (g.innings || []).length);
  return {A12: a12(games), C05: c05(games), C11: c11(games), C06: c06(data.logs), A27: a27(games)};
}

module.exports = {run, a12, c05, c11, c06, a27};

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
