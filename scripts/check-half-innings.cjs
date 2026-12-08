// scripts/check-half-innings.cjs: PO-103 (c) read-only data check. For every game, lists our half-innings where
// 上壘 − 得分 > 3 + 跑壘出局 (StatsCore.halfInningCheck), with the game's date, role, score status and final score.
// WO-31 R-M06 (PO-159): also lists every half whose plays cannot add up (StatsCore.halfPlayTrust): its per-PA runs are
// not used by the site, its total and the final score are. No player names are printed. It only reads the games file; it never writes the record.
// Usage: node scripts/check-half-innings.cjs [games.json] > out.json   (default: tests/fixtures/stats-snapshot/games.json)
'use strict';
const fs = require('node:fs'), path = require('node:path');
const SC = require(path.join(__dirname, '..', 'stats-core.js'));
const file = process.argv[2] || path.join(__dirname, '..', 'tests', 'fixtures', 'stats-snapshot', 'games.json');
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const games = Array.isArray(raw) ? raw : Object.values(raw);
const ourBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const rows = games.map(g => {
  const c = SC.scoreCheck(g, ourBat);
  return {date: g.date, role: g.ourRole, scoreRecorded: c.tracked, reason: c.reason,
    final: g.finalScore ? `${g.finalScore.us}:${g.finalScore.opp}` : null, flagged: SC.halfInningCheck(g, ourBat),
    halfTotalsTrusted: SC.halfTotalsTrusted(g, ourBat),
    playsUntrusted: SC.halfPlayTrust(g, ourBat).map(h => ({inning: h.inning, topBottom: h.topBottom, side: h.side, issues: h.issues.map(i => i.code)}))};
}).sort((a, b) => String(a.date).localeCompare(String(b.date)));
console.log(JSON.stringify({file: path.basename(file), games: rows.length,
  gamesFlagged: rows.filter(r => r.flagged.length).length, halvesFlagged: rows.reduce((t, r) => t + r.flagged.length, 0),
  playsUntrustedHalves: rows.reduce((t, r) => t + r.playsUntrusted.length, 0), rows}, null, 1));
