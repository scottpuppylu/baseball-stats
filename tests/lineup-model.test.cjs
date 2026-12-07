const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require('../lineup-model.js');

const team = {bb: 0.115, k: 0.07, s1: 0.29, s2: 0.10, s3: 0.035, hr: 0.03, gbShare: 0.45, puShare: 0.10, prior: {...M.PRIOR_PA}};
const hitter = (name, pa, rates) => ({name, pa, bb: Math.round(pa * rates[0]), k: Math.round(pa * rates[1]), h1: Math.round(pa * rates[2]), h2: Math.round(pa * rates[3]), h3: Math.round(pa * rates[4]), hr: Math.round(pa * rates[5])});
const strong = hitter('強', 60, [0.15, 0.03, 0.35, 0.15, 0.05, 0.12]);
const weak = hitter('弱', 60, [0.05, 0.20, 0.20, 0.03, 0.00, 0.00]);
const permutations = list => list.length <= 1 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map(p => [x, ...p]));

test('a hitter with no plate appearances gets exactly the team rates, and probabilities sum to 1', () => {
  const m = M.batterModel({name: '新', pa: 0}, team);
  for (const e of ['bb', 'k', 's1', 's2', 's3', 'hr']) assert.ok(Math.abs(m.probs[e] - team[e]) < 1e-12, e);
  for (const p of [m, M.batterModel(strong, team), M.batterModel(weak, team)]) {
    const sum = M.EVENTS.reduce((s, e) => s + p.probs[e], 0);
    assert.ok(Math.abs(sum - 1) < 1e-12);
    assert.ok(M.EVENTS.every(e => p.probs[e] >= 0));
  }
});

test('more plate appearances move a hitter further from the team average', () => {
  const rates = [0.2, 0.0, 0.5, 0.1, 0.0, 0.1];
  const few = M.batterModel(hitter('少', 10, rates), team), many = M.batterModel(hitter('多', 100, rates), team);
  assert.ok(many.obp > few.obp && few.obp > M.batterModel({name: '平均', pa: 0}, team).obp);
  assert.ok(many.shrink < few.shrink);
});

test('empirical-Bayes prior weights are estimated within limits and fall back with few hitters', () => {
  assert.equal(M.estimatePriorPa([strong, weak]).estimated, false);
  const many = Array.from({length: 12}, (_, i) => hitter(`p${i}`, 30 + i, [0.05 + i * 0.01, 0.1, 0.25 + i * 0.01, 0.08, 0.02, 0.02 + i * 0.005]));
  const prior = M.estimatePriorPa(many);
  assert.equal(prior.estimated, true);
  for (const e of ['bb', 'k', 's1', 's2', 's3', 'hr']) assert.ok(prior[e] >= M.PRIOR_LIMITS[0] && prior[e] <= M.PRIOR_LIMITS[1], e);
});

test('every base/out transition conserves players: runners + batter = runners after + runs + outs added', () => {
  for (let outs = 0; outs < 3; outs++) for (let bases = 0; bases < 8; bases++) for (const event of M.EVENTS) {
    const outcomes = M.eventOutcomes(outs, bases, event, M.ADVANCE);
    const total = outcomes.reduce((s, o) => s + o[0], 0);
    assert.ok(Math.abs(total - 1) < 1e-12, `${outs}/${bases}/${event} probabilities`);
    const before = ((bases & 1) ? 1 : 0) + ((bases & 2) ? 1 : 0) + ((bases & 4) ? 1 : 0) + 1;
    for (const [, o2, b2, runs] of outcomes) {
      if (o2 >= 3) continue; // the inning ends and stranded runners leave the field
      const after = ((b2 & 1) ? 1 : 0) + ((b2 & 2) ? 1 : 0) + ((b2 & 4) ? 1 : 0);
      assert.equal(before, after + runs + (o2 - outs), `${outs}/${bases}/${event}`);
    }
  }
});

test('an all-strikeout lineup scores nothing and uses exactly three plate appearances per inning', () => {
  const k = {name: 'K', probs: {bb: 0, k: 1, s1: 0, s2: 0, s3: 0, hr: 0, go: 0, fo: 0, po: 0}};
  const compiled = Array.from({length: 10}, () => M.compileBatter(k, M.ADVANCE));
  const h = M.halfInning(compiled, 0);
  assert.equal(h.runs.reduce((a, b) => a + b, 0), 0);
  assert.ok(Math.abs(h.end[3] - 1) < 1e-12);
});

test('an MLB-like average hitter scores a realistic 3.5-6 runs over nine full innings', () => {
  const mlb = {bb: 0.085, k: 0.23, s1: 0.14, s2: 0.045, s3: 0.005, hr: 0.035, gbShare: 0.43, puShare: 0.10, prior: M.PRIOR_PA};
  const avg = M.averageBatter(mlb);
  const cfg = M.makeConfig({timeLimit: 1e9, maxInnings: 9, minutesPerPa: 0.01}, mlb, 9);
  const result = M.evaluateOrder(Array(9).fill(avg), Array.from({length: 9}, (_, i) => i), cfg);
  assert.ok(Math.abs(result.innings - 9) < 1e-9);
  assert.ok(result.runs > 3.5 && result.runs < 6, String(result.runs));
});

test('identical hitters give the same runs in any order, with plate appearances falling down the order', () => {
  const avg = M.averageBatter(team);
  const cfg = M.makeConfig({}, team, 10);
  const models = Array(10).fill(avg);
  const a = M.evaluateOrder(models, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], cfg), b = M.evaluateOrder(models, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0], cfg);
  assert.ok(Math.abs(a.runs - b.runs) < 1e-9);
  for (let i = 1; i < 10; i++) assert.ok(a.paBySlot[i] <= a.paBySlot[i - 1] + 1e-12);
  assert.ok(a.paBySlot[0] - a.paBySlot[9] > 0.5, 'a timed game gives the top of the order clearly more chances');
});

test('the clock limits innings: slower pace or a hard stop means fewer innings', () => {
  const avg = M.averageBatter(team);
  const models = Array(10).fill(avg), order = models.map((m, i) => i);
  const fast = M.evaluateOrder(models, order, M.makeConfig({minutesPerPa: 1.2}, team, 10));
  const slow = M.evaluateOrder(models, order, M.makeConfig({minutesPerPa: 2.4}, team, 10));
  const hard = M.evaluateOrder(models, order, M.makeConfig({minutesPerPa: 2.4, rule: 'hardStop'}, team, 10));
  assert.ok(fast.innings > slow.innings && slow.innings >= hard.innings);
  assert.ok(fast.innings <= 7 + 1e-9);
});

test('calibration reproduces the historical number of offensive innings', () => {
  // R72 (WO-28 PO-131b): games are fixed at 60 minutes (was 90); the clock still limits innings the same way.
  const t = M.calibrateMinutesPerPa(team, {timeLimit: 60, rule: 'noNewInning', maxInnings: 7}, 10, 3.75);
  const cfg = M.makeConfig({minutesPerPa: t}, team, 10);
  const avg = M.averageBatter(team);
  const innings = M.evaluateOrder(Array(10).fill(avg), Array.from({length: 10}, (_, i) => i), cfg).innings;
  // Timing noise makes expected innings a smooth function of pace, so calibration hits the target closely.
  assert.ok(Math.abs(innings - 3.75) < 0.005, String(innings));
});

test('the optimiser matches an exhaustive search on six hitters and beats The Book and random orders', () => {
  const six = [strong, weak, hitter('中1', 40, [0.1, 0.1, 0.3, 0.08, 0.02, 0.03]), hitter('中2', 40, [0.15, 0.05, 0.25, 0.06, 0.01, 0.06]),
    hitter('中3', 40, [0.08, 0.12, 0.33, 0.1, 0.03, 0.01]), hitter('中4', 40, [0.12, 0.08, 0.28, 0.12, 0.02, 0.05])];
  const models = six.map(p => M.batterModel(p, team));
  const cfg = M.makeConfig({}, team, 6);
  const best = M.optimizeOrder(models, cfg);
  const exhaustive = Math.max(...permutations([0, 1, 2, 3, 4, 5]).map(o => M.evaluateOrder(models, o, cfg).runs));
  assert.ok(exhaustive - best.runs < 1e-9, `local search ${best.runs} vs exhaustive ${exhaustive}`);
  assert.ok(best.runs >= M.evaluateOrder(models, M.bookOrder(models), cfg).runs - 1e-12);
  assert.ok(best.runs > M.randomOrderMean(models, cfg));
  // The strong hitter never ends up at the bottom of the order.
  assert.ok(best.order.indexOf(0) < 4);
});

test('locked slots stay fixed, the rest is optimised exhaustively-correct, and locking never beats the free optimum', () => {
  assert.deepEqual(M.applyLocks([0, 1, 2, 3, 4], new Map([[1, 4], [3, 0]])), [1, 4, 2, 0, 3]);
  const six = [strong, weak, hitter('中1', 40, [0.1, 0.1, 0.3, 0.08, 0.02, 0.03]), hitter('中2', 40, [0.15, 0.05, 0.25, 0.06, 0.01, 0.06]),
    hitter('中3', 40, [0.08, 0.12, 0.33, 0.1, 0.03, 0.01]), hitter('中4', 40, [0.12, 0.08, 0.28, 0.12, 0.02, 0.05])];
  const models = six.map(p => M.batterModel(p, team));
  const cfg = M.makeConfig({}, team, 6);
  const free = M.optimizeOrder(models, cfg);
  const locks = new Map([[1, 0], [5, 2]]); // strong hitter 2nd, 中1 last
  const locked = M.optimizeOrder(models, cfg, [free.order], locks);
  assert.equal(locked.order[1], 0);
  assert.equal(locked.order[5], 2);
  assert.ok(locked.runs <= free.runs + 1e-12);
  const constrained = permutations([0, 1, 2, 3, 4, 5]).filter(o => o[1] === 0 && o[5] === 2);
  const exhaustive = Math.max(...constrained.map(o => M.evaluateOrder(models, o, cfg).runs));
  assert.ok(exhaustive - locked.runs < 1e-9, `locked search ${locked.runs} vs exhaustive ${exhaustive}`);
  const sens = M.slotSensitivity(models, locked.order, cfg, locks);
  assert.ok(sens[1].locked && sens[5].locked && !sens[0].locked);
  assert.ok([0, 2, 3, 4].every(i => sens[i].partnerSlot !== 2 && sens[i].partnerSlot !== 6));
});

test('timing noise turns the clock into a soft cut-off', () => {
  const k = {name: 'K', probs: {bb: 0, k: 1, s1: 0, s2: 0, s3: 0, hr: 0, go: 0, fo: 0, po: 0}};
  const lineup = Array(10).fill(k), order = lineup.map((m, i) => i);
  // Every half-inning takes 3 PAs, so inning 4 would start at minute 24 against a 24.5-minute limit.
  const base = {...M.DEFAULTS, minutesPerPa: 1, changeoverMinutes: 1, timeLimit: 24.5, advance: M.ADVANCE, oppHalfPa: 3, oppHalfPaVar: 0};
  const hard = M.evaluateOrder(lineup, order, {...base, timeNoise: false});
  const soft = M.evaluateOrder(lineup, order, base);
  assert.ok(Math.abs(hard.innings - 4) < 1e-9);
  assert.ok(soft.innings > 3.5 && soft.innings < 3.8, String(soft.innings));
});

test('expected innings fall smoothly with pace under timing noise, without the flat steps of a hard cut-off', () => {
  const avg = M.averageBatter(team);
  const models = Array(10).fill(avg), order = models.map((m, i) => i);
  const curve = noise => Array.from({length: 101}, (_, i) => M.evaluateOrder(models, order, M.makeConfig({minutesPerPa: 1.5 + i * 0.01, timeNoise: noise}, team, 10)).innings);
  const steps = values => values.slice(1).map((v, i) => values[i] - v);
  const hard = steps(curve(false)), soft = steps(curve(true));
  assert.ok(hard.some(d => Math.abs(d) < 1e-12), 'a hard cut-off leaves flat stretches');
  assert.ok(soft.every(d => d > 0), 'with noise every slower pace loses some innings');
  assert.ok(Math.max(...soft) < Math.max(...hard) / 2, 'and no single step is a cliff');
});

test('the team-PA distribution is proper and agrees with the expected PAs of every slot', () => {
  const models = [strong, weak, strong, weak, strong, weak, strong, weak, strong, weak].map(p => M.batterModel(p, team));
  const order = models.map((m, i) => i);
  for (const rule of ['noNewInning', 'hardStop']) for (const role of ['先攻', '後攻']) for (const timeNoise of [true, false]) {
    const r = M.evaluateOrder(models, order, M.makeConfig({minutesPerPa: 1.9, rule, role, timeNoise}, team, 10));
    const label = `${rule}/${role}/${timeNoise}`;
    assert.ok(Math.abs(r.teamPa.total - 1) < 1e-9, label);
    assert.ok(Math.abs(r.teamPa.mean - r.paBySlot.reduce((a, b) => a + b, 0)) < 1e-8, label);
    assert.ok(r.teamPa.p10 <= r.teamPa.median && r.teamPa.median <= r.teamPa.p90, label);
    // Each slot's expected PAs equal the sum of its chances of a 1st, 2nd, 3rd ... plate appearance.
    const tail = r.teamPa.distribution.map((_, n) => r.teamPa.distribution.slice(n).reduce((a, b) => a + b, 0));
    r.paBySlot.forEach((pa, slot) => {
      let expected = 0;
      for (let times = 1; slot + 1 + (times - 1) * 10 < tail.length; times++) expected += tail[slot + 1 + (times - 1) * 10];
      assert.ok(Math.abs(expected - pa) < 1e-8, `${label} slot ${slot + 1}`);
    });
  }
});

test('the chance of an n-th plate appearance falls down the order and with n', () => {
  const avg = M.averageBatter(team);
  // R72 (WO-28 PO-131b): games are 60 minutes (was 90); pace 1.25 min/PA keeps the same number of trips per game as 1.9 did in 90 minutes.
  const r = M.evaluateOrder(Array(10).fill(avg), Array.from({length: 10}, (_, i) => i), M.makeConfig({minutesPerPa: 1.25}, team, 10));
  assert.ok(Math.abs(r.paAtLeast[0][0] - 1) < 1e-12, 'the leadoff hitter always bats');
  for (let slot = 0; slot < 10; slot++) for (let n = 1; n < 4; n++) assert.ok(r.paAtLeast[slot][n] <= r.paAtLeast[slot][n - 1] + 1e-12);
  for (let slot = 1; slot < 10; slot++) for (let n = 0; n < 4; n++) assert.ok(r.paAtLeast[slot][n] <= r.paAtLeast[slot - 1][n] + 1e-12);
  assert.ok(r.paAtLeast[0][2] - r.paAtLeast[9][2] > 0.4, 'a third trip to the plate is far likelier at the top of a timed order');
});
test('the worst order bounds every other order from below and the best from above', () => {
  const M = require('../lineup-model.js');
  const mk = (name, h) => ({name, pa: 40, bb: 4, k: 2, h1: h, h2: 2, h3: 0, hr: h > 12 ? 3 : 0, gb: 8, fb: 8, ld: 4, pu: 2});
  const players = [...Array(10)].map((_, i) => mk('p' + i, 6 + i));
  const team = M.teamRates(players), models = players.map(p => M.batterModel(p, team)), cfg = M.makeConfig({}, team, 10);
  const worst = M.worstOrder(models, cfg), best = M.optimizeOrder(models, cfg), random = M.randomOrderMean(models, cfg, 50);
  assert.ok(worst.runs < random && random < best.runs);
  assert.deepEqual([...worst.order].sort((a, b) => a - b), models.map((m, i) => i), 'a permutation of the hitters');
  for (let i = 0; i < 9; i++) { const o = worst.order.slice(); [o[i], o[i + 1]] = [o[i + 1], o[i]]; assert.ok(M.evaluateOrder(models, o, cfg).runs >= worst.runs - 1e-9); }
});
test('the recommendation search gives bit-identical results on the page and after a copy to a worker', () => {
  const mk = (name, h, bb) => ({name, pa: 40, bb, k: 3, h1: h, h2: 2, h3: 1, hr: h > 11 ? 2 : 0, gb: 8, fb: 7, ld: 4, pu: 2});
  const players = [...Array(7)].map((_, i) => mk('p' + i, 6 + i, 2 + (i % 3)));
  const team = M.teamRates(players), models = players.map(p => M.batterModel(p, team));
  const historyFormat = {timeLimit: 60, // R72 (WO-28 PO-131b): 60-minute games (was 90)
    rule: 'noNewInning', maxInnings: 7};
  const cases = [
    {settings: {}, history: {games: 0, average: 0}, legacyStarts: [], lockEntries: [], legacyModels: null},
    {settings: {}, history: {games: 3, average: 3.6}, legacyStarts: [[6, 5, 4, 3, 2, 1, 0]], lockEntries: [[1, 0], [6, 2]], legacyModels: models.slice().reverse()}
  ];
  for (const c of cases) {
    // The steps exactly as the recommender ran them on the page before the search became one function.
    const locks = new Map(c.lockEntries);
    const minutesPerPa = c.history.games >= 2 ? M.calibrateMinutesPerPa(team, historyFormat, 7, c.history.average) : M.DEFAULTS.minutesPerPa;
    const cfg = M.makeConfig({...c.settings, minutesPerPa}, team, 7);
    const free = M.optimizeOrder(models, cfg, c.legacyStarts);
    const best = locks.size ? M.optimizeOrder(models, cfg, [...c.legacyStarts, free.order], locks) : free;
    const expected = {
      order: best.order, runs: best.runs, detail: M.evaluateOrder(models, best.order, cfg), freeOrder: free.order, freeRuns: free.runs,
      legacyRuns: c.legacyModels ? M.evaluateOrder(c.legacyModels, c.legacyModels.map((m, i) => i), cfg).runs : null,
      sensitivity: M.slotSensitivity(models, best.order, cfg, locks),
      bookRuns: M.evaluateOrder(models, M.bookOrder(models), cfg).runs, randomRuns: M.randomOrderMean(models, cfg),
      worstRuns: M.worstOrder(models, cfg).runs, minutesPerPa, cfg, evaluations: free.evaluations + (locks.size ? best.evaluations : 0)
    };
    const input = {models, team, lineupSize: 7, historyFormat, ...c};
    assert.deepStrictEqual(M.simulateRecommendation(input), expected);
    // A worker receives a structured clone of the input, and the page a clone of the output.
    assert.deepStrictEqual(structuredClone(M.simulateRecommendation(structuredClone(input))), expected);
  }
});
test('WO-05 B7: a recommendation computed later, on demand, is identical to one computed at page load', () => {
  // PO-30a moves the search behind 「更多 → 建議打線 → 計算」. The search keeps no state between calls, so running it
  // after other model work (what the page does before 計算 is pressed) must give the same batting order and runs.
  const mk = (name, h, bb) => ({name, pa: 42, bb, k: 4, h1: h, h2: 3, h3: 1, hr: h > 10 ? 1 : 0, gb: 9, fb: 6, ld: 5, pu: 2});
  const players = [...Array(10)].map((_, i) => mk('q' + i, 5 + i, 1 + (i % 4)));
  const team = M.teamRates(players), models = players.map(p => M.batterModel(p, team));
  const input = {models, team, settings: {}, lineupSize: 10, history: {games: 3, average: 4.2},
    // R72 (WO-28 PO-131b): 60-minute games (was 90).
    historyFormat: {timeLimit: 60, rule: 'noNewInning', maxInnings: 7}, legacyStarts: [[...Array(10).keys()]], lockEntries: [[0, 3]], legacyModels: models};
  const eager = M.simulateRecommendation(structuredClone(input));
  // Unrelated work in between (other tabs, a custom order evaluated, a different recommendation).
  const cfg = M.makeConfig({}, team, 10);
  M.evaluateOrder(models, [...Array(10).keys()].reverse(), cfg);
  M.slotSensitivity(models, [...Array(10).keys()], cfg, new Map());
  M.simulateRecommendation({...structuredClone(input), lockEntries: []});
  const deferred = M.simulateRecommendation(structuredClone(input));
  assert.deepStrictEqual(deferred.order, eager.order, 'same batting order slot by slot');
  assert.equal(deferred.order[0], 3, 'the lock still holds');
  assert.deepStrictEqual(deferred, eager);
});

test('B10: a lock beyond the hitters actually batting (9 present, 10-slot format, slot 10 locked) is dropped, never a crash', () => {
  const nine = Array.from({length: 9}, (_, i) => hitter('打' + i, 40, [0.08 + i * 0.005, 0.1, 0.25 + i * 0.01, 0.06, 0.01, 0.02]));
  const models = nine.map(p => M.batterModel(p, team));
  const cfg = M.makeConfig({}, team, 10);
  const locked = M.optimizeOrder(models, cfg, [], new Map([[9, 3]]));
  assert.equal(locked.order.length, 9);
  assert.deepEqual(locked.order.slice().sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const sim = M.simulateRecommendation({models, team, settings: {}, lineupSize: 10, history: {games: 0, average: 0}, lockEntries: [[9, 3], [2, 1]]});
  assert.equal(sim.order.length, 9);
  assert.equal(sim.order[2], 1); // the valid lock still applies
  assert.ok(sim.order.every(i => Number.isInteger(i)));
  assert.deepEqual([...M.validLocks(new Map([[9, 3], [2, 1], [4, 1], [-1, 0], [0, 12]]), 9)], [[2, 1]]);
});
