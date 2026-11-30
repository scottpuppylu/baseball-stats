// Isolated preview only: the version history is its own page (參考 › 版本紀錄), reachable from Home and the menu.
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
(async () => {
  const results = [];
  for (const [engine, width] of [['chrome', 390], ['chrome', 1440], ['webkit', 390]]) {
    const browser = await (engine === 'webkit' ? webkit.launch() : chromium.launch({channel: 'chrome', headless: true}));
    try {
      const page = await browser.newPage({viewport: {width, height: 900}, hasTouch: width < 768}), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.waitForFunction(() => window.teamRecords && !syncStatusBadge.textContent.includes('連線同步中'));
      assert.equal(await page.evaluate(() => document.body.dataset.page), 'Home', 'the app opens on Home');
      // fl-booting hides the page until the next frame, so innerText is empty until it is gone (WO-05B7R4).
      await page.waitForFunction(() => !document.documentElement.classList.contains('fl-booting'), null, {timeout: 3000}).catch(() => {});
      // Home links to the current version's notes.
      const version = await page.evaluate(() => document.body.innerText.match(/v\d{6}\.\d{4}/)[0]);
      const homeLink = page.locator('#panelHome .fl-home-foot [data-go="Changelog"]');
      assert.match(await homeLink.textContent(), new RegExp(version.replace('.', '\\.')));
      await homeLink.click();
      assert.ok(await page.locator('#panelChangelog').isVisible(), 'the version page opens');
      // 接下來要做的事 sits above the history, one row per ROADMAP item, with no wrapped tags or sideways overflow.
      const roadmap = await page.evaluate(() => {
        const box = document.querySelector('#panelChangelog .fl-roadmap');
        const panel = document.querySelector('#panelChangelog');
        const tags = [...box.querySelectorAll('.fl-roadmap-tag')];
        return {
          first: panel.firstElementChild === box,
          title: box.querySelector('h2').textContent,
          rows: box.querySelectorAll('.fl-roadmap-item').length,
          tags: tags.map(t => t.textContent),
          wrappedTags: tags.filter(t => t.getClientRects().length !== 1 || t.getBoundingClientRect().height > 30).length,
          overflow: [box, ...box.querySelectorAll('*')].filter(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth + 1).length,
          expected: ROADMAP.map(item => item.status),
          // A line ending with only one to three characters (a lone 。, or 「收起。」) reads as a bad break.
          orphans: [...box.querySelectorAll('.fl-roadmap-text'), document.querySelector('#panelChangelog .fl-panel-note')].filter(el => {
            const node = el.firstChild, tops = [];
            for (let i = 0; node && i < node.length; i++) {
              const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
              const rect = range.getClientRects()[0]; if (rect) tops.push(Math.round(rect.top));
            }
            const last = tops[tops.length - 1];
            return new Set(tops).size > 1 && tops.filter(top => Math.abs(top - last) < 3).length <= 3;
          }).map(el => el.textContent),
        };
      });
      assert.ok(roadmap.first, 'the roadmap is the first block on the page');
      assert.equal(roadmap.title, '接下來要做的事');
      assert.equal(roadmap.rows, roadmap.expected.length);
      assert.deepEqual(roadmap.tags, roadmap.expected);
      assert.equal(roadmap.wrappedTags, 0, 'status tags stay on one line');
      assert.equal(roadmap.overflow, 0, 'nothing in the roadmap overflows');
      assert.deepEqual(roadmap.orphans, [], 'no roadmap sentence or count note ends with three characters or fewer alone on a line');
      const versions = page.locator('#panelChangelog .changelog-version');
      await versions.first().waitFor();
      assert.equal(await versions.count(), await page.evaluate(() => CHANGELOG.length));
      assert.equal(await versions.first().evaluate(e => e.open), true, 'the current version is open');
      assert.match(await versions.first().textContent(), new RegExp(version.replace('.', '\\.')));
      assert.equal(await versions.nth(1).evaluate(e => e.open), false, 'older versions are folded');
      await versions.nth(1).locator('summary').click();
      await page.waitForFunction(() => document.querySelectorAll('#panelChangelog .changelog-version')[1].open);
      assert.equal(await page.evaluate(() => document.querySelector('#panelGlossary #versionHistory')), null, 'no longer tucked under the glossary');
      // Also listed with the glossary under 參考 in the menu, and Back returns to Home.
      if (width < 768) await page.locator('#uiMoreNavigation').click();
      assert.ok(await page.locator('#btnTabChangelog').isVisible(), 'listed in the menu');
      if (width < 768) await page.keyboard.press('Escape');
      await page.goBack();
      await page.waitForFunction(() => document.body.dataset.page === 'Home');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scrolling');
      assert.deepEqual(errors, []);
      results.push({engine, width, versions: await page.evaluate(() => CHANGELOG.length)});
    } finally { await browser.close(); }
  }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(e => { console.error(e); process.exitCode = 1; });
