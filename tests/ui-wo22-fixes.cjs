// WO-22 rev 3 (G2), isolated preview only: the page-module fixes that need the real page (game analysis, career
// records, the review page, the home game cards). One hand-made game is added to the in-memory game list; nothing is
// synced or written. Players are codes (P01...), never names.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));
const diskBefore = hashes();

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  const checks = [];
  try {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    await context.addInitScript(require('./auto-confirm.cjs'));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
    await page.goto(url);
    // B99 (WO-23 G3): also wait for boot.js's curtain to lift. While html.fl-booting is set every page is visibility:hidden,
    // so innerText reads '' even though the analysis is drawn (reproduced: textContent 5244 chars, innerText 0).
    await page.waitForFunction(() => window.teamRecords && window.gameAnalysis && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中') && !document.documentElement.classList.contains('fl-booting'));

    // A game stored with text numbers (as some old records are): 10:9, runs and hits as strings, defensive events
    // without outsAdded, a runner out and a lone run event.
    const r = await page.evaluate(() => {
      const id = 'wo22_fix_game';
      const pa = (b, result, runs = 0, extra = {}) => ({playId: `${b}_${Math.random()}`, batterName: b, result, runsScored: runs, ...extra});
      const names = (typeof getGameAllBatters === 'function' && allGames.length) ? getGameAllBatters(allGames[0]).filter(n => !isGuestPlayerName(n)).slice(0, 3) : [];
      const [a, b, c] = names.length === 3 ? names : ['P01', 'P02', 'P03'];
      const game = {
        id, date: '2099-12-31', ourRole: '先攻', opponent: 'T-WO22', status: 'completed', pitcherName: a,
        lineup: [a, b, c],
        innings: [
          {inningNum: 1, topBottom: 'top', runs: '6', hits: '30', plateAppearances: [pa(a, 'HR', 4), pa(b, '1H', 2), pa(c, '1H'), pa(a, 'RUNNER_OUT', 0, {isRunnerOut: true}), pa(b, 'GO'), pa(c, 'FO')], defensiveEvents: []},
          {inningNum: 1, topBottom: 'bottom', runs: '9', hits: '2', plateAppearances: [], defensiveEvents: [
            {type: 'GO', runs: 0, pitcher: a}, {type: 'DP', runs: 0, pitcher: a}, {type: 'RUNNER_OUT', runs: 0, pitcher: a},
            {type: 'RUN', runs: 9, pitcher: a}, {type: 'BB', runs: 0, pitcher: a}, {type: 'HIT', runs: 0, pitcher: a}]},
          {inningNum: 2, topBottom: 'top', runs: '4', hits: '20', plateAppearances: [pa(a, '2H', 2), pa(b, '1H', 2), pa(c, 'GO'), pa(a, 'GO'), pa(b, 'K')], defensiveEvents: []},
          // WO-31 R-M01: a half with plays counts its hits from the plays (5 here); only a half without plays reads the
          // stored counter, so B86's text counters move to two halves without plays (30 + 20).
          {inningNum: 3, topBottom: 'top', runs: '0', hits: '30', plateAppearances: [], defensiveEvents: []},
          {inningNum: 4, topBottom: 'top', runs: '0', hits: '20', plateAppearances: [], defensiveEvents: []}
        ],
        finalScore: {us: '10', opp: '9'}
      };
      allGames.push(game);
      const out = {recorded: isGameScoreRecorded(game)};
      // B94 / B95: pitcher line in the game analysis.
      const an = gameAnalysis.analyse(game);
      const p = an.pitchers.find(x => x.name === a);
      out.faced = p.faced; out.outs = p.outs;
      out.expectedOuts = ['GO', 'DP', 'RUNNER_OUT', 'RUN', 'BB', 'HIT'].reduce((s, t) => s + defaultOutsForDefenseEvent(t), 0);
      // B86: career records add the runs and hits as numbers.
      // The game has far more hits than any real one, so it holds the 單場安打 record.
      const hitsRec = teamRecords.teamGameRecords().find(r => r.key === '單場安打');
      out.recHits = hitsRec.value; out.recGame = hitsRec.game && hitsRec.game.id;
      // B03: the review page result.
      renderSelectedGameReview(id);
      out.badge = document.getElementById('reviewGameSummaryBadge')?.innerText || '';
      // B99: the game analysis hero.
      gameAnalysis.open(id);
      out.hero = document.getElementById('panelGames')?.innerText || '';
      // C14: the home game card counts plate appearances without the runner out.
      if (typeof renderAll === 'function') renderAll();
      out.card = document.querySelector(`.fl-card[data-game="${id}"] .fl-card-meta`)?.textContent || null;
      out.realPa = game.innings.flatMap(i => i.plateAppearances).filter(x => !isRunnerOutPlay(x)).length;
      allGames.splice(allGames.indexOf(game), 1);
      return out;
    });

    assert.equal(r.recorded, true, 'the text-number game is a recorded 10:9');
    checks.push('G49: a 10:9 stored as text is a recorded score');
    assert.equal(r.faced, 4, 'B94: GO, DP, BB and HIT are batters faced; a runner out and a lone run are not');
    checks.push('B94: game analysis faced = 4 (runner out and lone run left out, as on the pitching page)');
    assert.equal(r.outs, r.expectedOuts, 'B95: events without outsAdded fall back to the type default');
    assert.equal(r.outs, 4);
    checks.push('B95: game analysis outs = 4 from type defaults (GO 1, DP 2, runner out 1)');
    assert.equal(r.recGame, 'wo22_fix_game', 'B86: the hand-made game holds the single-game hits record');
    assert.equal(r.recHits, 55, 'B86: 5 hits from the plays + text counters "30" + "20" add to 55, not a joined string');
    checks.push('B86: career records single-game hits 55 (plays 5 + text counters 30 + 20 added as numbers)');
    assert.match(r.badge, /勝利/, `B03: "10" vs "9" is a win, got ${r.badge}`);
    checks.push('B03: review badge shows 勝利 for a text 10:9');
    assert.match(r.hero, /勝利/, 'B99: the analysis hero shows 勝利 for a text 10:9');
    assert.doesNotMatch(r.hero, /落敗/);
    checks.push('B99: game analysis hero shows 勝利');
    if (r.card !== null) {
      assert.match(r.card, new RegExp(`^${r.realPa} 打席`), `C14: card shows ${r.realPa} PA, got ${r.card}`);
      checks.push(`C14: home game card shows ${r.realPa} 打席 (runner out left out)`);
    } else {
      checks.push('C14: home card not drawn for the hand-made game on this page (covered by the source check)');
    }
    // G113: a batter with 界外K 2 and 揮空K 1 shows 合計3／界外2／揮空1 on the batter page, and the game analysis lists the
    // split for the batter and the pitcher. The split never disappears behind the total.
    const g113 = await page.evaluate(() => {
      const base = getAnalysisAgg();
      const agg = {...base, players: base.players.map(p => ({...p}))};
      const p = agg.players.find(x => x.name === selectedPlayerName) || agg.players[0];
      Object.assign(p, {k: 3, k_foul: 2, k_swing: 1});
      renderPlayerProfile(agg);
      // WO-20 G2 PF-10 (director-approved): the four totals move from the bio to .fl-pf-totals under the ability card.
      // R72 (WO-53, PO-438): the strikeout row and the strikeout total open the split on a tap; the page keeps one number per cell.
      const profile = [...document.querySelectorAll('#panelProfile [data-k-row], #panelProfile .pn-cells [data-touch-detail]')].map(e => e.dataset.touchDetail);
      renderPlayerProfile(base);
      const id = 'wo22_g113';
      const pa = (r, i) => ({playId: `g113_${i}`, batterName: p.name, slot: 1, result: r, runsScored: 0});
      const game = {id, date: '2099-12-29', ourRole: '先攻', opponent: 'T-G113', status: 'completed', pitcherName: p.name, lineup: [p.name],
        innings: [{inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: ['K_FOUL', '界外K', 'K'].map(pa), defensiveEvents: []},
                  {inningNum: 1, topBottom: 'bottom', runs: 0, hits: 0, plateAppearances: [], defensiveEvents: ['界外K', '界外K', 'K'].map(t => ({type: t, outsAdded: 1, runs: 0, pitcher: p.name}))}],
        finalScore: {us: 0, opp: 0}};
      allGames.push(game);
      gameAnalysis.open(id);
      const panel = document.getElementById('panelGames');
      const line = panel.querySelector('.ga-batter-line')?.textContent || '';
      const pitch = [...panel.querySelectorAll('.ga-table [data-k-split]')].map(e => e.dataset.touchDetail);
      allGames.splice(allGames.indexOf(game), 1);
      return {profile, line, pitch};
    });
    assert.ok(g113.profile.some(t => t.includes('合計3／界外2／揮空1')), `G113 batter page: ${JSON.stringify(g113.profile)}`);
    assert.equal(g113.profile.filter(t => t.includes('界外2／揮空1')).length, 2, 'G113: both the strikeout rate and the strikeout total open the split');
    checks.push('G113: batter page shows 合計3／界外2／揮空1 (card and discipline panel)');
    assert.match(g113.line, /3 三振（界外2／揮空1）/, `G113 game analysis batter: ${g113.line}`);
    assert.deepEqual(g113.pitch, ['三振 界外2／揮空1']); // 12/24 (REVIEW 10): the cell is the count; the kinds open with a tap
    checks.push('G113: game analysis batter line and pitcher table list 界外2／揮空1');
    // R63 on the review page users see (review v2, PO-51): the note under 「這場沒有記錄比分」, empty score boxes in
    // 比賽資訊, and typing 0 and 0 makes it a real 0:0 (scoreTracked:true).
    await page.evaluate(() => {
      allGames.push({id: 'wo22_r63', date: '2099-12-30', ourRole: '先攻', opponent: 'T-R63', status: 'completed', lineup: ['P01'],
        innings: [{inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [{playId: 'r1', batterName: 'P01', result: 'GO', runsScored: 0}], defensiveEvents: []},
                  {inningNum: 1, topBottom: 'bottom', runs: 0, hits: 0, plateAppearances: [], defensiveEvents: [{type: 'GO', outsAdded: 1, runs: 0}]}],
        finalScore: {us: 0, opp: 0}});
      renderAll();
    });
    await page.waitForFunction(() => window.uiV2 && window.reviewV2);
    await page.evaluate(() => switchMainTab('tabGames'));
    await page.waitForFunction(() => document.querySelector('.v2r[data-v2r]'));
    await page.evaluate(() => { window.reviewV2.ui.id = 'wo22_r63'; window.reviewV2.redraw(); });
    await page.waitForFunction(() => document.querySelector('.v2r-score-missing'));
    // ui-night.js spells the codes out on the next animation frame (queueWords); under a loaded full run that frame comes late
    await page.waitForFunction(() => !/MVP/.test(document.querySelector('.v2r-score-missing').innerText), null, {timeout: 3000}).catch(() => {});
    const v2note = await page.locator('.v2r-score-missing').first().innerText();
    // WO-20 G3 round 2 (G3_VERIFY 9, PO-264 no English on screen): ui-night.js spells MVP out as 最有價值球員 with no stray space.
    assert.match(v2note, /不判勝負、不選最有價值球員/);
    checks.push('R63: review v2 hero explains the missing score');
    assert.equal(await page.locator('.v2r-inning-note').count(), 0, 'PO-103: no inning-runs note while the line score shows hits');
    await page.evaluate(() => window.reviewV2.need('reviewV2Edit', 'review-v2/review-edit.js'));
    await page.evaluate(() => window.reviewV2Edit.openInfo('wo22_r63'));
    await page.waitForSelector('.v2r-sheet input[data-f="us"]', {state: 'visible'});
    const boxes = await page.evaluate(() => [...document.querySelectorAll('.v2r-sheet input[data-f="us"], .v2r-sheet input[data-f="opp"]')].map(i => [i.value, i.placeholder]));
    assert.deepEqual(boxes, [['', '未記錄'], ['', '未記錄']]);
    checks.push('R63: 比賽資訊 opens an unrecorded score as two empty boxes (placeholder 未記錄)');
    await page.fill('.v2r-sheet input[data-f="us"]', '0');
    await page.fill('.v2r-sheet input[data-f="opp"]', '0');
    await page.locator('.v2r-sheet [data-r="save"]').first().click();
    await page.waitForFunction(() => allGames.find(g => g.id === 'wo22_r63')?.scoreTracked === true, null, {timeout: 8000});
    const after = await page.evaluate(() => { const g = allGames.find(x => x.id === 'wo22_r63'); return {tracked: g.scoreTracked, recorded: isGameScoreRecorded(g), score: g.finalScore}; });
    assert.deepEqual(after, {tracked: true, recorded: true, score: {us: 0, opp: 0}});
    checks.push('R63: typing 0 and 0 saves a real 0:0 (scoreTracked:true, recorded)');
    // PO-103 (b): once the line score shows runs, a small note says the half-inning runs may be off and the final decides.
    await page.evaluate(() => window.reviewV2Edit && window.reviewV2Edit.idle());
    await page.evaluate(() => { window.reviewV2.ui.id = 'wo22_r63'; window.reviewV2.redraw(); });
    await page.waitForFunction(() => document.querySelector('.v2r-inning-note'), null, {timeout: 8000});
    assert.equal((await page.locator('.v2r-inning-note').first().innerText()).trim(), '逐局得分可能不準，終場為準。');
    checks.push('PO-103: a recorded score shows 「逐局得分可能不準，終場為準。」 under the line score');
    // K-11, changed by WO-40: the note stands once on the page, under the line score, and is not repeated under 比分走勢.
    const noteCards = await page.evaluate(() => [...document.querySelectorAll('.v2r-inning-note')].map(e => e.closest('section')?.querySelector('.v2r-h')?.textContent || ''));
    assert.ok(noteCards.length === 1 && !noteCards.includes('比分走勢'), `K-11 review v2: notes under ${JSON.stringify(noteCards)}`);
    checks.push('K-11: review v2 shows 「逐局得分可能不準，終場為準。」 once');
    const gaNotes = await page.evaluate(() => {
      const g = allGames.find(x => x.id === 'wo22_r63'), panel = document.getElementById('panelGames');
      gameAnalysis.open('wo22_r63');
      const shown = [...panel.querySelectorAll('.ga-inning-note')].map(e => e.textContent.trim());
      g.scoreTracked = false; gameAnalysis.open('wo22_r63');
      const hidden = panel.querySelectorAll('.ga-inning-note').length;
      g.scoreTracked = true;
      return {shown, hidden};
    });
    assert.deepEqual(gaNotes, {shown: ['逐局得分可能不準，終場為準。'], hidden: 0});
    checks.push('K-11: game analysis 比分走勢 shows the note only when the score is recorded');
    await page.evaluate(() => window.reviewV2Edit && window.reviewV2Edit.idle());
    assert.deepEqual(errors, [], `page errors: ${errors.join(' | ')}`);
    assert.deepEqual(hashes(), diskBefore, 'data/*.json untouched');
    await context.close();
    console.log(`ui-wo22-fixes: ${checks.length} checks passed`);
    for (const c of checks) console.log(`  ✓ ${c}`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
