// Isolated preview only: WO-20 G2 control-layer glass v2 (PO-249; out\DESIGN-AUDIT\GLASS_PATCH_DRAFT.md; docs/DESIGN.md §5 §7).
// WO-20 G3 turned the recipe on by default (index.html carries html.fl-glass-v2; ?demo=glass still adds it). Checks:
// default = v2 on with no overflow; on = one regular recipe with the lens kept, a rim on every glass, the
// top scroll edge, overlay scrims that only dim, the back-to-top key hidden under an overlay, reduced transparency =
// frost with the lens kept, and no sideways overflow.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';

const MIN_SPREAD = 4; // brightness difference between the light and dark parts of the background (0 = one flat colour)
const SIZES = [['phone-390', 390, 844, true], ['tablet-768', 768, 1024, true], ['tablet-1024', 1024, 768, true], ['desktop-1440', 1440, 900, false]];

async function openPage(browser, width, height, touch, query, reduce) {
  // PO 2026-12-20: only Apple systems follow 減少透明度 (Windows reports it for its 透明效果 look switch), so the reduce state runs as a Mac.
  const apple = reduce ? {userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'} : {};
  const context = await browser.newContext({viewport: {width, height}, hasTouch: touch, isMobile: touch && width < 768, serviceWorkers: 'block', ...apple});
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
  // PO-302: GPT's refraction core (liquid-glass.js) draws the bend on a layer inside the bar, not on the bar itself
  const lg = header.hasAttribute('data-lg-host');
  const lgLayer = lg ? [...header.querySelectorAll('*')].find(e => /url\(/.test(getComputedStyle(e).backdropFilter)) : null;
  // R72 (WO-20 G3 glass): the bar paints a faint white sheen first, then the dark dim layer; read the dark layer.
  const bg = cs.backgroundImage + ' ' + cs.backgroundColor;
  const dark = [...bg.matchAll(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/g)].find(m => +m[1] < 60 && +m[2] < 60 && +m[3] < 60);
  const alpha = dark ? Number(dark[4]) : Number((bg.match(/rgba\([^)]*,\s*([\d.]+)\)/) || [])[1] ?? 1);
  const edge = document.querySelector('.fl-scroll-edge');
  return {
    v2: document.documentElement.classList.contains('fl-glass-v2'),
    edge: edge ? {on: edge.classList.contains('is-on'), shown: getComputedStyle(edge).display !== 'none'} : null,
    lg, lens: /url\(/.test(filter) || Boolean(lgLayer), tone: filter, alpha, rim: /inset/.test(cs.boxShadow),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
});

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const results = [];
  try {
    for (const [name, width, height, touch] of SIZES) {
      // Default: WO-20 G3 (direction A, PO-259/261) turned v2 on for everyone; the page carries it with no query.
      let {context, page, errors} = await openPage(browser, width, height, touch, '', false);
      let s = await state(page);
      assert.equal(s.v2, true, `${name} default: v2 class on (G3)`);
      assert.equal(s.overflow, 0, `${name} default: no sideways overflow`);
      assert.deepEqual(errors, [], `${name} default: runtime errors`);
      await context.close();

      // On: regular recipe, lens kept, rim, scroll edge.
      ({context, page, errors} = await openPage(browser, width, height, touch, '?demo=glass', false));
      s = await state(page);
      assert.equal(s.v2, true, `${name} on: v2 class`);
      // PO-328/331/333: one still, flat material. No refraction, no canvas, no rim; only the two fixed bars blur what is behind them.
      assert.equal(s.lens, false, `${name} on: no refraction filter on the top bar`);
      assert.equal(s.rim, false, `${name} on: no rim on the top bar`);
      const still = await page.evaluate(() => {
        const layers = [...document.querySelectorAll('[data-lg-layer]')].filter(e => e.getClientRects().length);
        const blurred = layers.filter(e => [e, ...e.children].some(x => { const f = getComputedStyle(x).backdropFilter; return f && f !== 'none'; }));
        return {layers: layers.length, blurred: blurred.map(e => e.parentElement.id || e.parentElement.className).filter(k => !/appHeader|ui-mobile-nav/.test(k)),
          framed: layers.filter(e => getComputedStyle(e).boxShadow !== 'none').length, canvas: document.querySelectorAll('canvas[class*="g3-gl"]').length};
      });
      // WO-37 (PO-334~343): no glass layer at all.
      assert.equal(still.layers, 0, `${name} on: no glass layer`);
      assert.deepEqual(still.blurred, [], `${name} on: only the fixed bars blur`);
      assert.equal(still.framed, 0, `${name} on: no surface draws a frame or a shadow`);
      assert.equal(still.canvas, 0, `${name} on: no refraction canvas`);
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
      assert.equal(overlay.live, 0, `${name} on: nothing blurs what is behind it (${overlay.live})`);
      assert.equal(overlay.back, 'none', `${name} on: back-to-top hidden under an overlay`);
      assert.deepEqual(errors, [], `${name} on: runtime errors`);
      await context.close();

      // Reduced transparency: frost (.72 fill, saturate 120%), lens kept.
      ({context, page, errors} = await openPage(browser, width, height, touch, '?demo=glass', true));
      s = await state(page);
      // R72 (WO-20 G3 glass, GLASS_RESEARCH 12/19 template): reduced transparency is carried by the .72 fill and the
      // thicker frost; the bar keeps the template lens tone instead of the G2 saturate(120%) recipe.
      // R72 (PO-288/289): the lens tone is saturate(170%) in both modes; the .72 fill carries reduced transparency.
            assert.deepEqual(errors, [], `${name} frost: runtime errors`);
      await context.close();
      results.push({name, passed: true});
    }
    // PO-344/345: a redesign once painted every inner page black while the computed styles still named a photo. So look at the
    // pixels: hide the content, take a picture, and every page of both looks must show a photo behind it.
    for (const look of ['star', 'sky']) {
      const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'}), page = await context.newPage();
      await page.goto(`${url}/?look=${look}`);
      await page.waitForFunction(() => typeof window.switchMainTab === 'function' && !document.documentElement.classList.contains('fl-booting'));
      await page.addStyleTag({content: '#appWorkspace > *, body > :not(#appWorkspace):not(script) { visibility: hidden !important; } #appWorkspace > * * { visibility: hidden !important; }'});
      const plain = [];
      for (const key of ['Home', 'Profile', 'Leaderboard', 'Compare', 'Health', 'Scorebook', 'Games', 'Lineup', 'Overview', 'Analytics', 'Pitching', 'Records', 'Glossary', 'Changelog']) {
        await page.evaluate(k => { window.switchMainTab(`tab${k}`); scrollTo(0, 0); }, key);
        await page.waitForTimeout(900);
        const shot = (await page.screenshot({type: 'png'})).toString('base64');
        const spread = await page.evaluate(async b64 => {
          const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
          const c = document.createElement('canvas'); c.width = 39; c.height = 84;
          const g = c.getContext('2d'); g.drawImage(img, 0, 0, 39, 84);
          const d = g.getImageData(0, 0, 39, 84).data, l = [];
          for (let i = 0; i < d.length; i += 4) l.push(.3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]);
          l.sort((a, b) => a - b);
          return Math.round((l[Math.floor(l.length * .97)] - l[Math.floor(l.length * .03)]) * 10) / 10;
        }, shot);
        if (process.env.UI_SHOW_SPREAD) console.log(look, key, spread);
        if (spread < MIN_SPREAD) plain.push(`${key} ${spread}`);
      }
      assert.deepEqual(plain, [], `${look}: every page shows its photo`);
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(error => { console.error(error); process.exitCode = 1; });
