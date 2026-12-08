// scripts/check-result-desc.cjs: WO-31 G2 R-S02 (PO-161 l: 不改判，只在讀取端標示) read-only data check.
// Lists plate appearances whose recorded result disagrees with its own description or trajectory:
//   descMismatch - the description names another result than the recorded one (BL D5); two sub-flags:
//     hitDescNotHit - recorded as a hit, the description says 野手選擇／FC／E／runner out (BL I-6)
//     outDescHit    - recorded as an out or FC/E, the description says a hit
//   hrNoRun     - a home run with runsScored 0 (BL D5)
//   foGrounder  - a fly out (FO) whose trajectory is grounder (B §3-6)
//   goAir       - a ground out (GO) whose trajectory is fly or popup (B §3-6, the mirror case)
//   descNamesOther - the description names another batter of the same file and not the recorded batter (R5-D01:
//     the row may be credited to the wrong player; which name is right is for the scorer / PO to say)
// The site keeps counting every result as recorded (no re-judging, PO-161); this only marks rows for the scorer / PO to check.
// No player names are printed (game date, inning, half, batting slot only). It only reads the games file; it never writes.
// Usage: node scripts/check-result-desc.cjs [games.json] > out.json   (default: tests/fixtures/stats-snapshot/games.json)
'use strict';
const fs = require('node:fs'), path = require('node:path');
const HITS = new Set(['1H', '2H', '3H', 'HR']);
// What the description itself says happened (null when it says nothing specific).
function descResult(d) {
  d = String(d || '');
  if (/野手選擇|野選|方向 FC/.test(d)) return 'FC';
  if (/方向 E(\s|$)|失誤/.test(d)) return 'E';
  if (/遭觸殺\/刺殺出局/.test(d)) return 'OUT';
  if (/一壘安打/.test(d)) return '1H';
  if (/二壘安打/.test(d)) return '2H';
  if (/三壘安打/.test(d)) return '3H';
  if (/全壘打/.test(d)) return 'HR';
  const m = d.match(/方向 (FO|GO|LO|SF)(\s|$)/);
  return m ? m[1] : null;
}
function flagsOf(pa, names) {
  const out = [], r = pa.result, t = pa.trajectory, said = descResult(pa.desc);
  if (said && said !== r) {
    out.push('descMismatch');
    if (HITS.has(r) && (said === 'FC' || said === 'E' || said === 'OUT')) out.push('hitDescNotHit');
    if (!HITS.has(r) && HITS.has(said)) out.push('outDescHit');
  }
  if (r === 'HR' && Number(pa.runsScored) === 0) out.push('hrNoRun');
  if (r === 'FO' && t === 'grounder') out.push('foGrounder');
  if (r === 'GO' && (t === 'fly' || t === 'popup')) out.push('goAir');
  if (names && pa.batterName && r !== 'OUT') { // OUT = a runner put out; its description names that runner
    const d = String(pa.desc || '');
    if (!d.includes(pa.batterName) && [...names].some(n => n && n !== pa.batterName && d.includes(n))) out.push('descNamesOther');
  }
  return out;
}
function checkGames(games) {
  const rows = []; let pas = 0, hits = 0;
  const names = new Set();
  for (const g of games) for (const inn of g.innings || []) for (const pa of inn.plateAppearances || []) if (pa.batterName) names.add(pa.batterName);
  for (const g of games) for (const inn of g.innings || []) for (const pa of inn.plateAppearances || []) {
    pas++; if (HITS.has(pa.result)) hits++;
    const f = flagsOf(pa, names);
    if (f.length) rows.push({date: g.date, game: g.id, playId: pa.playId || null, inning: inn.inningNum, topBottom: inn.topBottom, slot: pa.slot, result: pa.result, descSays: descResult(pa.desc), trajectory: pa.trajectory || null, flags: f});
  }
  const count = k => rows.filter(r => r.flags.includes(k)).length;
  return {pas, hits, flagged: rows.length, descMismatch: count('descMismatch'), hitDescNotHit: count('hitDescNotHit'), outDescHit: count('outDescHit'), hrNoRun: count('hrNoRun'),
    foGrounder: count('foGrounder'), goAir: count('goAir'), descNamesOther: count('descNamesOther'), rows: rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))};
}
module.exports = {descResult, flagsOf, checkGames};
if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, '..', 'tests', 'fixtures', 'stats-snapshot', 'games.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify({file: path.basename(file), ...checkGames(Array.isArray(raw) ? raw : Object.values(raw))}, null, 1));
}
