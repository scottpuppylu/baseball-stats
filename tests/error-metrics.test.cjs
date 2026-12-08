// Exercise the existing production formula functions, with synthetic games only.
// These are audit assertions about current behavior; formulas are not changed here.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const M = require('../lineup-model.js');
const {appHtml} = require('./app-source.cjs'); // index.html + app-*.js (WO-07 split)
const html = appHtml().replace(/\r\n/g,'\n');
const extract = name => {
  const start = html.indexOf(`    function ${name}(`);
  assert.ok(start >= 0,name);
  const end = html.indexOf('\n    }',start);
  assert.ok(end > start,name);
  return html.slice(start,end+6);
};
function sample(result, trajectory = 'grounder') {
  const play = (name,r,t='grounder') => ({batterName:name,result:r,trajectory:t,x:0.3,slot:name==='A'?1:2,outsAdded:['GO','FO','K'].includes(r)?1:0});
  const game = {id:'qa_error',date:'2026-10-19',lineup:['A','B'],innings:[{plateAppearances:[
    play('A',result,trajectory),play('A','1H'),play('A','BB','none'),play('A','K','none'),
    play('B','1H'),play('B','2H','line'),play('B','FO','fly'),play('B','GO')
  ]}]};
  const c = vm.createContext({StatsCore:require('../stats-core.js'),PlayerHealth:require('../player-health.js'),PlayerHealthStore:{data:()=>({A:{bats:'R'},B:{bats:'R'}})},allGames:[game],NAME_TO_JERSEY:{A:1,B:2},isGuestPlayerName:()=>false,isSimulatedGame:()=>false,
    isRunnerOutPlay:p=>['RUNNER_OUT','OUT'].includes(p.result)||p.isRunnerOut===true,
    getGameAllBatters:g=>g.lineup,LEGACY_LINEUP_XRATE_DEFAULTS:{line:{hit:.68,tb:.95},grounder:{hit:.28,tb:.30},fly:{hit:.38,tb:.75},popup:{hit:.02,tb:.02}}});
  // R72 (WO-24 G2): getBattedBallRates left with the expected stats; the legacy lineup keeps the hit rates as legacyLineupHitRates.
  for (const name of ['buildGameLogs','legacyLineupHitRates','isSprayChartArchived','typeDefaultGameIds','getAggregatedStats']) vm.runInContext(extract(name),c);
  const logs = c.buildGameLogs(game), agg = c.getAggregatedStats(logs);
  return JSON.parse(JSON.stringify({logs,agg,rates:c.legacyLineupHitRates()}));
}
// R72 (WO-23 item 10, PO-85): ROE is now counted per PA on its own (never in OBP or H), so the row carries roe 1.
test('E adds PA/AB/BIP without a hit or walk, and is counted once as ROE (not in OBP)', () => {
  const p = sample('E').logs[0];
  assert.equal(p.pa,4); assert.equal(p.ab,3); assert.equal(p.h,1); assert.equal(p.bb,1); assert.equal(p.k,1);
  assert.equal(p.bip,2); assert.equal(p.gb,2); assert.equal(p.pull,2);
  assert.equal(Object.hasOwn(p,'e'),false); assert.equal(p.roe,1); assert.equal(p.fc,0); assert.equal(p.dp,0);
});
// R72 (WO-22 R02): an E charges the batter 0 outs (a GO charges 1), so the confirmed-out count is the one field that
// may differ; every other aggregated metric stays identical.
// G112 D4: RC/3 divides by those outs, so rc_outs, rc_3 and the team RC/3 follow the out count and are left out too.
// R72 (WO-23 item 10): the ROE count is the other field an E changes by definition (E 1, GO 0).
// R72 (WO-31 G2 R-M13): the RC/3 index (rc3_idx) and the team RC/3 it divides by (teamRc3) follow the same out count.
const OUT_KEYS = ['outs', 'rc_outs', 'rc_3', 'teamRcPer3', 'roe', 'rc3_idx', 'teamRc3'];
const withoutOuts = s => JSON.parse(JSON.stringify(s, (k, v) => (OUT_KEYS.includes(k) ? undefined : v)));
test('an E and a GO of the same trajectory are identical in every aggregated metric except confirmed outs', () => {
  assert.deepEqual(withoutOuts(sample('E')),withoutOuts(sample('GO')));
  assert.equal(sample('E').agg.players[0].outs, sample('GO').agg.players[0].outs - 1);
  assert.equal(sample('E').agg.players[0].rc_outs, sample('GO').agg.players[0].rc_outs - 1);
});
// R72 (WO-24 G2, R51 #37/#38): the expected stats are off the pages; only the hit rate the legacy lineup reads is kept
// (no total-base rate, no xBA). The E case is unchanged: a zero-hit grounder in the calibration.
test('E is a zero-hit / zero-base sample in team batted-ball calibration', () => {
  const e = sample('E'), hit = sample('1H');
  assert.equal(e.rates.grounder,(2+10*.28)/14);
  assert.ok(hit.rates.grounder > e.rates.grounder);
  assert.ok(hit.agg.players[1].lineup_xwoba > e.agg.players[1].lineup_xwoba,'calibration affects other hitters too');
});
test('the batting-order model has no error-on-base event and treats E like the same batted out', () => {
  assert.equal(M.EVENTS.includes('e'),false); assert.equal(M.EVENTS.includes('roe'),false);
  const e = sample('E').agg.players, go = sample('GO').agg.players;
  assert.deepEqual(M.batterModel(e[0],M.teamRates(e)),M.batterModel(go[0],M.teamRates(go)));
  assert.ok(M.batterModel(e[0],M.teamRates(e)).probs.go>0);
});
test('zero-hit E is still contact, and RC/3 does not count it as an out (R02)', () => {
  const p=sample('E').agg.players[0];
  assert.equal(p.contact_pct,2/3); assert.equal(p.outs,1); // R72: was 2 (AB - H proxy); the scorebook confirms 1 out, the E is 0.
  assert.equal(p.obp,2/4); assert.equal(p.babip,1/2);
  // R72 (WO-23 K-10, G114 §4): a classified swinging K now weighs the same as a foul K (-1), so (1 - 1) / 4 = 0.
  assert.equal(p.lineup_disc,(1-1)/4); // R72 (WO-24 G2): SDI left the pages; the same number is the hidden lineup_disc assert.equal(p.bb_k_ratio,1);
});
// R72 (WO-24 G2): xwOBA is off the pages; the legacy lineup's hidden copy keeps the same formula, checked here.
test('the legacy lineup expected wOBA retains actual extra-base-hit inputs, so it is not entirely fielding independent', () => {
  const s=sample('E','line'), e=s.agg.players[0], extra=sample('2H','line').agg.players[0];
  assert.ok(extra.lineup_xwoba > e.lineup_xwoba);
  const xHits=e.ld*s.rates.line+e.gb*s.rates.grounder+e.fb*s.rates.fly+e.pu*s.rates.popup;
  assert.ok(Math.abs(e.lineup_xwoba-(.69 + .89*Math.max(0,xHits))/e.t_pa)<1e-12);
});
module.exports = {sample};
