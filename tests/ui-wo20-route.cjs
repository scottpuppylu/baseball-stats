// Isolated preview only: WO-20 G2 網址與返回鍵 (總監裁定 1–5; UX_FLOW_AUDIT line 32, NAV-4, NAV-5; docs/DESIGN.md §4.7 L-07～L-10).
// The three Back mistakes the UX audit found are locked out here:
//   ① 主頁「近期比賽」 card → 覆盤 → Back = 主頁 (not 場記, the page the tap passed through), with the home page's scroll kept;
//   ② 覆盤 「⋯」 sheet open → Back = the sheet closes, same page, same title;
//   ③ phone 「更多」 sheet / tablet (768, 1024) drawer open → Back = it closes, still on the same page of the site.
// And: every kind of address opens the same screen after a reload (page, player, game, glossary entry, comparison,
// leaderboard view, date range); an ordinary page change adds one history entry (not two); tapping the current tab to
// scroll back up adds none; a layer closed in place (×, 完成, Esc) leaves no entry behind.
const assert = require('node:assert/strict');
const {openTool} = require('./helpers/menu.cjs');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const shots = process.env.UI_ROUTE_SHOTS || ''; // optional folder for screenshots (manual review only)

async function openPage(browser, width, height, path = '/') {
  const context = await browser.newContext({viewport: {width, height}, isMobile: width < 768, hasTouch: width < 1200});
  await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.goto(url + path);
  await ready(page);
  return {context, page, errors};
}
const ready = page => page.waitForFunction(() => typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting')
  && window.wo20 && window.flRoute && history.state && history.state.fl, null, {timeout: 60000}).then(() => page.waitForTimeout(700));
// After an action: the address is written once the new page has painted (one frame and a task).
const settled = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(() => setTimeout(r, 30)), 0))));
const at = page => page.evaluate(() => ({
  page: document.body.dataset.page, len: history.length, idx: navigation.currentEntry.index, entries: navigation.entries().length /* Chrome's Navigation API: this site's entries only */, route: history.state && history.state.route, overlay: history.state && history.state.overlay,
  hash: location.hash, search: location.search, y: Math.round(scrollY), title: document.getElementById('uiPageTitle')?.textContent || '',
  open: ['ui-nav-open', 'fl-tools-open', 'v2r-sheet-on'].filter(c => document.body.classList.contains(c)).concat(document.getElementById('flSearch') ? ['search'] : [])
    .concat(document.querySelector('body > .ui-touch-detail') ? ['detail'] : []),
  origin: location.origin
}));
const back = async page => { await page.goBack(); await settled(page); return at(page); };
const shot = async (page, name) => { if (shots) await page.screenshot({path: require('node:path').join(shots, `${name}.png`)}); };
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  const results = [];
  try {
    // ================= Phone 390: the three mistakes =================
    {
      const {context, page, errors} = await openPage(browser, 390, 844);
      const start = await at(page);
      assert.equal(start.page, 'Home');
      assert.equal(start.route, '', 'Home has no hash');
      assert.equal(start.len, 2, 'opening the site adds one entry (after about:blank), Home');

      // ① 近期比賽 card → 覆盤 (the tap passes 場記 on the way) → Back = 主頁 at the same scroll.
      const cardY = await page.evaluate(() => {
        const card = [...document.querySelectorAll('#panelHome .fl-rail [data-game]')][0];
        window.scrollTo({top: card.getBoundingClientRect().top + scrollY - 420, behavior: 'instant'});
        return {y: Math.round(scrollY), id: card.dataset.game};
      });
      assert.ok(cardY.y > 100, `the card is below the fold (scrolled ${cardY.y})`);
      await settled(page);
      await shot(page, '390-1-home-before-card');
      // A tap at the card's place on screen (a locator click may first scroll the card elsewhere).
      const spot = await page.evaluate(id => {
        const r = document.querySelector(`#panelHome .fl-rail [data-game="${id}"]`).getBoundingClientRect();
        const x = r.left + Math.min(40, r.width / 2), y = r.top + r.height / 2;
        return {x, y, hit: Boolean(document.elementFromPoint(x, y)?.closest(`[data-game="${id}"]`)), scroll: Math.round(scrollY)};
      }, cardY.id);
      assert.ok(spot.hit, '① the card is on screen to tap');
      await page.mouse.click(spot.x, spot.y);
      await page.waitForFunction(() => document.body.dataset.page === 'Games');
      await settled(page);
      const game = await at(page);
      assert.equal(game.len, start.len + 1, '① one tap = one entry (場記 on the way leaves none)');
      assert.equal(game.hash, `#/game/${encodeURIComponent(cardY.id)}`, '① the game has its own address');
      await shot(page, '390-1-review');
      const home = await back(page);
      assert.equal(home.page, 'Home', '① Back from 覆盤 returns to 主頁, not 場記');
      assert.ok(Math.abs(home.y - spot.scroll) <= 2, `① 主頁's scroll is kept (${home.y} vs ${spot.scroll} at the tap)`);
      assert.equal(home.hash, '');
      await shot(page, '390-1-home-after-back');
      await page.goForward(); await settled(page);
      assert.equal((await at(page)).page, 'Games', 'Forward returns to the same game');

      // ② 覆盤 ⋯ open → Back closes it; page, title and address unchanged.
      await page.evaluate(() => scrollTo({top: 0, behavior: 'instant'}));
      const menu = page.locator('.v2r [data-r="menu"]').first();
      await menu.scrollIntoViewIfNeeded();
      await settled(page);
      const before = await at(page);
      await menu.click();
      await page.waitForFunction(() => document.body.classList.contains('v2r-sheet-on'));
      await settled(page);
      const sheet = await at(page);
      assert.equal(sheet.overlay, 'sheet', '② the open sheet has its own entry');
      await shot(page, '390-2-menu-open');
      const closed = await back(page);
      assert.deepEqual(closed.open, [], '② Back closes the ⋯ sheet');
      assert.equal(closed.page, 'Games');
      assert.equal(closed.title, before.title, '② the page title is unchanged');
      assert.equal(closed.hash, before.hash, '② the address is unchanged');
      assert.equal(closed.y, before.y, '② the scroll is unchanged');
      await shot(page, '390-2-menu-after-back');
      // Closed in place (×): its entry is taken back out, so the next Back goes to the page before (主頁).
      await menu.click();
      await page.waitForFunction(() => document.body.classList.contains('v2r-sheet-on'));
      await settled(page);
      await page.locator('.v2r-sheet .v2s-x[data-r="close"]').first().click();
      await settled(page); await page.waitForTimeout(150); await settled(page);
      assert.equal((await at(page)).overlay, '', 'the × leaves the page entry current');
      assert.equal((await back(page)).page, 'Home', 'after × the next Back is the previous page');
      await page.goForward(); await settled(page);

      // ③ 更多 sheet open → Back closes it, same page, still in the site.
      await page.locator('#uiMoreNavigation').click();
      await page.waitForFunction(() => document.body.classList.contains('ui-nav-open'));
      await settled(page);
      assert.equal((await at(page)).overlay, 'nav');
      await shot(page, '390-3-more-open');
      const sheetBack = await back(page);
      assert.deepEqual(sheetBack.open, [], '③ Back closes 更多');
      assert.equal(sheetBack.page, 'Games', '③ the same page stays');
      assert.equal(sheetBack.origin, new URL(url).origin, '③ still in the site');
      await shot(page, '390-3-more-after-back');
      // 更多 → Esc: the entry goes with it, so Back goes to the previous page.
      await page.locator('#uiMoreNavigation').click();
      await page.waitForFunction(() => document.body.classList.contains('ui-nav-open'));
      await settled(page);
      await page.keyboard.press('Escape');
      await settled(page); await page.waitForTimeout(150);
      assert.equal((await back(page)).page, 'Home', 'after Esc the next Back is the previous page');

      // Other layers: 搜尋, 工具, a tap-open explanation.
      for (const [name, open, isOpen] of [
        ['search', () => openTool(page, 'flSearchButton'), () => Boolean(document.getElementById('flSearch'))],
        ['tools', () => openTool(page, 'flToolsButton'), () => document.body.classList.contains('fl-tools-open')],
        ['detail', () => page.evaluate(() => window.uiTouchDetail.open('攻擊指數 120')), () => Boolean(document.querySelector('body > .ui-touch-detail'))]
      ]) {
        const was = await at(page);
        await open();
        await page.waitForFunction(isOpen);
        await settled(page);
        const opened = await at(page);
        assert.equal(opened.overlay, name, `${name}: has its own entry`);
        const after = await back(page);
        assert.deepEqual(after.open, [], `${name}: Back closes it`);
        assert.equal(after.page, was.page, `${name}: the same page stays`);
        assert.equal(after.route, was.route, `${name}: the same address`);
        assert.equal(after.len, opened.len, `${name}: Back adds nothing (the layer's one entry stays forward)`);
      }
      // A search result replaces the search's entry: one entry for search + result, Back returns to 主頁.
      const beforeSearch = await at(page);
      await openTool(page, 'flSearchButton');
      await page.waitForFunction(() => document.getElementById('flSearch'));
      await settled(page);
      await page.locator('#flSearch input').fill('指標說明');
      await page.locator('#flSearch .fl-search-item').first().click();
      await page.waitForFunction(() => document.body.dataset.page === 'Glossary');
      await settled(page);
      const result = await at(page);
      assert.equal(result.overlay, '');
      assert.equal(result.hash, '#/glossary');
      assert.equal((await back(page)).page, beforeSearch.page, 'Back from a search result returns to where the search began');

      // Ordinary page changes: +1 each; tapping the current tab to scroll up: +0.
      const tabs = ['球員', '球隊數據', '比賽'];
      for (const group of tabs) {
        const was = await at(page);
        await page.locator(`.ui-mobile-nav [data-group="${group}"]`).click();
        await page.waitForFunction(p => document.body.dataset.page !== p, was.page);
        await settled(page);
        const now = await at(page);
        assert.equal(now.idx, was.idx + 1, `${group}: one page change = one step`);
        assert.equal(now.entries, now.idx + 1, `${group}: and exactly one entry (nothing left after it)`);
        assert.notEqual(now.route, was.route);
      }
      await page.evaluate(() => scrollTo({top: 500, behavior: 'instant'}));
      await settled(page);
      const scrolled = await at(page);
      await page.locator('.ui-mobile-nav [data-group="比賽"]').click();
      await page.waitForFunction(() => scrollY < 8);
      await settled(page);
      const retap = await at(page);
      assert.equal(retap.len, scrolled.len, 'tapping the current tab (back to the top) adds no entry');
      assert.equal(retap.idx, scrolled.idx);
      assert.equal(retap.route, scrolled.route);
      assert.equal(await overflow(page), 0, 'no sideways overflow');
      assert.deepEqual(errors, []);
      results.push({width: 390, ok: true});
      await context.close();
    }

    // ================= Tablets 768 and 1024: the drawer =================
    for (const [width, height] of [[768, 1024], [1024, 768]]) {
      const {context, page, errors} = await openPage(browser, width, height, '/#/leaderboard');
      const was = await at(page);
      assert.equal(was.page, 'Leaderboard');
      await page.locator('#uiDrawerToggle').click();
      await page.waitForFunction(() => document.body.classList.contains('ui-nav-open'));
      await settled(page);
      assert.equal((await at(page)).overlay, 'nav');
      await shot(page, `${width}-3-drawer-open`);
      const after = await back(page);
      assert.deepEqual(after.open, [], `${width}: Back closes the drawer`);
      assert.equal(after.page, 'Leaderboard', `${width}: the same page stays`);
      assert.equal(after.origin, new URL(url).origin, `${width}: still in the site`);
      assert.equal(after.len, was.len + 1);
      await shot(page, `${width}-3-drawer-after-back`);
      // A page picked in the drawer: the drawer's entry becomes that page; Back returns to 排行.
      await page.locator('#uiDrawerToggle').click();
      await page.waitForFunction(() => document.body.classList.contains('ui-nav-open'));
      await settled(page);
      await page.locator('#btnTabGlossary').click();
      await page.waitForFunction(() => document.body.dataset.page === 'Glossary');
      await settled(page); await page.waitForTimeout(150); await settled(page);
      assert.equal((await at(page)).hash, '#/glossary');
      assert.equal((await back(page)).page, 'Leaderboard', `${width}: Back from a drawer page returns to the page before`);
      assert.equal(await overflow(page), 0);
      assert.deepEqual(errors, []);
      results.push({width, ok: true});
      await context.close();
    }

    // ================= Addresses: every kind opens the same screen after a reload =================
    {
      const {context, page, errors} = await openPage(browser, 1440, 900);
      const data = await page.evaluate(() => ({
        players: [...document.getElementById('playerSelect').options].map(o => o.value).filter(Boolean),
        game: allGames.slice().sort((a, b) => a.date.localeCompare(b.date))[0].id,
        metric: [...document.getElementById('leaderboardMetricSelect').options].map(o => o.value)[2]
      }));
      const [p1, p2] = [data.players[data.players.length - 1], data.players[0]];
      const cases = [
        ['/', {page: 'Home'}],
        [`/#/player/${encodeURIComponent(p1)}`, {page: 'Profile', check: () => selectedPlayerName}, p1],
        [`/#/game/${encodeURIComponent(data.game)}`, {page: 'Games', check: () => gameAnalysis.current()}, data.game],
        ['/#/glossary/ops', {page: 'Glossary', check: () => document.getElementById('gloss-ops') && location.hash}, '#/glossary/ops'],
        [`/#/compare/${encodeURIComponent(p1)}/${encodeURIComponent(p2)}`, {page: 'Compare', check: () => [comparePlayerA.value, comparePlayerB.value].join('|')}, `${p1}|${p2}`],
        ['/#/pitching/rank?k=kRate', {page: 'Pitching', check: () => !!document.getElementById('pitcherRank').getClientRects().length}, true], // PO-318: pitcher ranks live in 投手
        ['/#/leaderboard?span=career', {page: 'Leaderboard', check: () => !document.getElementById('leaderboardCareer').hidden}, true],
        [`/#/leaderboard?m=${encodeURIComponent(data.metric)}`, {page: 'Leaderboard', check: () => document.getElementById('leaderboardMetricSelect').value}, data.metric],
        ...[['overview', 'Overview'], ['analytics', 'Analytics'], ['lineup', 'Lineup'], ['scorebook', 'Scorebook'], ['pitching', 'Pitching'], ['records', 'Records'],
          ['health', 'Health'], ['changelog', 'Changelog'], ['glossary', 'Glossary']].map(([slug, key]) => [`/#/${slug}`, {page: key}]),
        ['/?range=115#/overview', {page: 'Overview', check: () => [filterStartDate.value, filterEndDate.value].join('~')}, '2026-09-16~2027-09-15']
      ];
      for (const [address, want, value] of cases) {
        await page.goto('about:blank');
        await page.goto(url + address);
        await ready(page);
        for (const round of ['open', 'reload']) {
          if (round === 'reload') { await page.reload(); await ready(page); }
          await settled(page);
          const now = await at(page);
          assert.equal(now.page, want.page, `${address} (${round}) opens ${want.page}`);
          if (want.check) assert.deepEqual(await page.evaluate(want.check), value, `${address} (${round}) shows the same selection`);
          const wanted = new URL(url + address);
          assert.equal(decodeURIComponent(now.hash), decodeURIComponent(wanted.hash), `${address} (${round}) keeps its address`);
          if (wanted.search) assert.equal(now.search, wanted.search, `${address} (${round}) keeps the date range`);
          assert.equal(now.overlay, '');
        }
      }
      // 投球 view: the fixture has no pitching, so a 投球 address for a batter opens the 打擊 view and the address says so
      // (replaced, not added). With pitching data the same address keeps 投球 after a reload (checked on the real data, 8765).
      await page.goto('about:blank');
      await page.goto(url + `/#/player/${encodeURIComponent(p1)}?view=pitch`); await ready(page); await settled(page);
      const fallback = await at(page);
      assert.equal(fallback.page, 'Profile');
      assert.equal(decodeURIComponent(fallback.hash), `#/player/${p1}`, 'a view the player does not have falls back, in the address too');
      assert.equal(fallback.entries, 1, 'the corrected address replaces the first entry');
      // Selections on the same page replace the entry; the address follows.
      await page.goto(url + `/#/player/${encodeURIComponent(p1)}`); await ready(page);
      const one = await at(page);
      await page.locator('.fl-step [data-step="1"]').first().click(); // 下一位球員 ›
      await page.waitForFunction(n => selectedPlayerName !== n, p1);
      await settled(page);
      const two = await at(page);
      assert.equal(two.len, one.len, 'another player on the same page replaces the entry');
      assert.equal(two.idx, one.idx);
      assert.equal(decodeURIComponent(two.hash), `#/player/${await page.evaluate(() => selectedPlayerName)}`, 'the address follows the player shown');
      // A glossary entry opened from a page: one entry, Back returns.
      await page.evaluate(() => openGlossaryCard('obp'));
      await page.waitForFunction(() => document.body.dataset.page === 'Glossary');
      await settled(page);
      assert.equal((await at(page)).hash, '#/glossary/obp');
      assert.equal((await back(page)).page, 'Profile');
      assert.deepEqual(errors, []);
      results.push({addresses: cases.length + 1, ok: true});
      await context.close();
    }

    // ================= WO-54: a page opened by its address says the same as the page reached from 主頁 =================
    // Reduced motion on: it froze column widths at an old value (總覽 出席表 lost a column), and a page opened directly missed what the
    // tab switch does (排棒 推薦 never came; 比較 picked other people before the data was all in).
    {
      const queue = ['player', 'leaderboard', 'compare', 'lineup', 'overview', 'analytics', 'pitching', 'records', 'glossary'];
      const words = page => page.evaluate(() => {
        const out = [], walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const e = walk.currentNode.parentElement, t = walk.currentNode.textContent.trim(); if (t && e.offsetParent && !e.closest('script,style')) out.push(t); }
        return out;
      });
      const total = queue.length, differ = [];
      await Promise.all([0, 1, 2].map(async () => {
        while (queue.length) {
          const slug = queue.shift(), pair = [];
          for (const path of [`/#/${slug}`, '/']) {
            const context = await browser.newContext({viewport: {width: 390, height: 844}, reducedMotion: 'reduce'}), page = await context.newPage();
            await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
            await page.goto(url + path); await ready(page);
            if (path === '/') await page.evaluate(to => { location.hash = to; }, `#/${slug}`);
            pair.push(page);
          }
          let direct = [], switched = [];
          for (let i = 0; i < 16; i++) { // late parts (推薦打線, charts) arrive in their own time: wait until both have stopped at the same words
            await pair[0].waitForTimeout(500);
            [direct, switched] = await Promise.all(pair.map(words));
            if (i > 3 && direct.length && direct.join('') === switched.join('')) break;
          }
          const only = (x, y) => x.filter(t => !y.includes(t)).slice(0, 12).join(' | ');
          if (direct.join('') !== switched.join('')) differ.push(`${slug} ${direct.length}/${switched.length} · only direct: ${only(direct, switched)} · only switched: ${only(switched, direct)}`);
          await Promise.all(pair.map(page => page.context().close()));
        }
      }));
      assert.deepEqual(differ, [], 'opened by its address = reached from 主頁');
      results.push({direct: total, ok: true});
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(error => { console.error(error); process.exit(1); });
