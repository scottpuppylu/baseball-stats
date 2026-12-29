// Isolated preview only: WO-20 G2 版面與動線 (G1 R1–R15, 總監 D2/D3/D4/Q6, UX flow audit L-02/L-05/L-20/L-26/L-27).
// Locks where the controls now live and the new flows, so a later layout pass cannot quietly move them back:
// R1  主頁: the four numbers come before the buttons; the second button is 「查個人成績」 (Q6 → PO-68①).
// PO-320 (12/24): 設為我 is gone everywhere; 主頁「查個人成績」 opens 檔案 with the player list.
// R5  檔案: mode row (比較 ›・投球 ›), one main number with 「100＝隊平均」; 擊球方向 merged into 擊球分布.
// R6  排行 (D3/D4 B): one row 打擊｜投球＋本季／生涯 chip＋指標; the first number in the top 25% at 390; 生涯 from 隊史.
// R7  比較: both pickers on one row with their first numbers (top 25% at 390); 打擊｜投球.
// R8  名冊 first, 「＋新增球員」 opens the overview's add form in place and gives it back on leave.
// R9  覆盤 ⋯: 補紀錄・改紀錄 first, delete in its own red group, no download item.
// R12 總覽: 「下載備份」. R13 分析: the four pickers fold under 「設定」 with a summary line.
// R14 投手: team view (tiles, one line, 投手排行 ›); a pitcher's own cards live in 檔案.
// R15 隊史: the career ranks moved to 排行 with a 「生涯排行在排行榜 ›」 link.
// D2  「繼續記錄」 capsule in the top bar only while a game is open, one tap to 場記.
// 新增2 「完整說明 ›」 in a tap-open explanation, 「和他比 ›」 in a leaderboard row's detail.
// L-02 re-tap the current tab scrolls to the top; L-05 one name 「更多」; L-20 no date chip on 場記/覆盤/隊史/名冊/說明;
// L-27 the review shell has no second 「覆盤」 title. Overflow 0 at 390/768/1024/1440 on the changed pages.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';

async function openPage(browser, width, height, init) {
  const context = await browser.newContext({viewport: {width, height}, isMobile: width < 768, hasTouch: width < 1200});
  await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
  if (init) await context.addInitScript(init);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.goto(url + '/');
  await page.waitForFunction(() => typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting') && window.wo20, null, {timeout: 60000});
  return {context, page, errors};
}
const go = (page, tab) => page.evaluate(t => new Promise(r => { switchMainTab('tab' + t); scrollTo(0, 0); setTimeout(r, 600); }), tab);
const top = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e && e.getClientRects().length ? e.getBoundingClientRect().top : null; }, sel);
const visible = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'); }, sel);
// The preview server shows a 40px banner above the site; the 25% rule is for the site's own screen.
const BANNER = 40;

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    // ---------- Phone 390 ----------
    const {context, page, errors} = await openPage(browser, 390, 844);

    // Q6: second button 查個人成績. R1 was overturned by PO-283/284 (WO-20 G3): the hero holds the title and the buttons, and
    // the four team numbers are their own row under it again (a8291ad), so the buttons now come first.
    await go(page, 'Home');
    const home = await page.evaluate(() => {
      const c = document.querySelector('.fl-hero-inner .fl-hero-cta'), t = document.querySelector('.fl-hero > .fl-telemetry');
      const me = document.querySelector('.fl-hero-cta [data-go="player"]');
      return {order: t && c ? Boolean(c.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) : null, me: me && me.textContent.trim()};
    });
    assert.equal(home.order, true, 'PO-284: the buttons sit in the hero, the four numbers are their own row after it');
    assert.match(home.me || '', /^查個人成績/, 'Q6: the second home button is 查個人成績');

    // PO-320: 查個人成績 opens 檔案 (the list open); no 設為我 anywhere, and the old stored key is dropped on load.
    await page.evaluate(() => localStorage.setItem('fl_me_player', 'x'));
    await page.reload();
    await page.waitForFunction(() => window.wo20 && document.body.dataset.page && allGames.length);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => localStorage.getItem('fl_me_player')), null, 'PO-320: the old key is removed');
    await go(page, 'Home');
    await page.click('.fl-hero-cta [data-go="player"]');
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.body.dataset.page), 'Profile', '查個人成績 opens 檔案');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const names = await page.evaluate(() => [...document.getElementById('playerSelect').options].map(o => o.value).filter(Boolean));
    assert.ok(names.length >= 2, 'fixture has players');
    const target = names[names.length - 1];
    await page.evaluate(n => { selectedPlayerName = n; switchMainTab('tabOverview'); switchMainTab('tabProfile'); }, target);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-me], [data-go="me"]').length + (/設為我|這是我|我的檔案/.test(document.getElementById('panelProfile').textContent) ? 1 : 0)), 0, 'PO-320: no 設為我');
    assert.ok(await visible(page, '.fl-profile-modes [data-go-compare]'), 'R5: 比較 › sits in the profile head');
    assert.match(await page.textContent('.fl-pf-main'), /OPS\+\s*\d.*(100＝隊平均)?/, 'R5: one main number beside the photo'); // G3 round 2 (總監 on PO-292): the code OPS+, not 攻擊指數
    // L-02: tapping the current tab again scrolls back to the top.
    await page.evaluate(() => scrollTo(0, 1200));
    await page.waitForTimeout(200);
    await page.click('.ui-mobile-nav [data-group="球員"]');
    await page.waitForFunction(() => scrollY < 8, null, {timeout: 3000});

    // R5 / PF-08: one 擊球分布 section; the batted-ball charts joined it.
    const spray = await page.evaluate(() => {
      const s = document.getElementById('profileSprayPointsContainer')?.closest('section');
      const b = document.getElementById('profileBattedBallChart');
      return {title: s && s.querySelector('h3').textContent.trim(), merged: Boolean(s && b && s.contains(b))};
    });
    assert.deepEqual(spray, {title: '擊球分布', merged: true}, 'R5: 擊球方向 and 落點 are one section');
    assert.ok(await page.evaluate(() => document.getElementById('pitcherPersonal')?.closest('#panelPitching') && document.getElementById('pitcherPersonal').contains(document.getElementById('pitcherAbilityCard'))),
      'PO-318: a pitcher\'s own cards live in 投手 → 投手個人');
    assert.ok(await page.evaluate(() => !document.querySelector('#panelProfile :is(#pitcherAbilityCard, #pitcherRadarChart, #pitcherWalkGamesCard, #pitchingPlayerSelect)')), 'PO-318: no pitching block on a profile');

    // R6 (D3/D4 B): one row, first number in the top quarter.
    await go(page, 'Leaderboard');
    const bar = await page.evaluate(() => {
      const b = document.getElementById('flLbBar');
      return b && {seg: [...b.querySelectorAll('[data-seg="排行對象"]')].map(x => x.textContent), span: b.querySelector('[data-lb-span]').textContent, metric: b.contains(document.getElementById('leaderboardMetricSelect'))};
    });
    // G3 round 2 (AUDIT_1215 54): 本季／生涯 is a two-button switch now (was one chip that flipped).
    assert.deepEqual(bar, {seg: [], span: '本季生涯', metric: true}, 'R6: 本季／生涯＋指標 in one row; 投球 lives in 投手 (PO-318)');
    const lbNum = await top(page, '#leaderboardTableBody tr td:last-child');
    assert.ok(lbNum !== null && lbNum - BANNER <= 844 * 0.42 + 1, `R6: the leaderboard's first number is in the top 42% (WO-37: large title, then the table itself) (${lbNum - BANNER}px)`);
    await page.click('#flLbBar [data-seg="排行範圍"][data-v="career"]');
    await page.waitForTimeout(300);
    assert.ok(await visible(page, '#leaderboardCareer'), 'R15: 生涯 ranks open on 排行');
    assert.equal(await visible(page, '#leaderboardPodium'), false);
    await page.click('#flLbBar [data-seg="排行範圍"][data-v="season"]');

    // 新增2: 「和他比 ›」 in a leaderboard row's detail.
    await page.evaluate(() => window.scrollTo(0, 0));
    const row = page.locator('#leaderboardTableBody tr').nth(1);
    await row.scrollIntoViewIfNeeded();
    await row.locator('td').last().click();
    await page.waitForTimeout(400);
    const vs = page.locator('.fl-vs-link').first();
    if (await vs.count()) {
      await vs.click();
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => document.body.dataset.page), 'Compare', '和他比 › opens 比較');
    } else {
      assert.fail('新增2: a leaderboard row detail offers 和他比 ›');
    }

    // R7: both pickers on one row with their numbers, first number in the top quarter.
    await go(page, 'Compare');
    const cmp = await page.evaluate(() => {
      const h = document.getElementById('flCompareHead');
      const a = document.getElementById('comparePlayerA').getBoundingClientRect(), b = document.getElementById('comparePlayerB').getBoundingClientRect();
      return h && {sameRow: Math.abs(a.top - b.top) < 2, inHead: h.contains(document.getElementById('comparePlayerA')) && h.contains(document.getElementById('comparePlayerB')),
        seg: [...h.querySelectorAll('[data-seg="比較內容"]')].map(x => x.textContent)};
    });
    assert.deepEqual(cmp, {sameRow: true, inHead: true, seg: []}, 'R7: A 對 B on one row; pitchers are compared in 投手 (PO-318)');
    // R72 (WO-38, PO-372): the two faces come first, the number sits under each.
    const cmpNum = await top(page, '.fl-cmp-face');
    assert.ok(cmpNum - BANNER <= 844 * 0.3 + 1, `R7: the two people in the top 30% (${cmpNum - BANNER}px)`);

    // R8: roster first, 「＋新增球員」 borrows the overview form and gives it back.
    await go(page, 'Health');
    const health = await page.evaluate(() => {
      const panel = document.getElementById('panelHealth') || document.querySelector('[data-health-add]')?.closest('[id^="panel"]');
      return {first: panel && panel.firstElementChild && panel.firstElementChild.contains(document.querySelector('[data-health-add]')), label: document.querySelector('[data-health-add]')?.textContent.trim()};
    });
    assert.deepEqual(health, {first: true, label: '＋新增球員'}, 'R8: 名冊 first, add button at its top right');
    await page.click('[data-health-add]');
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => document.querySelector('[data-health-add-slot]').contains(document.getElementById('addPlayerForm'))), 'R8: the add form opens in place');
    await go(page, 'Overview');
    assert.equal(await page.evaluate(() => document.querySelector('[data-health-add-slot]').contains(document.getElementById('addPlayerForm'))), false, 'R8: the form goes back home');
    // R12
    assert.equal(await page.evaluate(() => document.getElementById('downloadBackupBtn')?.textContent.trim()), '下載備份', 'R12: 下載備份');

    // R13: 設定 fold with a summary line.
    await go(page, 'Analytics');
    assert.equal(await visible(page, '#flCustomChartSettings'), false, 'R13: the four pickers wait under 設定');
    assert.ok(/橫軸|左右並排：左/.test(await page.textContent('.fl-cc-sum')), 'R13: one summary line');
    await page.click('.fl-cc-toggle');
    assert.ok(await visible(page, '#flCustomChartSettings'));

    // R14 / PO-318: 投手 has four views: 總覽, 個人, 排行, 比較; the old 排行 → 投球 address opens the ranking there.
    await go(page, 'Pitching');
    assert.ok(await visible(page, '#flPitchTeam [data-pitch-line]'), 'R14: one observation line');
    assert.equal(await visible(page, '#pitchingTacticalAdvisoryCard'), false, 'R14: 投手方針 folded into the line');
    await page.evaluate(() => { location.hash = '#/leaderboard?what=pitch'; });
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => [document.body.dataset.page, location.hash.split('?')[0]]), ['Pitching', '#/pitching/rank'], 'old 投球 ranks open in 投手 → 排行');
    assert.ok(await visible(page, '#pitcherRank'), '投手排行 shows');

    // PO-318: anyone who faced even a few batters has 「投球 ›」 on the profile; it, and the old address, open him in 投手.
    const pitched = await page.evaluate(() => {
      const names = [...document.getElementById('playerSelect').options].map(o => o.value).filter(Boolean).slice(0, 2);
      window.__pitchBefore = allGames;
      dataVersion++; // new data, as after a save: the charts keep the rows of one data version
      allGames = window.allGames = allGames.map((g, i) => { const c = JSON.parse(JSON.stringify(g)); c.pitcherName = names[i ? 0 : 1]; let n = 0;
        c.innings.forEach(inn => { if (isInningOurBat(c.ourRole, inn.topBottom)) return;
          inn.defensiveEvents = !i && n++ ? [] : ['BB', 'GO', 'BB', 'HIT', 'FO', 'K'].map(type => ({pitcher: c.pitcherName, type, outsAdded: ['GO', 'FO', 'K'].includes(type) ? 1 : 0, runs: 0})); }); return c; });
      return names;
    });
    for (const name of [pitched[1], pitched[0]]) { // the first one faced 6 batters only
      await page.evaluate(n => { selectedPlayerName = n; switchMainTab('tabProfile'); renderPlayerProfile(getAnalysisAgg()); }, name);
      assert.ok(await visible(page, '#panelProfile [data-go-pitch]'), `${name}: 投球 › on the profile`);
      await page.click('#panelProfile [data-go-pitch]');
      await page.waitForTimeout(600);
      assert.deepEqual(await page.evaluate(() => [document.body.dataset.page, document.getElementById('pitchingPlayerSelect').value, decodeURIComponent(location.hash)]), ['Pitching', name, `#/pitching/${name}`], 'the link opens him in 投手');
      assert.ok(await visible(page, '#pitcherPersonal #pitchingHeroCards'), `${name}: his numbers show`);
      assert.ok(await page.evaluate(n => [...document.querySelectorAll('#flPitchTeam [data-pitcher]')].some(b => b.dataset.pitcher === n), name), `${name} is in the team list`);
    }
    assert.ok(await visible(page, '#pitcherWalkGamesCard .fl-wg-bar'), 'one bar per game');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#pitcherWalkGamesCard .fl-wg-over i').length), 1, 'one team-average line only');
    assert.deepEqual(await page.evaluate(() => Chart.getChart(document.getElementById('pitcherRadarChart')).data.labels.map(l => l[0])), ['保送率', '穩定性', '每局失分', '場內被安打率'], 'PO-313 / PO-442 axis names');
    // WO-57 (PO-442): a bigger radar has to mean a better pitcher. Four made-up lines: A walks few and gives up the fewest runs,
    // B walks many but strikes out more, C is worst, D faced 11 batters in one game and must not stretch the scale.
    const rad = await page.evaluate(() => {
      const line = (name, tbf, bb, k, hits, rateRuns, rateOuts, consec, walks) => ({name, tracked: true, tbf, bb, k_total: k, hits, bip: tbf - bb - k, bipHitPct: hits / (tbf - bb - k), rateRuns, rateOuts, rPer3: rateRuns / rateOuts * 3, st: {walks, consec, runRate: consec / walks, usual: bb / tbf, runValue: consec / walks - bb / tbf}});
      const list = [line('A', 79, 7, 3, 30, 9, 44, 0, 7), line('B', 54, 13, 6, 13, 10, 29, 3, 12), line('C', 51, 14, 3, 18, 18, 21, 8, 14), line('D', 11, 6, 0, 1, 0, 5, 4, 6)];
      const keep = window.pitcherSeasonPool; window.pitcherSeasonPool = () => [];
      try {
        const m = pitcherRadarModel(list, {by: Object.fromEntries(list.map(x => [x.name, x.st]))});
        const area = r => r.reduce((t, v, i) => t + Math.max(0, v) * Math.max(0, r[(i + 1) % r.length]), 0);
        const r = list.map(x => m.axes.map(({axis, sc}) => flRadarScale.radius((axis.own || axis.value)(x), sc, axis.lowerIsBetter)));
        return {area: r.slice(0, 3).map(area), walk: r.map(x => Math.round(x[0])), hit: m.axes[3].axis.value(list[1]), runs: m.axes[2].axis.value(list[0])};
      } finally { window.pitcherSeasonPool = keep; }
    });
    assert.ok(rad.area[0] > rad.area[1] && rad.area[1] > rad.area[2], `fewer runs, bigger radar ${JSON.stringify(rad)}`);
    assert.ok(rad.walk[0] >= 95 && rad.walk[1] < 40, `8.9% and 24.1% walks sit far apart ${JSON.stringify(rad.walk)}`);
    assert.ok(Math.abs(rad.hit - 13 / 35) < 1e-9 && Math.abs(rad.runs - 27 / 44) < 1e-9, 'hits over batted balls; runs per three outs');
    // WO-40: the line above the pitcher's radar names the pitcher's own four, never the batter's; the spoken label too.
    const pitTitle = await page.evaluate(() => [document.querySelector('[data-radar-lead="pitcherRadarChart"]').textContent, document.getElementById('pitcherRadarChart').getAttribute('aria-label')]);
    assert.match(pitTitle[0], /保送率|穩定性|每局失分|場內被安打率|^四項都(比隊平均好|沒有超過隊平均)$/); assert.doesNotMatch(pitTitle.join(), /ISO|場內安打率|隊平均 \D*50/);
    assert.ok(pitTitle[1].startsWith(pitched[0]) && !pitTitle[1].includes(pitched[1]), `the spoken label is this pitcher's, not the one opened before: ${pitTitle[1]}`);
    await page.evaluate(n => { location.hash = `#/player/${encodeURIComponent(n)}?view=pitch`; }, pitched[1]);
    await page.waitForFunction(n => document.body.dataset.page === 'Pitching' && document.getElementById('pitchingPlayerSelect').value === n, pitched[1]);
    // KI-G4-PITCH-RANK-MESSY (WO-38): one bar per pitcher, the answer as the title, the full table one tap away.
    await page.evaluate(() => { location.hash = '#/pitching/rank'; });
    await page.waitForFunction(() => { const r = document.querySelector('#pitcherRank .fl-prank-row[data-pitcher]'); return r && r.getClientRects().length; });
    const rank = await page.evaluate(() => { const box = document.getElementById('pitcherRank'), rows = [...box.querySelectorAll('.fl-prank-row[data-pitcher]')];
      return {n: rows.length, names: new Set(rows.map(r => r.dataset.pitcher)).size, low: Math.min(...rows.map(r => r.getBoundingClientRect().height)), title: box.querySelector('.fl-prank-title')?.textContent || '', open: !!document.querySelector('.fl-prank-all')?.open, table: !!document.querySelector('.fl-prank-all #pitchingTableBody')}; });
    assert.ok(rank.n > 0 && rank.n === rank.names, `one bar per pitcher ${JSON.stringify(rank)}`);
    assert.ok(rank.low >= 44, `a pitcher's row is easy to tap (${rank.low})`);
    assert.match(rank.title, /全隊最[低高]/, 'the title says who leads');
    assert.ok(rank.table && !rank.open, 'the full table stays, folded');
    // WO-58 (PO-443): two pitchers: both on one radar, the details under it, one reading for every bar, no bite out of the blue ring.
    await page.evaluate(([a, b]) => wo20.openPitchView('compare', {a, b}), pitched);
    await page.waitForFunction(() => { const c = document.getElementById('pitcherCompareChart'), k = c && Chart.getChart(c); return k && k.width > 100 && document.querySelector('#pitcherCompare .rad-side [data-chart="pit-versus"]'); });
    const pc = await page.evaluate(() => { const box = document.getElementById('pitcherCompare'), c = Chart.getChart(document.getElementById('pitcherCompareChart')), edge = box.getBoundingClientRect();
      const ring = [...box.querySelectorAll('.fl-cmp-face')].map(f => { const r = f.getBoundingClientRect(), s = Math.max(0, ...[...getComputedStyle(f).boxShadow.matchAll(/ (\d+)px(?=,|$)/g)].map(m => Number(m[1]))); return {s, l: r.left - s - edge.left, r: edge.right - r.right - s}; });
      return {axes: c.data.labels.map(l => l.length), names: c.data.datasets.filter(d => !d.avgRing).map(d => d.label), title: box.querySelector('[data-radar-lead="pitcherCompareChart"]').textContent, say: document.getElementById('pitcherCompareChart').dataset.flSummary,
        ring, rows: box.querySelectorAll('[data-pcmp-table] tbody tr:not(.ui-group-row)').length, games: box.querySelectorAll('[data-pcmp-walks] .fl-wg').length, bars: box.querySelectorAll('.fl-db-row').length, text: box.innerText, base: [...box.querySelectorAll('.fl-cmp-base')].map(x => x.textContent), over: document.documentElement.scrollWidth - innerWidth}; });
    assert.deepEqual(pc.names, pitched, 'both pitchers on one radar'); assert.deepEqual(pc.axes, [3, 3, 3, 3], 'axis name and both numbers');
    assert.match(pc.title, /^[兩三四]項/); for (const n of pitched) assert.ok(pc.say.includes(n), 'the spoken label names both');
    assert.ok(pc.rows >= 15 && pc.games === 2 && pc.bars === 5, `details ${JSON.stringify([pc.rows, pc.games, pc.bars])}`);
    assert.doesNotMatch(pc.text, /越[高低]越好/); assert.ok(pc.base.every(t => /^隊平均 [\d.]+%$/.test(t)), pc.base.join());
    assert.ok(pc.ring.every(r => r.s >= 2 && r.l >= -0.5 && r.r >= -0.5), `the ring stays inside its section ${JSON.stringify(pc.ring)}`); assert.ok(pc.over <= 0, 'no sideways scroll');
    await page.evaluate(() => { allGames = window.allGames = window.__pitchBefore; renderAll(); });

    // R15: 隊史 links to the career ranks.
    await go(page, 'Records');
    assert.ok(await visible(page, '[data-records-career]'), 'R15: 生涯排行在排行榜 ›');
    // L-20: no date chip where dates change nothing.
    for (const t of ['Records', 'Health', 'Games', 'Glossary']) {
      await go(page, t);
      assert.equal(await visible(page, '#uiDatePill'), false, `L-20: no date chip on ${t}`);
    }
    await go(page, 'Overview');
    assert.ok(await visible(page, '#uiDatePill'), 'L-20: the date chip stays where dates matter');

    // R9 + L-27: review menu order and one title.
    await go(page, 'Games');
    await page.waitForTimeout(600);
    assert.equal(await visible(page, '.v2-shell > .v2-head'), false, 'L-27: no second 覆盤 title');
    if (await page.locator('.v2r-more').count()) {
      await page.click('.v2r-more');
      await page.waitForTimeout(400);
      const menu = await page.evaluate(() => {
        const layer = document.querySelector('.v2r-layer') || document;
        const items = [...layer.querySelectorAll('button')].filter(b => b.getClientRects().length).map(b => b.textContent.replace(/\s+/g, ''));
        return {first: items.find(t => /補紀錄|編輯比賽|撤銷|刪除/.test(t)), download: items.some(t => /下載賽後圖/.test(t))};
      });
      assert.match(menu.first || '', /^補紀錄・改紀錄/, 'R9: 補紀錄・改紀錄 first');
      assert.equal(menu.download, false, 'R9: no download item in ⋯');
    }

    // L-05: one name for the navigation.
    const navNames = await page.evaluate(() => [document.getElementById('uiMoreNavigation')?.textContent || document.querySelector('.ui-mobile-nav [data-group="more"], .ui-mobile-nav button:last-child')?.textContent || '',
      getComputedStyle(document.getElementById('mainNavigation'), '::before').content]);
    assert.ok(navNames.every(t => /更多/.test(t)), `L-05: 更多 everywhere (${navNames.join(' / ')})`);

    // 新增2: 「完整說明 ›」 in a tap-open explanation (the team numbers on 總覽 open one), and it lands on that glossary entry.
    await go(page, 'Overview');
    const opened = await page.evaluate(() => {
      const el = [...document.querySelectorAll('#panelOverview [data-touch-detail]')].find(e => e.getClientRects().length && /打擊率|整體攻擊|攻擊指數/.test(e.dataset.touchDetail));
      if (!el) return false;
      el.click(); return true;
    });
    assert.ok(opened, '新增2: 總覽 has a tap-open team number');
    await page.waitForTimeout(400);
    const more = await page.evaluate(() => { const b = document.querySelector('.ui-touch-detail .ui-detail-more'); return b ? {text: b.textContent, key: b.dataset.glossKey} : null; });
    assert.ok(more && /完整說明/.test(more.text) && more.key, `新增2: 完整說明 › with its glossary key ${JSON.stringify(more)}`);
    await page.locator('.ui-touch-detail .ui-detail-more').click();
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => document.body.dataset.page), 'Glossary', '新增2: 完整說明 › opens 指標說明');
    assert.deepEqual(errors, [], 'no page errors on the phone');
    await context.close();

    // ---------- D2: 繼續記錄 capsule only while a game is open ----------
    const live = await openPage(browser, 390, 844, () => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('rebas_active_game', JSON.stringify({id: 'g_preview_live', date: '2026-12-15', opponent: '預覽對手', ourRole: '先攻', lineup: [], startingLineup: [], substitutions: [], pitcherName: null,
        currentInning: 1, currentHalf: 'top', currentOuts: 0, currentBases: {first: null, second: null, third: null}, currentBatterIdx: 0, status: 'in_progress', finalScore: {us: 0, opp: 0}, scoreTracked: true,
        innings: [{inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [], defensiveEvents: []}]}));
    });
    await go(live.page, 'Overview');
    await live.page.waitForTimeout(1100);
    assert.ok(await visible(live.page, '#flLiveGameBar'), 'D2: 繼續記錄 shows while a game is open');
    await live.page.click('#flLiveGameBar');
    await live.page.waitForTimeout(500);
    assert.equal(await live.page.evaluate(() => document.body.dataset.page), 'Scorebook', 'D2: one tap back to 場記');
    await live.context.close();
    const idle = await openPage(browser, 390, 844);
    await go(idle.page, 'Overview');
    await idle.page.waitForTimeout(1100);
    assert.equal(await visible(idle.page, '#flLiveGameBar'), false, 'D2: no capsule without a game');
    await idle.context.close();

    // Overflow 0 on every page at eight widths: ui-responsive.cjs.
    {
      // G-14: tablet sideways with a short screen — page name and sub-tabs on one row.
      const v = await openPage(browser, 1024, 768);
      await go(v.page, 'Lineup');
      const g14 = await v.page.evaluate(() => { const h = document.querySelector('.ui-page-heading'); const s = document.querySelector('.fl-subnav'); return h.classList.contains('fl-g14') && h.contains(s); });
      assert.ok(g14, 'G-14: the sub-tabs share the title row at 1024×768');
      assert.deepEqual(v.errors, [], 'no page errors at 1024');
      await v.context.close();
    }
    console.log('WO-20 G2 flow checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
