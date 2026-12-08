// WO-23: fits the ability card's season parameters from log rows (batters) and defensive events (pitchers).
// Used only by scripts/make-ability-params.cjs and the tests; the page reads the generated ability-params.js.
// reliability = tau2 / (tau2 + sampling variance of a player with exactly rankN PA/BF): the reliability at the
// ranking threshold (no (player, season) unit reached 40 PA yet, so a median over ranked players would be empty).
// Units are (player, season) pairs pooled over every season (G112 §6, Chung et al. 2013 weak prior on tau).
const A = require('./ability-card.js');
const S = require('./stats-core.js');

const W = A.WOBA_WEIGHTS; // same wOBA weights as getAggregatedStats (shared with the page)
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

const emptyCounts = A.emptyCounts;
// Adds one log row to a counts object (the page uses the same AbilityCard.addRow).
const addRow = (c, row) => A.addRow(c, row, S);

function seasonsOf(logs) {
  return [...new Set(logs.map(l => A.seasonOf(l.date)).filter(s => s !== null))].sort((a, b) => a - b);
}

function fitItems(units, defs, team, rankN) {
  const items = {};
  Object.entries(defs).forEach(([key, def]) => {
    const used = units.filter(u => def.n(u) > 0 && (def.kind === 'binomial' || Number.isFinite(def.y(u))));
    if (!used.length) { items[key] = {kind: def.kind, mu: null, tau2: 0, unitVar: null, reliability: 0, units: 0}; return; }
    let fit, unitVar = null, vars;
    if (def.kind === 'binomial') {
      fit = A.fitBinomialTau(used.map(def.x), used.map(def.n));
      const p = fit.mu;
      vars = [p * (1 - p) / rankN];
    } else {
      unitVar = A.unitVariance(key, team);
      fit = A.fitNormalTau(used.map(def.y), used.map(u => unitVar / def.n(u)));
      vars = [unitVar / rankN];
    }
    items[key] = {kind: def.kind, mu: round(fit.mu), tau2: round(fit.tau2, 8), unitVar: unitVar === null ? null : round(unitVar),
      reliability: round(A.reliability(fit.tau2, vars), 3), units: used.length,
      atRank: used.filter(u => def.n(u) >= rankN).length};
  });
  return items;
}
const round = (v, d = 6) => (Number.isFinite(v) ? Number(v.toFixed(d)) : v);

/** Batter parameters. logs: page log rows (guests already removed). */
function fitSeasonParams(logs, {rankPa = 40} = {}) {
  const byUnit = new Map();
  const team = emptyCounts();
  logs.forEach(l => {
    const s = A.seasonOf(l.date);
    if (s === null || !l.name) return;
    const key = `${l.name}\u0000${s}`;
    if (!byUnit.has(key)) byUnit.set(key, emptyCounts());
    addRow(byUnit.get(key), l);
    addRow(team, l);
  });
  const units = [...byUnit.values()].filter(u => u.pa > 0);
  const seasons = seasonsOf(logs);
  return {latestSeason: seasons[seasons.length - 1] ?? null, seasons, units: units.length,
    items: fitItems(units, A.ITEMS, team, rankPa)};
}

/** Pitcher counts per (pitcher, season) from our defensive half-innings. */
function pitcherUnits(games, ctx, {isInningOurBat}) {
  const byUnit = new Map();
  (games || []).forEach(g => {
    // WO-31 R-M15 (PO-161 j): a game left out of the stats (excludedFromLogs, 10/16) is left out of the fit too, as the
    // batter rows already are (app-review.js buildGameLogs).
    if (!g || g.excludedFromLogs) return;
    const s = A.seasonOf(g.date);
    if (s === null) return;
    (g.innings || []).forEach(inn => {
      if (isInningOurBat(g.ourRole, inn.topBottom)) return;
      (inn.defensiveEvents || []).forEach(e => {
        const name = e.pitcher || g.pitcherName || '';
        if (!name || ctx.isGuestPlayerName(name)) return;
        const key = `${name}\u0000${s}`;
        if (!byUnit.has(key)) byUnit.set(key, {name, tbf: 0, bb: 0, k: 0, hit: 0});
        const u = byUnit.get(key);
        if (e.type === 'RUNNER_OUT') return;
        if (['GO', 'FO', 'K', '界外K', 'DP', 'BB', 'HIT'].includes(e.type)) u.tbf++;
        if (e.type === 'BB') u.bb++;
        if (e.type === 'K' || e.type === '界外K') u.k++;
        if (e.type === 'HIT') u.hit++;
      });
    });
  });
  return [...byUnit.values()].filter(u => u.tbf > 0);
}

function fitPitcherParams(games, ctx, opts) {
  const units = pitcherUnits(games, ctx, opts);
  const rankTbf = (opts && opts.rankTbf) || 40;
  const items = fitItems(units, A.PITCHER_ITEMS, null, rankTbf);
  return {items, pitchers: {units: units.length, atRankTbf: units.filter(u => u.tbf >= rankTbf).length}};
}

module.exports = {emptyCounts, addRow, fitSeasonParams, fitPitcherParams, pitcherUnits, WOBA_WEIGHTS: W};
