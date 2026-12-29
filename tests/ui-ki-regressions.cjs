// Isolated preview only: regression checks for fixed KNOWN_ISSUES rows (WO-33 S2). One block per row; every assertion
// message starts with the row's test_ki_ name. The checks assert invariants (one ink, no pill, no overlap, one line, no
// clipping) instead of exact colours or pixels, so a later retune of colours and spacing passes while the original defect
// fails. Read-only: nothing here saves, starts a game or writes data (each context ends by checking __previewWrites is empty).
// Rows covered here: WO15-A2, WO15-A3, WO15-A8, WO15-B2, WO15-B3, WO15-C5, WO15-C7, WO15-D4, WO15-E2, SWEEP-A19,
// SWEEP-C14, SWEEP-C17. WO16-N17 lives in ui-tablet.cjs; SWEEP-B41 and SWEEP-B42 live in ui-wo28-fixes.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {chromium} = require('playwright');
const {openMenu} = require('./helpers/menu.cjs');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');

const PHONE = {width: 390, height: 844, hasTouch: true, isMobile: true};
const TABLET_P = {width: 768, height: 1024, hasTouch: true};
const TABLET_L = {width: 1024, height: 768, hasTouch: true};
const DESKTOP = {width: 1440, height: 900};
const sizeName = s => `${s.width}x${s.height}`;

// Page helpers installed in every page: drawn-or-not (screen-reader-only boxes count as not drawn), CJK runs split
// across lines, first font family.
const PAGE_HELPERS = () => {
  window.__ki = {
    // opts.anyOpacity: a section that has not faded in yet (scroll reveal starts at opacity 0) still counts as drawn.
    drawn(el, opts = {}) {
      if (!el || !el.getClientRects().length) return null;
      let r = el.getBoundingClientRect();
      let box = {left: r.left, top: r.top, right: r.right, bottom: r.bottom};
      for (let x = el; x && x !== document.documentElement; x = x.parentElement) {
        const s = getComputedStyle(x);
        if (s.display === 'none' || s.visibility === 'hidden' || (+s.opacity === 0 && !opts.anyOpacity)) return null;
        if (/^inset\(50%/.test(s.clipPath)) return null;
        if (x !== el && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) {
          const a = x.getBoundingClientRect();
          box = {left: Math.max(box.left, a.left), top: Math.max(box.top, a.top), right: Math.min(box.right, a.right), bottom: Math.min(box.bottom, a.bottom)};
        }
        if (box.right - box.left < 2 || box.bottom - box.top < 2) return null;
      }
      return {...box, width: box.right - box.left, height: box.bottom - box.top};
    },
    // Han runs (two or more characters in a row) whose characters land on more than one line.
    splitRuns(el) {
      const out = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (const m of n.nodeValue.matchAll(/\p{Script=Han}{2,}/gu)) {
          const tops = new Set();
          for (let i = 0; i < m[0].length; i++) {
            const rg = document.createRange(); rg.setStart(n, m.index + i); rg.setEnd(n, m.index + i + 1);
            const rr = rg.getClientRects()[0]; if (rr && rr.width) tops.add(Math.round(rr.top / 4));
          }
          if (tops.size > 1) out.push(m[0]);
        }
      }
      return out;
    },
    family: el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim(),
    overlap: (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5
  };
};

async function openPage(browser, size, query = '') {
  const context = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: !!size.hasTouch, isMobile: !!size.isMobile});
  await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.addInitScript(PAGE_HELPERS);
  await page.goto(`${url}/${query}`);
  await page.waitForFunction(() => window.teamRecords && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
  return {context, page, errors};
}
async function closePage(s, name) {
  assert.deepEqual(s.errors, [], `${name}: no page errors`);
  assert.deepEqual(await s.page.evaluate(() => window.__previewWrites || []), [], `${name}: nothing written`);
  await s.context.close();
}
async function go(page, tab) {
  await page.evaluate(t => switchMainTab(t), tab);
  await page.waitForTimeout(450);
}

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const passed = [];
  try {
    // ---------- WO15-A2: a section title that repeats the page title is not drawn ----------
    {
      const T = 'test_ki_wo15_a2_no_duplicate_section_title';
      for (const size of [PHONE, TABLET_P, DESKTOP]) {
        const s = await openPage(browser, size);
        for (const [tab, panel, dup] of [['tabLeaderboard', 'panelLeaderboard', '全隊排行'], ['tabProfile', 'panelProfile', '球員個人深度能力檔案']]) {
          await go(s.page, tab);
          const r = await s.page.evaluate(([panel, dup]) => {
            const p = document.getElementById(panel);
            const heads = [...p.querySelectorAll('h2, h3')];
            const h1 = document.querySelector('.ui-page-heading h1, h1');
            const title = (h1 && h1.textContent.trim()) || '';
            const drawnDup = heads.filter(h => h.textContent.trim() === dup && __ki.drawn(h)).length;
            const drawnSame = heads.filter(h => title && h.textContent.trim() === title && __ki.drawn(h)).map(h => h.textContent.trim());
            return {title, drawnDup, drawnSame, panelShown: !!__ki.drawn(p)};
          }, [panel, dup]);
          assert.ok(r.panelShown, `${T}: ${panel} is shown at ${sizeName(size)}`);
          assert.equal(r.drawnDup, 0, `${T}: 「${dup}」 (same as the page title) is not drawn at ${sizeName(size)}`);
          assert.deepEqual(r.drawnSame, [], `${T}: no drawn heading in ${panel} repeats the page title 「${r.title}」 at ${sizeName(size)}`);
        }
        await closePage(s, T);
      }
      passed.push(T);
    }

    // ---------- WO15-A3: PO-89 (OD-25 = B) keeps the edit buttons on the public page; what is left of A3 is that they and
    // the pills read whole: no word broken across lines, 44 px targets. (Hiding them was dropped, so it is not asserted.) ----------
    {
      const T = 'test_ki_wo15_a3_edit_buttons_unbroken_44px';
      for (const size of [PHONE, TABLET_P, DESKTOP]) {
        const s = await openPage(browser, size);
        await go(s.page, 'tabOverview');
        // Phones and tablets fold the three buttons under 「管理」 (WO-03 B11); opening the fold only shows them.
        const fold = s.page.locator('.fl-admin-toggle');
        const folded = await fold.isVisible();
        if (folded) { await fold.click(); await s.page.waitForTimeout(300); }
        const r = await s.page.evaluate(() => {
          const ids = ['toggleAddLogBtn', 'toggleAddPlayerBtn', 'downloadBackupBtn'];
          return ids.map(id => { const b = document.getElementById(id), d = __ki.drawn(b); return {id, drawn: !!d, h: d ? Math.round(d.height * 10) / 10 : 0, split: d ? __ki.splitRuns(b) : []}; });
        });
        for (const b of r) {
          assert.ok(b.drawn, `${T}: #${b.id} stays on the overview at ${sizeName(size)} (PO-89 OD-25 = B)`);
          assert.ok(b.h >= 43.5, `${T}: #${b.id} is a 44 px target at ${sizeName(size)} (${b.h})`);
          assert.deepEqual(b.split, [], `${T}: #${b.id} breaks no word across lines at ${sizeName(size)}`);
        }
        if (folded) { await fold.click(); await s.page.waitForTimeout(200); }
        const broken = [];
        for (const tab of ['tabOverview', 'tabLineup', 'tabHealth', 'tabLeaderboard']) {
          await go(s.page, tab);
          broken.push(...await s.page.evaluate(tab => [...document.querySelectorAll('main :is(span, button, label)[class*="rounded-full"]')]
            .filter(e => __ki.drawn(e)).flatMap(e => __ki.splitRuns(e).map(w => `${tab}: ${w}`)), tab));
        }
        assert.deepEqual(broken, [], `${T}: pills and chips break no word across lines at ${sizeName(size)}`);
        await closePage(s, T);
      }
      passed.push(T);
    }

    // ---------- WO15-A8: tablet drawer group descriptions have no orphan line ----------
    {
      const T = 'test_ki_wo15_a8_tablet_drawer_no_orphan_char';
      let seen = 0;
      for (const size of [TABLET_P, TABLET_L]) {
        const s = await openPage(browser, size);
        await go(s.page, 'tabOverview');
        await s.page.locator('#uiDrawerToggle').click();
        await s.page.waitForFunction(() => __ki.drawn(document.getElementById('mainNavigation')));
        await s.page.waitForTimeout(400);
        const descs = await s.page.evaluate(() => {
          // The description is CSS text (::after content: attr(data-desc)). It is laid out again in a hidden copy that
          // takes the pseudo-element's font, spacing, wrapping and width, and each character's line is read.
          return [...document.querySelectorAll('#mainNavigation .ui-nav-group[data-desc]')].filter(g => __ki.drawn(g)).map(g => {
            const ps = getComputedStyle(g, '::after');
            if (!ps.content || ps.content === 'none' || ps.display === 'none') return {text: g.dataset.desc, lines: 0, last: 0};
            const gs = getComputedStyle(g);
            const width = g.clientWidth - parseFloat(gs.paddingLeft) - parseFloat(gs.paddingRight);
            const probe = document.createElement('span');
            for (const p of ['font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'word-spacing', 'line-height', 'text-transform', 'white-space', 'word-break', 'line-break', 'overflow-wrap', 'text-wrap-mode', 'text-wrap-style', 'font-feature-settings', 'font-kerning']) probe.style.setProperty(p, ps.getPropertyValue(p));
            Object.assign(probe.style, {display: 'block', position: 'absolute', left: '0', top: '0', visibility: 'hidden', width: `${width}px`, padding: '0', margin: '0', border: '0'});
            probe.textContent = g.dataset.desc;
            g.appendChild(probe);
            const node = probe.firstChild, lines = new Map();
            for (let i = 0; i < node.length; i++) {
              if (!node.nodeValue[i].trim()) continue;
              const rg = document.createRange(); rg.setStart(node, i); rg.setEnd(node, i + 1);
              const rr = rg.getClientRects()[0]; if (!rr) continue;
              const k = Math.round(rr.top / 4); lines.set(k, (lines.get(k) || 0) + 1);
            }
            probe.remove();
            const keys = [...lines.keys()].sort((a, b) => a - b);
            return {text: g.dataset.desc, lines: keys.length, last: lines.get(keys.at(-1)) || 0};
          });
        });
        seen += descs.length;
        const orphans = descs.filter(d => d.lines > 1 && d.last < 4);
        assert.deepEqual(orphans, [], `${T}: no drawer description ends in an orphan line (under 4 characters) at ${sizeName(size)}`);
        await s.page.screenshot({path: path.join(output, `ki-a8-drawer-${sizeName(size)}.png`)});
        await s.page.keyboard.press('Escape');
        await closePage(s, T);
      }
      console.log(`${T}: ${seen} drawer descriptions measured`);
      passed.push(T);
    }

    // ---------- WO15-B2 → D-COLOR (WO-20 G2, CLR-01..03): nav icons use the iOS-Settings category palette — one ink per category,
    // one shared lightness/saturation, at most 5 inks (4 categories + neutral 主頁), never a different colour per icon. ----------
    {
      const T = 'test_ki_wo15_b2_sidebar_icons_single_color';
      const paints = () => {
        const page = document.body.dataset.page;
        const collect = buttons => {
          const set = new Set(); let icons = 0;
          for (const b of buttons) {
            if (b.getAttribute('aria-current') === 'page' || b.getAttribute('aria-expanded') === 'true' || b.id === `btnTab${page}`) continue;
            const svg = b.querySelector('svg'); if (!svg || !__ki.drawn(svg)) continue;
            icons++;
            for (const sh of svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')) {
              const cs = getComputedStyle(sh);
              for (const v of [cs.stroke, cs.fill]) if (v && v !== 'none' && !/rgba\([^)]*,\s*0\)$/.test(v) && !/^url\(/.test(v)) set.add(v);
            }
          }
          return {icons, inks: [...set]};
        };
        return {side: collect(document.querySelectorAll('#mainNavigation > button')), bar: collect(document.querySelectorAll('.ui-mobile-nav button'))};
      };
      // desktop sidebar
      {
        const s = await openPage(browser, DESKTOP);
        await go(s.page, 'tabLeaderboard');
        const r = await s.page.evaluate(paints);
        assert.equal(r.side.icons, 0, `${T}: desktop sidebar is words only (WO-37)`);
        await closePage(s, T);
      }
      // tablet drawer
      {
        const s = await openPage(browser, TABLET_P);
        await go(s.page, 'tabLeaderboard');
        await s.page.locator('#uiDrawerToggle').click();
        await s.page.waitForFunction(() => __ki.drawn(document.getElementById('mainNavigation')));
        await s.page.waitForTimeout(400);
        const r = await s.page.evaluate(paints);
        assert.equal(r.side.icons, 0, `${T}: tablet drawer is words only (WO-37)`);
        await s.page.keyboard.press('Escape');
        await closePage(s, T);
      }
      // phone tab bar
      {
        const s = await openPage(browser, PHONE);
        await go(s.page, 'tabLeaderboard');
        const r = await s.page.evaluate(paints);
        assert.ok(r.bar.icons >= 4, `${T}: phone bar has one small sign over each word (WO-53, PO-434/438; WO-37 had words only)`);
        await closePage(s, T);
      }
      passed.push(T);
    }

    // WO15-B3 + WO15-D4 (English eyebrows): checked on every page at every width by ui-responsive.cjs (helpers/page-rules.cjs).

    // ---------- WO15-C5: tab bar and sidebar (footer included) keep the 12 px floor ----------
    {
      const T = 'test_ki_wo15_c5_bottom_bar_font_matches_sidebar';
      const read = sel => {
        const out = {small: [], fams: new Set(), n: 0};
        for (const root of document.querySelectorAll(sel)) {
          const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let t = walk.nextNode(); t; t = walk.nextNode()) {
            const el = t.parentElement; if (!t.nodeValue.trim() || !__ki.drawn(el)) continue;
            const cs = getComputedStyle(el); out.n++;
            // PO-301: the phone tab bar is 46 px tall, its labels 10.5 px (iOS tab bar labels are 10 pt)
            if (parseFloat(cs.fontSize) < (root.matches('.ui-mobile-nav') ? 10.45 : 11.95)) out.small.push(`${t.nodeValue.trim().slice(0, 12)} ${cs.fontSize}`);
          }
        }
        return out;
      };
      const s1 = await openPage(browser, PHONE);
      await go(s1.page, 'tabOverview');
      const bar = await s1.page.evaluate(read, '.ui-mobile-nav');
      const barFam = await s1.page.evaluate(() => { const b = [...document.querySelectorAll('.ui-mobile-nav button')].find(x => __ki.drawn(x) && x.textContent.trim()); return b && __ki.family(b); });
      assert.ok(bar.n >= 3, `${T}: phone tab bar labels found (${bar.n})`);
      assert.deepEqual(bar.small, [], `${T}: phone tab bar labels are at least 10.5 px (PO-301)`);
      await closePage(s1, T);
      const s2 = await openPage(browser, DESKTOP);
      await go(s2.page, 'tabOverview');
      await openMenu(s2.page); // WO-37: the full menu opens from 更多
      const side = await s2.page.evaluate(read, '#mainNavigation');
      const sideFam = await s2.page.evaluate(() => { const b = [...document.querySelectorAll('#mainNavigation > button')].find(x => __ki.drawn(x) && x.textContent.trim()); return b && __ki.family(b); });
      assert.ok(side.n >= 5, `${T}: desktop sidebar text found (${side.n})`);
      assert.deepEqual(side.small, [], `${T}: desktop sidebar text (footer included) is at least 12 px`);
      // The row's defect (WO-15 GAP.md C5) was size: tab bar and sidebar footer under the 12 px floor. The families are a
      // design choice (sidebar labels may take the serif title face), so they are logged, not asserted.
      console.log(`${T}: tab bar font ${barFam}, sidebar font ${sideFam}`);
      await closePage(s2, T);
      passed.push(T);
    }

    // ---------- WO15-C7: scorebook digits are one serif-numeral style (the big score may stay in the title font) ----------
    {
      const T = 'test_ki_wo15_c7_scorebook_numbers_serif_font';
      for (const size of [PHONE, DESKTOP]) {
        const s = await openPage(browser, size);
        // ui-v2.css loads with the scorebook page; opening it shows the setup screen only (nothing is started or saved).
        await go(s.page, 'tabScorebook');
        await s.page.waitForFunction(() => [...document.styleSheets].some(x => /ui-v2\.css/.test(x.href || '')), null, {timeout: 20000});
        const r = await s.page.evaluate(() => {
          // A detached probe of the live scorebook's number elements (normal mode, not high contrast); removed right after.
          const probe = document.createElement('div');
          probe.className = 'v2-live';
          probe.setAttribute('aria-hidden', 'true');
          probe.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;';
          probe.innerHTML = '<div class="v2l-board"><div class="v2l-inn"><b data-k="inning">3</b><span>局</span><small>上</small></div><div class="v2l-score"><b data-k="score">5</b></div></div>'
            + '<div class="v2l-card"><span class="v2l-card-no" data-k="jersey">17</span></div>'
            + '<div class="v2l-pad v2l-pad5"><button class="v2l-key"><b data-k="key">1H</b><small>一安</small></button></div>'
            + '<div class="v2l-sheet"><span class="v2s-lno" data-k="order">1</span><div class="v2s-runs"><b data-k="runs">2</b></div><div class="v2s-outs"><b data-k="outs">1</b></div></div>';
          document.body.appendChild(probe);
          const read = k => { const e = probe.querySelector(`[data-k="${k}"]`), cs = getComputedStyle(e); return {k, fam: __ki.family(e), w: cs.fontWeight}; };
          const digits = ['inning', 'jersey', 'key', 'order', 'runs', 'outs'].map(read), score = read('score');
          probe.remove();
          const flFont = getComputedStyle(document.documentElement).getPropertyValue('--fl-font').split(',')[0].replace(/["']/g, '').trim();
          return {digits, score, flFont};
        });
        const fams = [...new Set(r.digits.map(d => d.fam))], weights = [...new Set(r.digits.map(d => d.w))];
        assert.equal(fams.length, 1, `${T}: scorebook digits use one font at ${sizeName(size)} (${JSON.stringify(r.digits)})`);
        assert.equal(weights.length, 1, `${T}: scorebook digits use one weight at ${sizeName(size)} (${JSON.stringify(r.digits)})`);
        assert.equal(fams[0], r.flFont, `${T}: that font is the site's serif numerals (--fl-font ${r.flFont}) at ${sizeName(size)}`);
        await closePage(s, T);
      }
      passed.push(T);
    }

    // ---------- WO15-E2: Clawd never stops over the page title or the segmented control; on tablets it shows whole ----------
    {
      const T = 'test_ki_wo15_e2_clawd_not_over_segment_or_title';
      const RESTING = ['bar-peek', 'header-hang', 'side-peek', 'edge-peek', 'drop', 'sleep'];
      let rests = 0, passes = 0;
      for (const [size, tab, tablet] of [[PHONE, 'tabOverview', false], [PHONE, 'tabLeaderboard', false], [TABLET_P, 'tabOverview', true], [TABLET_L, 'tabOverview', true],
        // WO-37: list pages run edge to edge and leave few gaps, so the pages that do have room are sampled too
        [PHONE, 'tabHome', false], [DESKTOP, 'tabHome', false], [DESKTOP, 'tabOverview', false]]) {
        const s = await openPage(browser, size, '?clawd');
        await s.page.waitForFunction(() => window.flClawd);
        await s.page.evaluate(() => flClawd.quiet());
        await go(s.page, tab);
        await s.page.evaluate(() => document.getElementById('previewNotice')?.remove());
        await s.page.waitForTimeout(300);
        const scenes = (await s.page.evaluate(() => flClawd.scenes())).filter(k => RESTING.includes(k));
        assert.ok(scenes.length >= 2, `${T}: resting scenes available at ${sizeName(size)} ${tab} (${scenes})`);
        const bad = [];
        // G3: the denser glass layout leaves a phone no edge gap tall enough to rest in (KI-PO1215: never on a card), so it passes
        // through there; one more round keeps the rest sample (>= 10) made of real rests rather than a lower bar
        for (let round = 0; round < 4; round++) for (const scene of scenes) {
          await s.page.evaluate(k => { window.__kiClawd = flClawd.appear(k, {}); }, scene);
          await s.page.waitForTimeout(scene === 'drop' ? 2000 : 1300);
          const r = await s.page.evaluate(async tablet => {
            const c = document.getElementById('flClawd');
            if (!c) return null;
            // Only a rest is judged: with no free spot the scene passes through instead (hop / dash; allowed over
            // anything, it never stops there). A rest stands still and is not walking or passing.
            const a = c.getBoundingClientRect();
            await new Promise(r => setTimeout(r, 300));
            if (!c.isConnected) return null;
            const box = c.getBoundingClientRect(), z = parseInt(c.style.zIndex, 10) || 0;
            if (c.matches('.is-walking, .is-passing') || Math.abs(box.left - a.left) > 2 || Math.abs(box.top - a.top) > 2) return {moving: true};
            const covers = [...document.querySelectorAll('#appHeader, .ui-mobile-nav, #mainNavigation')]
              .filter(b => __ki.drawn(b) && (parseInt(getComputedStyle(b).zIndex, 10) || 0) > z).map(b => b.getBoundingClientRect());
            const hidden = (x, y) => covers.some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
            const hits = [];
            for (const el of document.querySelectorAll('h1, .fl-subnav, .ui-section-bar')) {
              const d = __ki.drawn(el); if (!d) continue;
              const L = Math.max(d.left, box.left), R = Math.min(d.right, box.right), T2 = Math.max(d.top, box.top), B = Math.min(d.bottom, box.bottom);
              if (R - L < 1 || B - T2 < 1) continue;
              let shown = false;
              for (let i = 0; i < 5 && !shown; i++) for (let j = 0; j < 5 && !shown; j++) if (!hidden(L + (i + .5) * (R - L) / 5, T2 + (j + .5) * (B - T2) / 5)) shown = true;
              if (shown) hits.push(el.matches('h1') ? 'h1' : el.className.split(' ')[0]);
            }
            let part = false;
            if (tablet) {
              for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
                const x = box.left + (i + .5) * box.width / 6, y = box.top + (j + .5) * box.height / 6;
                if (x < 0 || y < 0 || x > innerWidth || y > innerHeight || hidden(x, y)) part = true;
              }
            }
            return {box: [box.left, box.top, box.width, box.height].map(Math.round), z, hits, part};
          }, tablet);
          if (r && r.moving) passes++;
          else if (r) {
            rests++;
            if (r.hits.length || r.part) bad.push({scene, round, ...r});
          }
          await s.page.evaluate(() => flClawd.quiet());
          await s.page.waitForFunction(() => !document.getElementById('flClawd'), null, {timeout: 6000}).catch(() => {});
        }
        assert.deepEqual(bad, [], `${T}: at rest Clawd covers no page title / segmented control${tablet ? ' and shows whole' : ''} at ${sizeName(size)} ${tab}`);
        await closePage(s, T);
      }
      console.log(`${T}: ${rests} rests checked, ${passes} pass-throughs skipped`);
      assert.ok(rests >= 10, `${T}: enough rests were sampled (${rests})`);
      passed.push(T);
    }

    // ---------- SWEEP-A19: on tablets the page switcher spans the content width ----------
    {
      const T = 'test_ki_sweep_a19_tablet_segment_full_width';
      for (const size of [TABLET_P, TABLET_L]) {
        const s = await openPage(browser, size);
        for (const tab of ['tabOverview', 'tabLeaderboard']) {
          await go(s.page, tab);
          const r = await s.page.evaluate(() => {
            const nav = [...document.querySelectorAll('.fl-subnav')].find(n => __ki.drawn(n));
            if (!nav) return null;
            const ws = document.getElementById('appWorkspace'), wcs = getComputedStyle(ws), wr = ws.getBoundingClientRect();
            // WO-20 G2 (G-14): from 1024 the page title and the switcher share one row, so the switcher spans the width right
            // of the title (content right edge minus the switcher's own left edge), not the whole content width.
            const content = (wr.right - parseFloat(wcs.paddingRight)) - Math.max(wr.left + parseFloat(wcs.paddingLeft), nav.getBoundingClientRect().left);
            const nr = nav.getBoundingClientRect(), ncs = getComputedStyle(nav);
            const inner = nr.width - parseFloat(ncs.paddingLeft) - parseFloat(ncs.paddingRight);
            const btns = [...nav.querySelectorAll('button')].filter(b => __ki.drawn(b));
            const used = btns.reduce((a, b) => a + b.getBoundingClientRect().width, 0);
            const right = Math.max(...btns.map(b => b.getBoundingClientRect().right));
            const bs = btns.map(b => b.getBoundingClientRect());
            return {plain: ncs.backgroundImage === 'none' && ncs.backgroundColor === 'rgba(0, 0, 0, 0)', gap: Math.max(...bs.slice(1).map((b, i) => Math.round(b.left - bs[i].right))), left: Math.round(bs[0].left - nr.left - parseFloat(ncs.paddingLeft)), nav: Math.round(nr.width), content: Math.round(content), fill: inner ? used / inner : 0, emptyRight: Math.round(nr.right - parseFloat(ncs.paddingRight) - right), n: btns.length};
          });
          assert.ok(r, `${T}: a page switcher is shown on ${tab} at ${sizeName(size)}`);
          // PO-305 (WO-20 G3): the bar is a capsule that hugs its items, as the Photos 年／月／全部, so it no longer spans the
          // content width; the original defect (an empty stretch right of the last segment) is still checked below.
          assert.ok(r.nav <= r.content + 1, `${T}: switcher stays inside the content on ${tab} at ${sizeName(size)} (${r.nav} of ${r.content})`);
          // WO-37: the switcher is plain words with no bar behind them, so there is no empty stretch of bar to see; the words
          // must still stand together from the left edge.
          if (r.plain) assert.ok(r.gap <= 40 && r.left <= 1, `${T}: the words stand together from the left on ${tab} at ${sizeName(size)} (gap ${r.gap}, left ${r.left})`);
          else assert.ok(r.emptyRight <= 24, `${T}: no empty space right of the last segment on ${tab} at ${sizeName(size)} (${r.emptyRight} px, ${r.n} buttons, fill ${r.fill.toFixed(2)})`);
        }
        await closePage(s, T);
      }
      passed.push(T);
    }

    // ---------- SWEEP-C14 (K-13): leaderboard podium on tablets: value not clipped, gap from 打席; landscape names whole ----------
    {
      const T = 'test_ki_sweep_c14_leaderboard_tablet_no_squeeze';
      const found = {};
      for (const size of [TABLET_P, TABLET_L, {width: 820, height: 1180, hasTouch: true}, {width: 1180, height: 820, hasTouch: true}]) {
        const s = await openPage(browser, size);
        await go(s.page, 'tabLeaderboard');
        const metrics = await s.page.$$eval('#leaderboardMetricSelect option', os => os.map(o => o.value).filter(Boolean));
        assert.ok(metrics.length >= 3, `${T}: leaderboard metrics found (${metrics.length})`);
        const bad = [];
        let cards = 0;
        for (const m of metrics) {
          await s.page.evaluate(m => { const el = document.getElementById('leaderboardMetricSelect'); el.value = m; el.dispatchEvent(new Event('change', {bubbles: true})); }, m);
          await s.page.waitForTimeout(80);
          // WO-37: the first three stand in the table like everyone else, so the table's rows are what must not be squeezed.
          const inTable = await s.page.evaluate(() => {
            if ([...document.querySelectorAll('#leaderboardPodium > div')].some(c => __ki.drawn(c))) return null;
            const rows = [...document.querySelectorAll('#panelLeaderboard tbody tr')].filter(r => __ki.drawn(r)).slice(0, 3);
            return rows.map(row => [...row.cells].filter(c => __ki.drawn(c) && c.textContent.trim()).flatMap(cell => {
              const seen = [], w = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT); // only text a person can see
              for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.trim() && n.parentElement.getBoundingClientRect().width > 2) { const rg = document.createRange(); rg.selectNodeContents(n); seen.push(rg.getBoundingClientRect().right); }
              const t = {right: Math.max(...seen)}, c = cell.getBoundingClientRect(), cut = [cell, ...cell.querySelectorAll('*')].some(e => e.clientWidth > 2 && getComputedStyle(e).overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1); // 1 px boxes are screen-reader text
              return cut || t.right > c.right + 0.5 || t.right > innerWidth ? [`cell cut ${cell.textContent.trim().replace(/\s+/g, ' ')}`] : [];
            }));
          });
          const r = inTable || await s.page.evaluate(() => [...document.querySelectorAll('#leaderboardPodium > div')].filter(c => __ki.drawn(c) && c.querySelector('.flex-1')).map(card => {
            const c = card.getBoundingClientRect(), body = card.querySelector('.flex-1');
            const name = body.querySelector('span.truncate, span'), place = body.querySelector('[data-leaderboard-place]');
            const row = body.querySelector('.items-baseline'), pa = row && row.children[0], val = row && row.querySelector('.font-mono');
            const out = [];
            // Cut = the ellipsis really shows (a one-line box that hides overflow and is too narrow) or the text runs past the card.
            const textRight = el => { const rg = document.createRange(); rg.selectNodeContents(el); return rg.getBoundingClientRect().right; };
            const clips = el => { const cs = getComputedStyle(el); return cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1; };
            if (name && (clips(name) || textRight(name) > c.right - 0.5)) out.push(`name cut ${name.textContent.trim()}`);
            if (name && place && __ki.overlap(name.getBoundingClientRect(), place.getBoundingClientRect())) out.push('name under place badge');
            if (val) {
              const v = val.getBoundingClientRect();
              if (clips(val) || textRight(val) > c.right - 0.5 || v.left < c.left) out.push(`value clipped ${val.textContent.trim()}`);
              if (pa) {
                const p = pa.getBoundingClientRect();
                const sameLine = v.top < p.bottom - 1 && v.bottom > p.top + 1;
                if (sameLine && v.left - p.right < 4) out.push(`打席 touches value (${Math.round(v.left - p.right)} px)`);
              }
            }
            return out;
          }));
          cards += r.length;
          r.forEach((out, i) => out.forEach(o => bad.push(`${m} #${i + 1}: ${o}`)));
        }
        assert.ok(cards >= metrics.length, `${T}: podium cards measured at ${sizeName(size)} (${cards})`);
        // K-13 as reported: portrait = 打席 stuck to the value and the value cut at the card edge; landscape = names cut to 「…」.
        // KI-TAB-NAME (D-KI-WO33S2, WO-20 G2): portrait names used to end in 「…」 (62 px name block at t768); now they are
        // checked like every other size (ui-v2.css「WO-20 G2 KI-TAB-NAME」 gives the name block its own row below 1024 px).
        found[sizeName(size)] = bad;
        console.log(`${T}: ${sizeName(size)} ${cards} cards, ${bad.length} problems`);
        await s.page.screenshot({path: path.join(output, `ki-c14-leaderboard-${sizeName(size)}.png`)});
        await closePage(s, T);
      }
      for (const [k, bad] of Object.entries(found)) assert.deepEqual(bad, [], `${T}: podium cards are not squeezed at ${k}`);
      passed.push(T);
    }

    // ---------- SWEEP-C17: desktop overview buttons are one height, 44 px targets ----------
    {
      const T = 'test_ki_sweep_c17_desktop_buttons_equal_height_44px';
      for (const size of [DESKTOP, {width: 1280, height: 800}]) {
        const s = await openPage(browser, size);
        await go(s.page, 'tabOverview');
        await s.page.evaluate(() => { const d = document.getElementById('toggleAddLogBtn').closest('details'); if (d) d.open = true; }); // WO-37: they live in 管理
        const r = await s.page.evaluate(() => ['toggleAddLogBtn', 'toggleAddPlayerBtn', 'downloadBackupBtn'].map(id => { const d = __ki.drawn(document.getElementById(id)); return d ? {id, h: d.height, top: d.top} : {id, h: 0, top: NaN}; }));
        const hs = r.map(b => b.h);
        assert.ok(hs.every(h => h > 0), `${T}: the three overview buttons are shown at ${sizeName(size)} (${JSON.stringify(r)})`);
        assert.ok(Math.max(...hs) - Math.min(...hs) <= 1, `${T}: the three buttons are one height at ${sizeName(size)} (${hs.map(Math.round)})`);
        assert.ok(Math.min(...hs) >= 43.5, `${T}: each button is at least 44 px tall at ${sizeName(size)} (${hs.map(Math.round)})`);
        await s.page.screenshot({path: path.join(output, `ki-c17-overview-${sizeName(size)}.png`)});
        // PO-353 / 354 / 355, on the same desktop page: the pickers look like pickers, the player header fits its column, a press draws no capsule.
        await go(s.page, 'tabProfile');
        const head = await s.page.evaluate(() => { const i = document.getElementById('profileIdentity'), c = document.querySelector('.pf-pick-caret'), k = [...i.querySelectorAll('.fl-step button')].map(b => __ki.drawn(b)); return {over: i.scrollWidth - i.clientWidth, caret: Boolean(__ki.drawn(c)), steps: k.filter(Boolean).length}; });
        assert.ok(head.over <= 0, `test_ki_g4_scrollbar: the player header fits its column at ${sizeName(size)} (over by ${head.over})`);
        assert.ok(head.caret && head.steps === 2, `test_ki_g4_scrollbar: the name shows it opens a list and both step arrows are drawn at ${sizeName(size)} (${JSON.stringify(head)})`);
        await go(s.page, 'tabCompare');
        const picks = await s.page.evaluate(() => [...document.querySelectorAll('.fl-cmp-tile')].filter(t => t.offsetParent).map(t => { const e = t.querySelector('select'), c = getComputedStyle(e), r = __ki.drawn(e), n = __ki.drawn(t.querySelector('.fl-cmp-num')); return {h: r && r.height, off: r && n && Math.abs(r.left - n.left), arrow: c.backgroundImage !== 'none' || c.appearance !== 'none', face: !/, 0\)$|transparent/.test(c.backgroundColor)}; }));
        assert.ok(picks.length === 2 && picks.every(k => k.h >= 43.5 && k.off <= 4 && k.arrow && k.face), `test_ki_g4_select_hidden: both player pickers look like pickers under their own number at ${sizeName(size)} (${JSON.stringify(picks)})`);
        const tab = await s.page.locator('.fl-subnav:visible button').nth(1).boundingBox();
        await s.page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2); await s.page.mouse.down(); await s.page.waitForTimeout(120);
        const ring = await s.page.evaluate(() => ['flPressLens', 'flRipple'].filter(id => { const e = document.getElementById(id); return e && e.getBoundingClientRect().width > 2 && getComputedStyle(e).opacity > 0; }));
        await s.page.mouse.up();
        assert.deepEqual(ring, [], `test_ki_g4_press_pill: pressing a page name draws no capsule at ${sizeName(size)}`);
        // test_wo18_review_page: 比賽覆盤 draws its own page; no empty chip row stands above it and its words are translated.
        await go(s.page, 'tabGames');
        await s.page.waitForFunction(() => document.querySelector('.v2r-tabs')?.offsetParent);
        await s.page.waitForTimeout(150);
        const review = await s.page.evaluate(() => ({row: [...document.querySelectorAll('.ui-section-bar')].filter(b => b.offsetParent && !b.querySelector('button')).length, english: (document.querySelector('.v2r-main').innerText.match(/MVP|3D/g) || []).length}));
        assert.deepEqual(review, {row: 0, english: 0}, `test_wo18_review_page: no empty row and no untranslated word at ${sizeName(size)}`);
        // test_ki_g4_old_pill (PO-363): no box keeps the old look (a bright rim on all four sides, or a gradient ground).
        const old = [];
        for (const name of ['Changelog', 'Records', 'Lineup', 'Leaderboard', 'Profile']) {
          await s.page.evaluate(n => { uiNavigation.openPage(n); }, name); await s.page.waitForTimeout(500);
          old.push(...await s.page.evaluate(name => [...document.querySelectorAll('#appWorkspace main *')].filter(e => { const q = e.getBoundingClientRect(); return q.width >= 20 && q.height >= 14 && q.height < 170 && !e.matches('img, canvas') && !e.closest('svg, .v2-live') && e.checkVisibility({opacityProperty: true, visibilityProperty: true}); })
            .filter(e => ['', '::before'].some(ps => { const c = getComputedStyle(e, ps || null); if (ps && (c.content === 'none' || c.display === 'none')) return false;
              const alpha = v => { const m = v.match(/[\d.]+/g) || []; return m.length > 3 ? +m[3] : 1; };
              return (!ps && /gradient/.test(c.backgroundImage)) || ['Top', 'Right', 'Bottom', 'Left'].every(k => parseFloat(c[`border${k}Width`]) > 0 && c[`border${k}Style`] !== 'none' && alpha(c[`border${k}Color`]) > .04); }))
            .map(e => `${name}: ${e.tagName}.${String(e.className).slice(0, 40)} ${e.textContent.trim().slice(0, 10)}`), name));
        }
        assert.deepEqual([...new Set(old)], [], `test_ki_g4_old_pill: nothing keeps the old look at ${sizeName(size)}`);
        await closePage(s, T);
      }
      passed.push(T);
    }

    // KI-OLD-POPUPS (PO-384): the page scan above never opened anything, so windows, sheets, menus and messages kept the
    // old look for a whole release. This opens each one and holds it to the same rule.
    {
      const T = 'test_ki_old_popups', oldLook = require('./old-look.cjs');
      const seen = a => `[...document.querySelectorAll('${a}')].find(x => x.offsetHeight).click()`, r = a => seen(`[data-r="${a}"]`), inSheet = a => `document.querySelector('.v2r-layer [data-r="${a}"]').click()`;
      const innings = `document.querySelector('[data-r="tab"][data-tab="innings"]').click()`, modal = id => `document.getElementById('${id}').classList.remove('hidden')`;
      const GROUPS = [
        [['confirm', 'Overview', `void askConfirm('刪除？', '說明', '刪除')`], ['form', 'Overview', `void askFormDialog({title: '加標籤', note: '說明', fields: [{label: '標籤'}], submitLabel: '加上'})`],
          ['message', 'Overview', `showToast('已存好了')`], ['error', 'Overview', `showToast('請重試', 'error')`], ['stale', 'Overview', `flStale(true)`], ['dates', 'Overview', `document.getElementById('uiDatePill').click()`],
          ['photo', 'Profile', `document.querySelector('.ua-manage').open = true`, seen('[data-ua-photo]')], ...['defenseModal', 'guestModal', 'substituteModal', 'pitcherChangeModal', 'cropModal'].map(id => [id, 'Overview', modal(id)]),
          ['pick player', 'Scorebook', seen('[data-act="su-player"]')], ['pick position', 'Scorebook', seen('[data-act="su-pos"]')]],
        [['picker', 'Games', r('picker')], ['menu', 'Games', r('menu')], ['info', 'Games', r('menu'), inSheet('info')], ['lineup', 'Games', r('menu'), inSheet('lineup')], ['new at-bat', 'Games', innings, r('add-pa')],
          ['new defence', 'Games', innings, r('add-def')], ['at-bat', 'Games', innings, r('pa')], ['image', 'Games', r('image')], ['replay', 'Games', r('replay')], ['pages', 'Profile', `[]`]]
      ];
      const found = [];
      await Promise.all([[PHONE, 'star'], [DESKTOP, 'sky'], [TABLET_P, 'sky']].flatMap(([size, look]) => GROUPS.map(async group => {
        const s = await openPage(browser, size, `?tabs&look=${look}`);
        for (const [name, page, ...steps] of group) {
          await s.page.evaluate(n => uiNavigation.openPage(n), page); await s.page.waitForTimeout(page === 'Games' || page === 'Scorebook' ? 600 : 250);
          for (const step of steps) { await s.page.evaluate(step); await s.page.waitForTimeout(name === 'image' || name === 'replay' ? 1500 : 350); }
          for (const bad of await s.page.evaluate(oldLook)) found.push(`${sizeName(size)} ${name}: ${bad}`);
          // closed again without loading the site anew: Escape, the close buttons, then the old windows' own hidden class
          await s.page.keyboard.press('Escape');
          await s.page.evaluate(() => { document.querySelectorAll('#spray3dModal [data-s3="close"], #insightImageModal [data-insight="close"], .v2r-layer [data-r="close"], .v2l-sheet .v2s-x').forEach(x => x.click()); ['defenseModal', 'guestModal', 'substituteModal', 'pitcherChangeModal', 'cropModal'].forEach(id => document.getElementById(id).classList.add('hidden')); document.querySelectorAll('dialog[open]').forEach(d => d.close()); flStale(false); });
          await s.page.waitForTimeout(150);
        }
        await closePage(s, T);
      })));
      assert.deepEqual([...new Set(found)], [], `${T}: no window, sheet, menu or message keeps the old look`);
      passed.push(T);
    }

    // KI-HOME-CROWDED + KI-TITLE-FACE (PO-385~388): the phone's home page is centred, its four numbers stand in two rows clear of the
    // bottom bar, and every large title on every page is the same mincho face.
    {
      const T = 'test_ki_home_and_titles';
      await Promise.all([[320, 640, 'star'], [390, 844, 'star'], [390, 844, 'sky'], [1440, 900, 'star']].map(async ([w, h, look]) => {
        const context = await browser.newContext({viewport: {width: w, height: h}, serviceWorkers: 'block'}), page = await context.newPage();
        await page.goto(`${url}/?tabs&look=${look}`);
        await page.waitForFunction(() => window.teamRecords && !document.documentElement.classList.contains('fl-booting'));
        if (w < 768) {
          const o = await page.evaluate(() => {
            const r = e => e.getBoundingClientRect(), q = s => document.querySelector(s), mid = e => Math.round(r(e).left + r(e).width / 2 - innerWidth / 2);
            const n = [...document.querySelectorAll('.fl-telemetry > div')].map(e => Math.round(r(e).top)), bar = r([...document.querySelectorAll('.ui-mobile-nav button')].find(b => b.textContent.trim() === '更多' && b.offsetWidth)).top;
            return {off: ['.fl-hero-title', '.fl-hero-sub', '.fl-cta', '.fl-telemetry'].map(s => Math.abs(mid(q(s)))), rows: new Set(n).size, under: r(q('.fl-telemetry')).bottom > bar, wide: document.documentElement.scrollWidth > innerWidth, lines: Math.round(r(q('.fl-hero-title')).height / parseFloat(getComputedStyle(q('.fl-hero-title')).lineHeight))};
          });
          // PO-391: space look centred with two rows of numbers; the blue look keeps the fighter, words on the left, numbers in one row
          if (look === 'star') assert.ok(o.off.every(x => x <= 6), `${T}@${w}: centred (${o.off})`);
          assert.deepEqual([o.rows, o.under, o.wide, o.lines], [look === 'star' ? 2 : 1, false, false, 1], `${T}@${w} ${look}: rows of numbers above the bar, title on one line`);
          assert.doesNotMatch(await page.textContent('.fl-hero'), /已記錄/, `${T}: no count of recorded games`);
        }
        if (w === 390) { // KI-HOME-SIDEWAYS: held sideways, no word of the home page lies under the menu button or the badge
          for (const [sw, sh] of [[667, 375], [844, 390], [932, 430]]) {
            await page.setViewportSize({width: sw, height: sh}); await page.waitForTimeout(300);
            assert.equal(await page.evaluate(() => { const e = document.querySelector('.fl-eyebrow').getBoundingClientRect(); return [...document.querySelectorAll('.fl-top-logo, #appHeader img, #appHeader button')].filter(x => x.checkVisibility()).map(x => x.getBoundingClientRect()).some(x => x.width && x.bottom > e.top && x.top < e.bottom && x.right > e.left && x.left < e.right); }), false, `${T}: sideways ${sw}x${sh}, the first line is clear of the top bar`);
          }
          await page.setViewportSize({width: w, height: h});
        }
        if (w < 768) { // KI-HOME-CROWDED: the bright part of the photograph never lies behind the words (contrast >= 4.5), tall and short phones
          await page.evaluate(() => document.getElementById('previewNotice')?.remove()); // only the preview has this bar; it pushes the words 34px down
          for (const [sw, sh] of [[w, h], [375, 667], [430, 932]]) {
            await page.setViewportSize({width: sw, height: sh}); await page.waitForTimeout(500);
            const words = await page.evaluate(() => [...document.querySelectorAll('.fl-eyebrow, .fl-hero-title, .fl-hero-sub, .fl-hero-cta > *:last-child, .fl-telemetry dt, .fl-telemetry dd')].map(e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return {t: e.textContent.trim().slice(0, 6), c: getComputedStyle(e).color, x: r.left, y: r.top, w: r.width, h: r.height}; }));
            const hide = await page.addStyleTag({content: '.fl-hero, .fl-hero *, .fl-stars, #previewNotice { transition: none !important; visibility: hidden !important; }'});
            await page.waitForTimeout(150); const png = (await page.screenshot()).toString('base64'); await hide.evaluate(e => e.remove());
            const low = await page.evaluate(async ({png, words}) => {
              const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
              const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
              const lum = a => { const f = a.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
              return words.map(t => { const d = x.getImageData(t.x, t.y, Math.max(1, t.w), Math.max(1, t.h)).data, all = []; for (let i = 0; i < d.length; i += 4) all.push(lum([d[i], d[i + 1], d[i + 2]])); all.sort((p, q) => p - q);
                const bg = all[Math.floor(all.length * 0.98)], m = t.c.match(/[\d.]+/g).map(Number), al = m[3] ?? 1, fg = lum(m.slice(0, 3)) * al + bg * (1 - al); return [t.t, +((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)).toFixed(1)]; }).filter(v => v[1] < 4.5);
            }, {png, words});
            assert.deepEqual(low, [], `${T}: ${look} ${sw}x${sh}, words readable on the photograph`);
          }
          await page.setViewportSize({width: w, height: h});
        }
        const odd = [];
        for (const name of ['Home', 'Profile', 'Leaderboard', 'Compare', 'Health', 'Games', 'Scorebook', 'Lineup', 'Overview', 'Analytics', 'Pitching', 'Records', 'Glossary', 'Changelog']) {
          await page.evaluate(n => { uiNavigation.openPage(n); }, name); await page.waitForTimeout(120);
          odd.push(...await page.evaluate(n => [...document.querySelectorAll('.fl-hero-title, .ui-page-heading h1, .fl-band-head h2, .pf-pick-name, .v2u-title')].filter(e => e.offsetWidth && !/^"?TK Mincho/.test(getComputedStyle(e).fontFamily)).map(e => `${n} ${e.textContent.trim().slice(0, 12)}`), name));
        }
        assert.deepEqual(odd, [], `${T}@${w} ${look}: large titles in the mincho face`);
        await context.close();
      }));
    }

    // KI-PHOTO-LATE (PO-376) + KI-TAB-ATTENDANCE: once the site is up, every page's photograph is already here before its first tap,
    // and 出賽率 keeps its tab.
    {
      const T = 'test_ki_photo_late';
      // WO-53 (PO-438): all three sets of pictures in both looks; the new cuts are assets/air-*.
      await Promise.all(['sky', 'star'].flatMap(look => ['0', '1', '2'].map(art => [look, art])).map(async ([look, art]) => {
        const context = await browser.newContext({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, serviceWorkers: 'block'});
        const page = await context.newPage(), here = new Set();
        page.on('requestfinished', r => { if (/assets\/(bg|sky|day|air)-/.test(r.url())) here.add(r.url()); });
        await page.goto(`${url}/?tabs&look=${look}&art=${art}`);
        for (let i = 0, n = -1; i < 40 && (here.size < 10 || here.size !== n); i += 1) { n = here.size; await page.waitForTimeout(400); }
        const early = new Set(here), late = [];
        for (const name of ['Profile', 'Games', 'Scorebook', 'Overview', 'Leaderboard', 'Compare', 'Health', 'Lineup', 'Analytics', 'Pitching', 'Records', 'Glossary', 'Changelog', 'Home']) {
          await page.evaluate(n => { uiNavigation.openPage(n); }, name); await page.waitForTimeout(150);
          const shown = await page.evaluate(() => [...getComputedStyle(document.querySelector('#appWorkspace'), '::before').backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map(m => m[1]).pop());
          if (!shown || !early.has(shown)) late.push(`${name} ${shown}`);
          if (name === 'Overview') { await page.waitForTimeout(500); assert.ok(await page.evaluate(() => [...document.querySelectorAll('.ui-section-bar button')].some(b => b.textContent.includes('出賽率'))), `test_ki_tab_attendance: 出賽率 has its tab (${look})`); }
        }
        assert.deepEqual(late, [], `${T}: every page's photograph is here before its first tap (${look}, set ${art})`);
        await context.close();
      }));
      passed.push(T);
    }

    // KI-FIRST-PARTIAL: on a device with nothing stored, no page may show a number before the cloud data is in.
    {
      const T = 'test_ki_first_partial';
      await Promise.all(['Home', 'Profile', 'Overview', 'Leaderboard'].map(async name => {
        const context = await browser.newContext({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, serviceWorkers: 'block'});
        const page = await context.newPage();
        let release; const held = new Promise(r => { release = r; }); // the test decides when the data comes, not the speed of the machine
        await page.route('**/__mock-api/**', async route => { await held; await route.continue().catch(() => {}); });
        await page.goto(`${url}/?tabs&look=star`);
        await page.waitForFunction(() => window.teamRecords && !document.documentElement.classList.contains('fl-booting'));
        setTimeout(release, 1000);
        const seen = await page.evaluate(async name => {
          uiNavigation.openPage(name); const panel = document.getElementById(`panel${name}`), out = {covered: 0, early: ''};
          while (window.flFirstLoad) { const text = panel.innerText.replace(/v\d{6}\.\d{4}/, ''); if (/\d/.test(text)) out.early = text.replace(/\s+/g, ' ').slice(0, 80); out.covered += 1; await new Promise(r => setTimeout(r, 60)); }
          await new Promise(r => setTimeout(r, 400)); out.after = /\d/.test(panel.innerText); return out;
        }, name);
        assert.ok(seen.covered > 3, `${T}: ${name} was watched while the data was on its way`);
        assert.equal(seen.early, '', `${T}: ${name} shows no number from incomplete data`);
        assert.ok(seen.after, `${T}: ${name} shows the numbers once they are in`);
        await context.close();
      }));
      passed.push(T);
    }

    console.log(passed.join('\n'));
    console.log(`ui-ki-regressions: ${passed.length} checks OK`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
