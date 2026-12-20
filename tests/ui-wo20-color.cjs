// Isolated preview only: WO-20 G2 colour restore (總監 D-COLOR, out\WO-20\COLOR_LOSS.md). Locks the colours that came
// back and the one that was made neutral on purpose, so a later "one ink" pass cannot quietly drop them again.
// CLR-01～03 navigation icons: one category colour per group (iOS Settings style, OKLCH L .80 / C .10), same in the
//            sidebar, the phone 更多 sheet and the bottom bar; the current page is told by the pill / label, not by hue.
// CLR-04     球員檔案 基礎打擊累積: 安打 green, 全壘打 gold, 保送 blue, 三振 red.
// CLR-05/06  比較: the winner's number and the B side's card titles in gold (A stays blue).
// CLR-07     game logs: 全壘打／長打 column gold beside the red 三振 column.
// CLR-10     生涯紀錄 隊史之最: the five numbers gold; 最新里程碑 stays neutral (G3).
// CLR-21     TEAM GAME LOG: 單場 OPS and 累計 OPS both in the plain ink.
// Contrast: each restored text colour >= 4.5:1 and each icon colour >= 3:1 on the page ground and on --fl-raise.
// Elements that depend on the data (a 比較 winner) are probed with bare copies carrying the real ids / classes, so
// the cascade is what gets checked whatever the fixture data holds.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';

const INK = 'rgb(232, 235, 240)', INK2 = 'rgb(180, 188, 200)', INK_MAX = 'rgb(243, 245, 248)';
const GREEN = 'rgb(111, 219, 166)', AMBER = 'rgb(243, 199, 102)', BLUE = 'rgb(124, 192, 255)', RED = 'rgb(255, 139, 139)';
const CAT = {home: INK, player: 'rgb(130, 210, 168)', game: 'rgb(219, 185, 112)', data: 'rgb(134, 197, 250)', ref: 'rgb(194, 177, 248)'};
const GROUP_OF = {Home: 'home', Profile: 'player', Leaderboard: 'player', Compare: 'player', Health: 'player', Scorebook: 'game', Games: 'game', Lineup: 'game',
  Overview: 'data', Analytics: 'data', Pitching: 'data', Records: 'data', Glossary: 'ref', Changelog: 'ref'};

const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number);
const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return (x + .05) / (y + .05); };

async function openPage(browser, width, height) {
  const context = await browser.newContext({viewport: {width, height}, isMobile: width < 768, hasTouch: width < 1200});
  await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.goto(url + '/');
  await page.waitForFunction(() => typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
  return {context, page, errors};
}
const go = (page, tab) => page.evaluate(t => new Promise(r => { switchMainTab('tab' + t); setTimeout(r, 500); }), tab);
// A bare element with real classes placed in a real container: returns its computed colour, then removes it.
const probe = (page, host, tag, cls, inner) => page.evaluate(([host, tag, cls, inner]) => {
  const parent = document.querySelector(host); if (!parent) return null;
  const el = document.createElement(tag); el.className = cls; if (inner) el.innerHTML = inner; parent.append(el);
  const target = inner ? el.querySelector('[data-probe]') : el; const c = getComputedStyle(target).color; el.remove(); return c;
}, [host, tag, cls, inner]);

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const passed = [];
  try {
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      const tag = `${width}px`;
      const {context, page, errors} = await openPage(browser, width, height);
      await go(page, 'Profile');

      // CLR-01/02: every page button in the sidebar / 更多 sheet carries its group's tone and colour (current page too).
      const nav = await page.evaluate(() => [...document.querySelectorAll('#mainNavigation > button[id^="btnTab"]')]
        .map(b => ({key: b.id.slice(6), tone: b.dataset.navTone, svg: b.querySelector('svg') ? getComputedStyle(b.querySelector('svg')).color : null, current: b.classList.contains('tab-active'), label: getComputedStyle(b).color})));
      assert.equal(nav.length, 14, `${tag}: 14 page buttons`);
      // R72 (WO-20 G3 導覽, 審查 03): the current page sits on a white capsule with dark ink (icon and label), so it can never
      // be read as hovered or focused; a pastel category colour on white would fall under 3:1. Every other item keeps its
      // category colour. Old: the current icon kept its category colour and only the label got brighter.
      for (const n of nav) {
        assert.equal(n.tone, GROUP_OF[n.key], `${tag}: ${n.key} has data-nav-tone ${GROUP_OF[n.key]}`);
        if (!n.current) assert.equal(n.svg, CAT[GROUP_OF[n.key]], `${tag}: ${n.key} icon is its category colour`);
      }
      const current = nav.find(n => n.current), other = nav.find(n => !n.current && n.tone === current.tone);
      // PO-302/304 (WO-20 G3 glass): the white capsule became a clear glass capsule, so the current icon is white, as on the tab bar.
      assert.equal(current.svg, 'rgb(255, 255, 255)', `${tag}: the current page's icon is white on the clear glass capsule`);
      assert.notEqual(current.label, other.label, `${tag}: the current page's label differs from the others`);
      const distinct = new Set(Object.values(CAT));
      assert.equal(distinct.size, 5, `${tag}: five distinct category colours`);

      // CLR-03: bottom bar tones (phone; hidden on desktop but the cascade is the same).
      const bar = await page.evaluate(() => [...document.querySelectorAll('.ui-mobile-nav > button[data-tone]')].map(b => [b.dataset.tone, getComputedStyle(b.querySelector('svg')).color, b.getAttribute('aria-current')]));
      // R72 (WO-20 G3 導覽): the current tab's icon is white on the glass thumb; the others keep their category colours.
      assert.deepEqual(bar.filter(([, , cur]) => cur !== 'page').map(([t, c]) => [t, c]), ['home', 'player', 'game', 'data'].filter(t => bar.find(x => x[0] === t)[2] !== 'page').map(t => [t, CAT[t]]), `${tag}: bottom bar icons in category colours`);
      if (width < 768) assert.ok(bar.filter(([, c, cur]) => cur === 'page').every(([, c]) => c === 'rgb(255, 255, 255)'), `${tag}: the current tab's icon is white`);
      if (width < 768) {
        // The glass thumb (.fl-tab-thumb) slides under the current item; its label is bolder (colour may still be easing).
        // G3 CI fix: the first page opened cold builds its first glass maps (about 1 s of work on a machine without a graphics
        // chip, before and after this release alike), so the thumb's 250 ms glide can start late. Wait for it to arrive
        // (at most 3 s) instead of a fixed 800 ms; the check below is unchanged. Tracked for WO-18 (cold first frame).
        await page.waitForFunction(() => { const c = document.querySelector('.ui-mobile-nav > button[aria-current="page"]'), t = document.querySelector('.ui-mobile-nav > .fl-tab-thumb');
          if (!c || !t) return false; const tr = t.getBoundingClientRect(), cr = c.getBoundingClientRect(); return tr.width > 0 && Math.abs((tr.left + tr.width / 2) - (cr.left + cr.width / 2)) < cr.width / 2; }, null, {timeout: 3000}).catch(() => {});
        await page.waitForTimeout(300);
        const sel = await page.evaluate(() => { const c = document.querySelector('.ui-mobile-nav > button[aria-current="page"]'), o = document.querySelector('.ui-mobile-nav > button[data-tone]:not([aria-current])');
          const t = document.querySelector('.ui-mobile-nav > .fl-tab-thumb'), tr = t && t.getBoundingClientRect(), cr = c.getBoundingClientRect();
          return {cw: getComputedStyle(c.querySelector('span') || c).fontWeight, ow: getComputedStyle(o.querySelector('span') || o).fontWeight, thumb: !!tr && tr.width > 0 && Math.abs((tr.left + tr.width / 2) - (cr.left + cr.width / 2)) < cr.width / 2}; });
        assert.ok(Number(sel.cw) > Number(sel.ow) && sel.thumb, `${tag}: current bottom-bar item sits on the glass thumb with a bolder label ${JSON.stringify(sel)}`);
      }

      // CLR-04: result colours in the profile bio (G2 flow PF-10 moved this totals box under 能力 as .fl-pf-totals).
      const bio = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#playerProfileBio b:is(.text-emerald-400, .text-amber-400, .text-sky-400, .text-rose-400), #panelProfile .fl-pf-totals b:is(.text-emerald-400, .text-amber-400, .text-sky-400, .text-rose-400)')]
        .map(b => [b.className.match(/text-(emerald|amber|sky|rose)-400/)[1], getComputedStyle(b).color])));
      assert.deepEqual(bio, {emerald: GREEN, amber: AMBER, sky: BLUE, rose: RED}, `${tag}: 安打 green / 全壘打 gold / 保送 blue / 三振 red`);

      // CLR-07 (profile log) via a probe row in the real section.
      const pHr = await probe(page, '#insightGameLogSection', 'table', '', '<tbody><tr><td class="p-2 text-center font-mono text-amber-300" data-probe>1</td></tr></tbody>');
      const pK = await probe(page, '#insightGameLogSection', 'table', '', '<tbody><tr><td class="p-2 text-center font-mono text-rose-300" data-probe>1</td></tr></tbody>');
      // R72 (WO-20 G3 圖表段 批 7, DVZ-37/41): game-log numbers are one neutral ink. Old: 全壘打 gold, 三振 red.
      assert.deepEqual([pHr, pK], [INK, INK], `${tag}: profile game log numbers in the one ink`);

      // CLR-05/06/07 compare.
      await go(page, 'Compare');
      const winA = await probe(page, '#compareTableBody', 'tr', '', '<td class="font-mono text-sky-400 font-bold tabular-nums" data-probe>1</td>');
      const winB = await probe(page, '#compareTableBody', 'tr', '', '<td class="font-mono text-amber-400 font-bold tabular-nums" data-probe>1</td>');
      const plain = await probe(page, '#compareTableBody', 'tr', '', '<td class="font-mono text-slate-300 tabular-nums" data-probe>1</td>');
      assert.deepEqual([winA, winB], [BLUE, AMBER], `${tag}: 比較 winner numbers A blue / B gold`);
      assert.notEqual(plain, AMBER, `${tag}: the non-winner number stays plain`);
      // PO-309 (G3 glass): a glass card's first child is the aria-hidden glass layer, so the title row is the first div.
      const heads = await page.evaluate(() => ({
        a: [...document.querySelectorAll('#panelCompare .border-sky-500\\/30 > div:first-of-type > span.text-sky-400')].map(s => getComputedStyle(s).color),
        b: [...document.querySelectorAll('#panelCompare .border-amber-500\\/30 > div:first-of-type > span.text-amber-400')].map(s => getComputedStyle(s).color),
        sprayB: (s => s && getComputedStyle(s).color)(document.querySelector('#compareSprayTitleB'))}));
      assert.ok(heads.b.length >= 2 && heads.b.every(c => c === AMBER), `${tag}: B side card titles gold ${JSON.stringify(heads.b)}`);
      assert.ok(heads.a.length >= 2 && heads.a.every(c => c === BLUE), `${tag}: A side card titles blue ${JSON.stringify(heads.a)}`);
      assert.equal(heads.sprayB, AMBER, `${tag}: 落點對照 B name gold`);
      const hHr = await probe(page, '#insightCompareGameLogSection', 'table', '', '<tbody><tr><td class="p-2 text-center font-mono text-amber-300" data-probe>1</td></tr></tbody>');
      assert.equal(hHr, INK, `${tag}: 逐場對決 numbers in the one ink (批 7 DVZ-37; old: 全壘打 gold)`);

      // CLR-07 / CLR-21 team game log.
      await go(page, 'Analytics');
      const tXbh = await probe(page, '#insightTeamGameLogSection', 'table', '', '<tbody><tr><td class="p-2 text-center font-mono text-amber-300" data-probe>1</td></tr></tbody>');
      const tOps = await probe(page, '#insightTeamGameLogSection', 'table', '', '<tbody><tr><td class="p-2 text-center font-mono text-sky-300" data-probe>1</td></tr></tbody>');
      const tCum = await probe(page, '#insightTeamGameLogSection', 'table', '', '<tbody><tr><td class="p-2 text-center font-mono text-emerald-300" data-probe>1</td></tr></tbody>');
      assert.equal(tXbh, INK, `${tag}: team game log 長打 in the one ink (批 7 DVZ-37; old: gold)`);
      assert.deepEqual([tOps, tCum], [INK, INK], `${tag}: 單場 OPS and 累計 OPS both plain ink (CLR-21)`);
      // A table number outside the logs still takes the one ink (B1 unchanged).
      const outside = await probe(page, '#panelAnalytics', 'table', '', '<tbody><tr><td class="font-mono text-amber-300" data-probe>1</td></tr></tbody>');
      assert.equal(outside, INK, `${tag}: other table numbers keep the one ink (B1)`);

      // CLR-10 records.
      await go(page, 'Records');
      const rec = await page.evaluate(() => [...document.querySelectorAll('[data-record-hero]')].map(h => [h.dataset.recordHero, (n => n && getComputedStyle(n).color)(h.querySelector('.font-mono.font-black'))]));
      const heroes = rec.filter(([k]) => k !== '最新里程碑'), milestone = rec.find(([k]) => k === '最新里程碑');
      assert.ok(heroes.length === 5 && heroes.every(([, c]) => c === AMBER), `${tag}: 隊史之最 numbers gold ${JSON.stringify(heroes)}`);
      if (milestone && milestone[1]) assert.notEqual(milestone[1], AMBER, `${tag}: 最新里程碑 stays neutral`);
      // PO-305/309: under the GPT glass core the tile is colourless clear glass (the gold stays on the numbers); without the core it keeps the flat gold tint.
      // G3: the glass is built once the tile is near the screen and the page is idle, so give it that moment first.
      await page.waitForFunction(() => !document.documentElement.classList.contains('g3n') || document.querySelector('[data-record-hero]')?.hasAttribute('data-lg-host'), null, {timeout: 4000}).catch(() => {});
      const [tint, glass] = await page.evaluate(() => { const h = document.querySelector('[data-record-hero]'); return [getComputedStyle(h).backgroundColor, h.hasAttribute('data-lg-host')]; });
      if (!glass) assert.notEqual(tint, 'rgba(0, 0, 0, 0)', `${tag}: 隊史之最 tile keeps a flat gold tint`);

      // Contrast of every restored colour on the darkest ground and on --fl-raise.
      const grounds = await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return [s.getPropertyValue('--fl-bg').trim(), s.getPropertyValue('--fl-raise').trim()]; });
      const hex = h => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
      for (const g of grounds.map(hex)) {
        for (const c of [GREEN, AMBER, BLUE, RED]) assert.ok(contrast(c, g) >= 4.5, `${tag}: text ${c} on ${g} >= 4.5:1`);
        for (const c of Object.values(CAT)) assert.ok(contrast(c, g) >= 3, `${tag}: icon ${c} on ${g} >= 3:1`);
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.equal(overflow, 0, `${tag}: no horizontal overflow`);
      assert.deepEqual(errors, [], `${tag}: no page errors`);
      passed.push(`${tag}: nav category colours ×14 + bottom bar, profile result colours, 比較 A/B, game-log gold, OPS plain, 隊史之最 gold`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  for (const p of passed) console.log('ok', p);
  console.log('ui-wo20-color: all passed');
})().catch(e => { console.error(e); process.exit(1); });
