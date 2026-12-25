// 人造球隊：時間縮短時，最強打者不會往後排（工單 29 AC-5；SWEEP-A08、SWEEP-A09）。
// 搬進 tests/ 後直接執行；還沒搬時：LINEUP_MODEL=<lineup-model.js 路徑> node --test synthetic.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require(process.env.LINEUP_MODEL || '../lineup-model.js');

const SAME = 0.05; // 網站的規則：每場差不到 0.05 分就是「一樣」
const TIMES = [90, 75, 60, 50, 40, 30, 20], N = 10;
const hitter = (name, r) => ({name, pa: 60, bb: 60 * r[0], k: 60 * r[1], h1: 60 * r[2], h2: 60 * r[3], h3: 60 * r[4], hr: 60 * r[5], gb: 12, fb: 18, ld: 12, pu: 0});
const AVERAGE = [0.12, 0.08, 0.30, 0.08, 0.02, 0.02], STAR = [0.18, 0.02, 0.34, 0.14, 0.05, 0.12];
const build = rows => { const players = rows.map((r, i) => hitter(`S${i}`, r)), team = M.teamRates(players); return {team, models: players.map(p => M.batterModel(p, team))}; };
const best = ({team, models}, settings) => { const cfg = M.makeConfig({minutesPerPa: 1.06, ...settings}, team, N), r = M.optimizeOrder(models, cfg); return {cfg, order: r.order, runs: r.runs, slot: r.order.indexOf(0)}; };
// 把最強打者放在第 slot 棒以前（含）時，其他人重排後最好的得分。
const bestUpTo = ({models}, cfg, slot) => Math.max(...Array.from({length: slot + 1}, (_, s) => M.optimizeOrder(models, cfg, new Map([[s, 0]])).runs));

test('hand count: one hitter who always homers, nine who always strike out, over 3, 4 and 5 innings', () => {
  // 每局 3 個出局＝3 個三振。第 s 棒的強打者，前面有 s-1 個三振；之後每隔 9 個三振再打一次。
  // k 局共 3k 個三振，所以得分＝滿足 s-1+9m < 3k 的 m 的個數。
  const probs = e => Object.fromEntries(M.EVENTS.map(x => [x, x === e ? 1 : 0]));
  const team = {bb: 0.1, k: 0.1, s1: 0.3, s2: 0.1, s3: 0.02, hr: 0.03, gbShare: 0.4, puShare: 0.05, prior: {...M.PRIOR_PA}};
  const models = Array.from({length: N}, (_, i) => ({name: `S${i}`, probs: probs(i ? 'k' : 'hr')}));
  const expected = {3: [1, 1, 1, 1, 1, 1, 1, 1, 1, 0], 4: [2, 2, 2, 1, 1, 1, 1, 1, 1, 1], 5: [2, 2, 2, 2, 2, 2, 1, 1, 1, 1]};
  for (const [innings, runs] of Object.entries(expected)) {
    const cfg = M.makeConfig({timeLimit: 1e7, maxInnings: Number(innings), minutesPerPa: 1.06}, team, N);
    runs.forEach((want, s) => {
      const order = Array.from({length: N - 1}, (_, i) => i + 1);
      order.splice(s, 0, 0);
      assert.ok(Math.abs(M.evaluateOrder(models, order, cfg).runs - want) < 1e-6, `${innings} innings, slot ${s + 1}`);
    });
  }
});

test('one star and nine equal hitters: the star leads off at every game length, and in 3, 4 and 5 fixed innings', () => {
  const t = build([STAR, ...Array(N - 1).fill(AVERAGE)]);
  for (const timeLimit of TIMES) assert.equal(best(t, {timeLimit}).slot, 0, `${timeLimit} minutes`);
  for (const maxInnings of [3, 4, 5]) assert.equal(best(t, {timeLimit: 1e7, maxInnings}).slot, 0, `${maxInnings} innings`);
});

test('a shorter game never pushes the strongest hitter back by an amount anyone could see', () => {
  // 差不多好的棒次之間，最佳解會來回跳；所以量的是「不往後退」要付多少分，不是棒次號碼本身。
  let seed = 1;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const teams = [[STAR, ...Array.from({length: N - 1}, (_, i) => AVERAGE.map((x, j) => (j === 1 ? x : x * (1 - 0.05 * i))))],
    ...Array.from({length: 7}, () => [STAR, ...Array.from({length: N - 1}, () => AVERAGE.map(x => x * (0.6 + 0.7 * random())))])];
  let later = 0, steps = 0, worst = 0, missed = 0;
  for (const rows of teams) {
    const t = build(rows);
    let front = N;
    for (const timeLimit of TIMES) {
      const now = best(t, {timeLimit});
      if (front < N) {
        steps++;
        if (now.slot > front) { later++; const cost = now.runs - bestUpTo(t, now.cfg, front); worst = Math.max(worst, cost); missed = Math.max(missed, -cost); assert.ok(cost < SAME, `${timeLimit} minutes: ${cost}`); }
      }
      front = Math.min(front, now.slot);
      assert.ok(now.slot <= 3, `the strongest hitter bats in the first four at ${timeLimit} minutes`);
    }
    assert.equal(front, 0, 'and leads off in the shortest game');
  }
  if (process.env.SHOW) console.log(JSON.stringify({teams: teams.length, steps, later, worst, missed}));
});

test('batting first or last: same order when no new inning starts after time, different innings with a hard stop', () => {
  const t = build([STAR, ...Array.from({length: N - 1}, (_, i) => AVERAGE.map(x => x * (1.2 - 0.05 * i)))]);
  const a = best(t, {role: '先攻'}), b = best(t, {role: '後攻'});
  assert.deepEqual(a.order, b.order);
  assert.equal(a.runs, b.runs);
  const c = best(t, {role: '先攻', rule: 'hardStop'}), d = best(t, {role: '後攻', rule: 'hardStop'});
  assert.ok(c.runs > d.runs + SAME, 'the side batting last loses part of its last half-inning');
});
