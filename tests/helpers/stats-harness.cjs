// tests/helpers/stats-harness.cjs: runs the app's own statistics functions on the fixed, anonymised data snapshot
// (tests/fixtures/stats-snapshot, made by scripts/make-stats-snapshot.py; WO-22 / R27).
// The functions are read from index.html + app-*.js (tests/app-source.cjs) and run in a vm context with the few
// page globals they read, so a test sees exactly the numbers the page would show for that data.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {appHtml} = require('../app-source.cjs');

const root = path.join(__dirname, '..', '..');
const SNAPSHOT_DIR = path.join(root, 'tests', 'fixtures', 'stats-snapshot');
let html = null;
const source = () => (html ??= appHtml().replace(/\r\n/g, '\n'));

// One top-level `    function NAME(` ... `\n    }` block, or one `    const NAME = ...;` statement.
function extract(name) {
  const text = source();
  let start = text.indexOf(`    function ${name}(`);
  if (start >= 0) {
    const end = text.indexOf('\n    }', start);
    if (end < 0) throw new Error(`no end for ${name}`);
    return text.slice(start, end + 6);
  }
  start = text.indexOf(`    const ${name} =`);
  if (start < 0) throw new Error(`no function or const ${name}`);
  const end = text.indexOf('\n    };', start);
  return text.slice(start, end + 7).replace(`const ${name} =`, `var ${name} =`);
}

function loadSnapshot(dir = SNAPSHOT_DIR) {
  const read = f => JSON.parse(fs.readFileSync(path.join(dir, `${f}.json`), 'utf8'));
  return {games: read('games'), logs: read('logs'), defense: read('defense'), meta: read('meta')};
}

const APP_FUNCTIONS = ['isSimulatedGame', 'isGameScoreRecorded', 'isRunnerOutPlay', 'getGameOrderedBatters', 'getGameAllBatters',
  'buildGameLogs', 'LEGACY_LINEUP_XRATE_DEFAULTS', 'legacyLineupHitRates', 'isSprayChartArchived', 'typeDefaultGameIds', 'getAggregatedStats', 'getPercentile'];

/**
 * A vm context holding the app's statistics functions.
 * @param {{games?:object[], official?:string[]|null, extra?:object}} opts  official = the team roster (others are guests);
 *   null means everyone is a team player.
 */
function appContext({games = [], official = null, extra = {}} = {}) {
  const roster = official ? new Set(official) : null;
  const jersey = {};
  (official || []).forEach((name, i) => { jersey[name] = i + 1; });
  const ctx = vm.createContext({
    console, Math, Number, JSON, Object, Array, Set, Map,
    window: {}, allGames: games, allLogs: [],
    NAME_TO_JERSEY: jersey,
    isGuestPlayerName: name => (roster ? !roster.has(name) : false),
    PlayerHealth: require('../../player-health.js'),
    PlayerHealthStore: {data: () => ({})},
    StatsCore: require('../../stats-core.js'),
    ...extra
  });
  for (const name of APP_FUNCTIONS) vm.runInContext(extract(name), ctx);
  return ctx;
}

// The page's log list: one generated row per team player per scorebook game, then every manual/legacy row
// (app-review.js syncAllGamesToTeamLogs).
function pageLogs(ctx, logs) {
  const manual = logs.filter(l => l && l.id && !l.id.startsWith('log_game_') && !l.id.startsWith('log_auto_'));
  return [...ctx.allGames.flatMap(g => ctx.buildGameLogs(g)), ...manual];
}

function snapshotContext() {
  const snap = loadSnapshot();
  const ctx = appContext({games: snap.games, official: snap.meta.officialCodes});
  return {snap, ctx, logs: pageLogs(ctx, snap.logs)};
}

module.exports = {extract, loadSnapshot, appContext, pageLogs, snapshotContext, SNAPSHOT_DIR};
