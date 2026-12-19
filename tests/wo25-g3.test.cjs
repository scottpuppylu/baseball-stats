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

// ---- G3 item 5 (PO-108): glossary cards carry a closed before/after block and their numbers are locked to code constants.
const TH = require('../stats-thresholds.js');
const CARD_SPLIT = '<div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1.5 shadow-sm';
function glossaryCards() {
  const html = read('index.html');
  return html.split(CARD_SPLIT).slice(1).map(h => {
    const m = h.match(/<span class="font-bold text-white text-sm">([^<]+)<\/span>/);
    return {title: m ? m[1].trim() : '', html: h};
  });
}
const card = t => { const c = glossaryCards().find(x => x.title === t); assert.ok(c, `glossary card ${t}`); return c.html; };
const blockOf = h => { const m = h.match(/<details class="fl-algo" data-algo-change>[^]*?<\/details>/); assert.ok(m, 'algo block'); return m[0]; };

test('G3 item 5: every WO-25 changed card has one closed before/after block with the four parts and a version line', () => {
  // R72 (WO-28 G3 fix1, LAYMAN_R1 §2-4): raw OPS card renamed 整體攻擊 (OPS) so 攻擊指數 means only the 100-based OPS+.
  const changed = ['上壘率 (OBP)', '整體攻擊 (OPS)', '場內安打率 (BABIP)', '滾飛比 (GO/AO)', '界外三振 (界外K)',
    '學年度（日期篩選）', '單場最佳打者 (MVP)', '個人診斷（觀察）', '投手可控表現與被上壘率'];
  // R72 (WO-20 G3, 總監 12/19, PO-255): the PR card is gone (no screen shows PR); its WO-25 block moved into 能力長條.
  for (const t of changed) {
    const h = card(t);
    const opens = h.match(/<details[^>]*data-algo-change[^>]*>/g) || [];
    // R72 (WO-31 G2, PO-108): a later algorithm change adds its own block after this one; the first block stays the WO-25 one.
    assert.ok(opens.length >= 1, `${t}: block`);
    for (const o of opens) assert.doesNotMatch(o,/\sopen[\s>=]/, `${t}: closed`);
    const b = blockOf(h);
    for (const part of ['改了什麼', '為什麼', '數字怎麼變', '版本：']) assert.ok(b.includes(part), `${t}: ${part}`);
    assert.ok(/版本：<\/b>(WO-25（待發版）|v\d{6}\.\d{4})/.test(b), `${t}: version`);
  }
});

test('G3 item 5: glossary numbers match the code constants (thresholds, on-base set, GO/AO, ability score, diagnosis axes)', () => {
  // titles may differ slightly; resolve by substring so the lock follows the card, not its punctuation
  const byPart = part => { const c = glossaryCards().find(x => x.title.includes(part)); assert.ok(c, part); return c.html; };
  assert.ok(byPart('BABIP').includes(`擊球滿 ${TH.batter.rateBip} 顆`), 'BABIP card: rateBip');
  assert.ok(byPart('界外K').includes(`三振滿 ${TH.batter.kSplitK} 次`), 'K split card: kSplitK');
  const pr = byPart('能力長條'); // R72 (WO-20 G3, 總監 12/19): the PR card's ranking rule moved into the ability bars card
  assert.ok(pr.includes(`滿 ${TH.batter.rankPa} 打席`), 'ability bars card: rankPa');
  const pit = byPart('投手可控');
  assert.ok(pit.includes(`${TH.pitcher.rankTbf} 位`), 'pitcher card: rankTbf');
  assert.ok(pit.includes(`累積 ${TH.gates.errorGames} 場有失誤紀錄`), 'pitcher card: errorGames');
  // on-base streak = hits + walks, exactly StatsCore.ON_BASE_RESULTS
  assert.deepEqual([...S.ON_BASE_RESULTS].sort(), ['1H', '2H', '3H', 'BB', 'HR']);
  assert.ok(byPart('(OBP)').includes('只算安打和保送'), 'OBP card: on-base set');
  // GO/AO without fly balls is "—" in the code and in the card
  assert.ok(byPart('GO/AO').includes('沒有飛球時寫「—」'));
  // ability score: 50 + 10 z, rounded to 5, clamped 20..80, reliability >= 0.5
  const abilitySrc = read('ability-card.js');
  assert.match(abilitySrc, /Math\.min\(80, Math\.max\(20, Math\.round\(\(50 \+ 10 \* z\) \/ 5\) \* 5\)\)/);
  assert.match(abilitySrc, /MIN_RELIABILITY = 0\.5;/);
  const ab = byPart('能力長條'); // R72 (WO-28 G2 item 15): 能力卡分數 card is now 能力長條（範圍帶與隊平均線）; the old score formula stays in its closed block
  for (const s of ['50 + 10 ×', '5 的倍數', '最低 20、最高 80', '實力占比滿 50%', `滿 ${TH.batter.rankPa} 打席`, 'FanGraphs']) assert.ok(ab.includes(s), `ability card: ${s}`);
  // diagnosis bars = the four radar axes ranked on shrunk values
  const D = diagnostics();
  assert.deepEqual(Object.keys(D.AXIS_SHRUNK).sort(), ['babip', 'contact', 'discipline', 'power']);
  assert.ok(byPart('個人診斷').includes('拉回全隊平均後的數值'));
  // season start: one place (09-16) and the 114 tooltip agrees
  assert.ok(read('index.html').includes('title="114學年度 (2025/09/16 - 2026/09/15)"'));
  assert.ok(!read('index.html').includes('2025/09/01'));
});

test('G3 AC-11 finding: with a season-summary row the totals card is labelled 逐場合計 (it counts single games only, item 5b)', () => {
  const src = read('team-insights.js');
  assert.match(src, /games\.length > played\.length \? `逐場合計（\$\{season\.pa\} 打席，<span style=\"white-space:nowrap\">不含年度彙總）<\/span>` : `本期全部（\$\{season\.pa\} 打席）`/);
  assert.match(src, /const season = played\.length \? statsFor\(played\.flatMap\(g => g\.logs\)\)/);
});

test('G3 director ruling: radar PR = diagnosis-bar PR (one shrunk-value source for bars, profile radar and compare radar)', () => {
  const D = diagnostics();
  const list = league().concat([player('B9', {pa: 20, ab: 19, h: 9, h2: 3, hr: 2, bb: 1, k: 0, bip: 10})]);
  const {results} = D.analyze({players: list}, null);
  const keys = S.RADAR_AXES.map(a => a.key);
  for (const r of results) {
    const p = list.find(x => x.name === r.name);
    assert.deepEqual(D.radarPrs(p, list), keys.map(k => r.scores[k]), r.name);
  }
  const src = read('app-stats.js');
  // R72 (WO-20 批 2, R1 corrected 12/19, PO-255): the two radars draw actual values against the team average, so they no
  // longer call radarPrs; both read one model (batterRadarModel). radarPrs stays the diagnosis-bar source (above).
  assert.equal((src.match(/PlayerDiagnostics\.radarPrs\(/g) || []).length, 0, 'no radar draws PR');
  assert.ok((src.match(/const radarModel = batterRadarModel\(pList\)/g) || []).length >= 2, 'profile radar and compare radar share one model');
  assert.doesNotMatch(src, /RADAR_AXES\.map\(a => getPercentile\(/, 'no percentile radar left');
});

test('G3 director ruling: the PR glossary card says radar, compare radar and bars share the shrunk-value PR', () => {
  // R72 (WO-20 G3, 總監 12/19, PO-255/264): the PR card was deleted; the ability bars card now carries the radar text and says no
  // screen shows the rank share. The old WO-20 批 2 sentence below lives on in the moved before/after block.
  assert.ok(!glossaryCards().some(c => c.title.includes('PR')), 'no PR card');
  const h = glossaryCards().find(c => c.title.includes('能力長條')).html;
  assert.ok(h.includes('網站畫面不顯示隊內名次比例'));
  // R72 (WO-20 批 2, PO-255): the radars left PR; the card now says the bars keep the shrunk-value PR and the radars draw
  // the actual values against the team average.
  // R72 (WO-20 批 2, ability card + diagnosis bars 12/19): no PR on screen anywhere; the card says so.
  // G3 round 2 戊: radar sentence baseline changed because the glossary keeps only our own metrics and no PR anywhere; the no-rank line above already says it
  assert.ok(h.includes('雷達、比較頁的重疊雷達、能力卡長條和個人診斷長條都改畫實際數字對隊平均。'));
});

test('G3 SWEEP A06: the runs-created invariant is bound to a data-gate row on complete-score games (spec item 51 stays expected-fail until then)', () => {
  assert.match(read('scripts/data-gate.cjs'), /r\('A06', '[^']+', G\.completeGames, c\.complete/);
  assert.equal(TH.gates.completeGames, 15);
});
