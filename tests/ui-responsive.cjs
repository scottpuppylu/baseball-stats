// Run against tests/ui-preview-server.cjs only. Playwright may be provided via NODE_PATH.
// Example: UI_CDP_URL=http://127.0.0.1:7293 node tests/ui-responsive.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
const {PAGE_HELPERS, readPage, settled, checkPage, checkWidth} = require('./helpers/page-rules.cjs');
const ZH_NAME = {'OPS': '整體攻擊', 'OPS+': '攻擊指數', 'wOBA+': '綜合打擊指數', 'wRC+': '得分創造指數', 'ISO': '長打力',
  'BABIP': '場內安打率', 'WHIP': '每局被上壘', 'FIP': '獨立防禦率'};
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
fs.mkdirSync(output, {recursive: true});
const pages = ['Home','Overview','Profile','Leaderboard','Analytics','Compare','Lineup','Scorebook','Games','Pitching','Records','Glossary','Health','Changelog'];
const sizes = [[320,568],[390,844],[844,390],[768,1024],[820,1180],[1024,768],[1440,900],[1920,1080]];
const results = [];
let browser;
const contexts = [];
(async () => {
  browser = process.env.UI_CDP_URL ? await chromium.connectOverCDP(process.env.UI_CDP_URL) : await chromium.launch();
  let externalGitHub = 0;
  for (const [width, height] of sizes) {
    const context = await browser.newContext({viewport: {width,height}, isMobile: width < 768, hasTouch: width < 1024});
    contexts.push(context);
    await context.addInitScript(games => localStorage.setItem('rebas_all_games', JSON.stringify(games)), JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'data', 'games.json'), 'utf8')));
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(PAGE_HELPERS);
    page.on('dialog', d => d.dismiss());
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('uiPageTitle') && document.getElementById('syncStatusBadge').textContent.includes('同步') && window.teamRecords && !document.documentElement.classList.contains('fl-booting'));
    const visited = [];
    for (const name of pages) {
      if (width < 768) await page.locator('#uiMoreNavigation').click();
      else if (await page.locator('#uiDrawerToggle').isVisible()) await page.locator('#uiDrawerToggle').click();
      await page.locator(`#btnTab${name}`).click();
      await page.waitForFunction(name => !document.getElementById(`panel${name}`).classList.contains('hidden') && document.querySelector(`#btnTab${name}[aria-current="page"]`), name);
      await settled(page);
      const found = await page.evaluate(readPage);
      visited.push({name, found});
      const measure = await page.evaluate(() => {
        const clipped = [...document.querySelectorAll('main button, main input, main select')].filter(el => {
          if (!el.getClientRects().length) return false;
          const r = el.getBoundingClientRect();
          if (r.left >= -1 && r.right <= innerWidth + 1) return false;
          let parent = el.parentElement;
          while (parent && parent !== document.body) {
            if (['auto','scroll'].includes(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth + 1) return false;
            parent = parent.parentElement;
          }
          return true;
        }).map(el => el.id || el.textContent.trim().slice(0,40));
        // clientWidth excludes a classic (Windows) scrollbar, so compare against it rather than the viewport.
        // When the page is wider than the screen, name the elements that stick out so a failure says what to fix.
        const wide = [];
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
          // Hide one subtree at a time, walking down into the one whose removal ends the overflow, to name the culprit.
          let scope = document.body;
          for (let depth = 0; depth < 12 && scope; depth++) {
            let next = null;
            for (const el of scope.children) {
              const old = el.style.display; el.style.display = 'none';
              const sw = document.documentElement.scrollWidth; el.style.display = old;
              if (sw <= document.documentElement.clientWidth) { next = el; break; }
            }
            if (!next) break;
            const r = next.getBoundingClientRect();
            wide.push(`${next.tagName}.${String(next.className).slice(0, 30)}#${next.id}:${Math.round(r.left)}-${Math.round(r.right)}w${Math.round(next.scrollWidth)}`);
            scope = next;
          }
        }
        return {width: innerWidth, clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth, clipped, wide};
      });
      results.push({width,height,page:name,...measure});
      assert.ok(measure.scrollWidth <= measure.clientWidth, `${width}: ${name} page overflow (${measure.scrollWidth} > ${measure.clientWidth}) ${JSON.stringify(measure.wide)}`);
      assert.deepEqual(measure.clipped, [], `${width}: ${name} clipped controls`);
      checkPage(found, name, width);
      if (name === 'Overview' || (width === 390 && ['Profile','Lineup','Scorebook'].includes(name))) await page.screenshot({path: path.join(output, `${width}-${height}-${name}.png`)});
    }
    const across = checkWidth(visited, width);
    console.log(JSON.stringify({width, ...across}));
    assert.deepEqual(errors, [], `${width} runtime errors`);
    if (width === 390 || width === 1440) {
      // A tap on a code opens its detail; the first line starts with the Chinese name.
      await page.evaluate(() => uiNavigation.openPage('Profile'));
      await settled(page);
      const codes = await page.evaluate(() => [...new Set([...document.querySelectorAll('main abbr.g3-code')].filter(a => a.getClientRects().length).map(a => a.textContent))]);
      assert.ok(codes.includes('OPS+') && codes.includes('ISO'), `the profile shows OPS+ and ISO as codes (${codes})`);
      for (const code of codes) {
        const first = await page.evaluate(c => {
          const tag = [...document.querySelectorAll('main abbr.g3-code')].find(a => a.getClientRects().length && a.textContent === c);
          tag.scrollIntoView({block: 'center'}); tag.click();
          const text = document.querySelector('.ui-touch-detail span')?.textContent || '';
          window.uiTouchDetail?.close();
          return text.split('\n')[0];
        }, code);
        assert.ok(first.startsWith(ZH_NAME[code]) || first.startsWith(`${code}（${ZH_NAME[code]}`), `${code}: the detail starts with ${ZH_NAME[code]} (got 「${first}」)`);
      }
      // The radar's axis names are the same codes.
      const axes = await page.evaluate(() => (window.Chart && Chart.getChart(document.getElementById('radarChart'))?.data.labels || []).map(l => [].concat(l)[0])); // G3 round 2 (G3_VERIFY 3): each label is [axis name, value line…]
      assert.ok(axes.includes('ISO') && axes.includes('場內安打率'), `radar axes use the codes (${axes})`);
    }
    // Every original summary column remains reachable through "all".
    if (width < 768) { // the 數據 tab reopens the group's last page; the segmented control picks 總覽
      await page.locator('.ui-mobile-nav [data-group="球隊數據"]').click();
      if (!(await page.locator('#panelOverview').isVisible())) await page.locator('.fl-subnav [data-sub="Overview"]').click();
    } else { if (await page.locator('#uiDrawerToggle').isVisible()) await page.locator('#uiDrawerToggle').click(); await page.locator('#btnTabOverview').click(); }
    await page.locator('#uiSummaryColumns').selectOption('all');
    // R72 (WO-23 item 3): the wRC+ column was retired from the summary table (23 -> 22).
    // R72 (WO-24 G2): the SDI column was taken off the summary table (item 7, ruling 7) (22 -> 21).
    assert.equal(await page.locator('#viewSummary thead th:visible').count(), 21);
    if (width < 768) {
      await page.locator('#uiDatePill').click(); // WO-20 G2 (G-05): the range chip opens the panel in 日期範圍 mode
      assert.ok(await page.locator('#filterStartDate').isVisible());
      await page.locator('#filterStartDate').fill('2026-09-01');
      await page.locator('#filterEndDate').fill('2026-09-30');
      await page.locator('#flTools .fl-tools-done').click();
      assert.match(await page.locator('#uiDateToggle').textContent(), /2026-09-01/);
      await page.setViewportSize({width: 844, height: 390});
      assert.equal(await page.locator('#filterStartDate').inputValue(), '2026-09-01');
      await page.setViewportSize({width, height});
      assert.equal(await page.locator('#filterEndDate').inputValue(), '2026-09-30');
      await page.locator('#uiMoreNavigation').click();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#uiMoreNavigation').getAttribute('aria-expanded'), 'false');
    }
    // Coach settings must fit and close without altering saved data.
    // WO-20 G2 (R12): 守位設定 lives on the lineup page (the tools panel only links there).
    await page.evaluate(() => switchMainTab('tabLineup'));
    await page.locator('#uiLineupDefense').click();
    const bounds = await page.locator('#defenseModal > div').boundingBox();
    await page.screenshot({path: path.join(output, `${width}-${height}-Defense.png`)});
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= height + 1, `${width}x${height} modal bounds ${JSON.stringify(bounds)}`);
    await page.locator('#defenseModal button[onclick="closeDefenseModal()"]').first().click();
    assert.deepEqual(errors, [], `${width} runtime errors`);
    assert.deepEqual(await page.evaluate(() => window.__previewWrites || []), [], `${width} nothing written`);
    await context.close();
  }
  assert.equal(externalGitHub, 0, 'preview must not contact real GitHub');
  const report = {layouts: results.length, externalGitHubRequests: externalGitHub, results};
  fs.writeFileSync(path.join(output, 'responsive-report.json'), JSON.stringify(report,null,2));
  console.log(JSON.stringify({layouts: results.length, output, externalGitHubRequests: externalGitHub}));
  // Disconnect only: the agent-browser session remains available for review.
  await browser.close();
})().catch(async error => {
  fs.writeFileSync(path.join(output,'failure.json'), JSON.stringify({error:error.message,results},null,2));
  console.error(error.message);
  await Promise.allSettled(contexts.map(context => context.close()));
  await browser?.close();
  process.exitCode = 1;
});
