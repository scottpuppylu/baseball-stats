// WO-31 G2 R-S02 (PO-161 l): FC／E recorded as hits are not re-judged; a read-only data check only marks them.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require(path.join(__dirname, '..', 'scripts', 'check-result-desc.cjs'));

test('R-S02: the description parser reads the result the description names', () => {
  assert.equal(C.descResult('P01 野手選擇上壘，壘上跑者出局 (+1 出局)'), 'FC');
  assert.equal(C.descResult('P01 擊出 SS 方向 E'), 'E');
  assert.equal(C.descResult('壘上跑者 遭觸殺/刺殺出局 (+1 出局，P01 仍在打擊區)'), 'OUT');
  assert.equal(C.descResult('P01 擊出 SF 方向一壘安打'), '1H', 'SF before 方向 is a location, not a sacrifice fly');
  assert.equal(C.descResult('P01 擊出 RF 方向 SF'), 'SF');
  assert.equal(C.descResult('P01 選到四壞球保送上壘'), null);
});

test('R-S02: flags mark contradictions and never change the recorded result', () => {
  const pa = {result: '1H', desc: 'P01 擊出 2B 方向 E', trajectory: 'fly', runsScored: 0};
  assert.deepEqual(C.flagsOf(pa), ['descMismatch', 'hitDescNotHit']);
  assert.equal(pa.result, '1H', 'no re-judging (PO-161)');
  assert.deepEqual(C.flagsOf({result: 'HR', desc: 'P01 掃出中外野強勁大號全壘打！(+0 分)', runsScored: 0}), ['hrNoRun']);
  assert.deepEqual(C.flagsOf({result: 'FO', desc: 'P01 擊出 LF 方向 FO', trajectory: 'grounder'}), ['foGrounder']);
  assert.deepEqual(C.flagsOf({result: '1H', desc: 'P01 擊出 SS 方向一壘安打', trajectory: 'grounder'}), []);
});

test('R-S02: on the anonymised snapshot 8 of 95 hits are marked (about 7-8%, BL I-6)', () => {
  const games = require(path.join(__dirname, 'fixtures', 'stats-snapshot', 'games.json'));
  const r = C.checkGames(Array.isArray(games) ? games : Object.values(games));
  assert.equal(r.hits, 95);
  assert.equal(r.hitDescNotHit, 8);
  assert.ok(r.rows.every(x => !('batterName' in x)), 'no player names in the output');
});

test('R5-D01: a description that names another batter (and not the recorded one) is marked, nothing is changed', () => {
  const names = new Set(['P01', 'P02']);
  const pa = {batterName: 'P01', result: 'FO', desc: 'P02 擊出 C 方向 FO', trajectory: 'fly'};
  assert.deepEqual(C.flagsOf(pa, names), ['descNamesOther']);
  assert.equal(pa.batterName, 'P01', 'the row is not reassigned');
  assert.deepEqual(C.flagsOf({batterName: 'P01', result: 'FO', desc: 'P01 擊出 C 方向 FO', trajectory: 'fly'}, names), []);
  const r = C.checkGames([{id: 'g1', date: '2026-09-19', innings: [{inningNum: 2, topBottom: 'bottom', plateAppearances: [
    {batterName: 'P01', slot: 10, playId: 'play_1', result: 'FO', desc: 'P02 擊出 3B 方向 FO', trajectory: 'fly'},
    {batterName: 'P02', slot: 1, playId: 'play_2', result: 'GO', desc: 'P02 擊出 SS 方向 GO', trajectory: 'grounder'}]}]}]);
  assert.equal(r.descNamesOther, 1);
  assert.deepEqual([r.rows[0].game, r.rows[0].playId, r.rows[0].slot], ['g1', 'play_1', 10]);
  assert.ok(!JSON.stringify(r).includes('P02 擊出'), 'no description text (names) in the output');
});
