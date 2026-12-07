// WO-25 G3 tests (closing gate). Player codes only.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const AC = require('../ability-card.js');
const AP = require('../ability-params.js');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// player-diagnostics.js in a DOM-less context with the ability card and its parameters, as the page loads them.
function diagnostics() {
  const ctx = {window: {}, StatsCore: S, AbilityCard: AC, ABILITY_PARAMS: AP};
  vm.createContext(ctx);
  vm.runInContext(read('player-diagnostics.js'), ctx);
  return ctx.window.PlayerDiagnostics;
}
function player(name, c) {
  const p = {name, pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, k_swing: 0, k_foul: 0, bip: 0, ld: 0, gb: 0, fb: 0, pu: 0, ...c};
  const tb = p.h + p.h2 + 2 * p.h3 + 3 * p.hr;
  p.avg = p.ab ? p.h / p.ab : 0; p.slg = p.ab ? tb / p.ab : 0; p.iso = p.slg - p.avg;
  p.obp = p.pa ? (p.h + p.bb) / p.pa : 0; p.ops = p.obp + p.slg; p.ops_plus = 100;
  p.k_pct = p.pa ? p.k / p.pa : 0; p.bb_pct = p.pa ? p.bb / p.pa : 0;
  const d = p.ab - p.k - p.hr + p.sf; p.babip = d > 0 ? (p.h - p.hr) / d : 0;
  p.tracked = p.bip > 0;
  return p;
}
const league = () => Array.from({length: 8}, (_, i) => player(`B${i + 1}`, {pa: 40, ab: 36, h: 12 + i, h2: i % 3, hr: i % 2, bb: 2 + (i % 4), k: 2 + i, bip: 12}));

test('G3 item 3 (B35): diagnosis bars rank the ability-card shrunk values (same posterior and parameters as the card)', () => {
  const D = diagnostics();
  const list = league();
  const {team, results} = D.analyze({players: list}, null);
  // Same source: the bar value for K% is AbilityCard.betaPosterior with ability-params tau2, centred on the team rate.
  const p = list[0];
  const card = AC.betaPosterior(p.k, p.pa, team.k, AP.items.k_pct.tau2).mean;
  assert.ok(Math.abs(D.shrunkAxisValue(p, team, 'contact') - card) < 1e-12);
  const iso = AC.normalPosterior(p.iso, AP.items.iso.unitVar / p.ab, team.iso, AP.items.iso.tau2).mean;
  assert.ok(Math.abs(D.shrunkAxisValue(p, team, 'power') - iso) < 1e-12);
  const bb = AC.betaPosterior(p.bb, p.pa, team.bb, AP.items.bb_pct.tau2).mean;
  assert.ok(Math.abs(D.shrunkAxisValue(p, team, 'discipline') - bb) < 1e-12);
  // Every bar = PR of the shrunk value inside the pool of shrunk values (StatsCore.percentileRank, same pool rule).
  for (const r of results) for (const a of S.RADAR_AXES) {
    const pool = team.qualified.filter(x => a.key !== 'babip' || x.bip > 0).map(x => D.shrunkAxisValue(x, team, a.key));
    const me = list.find(x => x.name === r.name);
    const want = S.percentileRank(D.shrunkAxisValue(me, team, a.key), pool, {inPool: true, lowerIsBetter: a.lowerIsBetter}).pr;
    assert.equal(r.scores[a.key], want, `${r.name} ${a.key}`);
  }
});

test('G3 item 3 (B35): a short sample no longer outranks a longer one on raw luck', () => {
  const D = diagnostics();
  // B9: 0 K in 20 PA; B10: 1 K in 60 PA. Raw K% ranks B9 first; shrunk toward the team rate, B10 is the safer read.
  const list = [...league(), player('B9', {pa: 20, ab: 18, h: 6, bb: 2, k: 0, bip: 6}), player('B10', {pa: 60, ab: 56, h: 18, bb: 4, k: 1, bip: 20})];
  const {team, results} = D.analyze({players: list}, null);
  const s = n => results.find(r => r.name === n).scores.contact;
  assert.ok(D.shrunkAxisValue(list[8], team, 'contact') > D.shrunkAxisValue(list[9], team, 'contact'), 'B9 shrinks further toward the team K%');
  assert.ok(s('B10') > s('B9'), `shrunk PR: B10 ${s('B10')} > B9 ${s('B9')}`);
  assert.ok(list[8].k_pct < list[9].k_pct, 'raw K% would have put B9 first');
});
