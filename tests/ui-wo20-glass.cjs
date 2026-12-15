// Isolated preview only: WO-20 G2 control-layer glass v2 (PO-249; out\DESIGN-AUDIT\GLASS_PATCH_DRAFT.md; docs/DESIGN.md §5 §7).
// The new recipe is behind ?demo=glass (tests/demo/wo20-demo.js adds html.fl-glass-v2) until the director turns it on by
// default. Checks: off = nothing new on the page; on = one regular recipe with the lens kept, a rim on every glass, the
// top scroll edge, overlay scrims that only dim, the back-to-top key hidden under an overlay, reduced transparency =
// frost with the lens kept, and no sideways overflow.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';

const SIZES = [['phone-390', 390, 844, true], ['tablet-768', 768, 1024, true], ['tablet-1024', 1024, 768, true], ['desktop-1440', 1440, 900, false]];

async function openPage(browser, width, height, touch, query, reduce) {
  const context = await browser.newContext({viewport: {width, height}, hasTouch: touch, isMobile: touch && width < 768, serviceWorkers: 'block'});
  const page = await context.newPage();
  // Headless Chrome reports prefers-reduced-transparency: reduce; pin it so each state is tested on purpose.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: reduce ? 'reduce' : 'no-preference'}]});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url + '/' + query);
  await page.waitForFunction(() => typeof window.switchMainTab === 'function');
  await page.evaluate(() => window.switchMainTab('tabOverview'));
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const t = document.querySelector('main table'); window.scrollTo(0, t ? t.getBoundingClientRect().top + window.scrollY - 40 : window.innerHeight); });
  await page.waitForTimeout(1200);
  return {context, page, errors};
}

const state = page => page.evaluate(() => {
  const header = document.getElementById('appHeader');
  const cs = getComputedStyle(header);
  const filter = header.style.backdropFilter || cs.backdropFilter;
  const alpha = Number((cs.backgroundImage.match(/rgba\([^)]*,\s*([\d.]+)\)/) || [])[1] ?? 1);
  const edge = document.querySelector('.fl-scroll-edge');
  return {
    v2: document.documentElement.classList.contains('fl-glass-v2'),
    edge: edge ? {on: edge.classList.contains('is-on'), shown: getComputedStyle(edge).display !== 'none'} : null,
    lens: /url\(/.test(filter), tone: filter, alpha, rim: /inset/.test(cs.boxShadow),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
});

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const results = [];
  try {
    for (const [name, width, height, touch] of SIZES) {
      // Off: the current look, nothing from v2 on the page.
      let {context, page, errors} = await openPage(browser, width, height, touch, '', false);
      let s = await state(page);
      assert.equal(s.v2, false, `${name} off: no v2 class`);
      assert.ok(!s.edge || !s.edge.shown, `${name} off: no scroll edge`);
      assert.equal(s.overflow, 0, `${name} off: no sideways overflow`);
      assert.deepEqual(errors, [], `${name} off: runtime errors`);
      await context.close();

      // On: regular recipe, lens kept, rim, scroll edge.
      ({context, page, errors} = await openPage(browser, width, height, touch, '?demo=glass', false));
      s = await state(page);
      assert.equal(s.v2, true, `${name} on: v2 class`);
      assert.ok(s.lens, `${name} on: the top bar keeps the lens (refraction)`);
      assert.match(s.tone, /saturate\(160%\) brightness\(\.74\) contrast\(\.94\)/, `${name} on: regular tone`);
      assert.ok(s.alpha <= 0.4, `${name} on: the top bar is see-through (fill ${s.alpha})`);
      assert.ok(s.rim, `${name} on: the top bar has the rim`);
      assert.ok(s.edge && s.edge.on, `${name} on: scroll edge shows while content is under the bars`);
      assert.equal(s.overflow, 0, `${name} on: no sideways overflow`);
      // Overlay: the scrim only dims, the back-to-top key steps aside, and few backdrops are live.
      await page.evaluate(() => document.getElementById('flToolsButton')?.click());
      await page.waitForTimeout(600);
      const overlay = await page.evaluate(() => {
        const scrim = document.querySelector('.fl-tools-backdrop');
        const live = [...document.querySelectorAll('body *')].filter(el => {
          const c = getComputedStyle(el), r = el.getBoundingClientRect();
          return c.backdropFilter && c.backdropFilter !== 'none' && r.width && r.height && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth &&
            c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) !== 0;
        }).length;
        const back = document.querySelector('.ui-back-top');
        return {open: document.body.classList.contains('fl-tools-open'), scrim: scrim ? getComputedStyle(scrim).backdropFilter : null, live, back: back ? getComputedStyle(back).display : 'none'};
      });
      assert.ok(overlay.open, `${name} on: the tools panel opens`);
      assert.equal(overlay.scrim, 'none', `${name} on: the tools scrim does not blur`);
      assert.ok(overlay.live <= 5, `${name} on: at most 5 live backdrops under an overlay (${overlay.live})`);
      assert.equal(overlay.back, 'none', `${name} on: back-to-top hidden under an overlay`);
      assert.deepEqual(errors, [], `${name} on: runtime errors`);
      await context.close();

      // Reduced transparency: frost (.72 fill, saturate 120%), lens kept.
      ({context, page, errors} = await openPage(browser, width, height, touch, '?demo=glass', true));
      s = await state(page);
      assert.ok(s.lens, `${name} frost: lens kept`);
      assert.match(s.tone, /saturate\(120%\)/, `${name} frost: lower saturation`);
      assert.ok(Math.abs(s.alpha - 0.72) < 0.02, `${name} frost: .72 fill (${s.alpha})`);
      assert.deepEqual(errors, [], `${name} frost: runtime errors`);
      await context.close();
      results.push({name, passed: true});
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(error => { console.error(error); process.exitCode = 1; });
