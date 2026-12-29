// WO-24 G2: guards for what G2 built on top of the G1 spec tests (tests/wo24-spec.test.cjs).
// Players are codes (P01...), never names.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const W = require('../stats-weights.js');
const LM = require('../lineup-model.js');
const AC = require('../ability-card.js');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// MLB 2013 per-PA rates, the same table as the G32 spec test.
const PA = 185092, OUTS = 166070 - 42093 - 36710;
const MLB_2013_RATES = {bb: 16176 / PA, s1: 28438 / PA, s2: 8222 / PA, s3: 772 / PA, hr: 4661 / PA, k: 36710 / PA,
  go: 0.44 * OUTS / PA, fo: (0.44 * OUTS + 1213) / PA, po: 0.12 * OUTS / PA};

test('director ruling 9: DP comes from the Markov chain with MLB 2013 rates (-0.485, rounded to -0.5)', () => {
  const w = W.markovLinearWeights(MLB_2013_RATES, LM.ADVANCE);
  assert.ok(Math.abs(w.dp - -0.485) < 0.01, `dp ${w.dp}`);
  assert.equal(Math.round(w.dp * 10) / 10, W.CURRENT.values.dp);
  assert.equal(W.CURRENT.values.sf, 0.15, 'ruling 9: SF = 0.15');
});

test('ruling 1: the current version is the borrowed MLB 2013 one and the page shows its version line', () => {
  assert.equal(W.CURRENT.version, 'borrowed-mlb2013');
  assert.equal(W.CURRENT.borrowed, true);
  const html = read('index.html');
  assert.ok(html.includes(W.versionText()), `page footer shows ${W.versionText()}`);
  assert.ok(html.includes('<script src="stats-weights.js"></script>'), 'the page loads stats-weights.js');
  assert.ok(html.indexOf('stats-weights.js') < html.indexOf('team-insights.js'), 'weights load before the MVP code');
  // R72 (WO-24 G3, PO-111c plain wording): was 「借用 MLB 比例；本隊完整比分僅 5 場，不足以自推」; same facts, plain words.
  assert.match(html, /借用大聯盟的比例，因為本隊總比分和每局比分對得上的比賽只有 5 場，不夠自己算/);
});

test('item 8: pitcher controllable figures are numbers + range + sample only, with 資料累積中 for missing data', () => {
  const src = read('app-pitching.js').replace(/\r\n/g, '\n');
  const start = src.indexOf('    function pitcherControllable(');
  const end = src.indexOf('\n    }', start);
  assert.ok(start >= 0 && end > start, 'pitcherControllable in app-pitching.js');
  const ctx = vm.createContext({StatsWeights: W, AbilityCard: AC, Math, Number});
  vm.runInContext(src.slice(start, end + 6), ctx);
  const c = ctx.pitcherControllable({tbf: 40, bb: 6, k_swing: 3, k_foul: 1, k_unc: 1});
  assert.equal(c.bf, 40);
  assert.equal(c.bbRate, 6 / 40);
  assert.equal(c.kRate, 5 / 40);
  assert.ok(c.bbRange[0] < c.bbRate && c.bbRate < c.bbRange[1], 'BB range around the rate');
  assert.ok(Math.abs(c.walkRunsPerBf - 6 / 40 * 0.69 / 1.2) < 1e-12, 'walk runs follow the weights version');
  assert.ok(!('xbh' in c), 'R72 (WO-28 PO-125): the 被長打 field is gone');
  assert.equal(c.ourErrors, null);
  assert.equal(c.weights, W.versionText());
  const none = ctx.pitcherControllable({tbf: 0});
  assert.equal(none.bbRate, null);
  assert.equal(none.walkRunsRange, null);
  assert.ok(!/score|grade|評分/.test(Object.keys(c).join(',')), 'no score field');
  // R72: the card itself (WO-28 B40 replaced it with the one-number overview + detail layer; PO-122 wording 資料累積中).
  assert.match(src, /data-pitcher-main/);
  assert.doesNotMatch(src, /資料累積中/); // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
});

test('MVP image and game analysis carry the new award name, co-MVPs and the team-average label', () => {
  const ti = read('team-insights.js');
  assert.ok(!ti.includes('GAME MVP') && !ti.includes('MVP 指數'), 'old image labels gone');
  assert.match(ti, /並列 \$\{mvp\.tied\.length\} 人/);
  // R72 WO-28 G3 (D-07, NUMBER_INVENTORY 153): the baseline label is no longer drawn on the image or written in the game
  // analysis; 「以隊平均為基準」 is explained in the MVP glossary card (tests/wo24-glossary.test.cjs checks it there).
  assert.doesNotMatch(ti, /\? '以隊平均為基準'/);
  const ga = read('game-analysis.js');
  assert.match(ga, /單場最佳打者（MVP）/);
  assert.doesNotMatch(ga, /（以隊平均為基準）/); // R72 WO-28 G3: was assert.match(ga, /以隊平均為基準/)
});

test('ruling 7 / PO-99: the legacy lineup keeps its inputs as hidden fields; no page shows them', () => {
  const lineup = read('app-lineup.js');
  assert.match(lineup, /a\.lineup_disc/);
  assert.match(lineup, /a\.lineup_xwoba \|\| a\.woba/);
  const html = read('index.html');
  for (const f of ['lineup_disc', 'lineup_xwoba']) assert.ok(!html.includes(f), `${f} is not in the page markup`);
  for (const f of ['app-stats.js', 'app-pitching.js', 'player-diagnostics.js', 'team-insights.js']) {
    const text = read(f);
    assert.ok(!/\$\{[^}]*lineup_(disc|xwoba)/.test(text), `${f} never renders a lineup_* field`);
  }
});
