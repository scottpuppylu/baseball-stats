// tests/helpers/lineup-harness.cjs: runs the legacy recommended-lineup code of app-lineup.js on the fixed data snapshot
// (WO-23 item 3). wRC+ was taken off the pages and the lineup now reads the hidden field woba_idx (same number);
// this harness lets a test compare the lineup before and after that change digit for digit.
// `lineupSource` is the text of an app-lineup.js; the statistics come from the current getAggregatedStats.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {snapshotContext} = require('./stats-harness.cjs');

const fnBlock = (text, name) => {
  const start = text.indexOf(`    function ${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  const end = text.indexOf('\n    }', start);
  return text.slice(start, end + 6);
};

/**
 * @param {string} lineupSource  app-lineup.js text
 * @param {{dh:boolean, field?:string}} opts  field = the player field the lineup code reads (old: wrc_plus, new: woba_idx);
 *   the value is always the team-relative wOBA index the stats code produces.
 */
function runRecommendedLineup(lineupSource, {dh, field}) {
  const text = lineupSource.replace(/\r\n/g, '\n');
  const {snap, ctx, logs} = snapshotContext();
  const agg = ctx.getAggregatedStats(logs);
  const index = p => (p.woba_idx ?? p.wrc_plus);
  const players = agg.players.map(p => {
    const copy = {...p};
    delete copy.wrc_plus; delete copy.woba_idx;
    copy[field] = index(p);
    return copy;
  });
  const helperLine = text.match(/^    const \w*OrNeutral = .*$/m);
  if (!helperLine) throw new Error('no *OrNeutral helper');
  const lctx = vm.createContext({
    console, Math, Number, JSON, Object, Array, Set, Map,
    isDhEnabled: dh,
    JERSEY_TO_NAME: Object.fromEntries(snap.meta.officialCodes.map((c, i) => [i + 1, c])),
    allLogs: logs,
    presentPlayersSet: new Set(players.map(p => p.name)),
    initAttendance: () => {},
    MIN_ATTENDANCE_PA: 14,
    defenseRankings: snap.defense,
    DEFAULT_DEFENSE_RANKINGS: {},
    POSITIONS: ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'].map(key => ({key, label: key})),
    customDhSlot: null
  });
  vm.runInContext(helperLine[0].replace(/^    const /, 'var '), lctx);
  for (const name of ['findOptimalDhIn11', 'matchPositionsForLineup', 'calculateRecommendedLineup']) {
    vm.runInContext(fnBlock(text, name), lctx);
  }
  const out = lctx.calculateRecommendedLineup(players);
  // JSON round trip: plain objects of this realm (the vm context has its own Array/Object prototypes).
  return JSON.parse(JSON.stringify({
    hasDh: out.hasDh, targetSize: out.targetSize,
    items: out.items.map(it => ({slot: it.slot, name: it.player.name, pos: it.posInfo.posKey, dh: !!it.posInfo.isDh,
      role: it.role, histPa: it.histPa}))
  }));
}

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'wo23-lineup-before.json');
module.exports = {runRecommendedLineup, FIXTURE};

// `node tests/helpers/lineup-harness.cjs <old app-lineup.js>` writes the "before" fixture from the pre-WO-23 code.
if (require.main === module) {
  const src = fs.readFileSync(process.argv[2], 'utf8');
  const before = {source: 'app-lineup.js at 13315bd (field wrc_plus)',
    noDh: runRecommendedLineup(src, {dh: false, field: 'wrc_plus'}),
    dh: runRecommendedLineup(src, {dh: true, field: 'wrc_plus'})};
  fs.writeFileSync(FIXTURE, JSON.stringify(before, null, 1) + '\n');
  console.log('wrote', FIXTURE, before.noDh.items.length, before.dh.items.length);
}
