// WO-20 pitcher stability (12/19): StatsCore.pitcherSequenceStats on a synthetic game.
// 連續保送 = a walk followed, in the same half, by another walk or by a batter another pitcher faces;
// a walk that ends the half or the game is not counted. 失控局 = a half with 3 or more walks by this pitcher.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const StatsCore = require('../stats-core.js');

const ev = (type, pitcher) => ({type, pitcher});
const game = {
  id: 'g1', date: '2026-12-01', ourRole: '先攻', pitcherName: 'A',
  innings: [
    {inningNum: 1, topBottom: 'top', defensiveEvents: [ev('HIT', 'X')]}, // our bat: skipped
    {inningNum: 1, topBottom: 'bottom', defensiveEvents: [ev('BB', 'A'), ev('BB', 'A'), ev('BB', 'A'), ev('GO', 'A'), ev('K', 'A'), ev('FO', 'A')]},
    {inningNum: 2, topBottom: 'bottom', defensiveEvents: [ev('GO', 'A'), ev('BB', 'A'), ev('HIT', 'B'), ev('K', 'B'), ev('BB', 'B')]}
  ]
};
const isOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');

test('defensePaSequence keeps only the batters our defence faced, in order', () => {
  const seq = StatsCore.defensePaSequence(game, isOurBat);
  assert.equal(seq.length, 11);
  assert.deepEqual(seq.slice(0, 3).map(x => x.type), ['BB', 'BB', 'BB']);
  assert.equal(seq[8].pitcher, 'B');
});

test('consecutive walks count a pitching change and skip a walk that ends the half', () => {
  const seq = StatsCore.defensePaSequence(game, isOurBat);
  const a = StatsCore.pitcherSequenceStats([{seq, id: 'g1', date: game.date, start: 0}], 'A');
  assert.equal(a.bb, 4);
  assert.equal(a.walks, 4); // every walk by A has a next batter in the same half
  assert.equal(a.consec, 3); // BB→BB, BB→BB, and the 2nd-inning walk followed by B's batter
  assert.equal(a.wild.length, 1);
  assert.equal(a.wild[0].bb, 3);
  const b = StatsCore.pitcherSequenceStats([{seq, id: 'g1', date: game.date, start: 0}], 'B');
  assert.equal(b.bb, 1);
  assert.equal(b.walks, 0); // the last batter of the game
});
