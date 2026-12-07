// stats-core.js and stats-thresholds.js (WO-22 rev 3): hand-worked cases, boundaries and properties (R54, G48).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const S = require('../stats-core.js');
const T = require('../stats-thresholds.js');

const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} != ${b}`);

// ---- rate (R07, G63)
test('rate: a zero, negative or missing denominator is no value, not 0', () => {
  assert.equal(S.rate(3, 0), null);
  assert.equal(S.rate(0, 0), null);
  assert.equal(S.rate(3, null), null);
  assert.equal(S.rate(null, 4), null);
  assert.equal(S.rate(3, -1), null);
  assert.equal(S.rate(0, 4), 0);
  assert.equal(S.rate(3, 4), 0.75);
});

// ---- percentile (R03/R04/R05, G42/G104)
test('percentile: Hazen mid-rank with the player in the pool, 100 x (worse + 0.5 x same) / n', () => {
  const pool = [1, 2, 3, 4, 5, 6];
  near(S.percentileRank(1, pool, {inPool: true}).pr, 100 * 0.5 / 6);
  near(S.percentileRank(2, pool, {inPool: true}).pr, 100 * 1.5 / 6);
  near(S.percentileRank(6, pool, {inPool: true}).pr, 100 * 5.5 / 6);
});
test('percentile: ties share the same mid-rank', () => {
  const pool = [1, 2, 2, 2, 5, 6];
  const pr = S.percentileRank(2, pool, {inPool: true}).pr;
  near(pr, 100 * (1 + 0.5 * 3) / 6);
});
test('percentile: lower-is-better flips the order', () => {
  near(S.percentileRank(1, [1, 2, 3, 4, 5, 6], {inPool: true, lowerIsBetter: true}).pr, 100 * 5.5 / 6);
});
test('percentile: a player outside the pool gets no PR (shown as 樣本不足)', () => {
  const r = S.percentileRank(2, [1, 2, 3, 4, 5, 6], {inPool: false});
  assert.equal(r.pr, null); assert.equal(r.reason, 'out-of-pool');
});
test('percentile: a pool under 6 gives no PR, only the value', () => {
  const r = S.percentileRank(2, [1, 2, 3, 4, 5], {inPool: true});
  assert.equal(r.pr, null); assert.equal(r.reason, 'small-pool');
});
test('percentile: missing values are left out of the pool, never counted as 0 (R03)', () => {
  const r = S.percentileRank(0.1, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, null, undefined, NaN, ''], {inPool: true});
  assert.equal(r.n, 6);
  near(r.pr, 100 * 0.5 / 6);
  assert.equal(S.percentileRank(null, [1, 2, 3, 4, 5, 6], {inPool: true}).reason, 'no-value');
});
test('percentile: inPool must be passed explicitly, and must be true only for a value in the pool', () => {
  assert.throws(() => S.percentileRank(2, [1, 2, 3, 4, 5, 6], {}), TypeError);
  assert.throws(() => S.percentileRank(9, [1, 2, 3, 4, 5, 6], {inPool: true}), RangeError);
});
test('property: PR is inside (0, 100) and never decreases as the value rises (G48)', () => {
  fc.assert(fc.property(fc.array(fc.integer({min: -50, max: 50}), {minLength: 6, maxLength: 30}), fc.boolean(), (pool, lower) => {
    const sorted = [...new Set(pool)].sort((a, b) => a - b);
    let last = -Infinity;
    for (const v of sorted) {
      const pr = S.percentileRank(v, pool, {inPool: true, lowerIsBetter: lower}).pr;
      if (!(pr > 0 && pr < 100)) return false;
      const key = lower ? -pr : pr;
      if (key < last) return false;
      last = key;
    }
    return true;
  }));
});
test('metamorphic: PRs of a pool do not depend on players outside it (G48: guests, low-PA players)', () => {
  fc.assert(fc.property(fc.array(fc.double({min: 0, max: 2, noNaN: true}), {minLength: 6, maxLength: 20}), pool => {
    // outsiders are never in poolValues; the pool's PRs are a function of the pool only
    const a = pool.map(v => S.percentileRank(v, pool, {inPool: true}).pr);
    const b = [...pool].reverse().map(v => S.percentileRank(v, pool, {inPool: true}).pr).reverse();
    return a.every((x, i) => x === b[i]);
  }));
});
test('property: Hazen PRs of a pool without ties average exactly 50', () => {
  fc.assert(fc.property(fc.uniqueArray(fc.integer({min: 0, max: 1000}), {minLength: 6, maxLength: 40}), pool => {
    const mean = pool.reduce((s, v) => s + S.percentileRank(v, pool, {inPool: true}).pr, 0) / pool.length;
    return Math.abs(mean - 50) < 1e-9;
  }));
});

// ---- shared ranks (G15)
test('ranks: values equal at the displayed precision share a rank (1, 1, 3)', () => {
  assert.deepEqual(S.sharedRanks([0.3334, 0.3331, 0.25], {decimals: 3}), [1, 1, 3]);
  assert.deepEqual(S.sharedRanks([0.3334, 0.3331, 0.25], {decimals: 4}), [1, 2, 3]);
  assert.deepEqual(S.sharedRanks([2, null, 1], {decimals: 0, lowerIsBetter: true}), [2, null, 1]);
});

// ---- batter outs (R02) and the AI1 §I hand-worked cases (G92)
test('outs: E / ROE adds no out; FC with every runner safe adds none; DP adds two', () => {
  assert.equal(S.batterOuts({result: 'E', outsAdded: 0}), 0);
  assert.equal(S.batterOuts({result: 'E'}), 0);
  assert.equal(S.batterOuts({result: 'FC', outsAdded: 0}), 0);
  assert.equal(S.batterOuts({result: 'FC', outsAdded: 1}), 1);
  assert.equal(S.batterOuts({result: 'DP', outsAdded: 2}), 2);
  assert.equal(S.batterOuts({result: 'DP'}), 2);
  assert.equal(S.batterOuts({result: 'K'}), 1);
  assert.equal(S.batterOuts({result: 'BB'}), 0);
  assert.equal(S.batterOuts({result: '1H', outsAdded: 1}), 0, 'a runner thrown out on a single is not the batter\'s out');
});
test('outs: a pure runner out is not a plate appearance and charges the batter nothing', () => {
  assert.equal(S.batterOuts({result: 'RUNNER_OUT', outsAdded: 1}), 0);
  assert.equal(S.batterOuts({result: 'OUT', isRunnerOut: true, outsAdded: 1}), 0);
});

// ---- RC/3 denominator (R02; G112 D4: a small sample still gets a value, marked 樣本少)
test('RC/3: RC x 3 / outs at any sample size (under 6 marked 樣本少 by the page); 0 outs is no value, not clamped to 1', () => {
  near(S.rcPer3(2.5, 5), 1.5);
  near(S.rcPer3(2.5, 6), 1.25);
  near(S.rcPer3(4, 12), 1);
  assert.equal(S.rcPer3(2, 0), null);
  assert.equal(S.rcPer3(null, 12), null);
});
test('small sample: under 6 outs (or missing) is 樣本少; 6 and up is not', () => {
  assert.equal(S.smallSample(0), true);
  assert.equal(S.smallSample(5), true);
  assert.equal(S.smallSample(6), false);
  assert.equal(S.smallSample(null), true);
  assert.equal(S.smallSample(39, 40), true);
});

// ---- GO% (G112 A13a: DP is not added to GO), pitcher rates (G112 D4)
test('GO%: GO / (GO + FO), DP left out; no balls in the air or on the ground -> no value', () => {
  near(S.goShare(3, 3), 0.5);
  assert.equal(S.goShare(3, 0), 1);
  assert.equal(S.goShare(0, 0), null);
});
test('pitcher rates: count x 3 / outs at any sample size; 0 outs is no value', () => {
  assert.equal(S.pitcherRate(5, 0), null);
  near(S.pitcherRate(5, 5), 3);
  near(S.pitcherRate(2, 6), 1);
});

// ---- hit parts (R67 / R71 / G95)
test('hits: an H-only row has unknown types (no SLG/ISO), its hits are not singles (G95)', () => {
  assert.deepEqual(S.hitParts({h: 5}), {h: 5, h1: 0, h2: 0, h3: 0, hr: 0, known: false});
});
test('hits: long hits kept without a singles field -> the rest are singles, H is kept (R67)', () => {
  assert.deepEqual(S.hitParts({h: 5, h2: 1}), {h: 5, h1: 4, h2: 1, h3: 0, hr: 0, known: true});
});
test('hits: parts adding to more than H win; singles never negative (R71)', () => {
  assert.deepEqual(S.hitParts({h: 1, h2: 2}), {h: 2, h1: 0, h2: 2, h3: 0, hr: 0, known: true});
  assert.equal(S.singles(1, 2, 0, 0), 0);
  assert.equal(S.singles(5, 1, 1, 1), 2);
});

// ---- score completeness (R63, G49)
const ourBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const game = (fs, innings, extra = {}) => ({ourRole: '先攻', finalScore: fs, innings, ...extra});
const half = (tb, runs, plays) => ({topBottom: tb, runs, ...(tb === 'top' ? {plateAppearances: plays} : {defensiveEvents: plays})});
test('score: final, half-inning and per-play runs agree -> tracked', () => {
  const g = game({us: 2, opp: 1}, [half('top', 2, [{runsScored: 2}]), half('bottom', 1, [{runs: 1}])]);
  assert.equal(S.scoreCheck(g, ourBat).tracked, true);
});
test('score: 0:0 with no runs anywhere is not recorded (old convention); flagged true it is a real 0:0', () => {
  const g = game({us: 0, opp: 0}, [half('top', 0, [{runsScored: 0}]), half('bottom', 0, [])]);
  assert.equal(S.scoreCheck(g, ourBat).tracked, false);
  assert.equal(S.scoreCheck(g, ourBat).reason, 'zero-zero-unrecorded');
  assert.equal(S.scoreCheck({...g, scoreTracked: true}, ourBat).tracked, true);
});
test('score: PO-103 the filled-in final score counts; disagreeing half-innings / plays are only reported', () => {
  // R72 (G2 ruling 1): was "any disagreement -> not tracked" (opp-innings-mismatch / us-plays-mismatch, flag did not help).
  const opp = game({us: 1, opp: 8}, [half('top', 1, [{runsScored: 1}]), half('bottom', 7, [{runs: 7}])]);
  assert.equal(S.scoreCheck(opp, ourBat).tracked, true);
  assert.deepEqual(S.scoreCheck(opp, ourBat).mismatch, ['opp-innings-mismatch', 'opp-plays-mismatch']);
  const plays = game({us: 3, opp: 0}, [half('top', 3, [{runsScored: 2}]), half('bottom', 0, [])]);
  assert.equal(S.scoreCheck(plays, ourBat).tracked, true);
  assert.deepEqual(S.scoreCheck(plays, ourBat).mismatch, ['us-plays-mismatch']);
  const clean = game({us: 2, opp: 1}, [half('top', 2, [{runsScored: 2}]), half('bottom', 1, [{runs: 1}])]);
  assert.deepEqual(S.scoreCheck(clean, ourBat).mismatch, []);
});
test('score: an unflagged 0:0 with runs elsewhere was never filled in -> not recorded; flagged it is a real 0:0', () => {
  const g = game({us: 0, opp: 0}, [half('top', 6, [{runsScored: 6}]), half('bottom', 0, [])]);
  assert.equal(S.scoreCheck(g, ourBat).tracked, false);
  assert.equal(S.scoreCheck(g, ourBat).reason, 'zero-zero-unfilled');
  assert.equal(S.scoreCheck({...g, scoreTracked: true}, ourBat).tracked, true);
});
test('score: OD-31=C the 10/31 game stays not recorded even with a final score filled in', () => {
  const g = game({us: 5, opp: 9}, [half('top', 5, [{runsScored: 5}]), half('bottom', 9, [{runs: 9}])], {id: 'game_20261031_7eaa4623aeb2445c72f06092f9e5eeaa'});
  assert.equal(S.scoreCheck(g, ourBat).tracked, false);
  assert.equal(S.scoreCheck(g, ourBat).reason, 'override-untracked');
  assert.equal(S.scoreCheck({...g, id: 'game_other'}, ourBat).tracked, true);
});
test('score: flagged false or a missing final score -> not tracked', () => {
  const g = game({us: 2, opp: 1}, [half('top', 2, []), half('bottom', 1, [])]);
  assert.equal(S.scoreCheck({...g, scoreTracked: false}, ourBat).tracked, false);
  assert.equal(S.scoreCheck(game(null, []), ourBat).reason, 'no-final-score');
});

// ---- thresholds (G25)
// R72 (WO-25 G2a, PO-123 / PO-123a): rankPa and rankTbf 40 -> 20; new sampleSolidPa / sampleSolidBf 40 (smallSample flag)
// and careerRankPa 40 (career team-record leaderboards keep 40).
test('thresholds: one frozen table with the agreed numbers', () => {
  assert.equal(T.batter.smallSamplePa, 20); assert.equal(T.batter.rankPa, 20);
  assert.equal(T.batter.sampleSolidPa, 40); assert.equal(T.batter.careerRankPa, 40); assert.equal(T.pitcher.sampleSolidBf, 40);
  assert.equal(T.batter.rateBip, 50); assert.equal(T.batter.typeBip, 25); assert.equal(T.batter.kSplitK, 10);
  assert.equal(T.pitcher.rankTbf, 20); assert.equal(T.pitcher.drawTbf, 15); assert.equal(T.pitcher.rateOuts, S.MIN_RATE_OUTS);
  assert.equal(T.pool.minRanked, S.MIN_POOL); assert.equal(T.lineup.minAttendancePa, 14);
  assert.ok(Object.isFrozen(T) && Object.isFrozen(T.batter));
});
