// WO-28 G2 batter area: display-layer helpers (PR labels, wOBA+, B45 radar raw text, neutral compare rows,
// Fisher-z correlation text, PR rows of the ability card, player-health sentences). Synthetic players only.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../stats-core.js');
const A = require('../ability-card.js');
const H = require('../player-health.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'app-stats.js'), 'utf8');
// Same extraction rule as wo28-spec: a 4-space-indented function closed by "\n    }".
function extract(name) {
  const m = src.match(new RegExp(`function ${name}\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n    \\}`));
  assert.ok(m, `${name} exists`);
  return m;
}
const fn = (name, ...scope) => {
  const m = extract(name);
  return new Function(...scope.map(s => s[0]), `return function(${m[1]}) {${m[2]}\n}`)(...scope.map(s => s[1]));
};

test('radarPrLabel: PR n rounded, — for null / undefined / NaN', () => {
  const f = fn('radarPrLabel');
  assert.equal(f(74.6), 'PR 75');
  assert.equal(f(0), 'PR 0');
  assert.equal(f(null), '—');
  assert.equal(f(undefined), '—');
  assert.equal(f(NaN), '—');
});

test('wobaPlusText: integer of woba_idx; PA 0 or missing -> —', () => {
  const f = fn('wobaPlusText');
  assert.equal(f({pa: 12, woba_idx: 87.4}), '87');
  assert.equal(f({pa: 12, woba_idx: 120.5}), '121');
  assert.equal(f({pa: 0, woba_idx: 100}), '—');
  assert.equal(f({pa: 5, woba_idx: NaN}), '—');
  assert.ok(src.includes("const WOBA_PLUS_SUB = '100＝隊平均'")); // WO-31 G2 / PO-153: no 「120＝…」 example
});

test('B45: radar detail layer reads 避免三振 in the axis direction (K 2, PA 17 -> 88%)', () => {
  const f = fn('radarRawText', ['StatsCore', S]);
  const axis = S.RADAR_AXES.find(a => a.field === 'k_pct');
  assert.equal(axis.label, '避免三振');
  assert.equal(f({pa: 17, k: 2}, axis), '88%');
  const iso = S.RADAR_AXES.find(a => a.field === 'iso');
  assert.equal(f({pa: 17, iso: 0.25}, iso), '.250');
  assert.equal(f({pa: 17, iso: null}, iso), '無資料');
});

test('radar axis labels are the plain four (item 3)', () => {
  assert.deepEqual(S.RADAR_AXES.map(a => a.label), ['長打力', '打進場變安打', '選球', '避免三振']);
});

test('compareVerdict: neutral rows never get a badge; overlapping ranges read same', () => {
  const neutral = src.match(/const NEUTRAL_METRICS = Object\.freeze\((\[[^\]]*\])\)/);
  assert.ok(neutral);
  const NEUTRAL_METRICS = JSON.parse(neutral[1].replace(/'/g, '"'));
  for (const k of ['ld_pct', 'gb_pct', 'fb_pct', 'pu_pct', 'pull_pct', 'cent_pct', 'oppo_pct', 'babip']) assert.ok(NEUTRAL_METRICS.includes(k), k);
  const f = fn('compareVerdict', ['NEUTRAL_METRICS', NEUTRAL_METRICS], ['AbilityCard', A]);
  const hi = {raw: 0.5, estimate: 0.5, range: [0.45, 0.55]}, lo = {raw: 0.3, estimate: 0.3, range: [0.25, 0.35]};
  const mid = {raw: 0.48, estimate: 0.48, range: [0.40, 0.52]};
  assert.equal(f({key: 'gb_pct', range: 'gb'}, hi, lo), 'none');
  assert.equal(f({key: 'avg', neutral: true, range: 'avg'}, hi, lo), 'none');
  assert.equal(f({key: 'avg', range: 'avg'}, hi, lo), 'a');
  assert.equal(f({key: 'avg', range: 'avg'}, lo, hi), 'b');
  assert.equal(f({key: 'avg', range: 'avg'}, hi, mid), 'same');
  assert.equal(f({key: 'avg', range: 'avg'}, null, lo), 'none');
});

test('correlationText: n < 10 says too few; otherwise Fisher-z 95% range, crossing 0 says cannot tell', () => {
  const f = fn('correlationText');
  assert.equal(f(0.9, 8), '人數太少（8 人），看不出關係');
  assert.equal(f(null, 12), '人數太少（12 人），看不出關係');
  // r .80, n 12: z = 1.0986, se = 1/3 -> tanh(0.4453) .42, tanh(1.7519) .94
  // R72 (WO-28 G3 fix1, LAYMAN_R1 §14-2): a strength word after r and one sentence on what r means (same numbers).
  // R72 (WO-28 G3 fix2, LAYMAN_R2 §14-2): the range is named (真正的 r) and its weaker end gets a strength word.
  assert.equal(f(0.8, 12), 'r＝0.80，關係很明顯（只有 12 人，真正的 r 大約在 0.42～0.94 之間，較弱的一端算「有一些關係」）。r 越接近 1，兩項越常一起高、一起低');
  assert.match(f(0.97, 12), /之間，整段都算關係很明顯）/);
  const weak = f(0.2, 12);
  assert.match(weak, /大約在 −0\.\d\d～0\.\d\d 之間）；人數還不夠，看不出有沒有關係$/);
  assert.doesNotMatch(f(-0.9, 20), /人數還不夠/);
});

test('prSummary: unranked / small pool / ranked with D2 range ends and D4 team-average PR', () => {
  const it = {raw: 0.4, estimate: 0.4, range: [0.3, 0.5]};
  assert.equal(A.prSummary(S, it, [0.1, 0.2], 0.3, false).state, 'unranked');
  assert.equal(A.prSummary(S, it, [0.1, 0.2], 0.3, true).state, 'small-pool');
  assert.equal(A.prSummary(S, {raw: null, estimate: null}, [0.1], 0.3, true).state, 'no-data');
  const others = [0.1, 0.2, 0.25, 0.35, 0.45, 0.55, 0.6];
  const r = A.prSummary(S, it, others, 0.35, true);
  assert.equal(r.state, 'ranked');
  assert.ok(r.pr > 0 && r.pr < 100);
  assert.ok(r.prRange[0] <= r.pr && r.pr <= r.prRange[1], 'own PR sits inside its range');
  assert.ok(Number.isFinite(r.teamPr) && r.teamPr !== 50, 'team line at the real team-average PR, not fixed at 50');
  // lower is better flips the order
  const k = A.prSummary(S, {raw: 0.1, estimate: 0.1, range: [0.05, 0.15], lowerIsBetter: true}, [0.2, 0.25, 0.3, 0.35, 0.4, 0.45], 0.3, true);
  assert.ok(k.pr > 80);
});

test('prRowHtml: ranked row has band + team line + 贏過隊上 x 成; other states use plain words', () => {
  const html = A.prRowHtml({key: 'woba', state: 'ranked', pr: 64, prRange: [42, 81], teamPr: 47});
  assert.match(html, /data-ability-row="woba"/);
  assert.match(html, /綜合打擊/);
  assert.match(html, /贏過隊上 <b class="pr-num">6<\/b> 成的人/);
  assert.match(html, /data-pr-range="42-81"/);
  assert.match(html, /data-team-avg="47"/);
  assert.match(html, /（大約 4～8 成）/);
  assert.match(A.prRowHtml({key: 'avg', state: 'unranked', pa: 12, need: 20}), /還沒排（12／20 打席）/);
  assert.match(A.prRowHtml({key: 'avg', state: 'small-pool'}), /先不比/);
  assert.match(A.prRowHtml({key: 'avg', state: 'no-data'}), /無資料/);
  assert.doesNotMatch(html + A.prRowHtml({key: 'k_pct', state: 'ranked', pr: 10}), /能力分|信度|PR \d/);
  assert.match(A.prRowHtml({key: 'x<y', label: '<b>', state: 'no-data'}), /&lt;b&gt;/);
});

test('ability-card.js shows no score words and keeps 綜合打擊 first', () => {
  const ac = fs.readFileSync(path.join(__dirname, '..', 'ability-card.js'), 'utf8');
  assert.doesNotMatch(ac, /能力分|信度|來自實力/);
  assert.equal(A.PR_ORDER[0], 'woba');
  assert.equal(A.PLAIN_LABELS.woba, '綜合打擊');
});

test('item 4: collapse text below the ball-in-play thresholds', () => {
  const f = fn('accumText');
  assert.equal(f(22, 25, ' 顆有型態的擊球'), '資料累積中（目前 22／需要 25 顆有型態的擊球）');
  assert.equal(f(undefined, 50), '資料累積中（目前 0／需要 50）');
});

test('player-health sentences are descriptive counts, no advice', () => {
  assert.equal(H.tendencyText({known: 0, unknown: 0}), '還沒有擊球落點。');
  assert.equal(H.tendencyText({known: 9, unknown: 1, pull: 5, cent: 3, oppo: 1}), '本期拉 5／中 3／推 1 球。');
  assert.equal(H.fieldAdvice({left: 0, center: 0, right: 0}), '還沒有球場落點。');
  assert.equal(H.fieldAdvice({left: 1, center: 2, right: 7}), '實際落點：左 1／中 2／右 7 球，偏向右邊。');
  assert.equal(H.fieldAdvice({left: 3, center: 3, right: 3}), '實際落點：左 3／中 3／右 3 球。');
});
