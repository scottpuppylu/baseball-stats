// Isolated preview only: the version history is its own page (參考 › 版本紀錄), reachable from Home and the menu.
const assert = require('node:assert/strict');
const {openMenu} = require('./helpers/menu.cjs');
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
      await page.waitForFunction(() => !document.documentElement.classList.contains('fl-booting'), null, {timeout: 20000}); // was 3 s and ignored: on a machine out of memory the next line then read an empty page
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
          first: panel.firstElementChild.matches('[data-milestones]') && box.previousElementSibling === panel.firstElementChild,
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
      assert.ok(roadmap.first, 'the milestones come first, then the roadmap');
      assert.equal(roadmap.title, '接下來要做的事');
      assert.equal(roadmap.rows, roadmap.expected.length);
      assert.deepEqual(roadmap.tags, roadmap.expected);
      assert.equal(roadmap.wrappedTags, 0, 'status tags stay on one line');
      assert.equal(roadmap.overflow, 0, 'nothing in the roadmap overflows');
      assert.deepEqual(roadmap.orphans, [], 'no roadmap sentence or count note ends with three characters or fewer alone on a line');
      // WO-26 開發里程碑: loads on its own, starts on the newest release, and the chart, rows, arrows and slider agree.
      const ms = page.locator('#panelChangelog [data-milestones]');
      await ms.locator('.ms-row').first().waitFor();
      const read = () => page.evaluate(() => { const h = document.querySelector('[data-milestones]'), t = k => h.querySelector(`[data-ms-${k}]`).textContent; const M = window.MILESTONES;
        const k = [...h.querySelectorAll('.ms-row')].findIndex(r => r.getAttribute('aria-pressed') === 'true'), i = Number(h.querySelector('.ms-range').value);
        return {i, k, shown: Number(t('score')), row: Number(h.querySelectorAll('.ms-row')[k].querySelector('b').textContent), want: M.score(M.METRICS[k], i), name: t('name'), wantName: M.STAGES[i].name, checks: h.querySelectorAll('.ms-why li').length,
          lines: h.querySelectorAll('.ms-line:not(.is-plan)').length, last: M.STAGES.length - 1, now: M.now, wide: [...h.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length,
          small: [...h.querySelectorAll('button, summary, input')].filter(e => e.getBoundingClientRect().height < 39.5).length}; });
      const agrees = async (what, want) => { const r = await read(); assert.equal(r.shown, r.want, what); assert.equal(r.row, r.want, what); assert.equal(r.name, r.wantName, what); assert.equal(r.wide, 0, `${what}: nothing wider than the page`); assert.equal(r.small, 0, `${what}: controls are at least 40 px`); for (const key in want) assert.equal(r[key], want[key], `${what}: ${key}`); return r; };
      const start = await agrees('opens on the newest release', {k: 0, lines: 9}); assert.equal(start.i, start.now);
      await ms.locator('.ms-row').nth(4).click(); await agrees('a tapped measure', {k: 4, checks: 10, i: start.now});
      await ms.locator('[data-ms-go="-1"]').click(); await agrees('one back', {i: start.now - 1});
      await ms.locator('.ms-range').fill(String(start.last)); await agrees('the slider reaches the plan', {i: start.last});
      assert.ok(await ms.locator('[data-ms-go="1"]').isDisabled(), 'nothing after the last one');
      await ms.locator('.ms-range').fill('0'); await agrees('the first release', {i: 0});
      await ms.locator('[data-ms-open]').click(); assert.ok(await page.evaluate(() => document.querySelector('[data-ms-big] img').naturalWidth === 480), 'the picture of that day opens large');
      await page.locator('[data-ms-big]').click(); assert.ok(await page.evaluate(() => !document.querySelector('[data-ms-big]').open), 'and closes with a tap');
      // The exhibition: every hall is there, the guide jumps to one, its releases unfold, before/after moves, a picture opens large.
      const show = await page.evaluate(() => { const h = document.querySelector('[data-milestones]'), M = window.MILESTONES; return {halls: h.querySelectorAll('.mx-hall').length, want: M.HALLS.length + 1, wall: h.querySelectorAll('.mx-wall button').length,
        store: h.querySelectorAll('.mx-store li').length, items: M.STORE.items.length, left: h.querySelectorAll('.mx-left li').length, open: M.METRICS.flatMap(m => m.checks || []).filter(c => M.state(c, M.now) === 'no').length}; });
      assert.deepEqual([show.halls, show.wall, show.store, show.left], [show.want, 8, show.items, show.open]);
      await ms.locator('[data-mx-to]').nth(5).click();
      await page.waitForFunction(() => { const r = document.querySelectorAll('.mx-hall')[5].getBoundingClientRect(); return r.top > -20 && r.top < innerHeight / 2; });
      const hall = ms.locator('.mx-hall').nth(5); await hall.locator('summary').click(); await hall.locator('.mx-log li').first().waitFor();
      assert.equal(await hall.locator('.mx-log > li').count(), await page.evaluate(() => { const h = MILESTONES.HALLS[5]; return CHANGELOG.filter(c => c.v.slice(1, 7) >= h.from && c.v.slice(1, 7) <= h.to).length; }), 'a hall lists its own releases');
      const cut = ms.locator('.mx-cut').first(); await cut.scrollIntoViewIfNeeded(); await cut.locator('input').fill('80');
      assert.equal(await cut.evaluate(e => e.style.getPropertyValue('--cut')), '80%', 'before and after follow the slider');
      await ms.locator('.mx-wall button').first().click(); assert.ok(await page.evaluate(() => document.querySelector('[data-ms-big]').open), 'a picture on the wall opens large');
      await page.locator('[data-ms-big]').click();
      await page.evaluate(async () => { for (const i of document.querySelectorAll('[data-milestones] img[loading]')) { i.loading = 'eager'; await i.decode().catch(() => {}); } });
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-milestones] img[loading]')].filter(i => !i.naturalWidth).map(i => i.src)), [], 'every picture loads');
      await agrees('after the walk', {i: 0}); await page.evaluate(() => scrollTo(0, 0));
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
      await openMenu(page);
      assert.ok(await page.locator('#btnTabChangelog').isVisible(), 'listed in the menu');
      await page.keyboard.press('Escape');
      await page.goBack();
      await page.waitForFunction(() => document.body.dataset.page === 'Home');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scrolling');
      assert.deepEqual(errors, []);
      results.push({engine, width, versions: await page.evaluate(() => CHANGELOG.length)});
    } finally { await browser.close(); }
  }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(e => { console.error(e); process.exitCode = 1; });
