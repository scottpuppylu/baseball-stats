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

// R72 (WO-20 批 2, R1 corrected 12/19, R3, R4): radarPrLabel left with the PR labels; the radar scale is tested here.
test('radar scale (R1/R3/R4): centred on the team average, symmetric half-width, outer ring clamp, history then min/max', () => {
  const R = require('../ui-dataviz.js');
  const pool = [.10, .20, .30, .40, .50, .60];
  const sc = R.axisScale(.30, pool, [], pool);
  assert.equal(sc.source, 'pool');
  const q05 = R.quantile(pool, .05), q95 = R.quantile(pool, .95);
  assert.ok(Math.abs(sc.hw - Math.max(.30 - q05, q95 - .30)) < 1e-12, 'half-width = max(avg - p5, p95 - avg)');
  assert.equal(R.radius(.30, sc), 50, 'team average on the middle ring');
  assert.equal(R.radius(5, sc), 100, 'beyond the outer end stays on the outer ring');
  assert.ok(Math.abs((R.radius(.30 + sc.hw / 2, sc) - 50) - (50 - R.radius(.30 - sc.hw / 2, sc))) < 1e-9, 'one straight scale both sides');
  assert.ok(Math.abs(R.radius(0, sc) - (50 + 50 * (0 - .30) / sc.hw)) < 1e-9, 'below the inner end keeps its proportion (not pulled to the centre)');
  assert.equal(R.radius(.20, sc, true), 100 - R.radius(.20, sc), 'lower-is-better turns the axis round');
  assert.equal(R.axisScale(.3, [.2, .4], [.1, .2, .3, .4, .5], []).source, 'history', 'under 5 qualified -> history pool');
  const mm = R.axisScale(.3, [.2, .4], [.1], [.2, .25, .4]);
  assert.equal(mm.source, 'minmax'); assert.ok(Math.abs(mm.hw - .1) < 1e-12, 'min / max made symmetric');
  assert.ok(Math.abs(R.weightedAvg([{v: .5, w: 10}, {v: .2, w: 30}]) - .275) < 1e-12, 'PA-weighted team average');
  assert.equal(R.radarMin([50, 80]), 0); assert.ok(R.radarMin([50, -4]) < -4, 'a point under the inner end lowers the centre');
});

test('wobaPlusText: integer of woba_idx; PA 0 or missing -> —', () => {
  const f = fn('wobaPlusText');
  assert.equal(f({pa: 12, woba_idx: 87.4}), '87');
  assert.equal(f({pa: 12, woba_idx: 120.5}), '121');
  assert.equal(f({pa: 0, woba_idx: 100}), '—');
  assert.equal(f({pa: 5, woba_idx: NaN}), '—');
  assert.ok(src.includes("const WOBA_PLUS_SUB = '100＝隊平均'")); // WO-31 G2 / PO-153: no 「120＝…」 example
});

test('PO-314: the 三振率 axis shows the strikeout rate itself (K 2, PA 17 -> 11.8%)', () => {
  const line = name => src.match(new RegExp(`const ${name} = ([^\\n]*);`))[1];
  const pct = new Function(`return ${line('radarPct')}`)(), nameOf = new Function(`return ${line('radarName')}`)();
  const f = fn('radarRawText', ['StatsCore', S], ['radarPct', pct]);
  const axis = S.RADAR_AXES.find(a => a.field === 'k_pct');
  assert.equal(axis.label, '三振率');
  assert.equal(f({pa: 17, k: 2}, axis), '11.8%'); // R72 WO-52: one decimal, as on the bars beside the radar (was 12%)
  assert.equal(pct(0.13), '13%');
  assert.deepEqual(S.RADAR_AXES.map(nameOf), ['長打力', '場內安打率', '保送率', '三振率'], 'WO-52: the walk axis has the name the bars use');
  const iso = S.RADAR_AXES.find(a => a.field === 'iso');
  assert.equal(f({pa: 17, iso: 0.25}, iso), '.250');
  assert.equal(f({pa: 17, iso: null}, iso), '無資料');
});

// R72 (WO-58, PO-443: 「一下低的好一下高的好」): a bar's length is how good, never how big, so no row has to say which way is good.
test('WO-58: in a two-player comparison the longer bar is always the better one', () => {
  const f = fn('flDumbbell', ['statMissing', v => v === null || v === undefined || !Number.isFinite(Number(v))]);
  const row = o => f([{label: '率', team: .2, fmt: v => `${Math.round(v * 100)}%`, ...o}], 'A', 'B');
  const w = html => [...html.matchAll(/width:([\d.]+)%/g)].map(m => Number(m[1]));
  assert.deepEqual(w(row({a: .1, b: .4, low: true})), [100, 25], 'fewer is better: the lower number fills its side');
  assert.deepEqual(w(row({a: .1, b: .4})), [25, 100], 'more is better');
  assert.deepEqual(w(row({a: .3, b: .3, low: true})), [100, 100], 'a tie: both full');
  const zero = w(row({a: 0, b: .3, low: true})); assert.ok(zero[0] === 100 && zero[1] > 0 && zero[1] < 10, `none allowed against some ${zero}`);
  assert.deepEqual(w(row({a: 0, b: 0, low: true})), [100, 100]);
  assert.equal(w(row({a: null, b: .3, low: true}))[0], 0, 'no number, no bar');
  for (const o of [{a: .1, b: .4, low: true}, {a: .1, b: .4}]) { assert.match(row(o), /長條長的比較好/); assert.doesNotMatch(row(o), /越[高低]越好|behind/); }
  assert.match(row({a: .1, b: .4, low: true}), /aria-label="[^"]*A 比較好/); assert.match(row({a: .1, b: .4}), /aria-label="[^"]*B 比較好/);
  assert.doesNotMatch(row({a: .301, b: .302}), /比較好"/, 'equal shown numbers name nobody');
});

test('radar axis labels are the plain four (item 3)', () => {
  assert.deepEqual(S.RADAR_AXES.map(a => a.label), ['長打力', '場內安打率', '選球', '三振率']);
});

// R72 (WO-29, PO-383, 12/25: a small sample still gets a result): every row names the leader and the gap; overlapping ranges no
// longer read 差不多. A neutral row still never takes a colour (wo28-g3-code D-3).
// R72 (WO-58, PO-443): the better one 「領先」, whichever way the number runs; 高 stays for rows with no good or bad.
test('compareLead: every row says who leads and by how much; only equal shown numbers read the same', () => {
  const neutral = src.match(/const NEUTRAL_METRICS = Object\.freeze\((\[[^\]]*\])\)/);
  assert.ok(neutral);
  const NEUTRAL_METRICS = JSON.parse(neutral[1].replace(/'/g, '"'));
  for (const k of ['ld_pct', 'gb_pct', 'fb_pct', 'pu_pct', 'pull_pct', 'cent_pct', 'oppo_pct', 'babip']) assert.ok(NEUTRAL_METRICS.includes(k), k);
  const f = (...a) => ({...fn('compareLead')(...a)}), r3 = v => v.toFixed(3).replace(/^0/, '');
  assert.deepEqual(f({key: 'avg', fmt: r3}, 0.5, 0.3), {lead: 'a', text: '領先 .200'});
  assert.deepEqual(f({key: 'avg', fmt: r3}, 0.3, 0.5), {lead: 'b', text: '領先 .200'});
  assert.deepEqual(f({key: 'avg', fmt: r3}, 0.5, 0.48), {lead: 'a', text: '領先 .020'}, 'a small gap is still a gap (was 差不多)');
  assert.deepEqual(f({key: 'avg', fmt: r3}, 0.5001, 0.5002), {lead: 'same', text: '一樣'}, 'the shown numbers decide');
  assert.deepEqual(f({key: 'k_pct', fmt: r3, lowerBetter: true}, 0.1, 0.3), {lead: 'a', text: '領先 .200'}, 'fewer strikeouts lead');
  assert.deepEqual(f({key: 'gb_pct', fmt: r3, neutral: true, lowerBetter: true}, 0.1, 0.3), {lead: 'b', text: '高 .200'}, 'neutral: the higher one');
});

// R72 (WO-29, PO-383, 12/25: a small sample still gets a result): from 4 people on r is given (10 before); under 4 it cannot be computed.
test('correlationText: r from 4 people on with its Fisher-z 95% range and a strength word', () => {
  const f = fn('correlationText');
  assert.equal(f(0.9, 3), '只有 3 人，算不出關係');
  assert.equal(f(null, 12), '只有 12 人，算不出關係');
  assert.match(f(0.9, 8), /^r＝0\.90，關係很明顯（只有 8 人/);
  // r .80, n 12: z = 1.0986, se = 1/3 -> tanh(0.4453) .42, tanh(1.7519) .94
  // R72 (WO-28 G3 fix1, LAYMAN_R1 §14-2): a strength word after r and one sentence on what r means (same numbers).
  // R72 (WO-28 G3 fix2, LAYMAN_R2 §14-2): the range is named (真正的 r) and its weaker end gets a strength word.
  assert.equal(f(0.8, 12), 'r＝0.80，關係很明顯（只有 12 人，真正的 r 大約在 0.42～0.94 之間，較弱的一端算「有一些關係」）。r 越接近 1，兩項越常一起高、一起低');
  assert.match(f(0.97, 12), /之間，整段都算關係很明顯）/);
  const weak = f(0.2, 12);
  assert.match(weak, /^r＝0\.20，關係很弱（只有 12 人，真正的 r 大約在 −0\.\d\d～0\.\d\d 之間/);
  assert.doesNotMatch(weak + f(-0.9, 20), /人數還不夠|看不出/);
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
  assert.match(A.prRowHtml({key: 'avg', state: 'unranked', pa: 12, need: 20}), /12 打席/);
  assert.match(A.prRowHtml({key: 'avg', state: 'small-pool'}), /—/);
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

test('item 4: a share below the ball-in-play thresholds is shown with its count', () => {
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app-stats.js'), 'utf8');
  assert.match(src, /function ballCount\(n\)/);
  assert.doesNotMatch(src, /accumText|rateShort|typeShort/);
});

test('player-health sentences are descriptive counts, no advice', () => {
  assert.equal(H.tendencyText({known: 0, unknown: 0}), '還沒有擊球落點。');
  assert.equal(H.tendencyText({known: 9, unknown: 1, pull: 5, cent: 3, oppo: 1}), '本期拉 5／中 3／推 1 球。');
  assert.equal(H.fieldAdvice({left: 0, center: 0, right: 0}), '還沒有球場落點。');
  assert.equal(H.fieldAdvice({left: 1, center: 2, right: 7}), '實際落點：左 1／中 2／右 7 球，偏向右邊。');
  assert.equal(H.fieldAdvice({left: 3, center: 3, right: 3}), '實際落點：左 3／中 3／右 3 球。');
});
