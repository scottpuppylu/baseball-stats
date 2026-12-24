// Isolated preview only: WO-28 G1 bug fixes.
// B41: on a slow phone the scroll-reveal observer can report the same section twice in one batch (shown, then hidden
//      behind a section tab, or the reverse); acting on the older report left the shown 生涯紀錄 section blank. The
//      observer reports are delayed here (as on a slow phone) and every section tab must end up painted.
// B42: the radar's sample note stays inside its card (it used to cover the next card's title); a radar with no PR on
//      any axis is not drawn, says why, and its four values are one tap away.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    // ---------- B41 ----------
    {
      const context = await browser.newContext({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
      await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => {
        const IO = window.IntersectionObserver;
        window.IntersectionObserver = class extends IO {
          constructor(cb, opts) {
            const st = {buf: [], timer: 0};
            super((entries, obs) => { st.buf.push(...entries); if (!st.timer) st.timer = setTimeout(() => { const b = st.buf; st.buf = []; st.timer = 0; if (b.length) cb(b, obs); }, 120); }, opts);
            this.st = st;
          }
          disconnect() { clearTimeout(this.st.timer); this.st.timer = 0; this.st.buf = []; return super.disconnect(); }
        };
      });
      await page.goto(`${url}/?tabs&motion`);
      await page.waitForFunction(() => window.teamRecords && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
      await page.evaluate(() => switchMainTab('tabRecords'));
      await page.waitForFunction(() => document.body.classList.contains('ui-tabbed') && document.querySelectorAll('.ui-section-bar button').length >= 3, null, {timeout: 20000});
      const count = await page.locator('.ui-section-bar button').count();
      const blank = [];
      for (let n = 0; n < 15; n++) {
        const target = (n * 2 + 1) % count;
        if (n % 3 === 2) { await page.evaluate(() => renderAll()); await page.waitForTimeout(120); }
        await page.tap(`.ui-section-bar button[data-index="${target}"]`);
        await page.waitForTimeout(1500);
        const state = await page.evaluate(() => {
          const sec = [...document.querySelectorAll('#panelRecords section')].find(s => s.getClientRects().length && !s.parentElement.closest('section'));
          if (!sec) return {stuck: -1};
          const stuck = [...sec.querySelectorAll('[data-fl-enter]')].filter(e => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }).length;
          let o = 1; for (let x = sec.querySelector('h2'); x && x !== document.body; x = x.parentElement) o *= +getComputedStyle(x).opacity;
          return {stuck, head: o};
        });
        if (state.stuck !== 0 || !(state.head > 0.5)) blank.push({n, target, ...state});
      }
      await page.screenshot({path: path.join(output, 'wo28-b41-records-390.png')});
      // KNOWN_ISSUES SWEEP-B41 regression check: test_ki_sweep_b41_career_subtab_switch_not_blank
      assert.deepEqual(blank, [], 'test_ki_sweep_b41_career_subtab_switch_not_blank: B41: every 生涯紀錄 section tab is painted after a switch (slow observer reports)');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // ---------- B42 ----------
    for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]]) {
      const context = await browser.newContext({viewport: {width, height}, hasTouch: width < 1280, isMobile: width < 1280});
      await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.waitForFunction(() => window.teamRecords && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
      await page.evaluate(() => switchMainTab('tabProfile'));
      await page.waitForTimeout(500);
      const players = await page.$$eval('#playerSelect option', os => [...new Set(os.map(o => o.value).filter(Boolean))]);
      const kinds = new Set(), bad = [];
      const check = id => page.evaluate(id => {
        const canvas = document.getElementById(id), host = canvas.parentElement, card = host.parentElement;
        const d = card.querySelector('details'); if (d) d.open = true;
        const c = card.getBoundingClientRect(), note = card.querySelector('.radar-sample-note:not([hidden])');
        const n = note && note.getBoundingClientRect();
        const sibs = [...card.parentElement.children].filter(x => x !== card && x.getClientRects().length);
        const hits = r => sibs.some(s => { const b = s.getBoundingClientRect(); return b.left < r.right - 1 && b.right > r.left + 1 && b.top < r.bottom - 1 && b.bottom > r.top + 1; });
        return {note: note ? note.textContent : '', inside: !n || (n.top >= c.top - 0.5 && n.bottom <= c.bottom + 0.5 && n.left >= c.left - 0.5 && n.right <= c.right + 0.5),
          overlap: hits(c) || (n && hits(n)), spill: document.documentElement.scrollWidth > innerWidth + 1, empty: host.hidden, raw: d ? d.querySelectorAll('li').length : 0};
      }, id);
      for (const name of players) {
        await page.evaluate(n => { const s = document.getElementById('playerSelect'); s.value = n; s.dispatchEvent(new Event('change', {bubbles: true})); }, name);
        await page.waitForTimeout(120);
        const r = await check('radarChart');
        kinds.add(r.empty ? 'empty' : r.note ? 'partial' : 'full');
        if (!r.inside || r.overlap || r.spill) bad.push({width, i: players.indexOf(name), ...r, note: ''});
        if (r.empty && !(/還沒有打席紀錄/.test(r.note) && r.raw === 1)) bad.push({width, i: players.indexOf(name), empty: true, raw: r.raw});
      }
      // R72 (WO-38, PO-367): anyone with a plate appearance has a radar now, so an empty one is no longer expected.
      assert.ok(kinds.has('full') && !kinds.has('empty'), `B42 / PO-367: every player has a radar (${[...kinds]})`);
      // compare: a pair with notes keeps them inside the card
      await page.evaluate(() => switchMainTab('tabCompare'));
      await page.waitForTimeout(500);
      await page.evaluate(([a, b]) => {
        const sa = document.getElementById('comparePlayerA'), sb = document.getElementById('comparePlayerB');
        sa.value = a; sa.dispatchEvent(new Event('change', {bubbles: true})); sb.value = b; sb.dispatchEvent(new Event('change', {bubbles: true}));
      }, [players[0], players[players.length - 1]]);
      await page.waitForTimeout(300);
      const cr = await check('compareRadarChart');
      if (!cr.inside || cr.overlap || cr.spill) bad.push({width, compare: true, ...cr, note: ''});
      // KNOWN_ISSUES SWEEP-B42 regression check: test_ki_sweep_b42_radar_note_inside_card
      assert.deepEqual(bad, [], `test_ki_sweep_b42_radar_note_inside_card: B42 at ${width}: note inside the radar card, no overlap or spill; empty radar not drawn, four values one tap away`);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('ui-wo28-fixes: B41 + B42 OK');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
