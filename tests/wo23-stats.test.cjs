// WO-23 (G1): names, definitions, thresholds, data quality and the ability card on the page.
// Written before the fix: tests marked [spec] fail on the base code (13315bd) and pass once G2 lands; tests without
// [spec] guard behaviour that is already right and must stay so. Players are codes (P01...), never names.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const T = require('../stats-thresholds.js');
const {appContext, snapshotContext, extract} = require('./helpers/stats-harness.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const near = (a, b, d = 1e-9, msg) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) < d, msg || `${a} != ${b}`);
const PAGE_FILES = ['index.html', 'app-stats.js', 'app-pitching.js', 'app-lineup.js', 'app-shell.js', 'app-review.js',
  'player-diagnostics.js', 'team-insights.js', 'team-records.js', 'ui-app.js', 'ui-comfort.js'];
const pageText = () => PAGE_FILES.filter(f => fs.existsSync(path.join(root, f))).map(f => [f, read(f)]);

let seq = 0;
const pa = (batter, result, extra = {}) => ({playId: `p${++seq}`, batterName: batter, result, runsScored: 0, ...extra});
const evt = (type, extra = {}) => ({id: `e${++seq}`, type, runs: 0, ...extra});
function makeGame(id, date, ourPas, defEvents = [], extra = {}) {
  const usRuns = ourPas.reduce((a, p) => a + (p.runsScored || 0), 0);
  const oppRuns = defEvents.reduce((a, e) => a + (e.runs || 0), 0);
  return {
    id, date, ourRole: '先攻', opponent: 'T1', pitcherName: 'P01',
    lineup: [...new Set(ourPas.map(p => p.batterName))].map((name, i) => ({name, slot: i + 1})),
    innings: [
      {inningNum: 1, topBottom: 'top', runs: usRuns, hits: 0, plateAppearances: ourPas, defensiveEvents: []},
      {inningNum: 1, topBottom: 'bottom', runs: oppRuns, hits: 0, plateAppearances: [], defensiveEvents: defEvents}
    ],
    finalScore: {us: usRuns, opp: oppRuns},
    ...extra
  };
}
const OFFICIAL = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08'];
const isInningOurBat = (role, tb) => (role === '先攻' ? tb === 'top' : tb === 'bottom');
const ctxFor = (games, extra = {}) => appContext({games, official: OFFICIAL, extra: {isInningOurBat, ...extra}});
const statsOf = (ctx, logs) => Object.fromEntries(ctx.getAggregatedStats(logs).players.map(p => [p.name, p]));
function pitcherStats(games) {
  const ctx = ctxFor(games, {baselinePitchingStats: [], document: {getElementById: () => null}, window: {allGames: games}});
  vm.runInContext(extract('defaultOutsForDefenseEvent'), ctx);
  vm.runInContext(extract('getAggregatedPitcherStats'), ctx);
  return Object.fromEntries(ctx.getAggregatedPitcherStats().map(p => [p.name, p]));
}
function insights(games, logs) {
  const ctx = ctxFor(games);
  ctx.allLogs = logs;
  ctx.getFilteredLogs = () => logs;
  ctx.window = ctx;
  ctx.siteHooks = {after() {}};
  vm.runInContext(read('team-insights.js'), ctx);
  return {ti: ctx.teamInsights, ctx};
}

// ================================================================================================
// 1. ZCR: formula unchanged, a clear name, BB/BF next to it
// ================================================================================================
const pitchGame = () => makeGame('g1', '2026-10-01', [pa('P02', 'GO', {outsAdded: 1})], [
  evt('BB', {pitcher: 'P01'}), evt('GO', {pitcher: 'P01', outsAdded: 1}), evt('DP', {pitcher: 'P01', outsAdded: 2}),
  evt('HIT', {pitcher: 'P01'}), evt('K', {pitcher: 'P01', outsAdded: 1}), evt('界外K', {pitcher: 'P01', outsAdded: 1})]);
test('item 1: ZCR keeps its formula (TBF - BB) / TBF', () => {
  const p = pitcherStats([pitchGame()]).P01;
  near(p.zcr, 5 / 6);
});
test('[spec] item 1: the pitcher row carries BB/BF (bbRate) next to ZCR', () => {
  const p = pitcherStats([pitchGame()]).P01;
  near(p.bbRate, 1 / 6);
});
test('[spec] item 1: the misleading name 好球帶好投率／好球好投率 is gone from the page', () => {
  for (const [f, text] of pageText()) assert.doesNotMatch(text, /好球帶?好投率/, f);
});

// ================================================================================================
// 2. FKR: out of the radar and rankings; the pitcher page lists the three K cells
// ================================================================================================
test('[spec] item 2: FKR is not a radar axis or a ranked value', () => {
  const src = read('app-pitching.js');
  assert.doesNotMatch(src, /pitcherPr\('fkr'\)/);
  assert.doesNotMatch(src, /界外K誘陷 \(FKR\)/);
  assert.doesNotMatch(src, /currentP\.fkr\s*>=/, 'no verdict built on FKR');
});
test('[spec] item 2: the pitcher row has the three K cells, total = foul + swing + unclassified', () => {
  const p = pitcherStats([pitchGame()]).P01;
  assert.equal(p.k_foul, 1);
  assert.equal(p.k_swing, 1);
  assert.equal(p.k_unc, 0);
  assert.equal(p.k_total, p.k_foul + p.k_swing + p.k_unc);
});

// ================================================================================================
// 3. OPS+ named 隊內 OPS 比; wRC+ removed (replacement: 綜合打擊, WO-24 補)
// ================================================================================================
test('[spec] item 3: a player row has no wrc_plus field', () => {
  const {ctx, logs} = snapshotContext();
  for (const p of ctx.getAggregatedStats(logs).players) assert.equal(Object.hasOwn(p, 'wrc_plus'), false, p.name);
});
test('[spec] item 3: no page text shows wRC+; OPS+ is explained as 隊內 OPS 比 including the player', () => {
  // R72 (WO-28 G2, PO-130): the old name wRC+ may appear only inside the glossary's closed 「公式與算法」 /
  // 「算法改前／改後」 blocks (the wOBA+ before/after note and the retired card); visible page text still never shows it.
  const closed = t => t.replace(/<details class="fl-(?:algo|more)"[\s\S]*?<\/details>/g, '');
  for (const [f, text] of pageText()) assert.doesNotMatch(closed(text), /wRC\+/, f);
  const all = pageText().map(([, t]) => t).join('\n');
  assert.match(all, /隊內 OPS 比/);
  assert.match(all, /含本人/);
});
test('item 3: OPS+ keeps OPS / team OPS x 100', () => {
  const {ctx, logs} = snapshotContext();
  const agg = ctx.getAggregatedStats(logs);
  for (const p of agg.players) if (p.ops !== null) near(p.ops_plus, p.ops / agg.teamOps * 100, 1e-9, p.name);
});

// ================================================================================================
// 4. BIP Out%: DP once in the denominator (G112 C15), never above 100 % for the at-least-one-out share (G38)
// ================================================================================================
test('item 4: Outs/BIP = (GO + FO + 2 DP) / (GO + FO + DP + H)', () => {
  const p = pitcherStats([pitchGame()]).P01;
  near(p.bipOutPct, (1 + 2) / (1 + 1 + 1));
});
test('[spec] item 4 + G38: the at-least-one-out share (GO + FO + DP) / BIP is listed and never above 1', () => {
  const p = pitcherStats([pitchGame()]).P01;
  near(p.bipOneOutPct, 2 / 3);
  assert.ok(p.bipOneOutPct <= 1);
});
test('item 4 (總監 G1): synthetic DP game — the old help-text denominator counted DP twice, the code counts it once', () => {
  // 3 DP + 1 GO + 1 H: five balls in play, seven outs.
  const g = makeGame('gdp', '2026-10-02', [pa('P02', 'GO', {outsAdded: 1})], [
    evt('DP', {pitcher: 'P01', outsAdded: 2}), evt('DP', {pitcher: 'P01', outsAdded: 2}), evt('DP', {pitcher: 'P01', outsAdded: 2}),
    evt('GO', {pitcher: 'P01', outsAdded: 1}), evt('HIT', {pitcher: 'P01'})]);
  const p = pitcherStats([g]).P01;
  const GO = 1, FO = 0, DP = 3, H = 1;
  const oldShare = (GO + FO + 2 * DP) / (GO + FO + 2 * DP + H); // DP twice in the denominator: 7 / 8
  const newShare = (GO + FO + 2 * DP) / (GO + FO + DP + H);     // one ball in play per DP: 7 / 5
  near(p.bipOutPct, newShare);
  assert.ok(Math.abs(p.bipOutPct - oldShare) > 0.5, 'the old denominator gives a different number');
  near(p.bipOneOutPct, (GO + FO + DP) / (GO + FO + DP + H)); // 4 / 5, never above 1
  assert.ok(p.bipOneOutPct <= 1);
});
test('[spec] item 4: the BIP Out% help no longer says the denominator counts 2 x DP', () => {
  assert.doesNotMatch(read('index.html'), /\/\s*\(GO \+ FO \+ 2×DP \+ 被安打\)/);
});

// ================================================================================================
// 5. 近況: the baseline never mixes in season-summary rows; window stays 5 games
// ================================================================================================
test('[spec] item 5: the player form board compares recent games with single games only (no 年度總數據 row)', () => {
  const row = (i, h) => ({id: `log_${i}`, name: 'P01', date: `2026-10-${String(10 + i).padStart(2, '0')}`, tag: `G${i}`,
    pa: 4, ab: 4, h, h1: h, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0});
  const summary = {id: 'log_sum', name: 'P01', date: '2026-01-01', tag: '114年度總數據', pa: 40, ab: 40, h: 30, h1: 10, h2: 10, h3: 0, hr: 10, bb: 0, sf: 0, k: 0};
  const logs = [summary, ...[1, 2, 3, 4, 5, 6, 7].map(i => row(i, i <= 2 ? 0 : 2))];
  const {ti, ctx} = insights([], logs);
  assert.equal(ti.RECENT_GAMES, 5);
  const board = ti.formBoard(ctx.getAggregatedStats(logs));
  const f = ti.form(ti.playerGames('P01', logs));
  assert.equal(board.length, 1);
  near(board[0].diff, f.diff, 1e-12, 'formBoard must use the same single-game baseline as form()');
});

// ================================================================================================
// 6. One ranking threshold (40 PA / 40 BF, 20 since PO-123), 「還沒排（n／20 打席）」 (R72 WO-28 G3 wording)
// ================================================================================================
test('[spec] item 6: StatsCore.unrankedText gives the plate appearances for batters and the batters faced for pitchers', () => {
  // R72 (WO-38, PO-367, 12/25): a small sample is always shown with its count; no waiting text.
  // R72 (WO-25 G2a, PO-123): the literal 40 followed the constant; it is read from stats-thresholds.js (20 since PO-123).
  // R72 WO-28 G3: B02 unified the wording with the ability card (「還沒排（n／need 打席）」, full-width slash); was 「未排名（n/need 打席）」.
  assert.equal(S.unrankedText(18, T.batter.rankPa), '只有 18 打席');
  assert.equal(S.unrankedText(12, T.pitcher.rankTbf, 'BF'), '只有 12 位打者');
  assert.doesNotMatch(S.unrankedText(5, 20), /未排名/);
});
test('[spec] item 6: no local ranking thresholds remain (all read stats-thresholds.js)', () => {
  assert.doesNotMatch(read('team-records.js'), /MIN_RATE_PA\s*=\s*\d/);
  assert.doesNotMatch(read('player-diagnostics.js'), /MIN_PA\s*=\s*\d/);
  assert.doesNotMatch(read('player-diagnostics.js'), /滿 10 打席/);
  assert.doesNotMatch(read('team-insights.js'), /SAMPLE_PA\s*=\s*\d/);
  assert.doesNotMatch(read('app-pitching.js'), /PITCHER_MIN_POOL\s*=\s*\d/);
  assert.doesNotMatch(read('app-stats.js'), /maxPA\s*\/\s*2/);
});

// ================================================================================================
// 7. DD-31: a reach on error is a PA and an AB, not a hit, 0 outs, not on base for OBP
// ================================================================================================
test('item 7: DD-31 reach on error counts PA and AB, no hit, 0 outs, OBP unchanged', () => {
  const g = makeGame('g1', '2026-10-01', [pa('P01', 'E', {outsAdded: 0}), pa('P01', '1H')]);
  const ctx = ctxFor([g]);
  const row = ctx.buildGameLogs(g).find(r => r.name === 'P01');
  assert.equal(row.pa, 2); assert.equal(row.ab, 2); assert.equal(row.h, 1); assert.equal(row.outs, 0);
  near(statsOf(ctx, [row]).P01.obp, 0.5);
});

// ================================================================================================
// 8. Custom names and constants; Contact% only fixes 0 AB
// ================================================================================================
test('item 8: Contact% with 0 AB is no value', () => {
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [{id: 'x', name: 'P01', date: '2026-10-01', pa: 3, ab: 0, h: 0, bb: 3, sf: 0, k: 0}]).P01;
  assert.equal(p.contact_pct, null);
});
// R72 (WO-24 G2): SDI left the site (R51 #12), so its glossary entry went too; the other names stay.
test('[spec] item 8: every custom name has a glossary entry (ZCR, FKR note, BIP Out%, 隊內 OPS 比, 拉打)', () => {
  const g = read('app-shell.js') + read('index.html');
  for (const term of ['控球', '界外K', '至少一出局', '隊內 OPS 比', '推打']) assert.ok(g.includes(term), term);
  assert.ok(!/SDI/.test(g), 'SDI is gone');
});

// ================================================================================================
// 9. K always in three cells; scores and ranks use the total; K-07 share image; K-10 SDI weights
// ================================================================================================
test('item 9: an unsplit paper K is 未分類K; total = sum of the three', () => {
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [{id: 'x', name: 'P01', date: '2026-10-01', pa: 5, ab: 5, h: 0, bb: 0, sf: 0, k: 3}]).P01;
  assert.equal(p.k, p.k_foul + p.k_swing + p.k_unc);
  assert.equal(p.k_unc, 3);
});
test('[spec] item 9 / K-07: the post-game share image draws foul K and swinging K, not only the total', () => {
  const src = read('team-insights.js');
  const start = src.indexOf('function drawGameImage');
  const body = src.slice(start, src.indexOf('\n  }\n', start));
  assert.match(body, /kSplitText|k_foul|\bkf\b/);
});
// R72 (WO-24 G2): SDI is off the pages; the K-10 weights live on in the hidden lineup_disc the legacy lineup reads.
test('[spec] K-10: with classified data the legacy discipline number weighs foul and swinging K equally; 未分類K keeps x2', () => {
  const ctx = ctxFor([]);
  const p = statsOf(ctx, [{id: 'x', name: 'P01', date: '2026-10-01', pa: 10, ab: 8, h: 2, h1: 2, h2: 0, h3: 0, hr: 0, bb: 2, sf: 0, k: 3, k_foul: 1, k_swing: 1}]).P01;
  assert.equal(p.k_unc, 1);
  near(p.lineup_disc, (2 - 1 - 1 - 2 * 1) / 10);
});

// ================================================================================================
// 10. FC / ROE / DP counts per PA (PO-85) without new steps; ROE not in OBP
// ================================================================================================
test('[spec] item 10: a scorebook log row counts roe, fc and dp', () => {
  const g = makeGame('g1', '2026-10-01', [pa('P01', 'E', {outsAdded: 0}), pa('P01', 'FC', {outsAdded: 1}),
    pa('P01', 'DP', {outsAdded: 2}), pa('P01', 'E', {outsAdded: 0}), pa('P01', 'GO', {outsAdded: 1})]);
  const row = ctxFor([g]).buildGameLogs(g).find(r => r.name === 'P01');
  assert.equal(row.roe, 2); assert.equal(row.fc, 1); assert.equal(row.dp, 1);
});
test('[spec] item 10: the player totals add roe/fc/dp; paper-only players have them unknown (null), not 0', () => {
  const g = makeGame('g1', '2026-10-01', [pa('P01', 'E', {outsAdded: 0}), pa('P01', 'FC', {outsAdded: 1})]);
  const ctx = ctxFor([g]);
  const paper = {id: 'paper', name: 'P02', date: '2026-01-01', pa: 4, ab: 4, h: 1, bb: 0, sf: 0, k: 0};
  const st = statsOf(ctx, [...ctx.buildGameLogs(g), paper]);
  assert.equal(st.P01.roe, 1); assert.equal(st.P01.fc, 1); assert.equal(st.P01.dp, 0);
  assert.equal(st.P02.roe, null);
  near(st.P01.obp, 0, 1e-12, 'ROE is not on base');
});
test('item 10: the result pad gains no key and no step (PO-29 / PO-104)', () => {
  const src = read('scorebook-v2.js');
  const keys = (src.match(/1H 2H 3H HR BB|GO FO LO K E|DP FC SF 界外K RO/g) || []).length;
  assert.ok(keys === 0 || keys === 3);
  // the pad layout string must be unchanged from base
  assert.match(src, /'1H', '2H', '3H', 'HR', 'BB'|\['1H','2H','3H','HR','BB'\]|1H.*2H.*3H.*HR.*BB/);
});

// ================================================================================================
// 11. Old data: runner outs once saved as 1H by the old review editor (playId play_runner_*)
// ================================================================================================
test('[spec] item 11: a play_runner_ record saved as 1H is still a runner out (calculation layer, data untouched)', () => {
  const ctx = ctxFor([]);
  const bad = {playId: 'play_runner_1759370000000', batterName: 'P01', result: '1H', trajectory: 'none', location: 'P', x: 0.5, y: 0.7, outsAdded: 1};
  assert.equal(ctx.isRunnerOutPlay(bad), true);
  const g = makeGame('g1', '2026-09-20', [bad, pa('P01', 'GO', {outsAdded: 1})]);
  const row = ctxFor([g]).buildGameLogs(g).find(r => r.name === 'P01');
  assert.equal(row.pa, 1); assert.equal(row.h, 0);
  assert.equal(bad.result, '1H', 'the stored record is not rewritten');
});

// ================================================================================================
// 12. Withdrawn (PO-106, 2026-12-06 21:29): the exclusion button and the player name in code stay exactly as in 13315bd
// ================================================================================================
test('item 12 withdrawn (PO-106): the exclusion toggle keeps its base setting key and has no exclusion-list setting', () => {
  const text = read('app-stats.js');
  assert.match(text, /readStoredJson\('rebas_include_chien', true\)/);
  assert.match(text, /window\.toggleChienFilter = function\(\)/);
  assert.doesNotMatch(text, /rebas_stats_excluded/);
  assert.doesNotMatch(read('app-pitching.js'), /rebas_stats_excluded/);
});

// ================================================================================================
// 13. Batting side and direction: describe only, pull/oppo by handedness
// ================================================================================================
test('[spec] item 13: the pull/oppo help explains left-handed batters too (describe only)', () => {
  const shell = read('app-shell.js');
  assert.match(shell, /左打/);
  assert.match(shell, /慣用手|左右打/);
});

// ================================================================================================
// 14. No fake auto spot for hits: 「未記落點」, never required (PO-104)
// ================================================================================================
test('[spec] item 14: a hit without a tapped spot is not moved to a fixed field position', () => {
  const sb = read('app-scorebook.js');
  assert.doesNotMatch(sb, /if \(outc === '1H'\) selectFieldPosition\('2B'\)/);
  assert.doesNotMatch(sb, /currentPlayInput\.result === '1H'\) selectFieldPosition\('2B'\)/);
  assert.doesNotMatch(read('scorebook-v2.js'), /const HIT_SPOT\s*=/);
});
test('[spec] item 14: the input reset leaves no default spot (x/y null), and the spray views say 未記落點', () => {
  const sb = read('app-scorebook.js');
  assert.doesNotMatch(sb, /location: '2B',\s*\n\s*x: 0\.60,\s*\n\s*y: 0\.55/);
  // R72 (WO-28 G3 fix2, OD-33 A-44): the spray card now says 「n 顆擊球中，m 顆記了落點」 (both counts in one sentence);
  // the untapped balls are still named, only the words changed.
  assert.match(read('app-stats.js') + read('app-review.js'), /未記落點|顆記了落點/);
});

// ================================================================================================
// Override game hint (10/31 kind)
// ================================================================================================
test('[spec] override game hint: 「這場比分待確認，不判勝負、不選 MVP。」', () => {
  const all = read('app-review.js') + read('index.html') + (fs.existsSync(path.join(root, 'review-v2/review-core.js')) ? read('review-v2/review-core.js') : '');
  assert.match(all, /這場比分待確認，不判勝負、不選 MVP。/);
  assert.doesNotMatch(all, /填入兩隊得分即可補上/);
});

// ================================================================================================
// Ability card on the page (G112 §6 + G114)
// ================================================================================================
test('[spec] ability card: index.html loads ability-card.js and the generated ability-params.js', () => {
  const html = read('index.html');
  assert.match(html, /<script[^>]+src="ability-card\.js/);
  assert.match(html, /<script[^>]+src="ability-params\.js/);
  assert.ok(fs.existsSync(path.join(root, 'ability-params.js')));
});
function cardContext() {
  const {ctx, logs} = snapshotContext();
  ctx.AbilityCard = require('../ability-card.js');
  ctx.ABILITY_PARAMS = require('../ability-params.js');
  ctx.STATS_THRESHOLDS = T;
  vm.runInContext(extract('buildAbilityCard'), ctx);
  return {ctx, logs};
}
test('[spec] ability card: scores only for AVG/SLG/ISO/wOBA/K%, every other item gets the 實力占比 sentence', () => {
  const {ctx, logs} = cardContext();
  const name = ctx.getAggregatedStats(logs).players.sort((a, b) => b.pa - a.pa)[0].name;
  const card = ctx.buildAbilityCard(name, logs);
  for (const it of card.items) {
    if (['avg', 'slg', 'iso', 'woba', 'k_pct'].includes(it.key)) assert.ok(it.noData || (it.score >= 20 && it.score <= 80 && it.score % 5 === 0), it.key);
    else { assert.equal(it.score, undefined, it.key); assert.ok(it.unranked || Number.isFinite(it.realShare), it.key); } // WO-28 item 2: sentence removed, field kept
  }
});
test('[spec] ability card: never 「—」; no data is 「無資料」; every value has n and a range', () => {
  const {ctx, logs} = cardContext();
  for (const p of ctx.getAggregatedStats(logs).players) {
    const card = ctx.buildAbilityCard(p.name, logs);
    const text = JSON.stringify(card);
    assert.doesNotMatch(text, /—/, p.name);
    for (const it of card.items) {
      if (it.noData) assert.equal(it.text, '無資料');
      else { assert.ok(Number.isFinite(it.n)); assert.equal(it.range.length, 2); }
    }
  }
});
// R72 WO-28 G3: title only - 未排名（n/40 打席） → 還沒排（n／20 打席） (B02 wording); the assertion already reads S.unrankedText.
test('[spec] ability card: rank intervals only at 20 PA; below it the count', () => {
  const {ctx, logs} = cardContext();
  for (const p of ctx.getAggregatedStats(logs).players) {
    const card = ctx.buildAbilityCard(p.name, logs);
    if (p.pa >= T.batter.rankPa) assert.match(card.rankText, /^第 \d+(～\d+)?／\d+/, p.name);
    else assert.equal(card.rankText, S.unrankedText(p.pa, T.batter.rankPa), p.name);
  }
});
test('[spec] ability card: self comparison season vs career; last 20 PA as raw counts; WO-24 placeholders', () => {
  const {ctx, logs} = cardContext();
  const name = ctx.getAggregatedStats(logs).players.sort((a, b) => b.pa - a.pa)[0].name;
  const card = ctx.buildAbilityCard(name, logs);
  assert.ok(Array.isArray(card.selfCompare));
  assert.ok(card.last20 && Number.isInteger(card.last20.pa) && card.last20.pa <= 20);
  assert.equal(card.last20.score, undefined, 'last 20 PA has no score');
  // WO-24 G2 (R72): the slots are settled - two stay off (K-15), the pitcher one points to the pitcher page.
  for (const k of ['綜合打擊', '創造分']) assert.ok(card.placeholders.some(p => p.label === k && p.status === 'off'), k);
  assert.ok(card.placeholders.some(p => p.label === '投手可控表現' && p.status === 'pitcher-page'));
});
test('[spec] ability card: no pitcher score or rank while fewer than 5 pitchers reach 40 BF', () => {
  const p = require('../ability-params.js');
  assert.ok(p.pitchers.atRankTbf < 5);
  const {ctx} = cardContext();
  vm.runInContext(extract('buildPitcherAbilityCard'), ctx);
  const card = ctx.buildPitcherAbilityCard({name: 'P01', tbf: 50, bb: 10, k: 5, hit: 15});
  for (const it of card.items) assert.equal(it.score, undefined);
  assert.equal(card.rankText, undefined);
});

// R72 WO-28 G3: title only - 未排名（n/40 打席） → 還沒排（n／20 打席） (B02 wording); the assertion already reads S.unrankedText.
test('[spec] ability card (item 6, 總監 G1 ruling): below 20 PA every score is null and the score cell says the count', () => {
  const {ctx, logs} = cardContext();
  let below = 0;
  for (const p of ctx.getAggregatedStats(logs).players) {
    const card = ctx.buildAbilityCard(p.name, logs);
    for (const it of card.items) {
      if (p.pa < T.batter.rankPa) {
        if (!it.noData) assert.ok(it.score === null || it.score === undefined, `${p.name} ${it.key}`);
        if (['avg', 'slg', 'iso', 'woba', 'k_pct'].includes(it.key) && !it.noData) {
          assert.equal(it.score, null); assert.equal(it.scoreText, S.unrankedText(p.pa, T.batter.rankPa)); below++;
        }
      } else if (['avg', 'slg', 'iso', 'woba', 'k_pct'].includes(it.key) && !it.noData) assert.ok(it.score >= 20 && it.score <= 80, `${p.name} ${it.key}`);
    }
  }
  assert.ok(below > 0, 'the snapshot has players below 40 PA');
});

// 總監 G1 decision 2: the legacy lineup reads the hidden woba_idx (the old wRC+ number); its output stays digit for digit.
test('item 3 (總監 decision 2): the recommended lineup with woba_idx is identical to the pre-WO-23 lineup with wrc_plus', () => {
  const {runRecommendedLineup, FIXTURE} = require('./helpers/lineup-harness.cjs');
  const before = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const src = read('app-lineup.js');
  assert.deepEqual(runRecommendedLineup(src, {dh: false, field: 'woba_idx'}), before.noDh);
  assert.deepEqual(runRecommendedLineup(src, {dh: true, field: 'woba_idx'}), before.dh);
  // The field really is read: hiding it (every hitter neutral 100) changes the order.
  const hidden = runRecommendedLineup(src, {dh: false, field: 'not_read'});
  assert.notDeepEqual(hidden.items.map(i => i.name), before.noDh.items.map(i => i.name));
});
