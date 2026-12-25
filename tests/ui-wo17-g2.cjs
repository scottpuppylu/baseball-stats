// Isolated preview only: WO-17 G2 checks that add tests without changing the screen.
// C8   every @font-face the site declares really loads (document.fonts), and the page's own text uses them.
// K-33 phone 390 Compare page height and its headroom under the 5120 px cap (warn under 50 px).
// PK21-1 phone: the scroll position after leaving a page and coming back is recorded (the fix belongs to WO-19).
// B06  the team average shown on different pages is one number (Profile, Lineup = getAggregatedStats).
// B16  real clicks per plate appearance in the v2 scorebook for each result key (baseline; PO-29/104: no new inputs).
// SNAP regression-table rows 1/3/8/9/11/14/17/20/24: computed values that screenshots cannot hold (title family and
//      weight, tablet bottom bar hidden, Clawd layer, outdoor high-contrast colours, :active press scales, animation
//      lengths with ?motion and with reduced motion) equal tests/fixtures/wo17-g2-computed.json, recorded at 79d7f24 (321cbe9 screen; that
//      commit only adds tests and escaping), before any G2 token/layer change.
//      Re-record only with WO17_SNAPSHOT_WRITE=1 and a director-approved visible change.
//      WO-20 G2 (director-approved): titles 900 → 700 (PO-245) and the page scene fade-in 1.1 s → 0.46 s (PO-246 industry
//      durations) were patched into the fixture; no other value changed.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {chromium, webkit} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const report = {};
// B16 baseline measured at 321cbe9 (WO-17 G2): real clicks to save one plate appearance with each result key
// (key + 送出 for balls in play; walk and strikeouts save on the key). A change must not add clicks.
const CLICKS_MAX = {'1H': 2, '2H': 2, '3H': 2, HR: 2, BB: 1, GO: 2, FO: 2, LO: 2, K: 1, '界外K': 1, E: 2, FC: 2, SF: 2, DP: 2};

async function openPage(browser, width, height, extra = {}) {
  const context = await browser.newContext({viewport: {width, height}, isMobile: width < 768, hasTouch: width < 1200, ...extra});
  await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
  await page.goto(url + '/');
  await page.waitForFunction(() => window.teamRecords && typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
  return {context, page, errors};
}
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const SNAP_FILE = path.join(__dirname, 'fixtures', 'wo17-g2-computed.json');

// One layout's computed snapshot. Probe elements that may be absent (Clawd, the high-contrast scorebook) are built
// as bare elements with the real ids/classes, so the cascade for those selectors is what gets recorded.
async function computedSnapshot(page) {
  return page.evaluate(async () => {
    const pick = (el, props, pseudo) => { const s = getComputedStyle(el, pseudo); return Object.fromEntries(props.map(p => [p, s.getPropertyValue(p)])); };
    const out = {};
    for (const tab of ['Home', 'Overview', 'Profile']) {
      switchMainTab('tab' + tab);
      await new Promise(r => setTimeout(r, 400));
      const panel = document.getElementById('panel' + tab);
      [...panel.querySelectorAll('h1, h2, h3, .fl-hero-title')].slice(0, 6).forEach((el, i) => {
        const v = pick(el, ['font-family', 'font-weight']);
        out[`${tab} title ${i}`] = {family: v['font-family'].split(',')[0].trim(), weight: v['font-weight']};
      });
    }
    // Every page's scene layer (E7 merges these rules): which picture, which entrance keyframes, how long.
    for (const tab of ['Analytics', 'Pitching', 'Records', 'Leaderboard', 'Compare', 'Health', 'Games', 'Lineup', 'Glossary', 'Changelog', 'Profile', 'Scorebook', 'Home']) {
      switchMainTab('tab' + tab);
      await new Promise(r => setTimeout(r, 300));
      // The entrance fade is time-based (1.1s): jump it to its end so opacity is read at the same point every run.
      // Scroll-driven animations (fl-scene-drift) are left alone; at scroll 0 they are already deterministic.
      for (const a of document.getAnimations()) if (a.effect?.pseudoElement === '::before' && a.effect.target === document.body && a.timeline === document.timeline) a.finish();
      const s = pick(document.body, ['animation-name', 'animation-duration', 'background-image', 'background-size', 'background-position', 'opacity', 'z-index'], '::before');
      s['background-image'] = s['background-image'].replace(/url\("?[^")]*\/([^"/)]+)"?\)/g, '$1');
      // Without the scroll-driven override (full-layout test mode, or engines without scroll timelines) each page plays
      // its own fl-scene-<page> keyframes: read that path too.
      const full = document.documentElement.classList.contains('fl-full-layout');
      document.documentElement.classList.add('fl-full-layout');
      s.fallback = pick(document.body, ['animation-name', 'animation-duration', 'animation-timing-function'], '::before');
      if (!full) document.documentElement.classList.remove('fl-full-layout');
      out['scene ' + tab] = s;
    }
    switchMainTab('tabOverview');
    await new Promise(r => setTimeout(r, 600));
    const nav = document.querySelector('.ui-mobile-nav');
    out.mobileNav = nav ? pick(nav, ['display', 'visibility']) : 'absent';
    out.scene = pick(document.body, ['animation-name', 'animation-duration', 'animation-timing-function', 'background-image'], '::before');
    out.scene['background-image'] = out.scene['background-image'].replace(/^.*\//, '').slice(0, 60);
    for (const sel of ['#mainNavigation', '.ui-mobile-nav', '.ui-section-bar', '#flTools']) {
      const el = document.querySelector(sel); if (el) out['motion ' + sel] = pick(el, ['transition-duration', 'transition-delay', 'animation-duration']);
    }
    const holder = document.createElement('div');
    holder.innerHTML = '<div id="flClawd"></div><div class="v2-live hc"><div class="v2l-sheet"><div class="v2s-chips"><button class="v2s-chip" disabled></button></div></div><div class="v2l-rec"></div><div class="v2l-recent"></div><div class="v2l-sit"></div><div class="v2s-item"></div><button class="v2s-lbtn"></button><div class="v2s-why"></div><div class="v2l-padwrap"><button class="v2l-key v2l-key-off"></button><button class="v2l-key"></button></div></div>';
    holder.style.cssText = 'position:absolute;left:-9999px;top:0';
    document.body.appendChild(holder);
    const clawd = holder.querySelector('#flClawd');
    out.clawd = clawd ? pick(clawd, ['z-index', 'position']) : null;
    for (const el of holder.querySelectorAll('.v2-live.hc *')) out['hc ' + el.className] = pick(el, ['color', 'background-color', 'border-top-color', 'background-image']);
    holder.remove();
    const press = [];
    const walk = rules => { for (const r of rules) { if (r.cssRules && !r.selectorText) walk(r.cssRules); else if (r.selectorText && /:active/.test(r.selectorText)) { const t = r.style.getPropertyValue('transform'), sc = r.style.getPropertyValue('scale'); if (t || sc) press.push(`${r.selectorText.slice(0, 80)} => ${t || ''}${sc ? ' scale:' + sc : ''}`); } } };
    for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch { /* cross-origin */ } }
    out.press = press.sort();
    return out;
  });
}

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    // ---------- C8 + K-33 + PK21-1 (phone 390) ----------
    {
      const {context, page, errors} = await openPage(browser, 390, 844);
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready;
        const faces = [...document.fonts];
        const res = await Promise.all(faces.map(f => f.load().then(() => f.status, () => 'error')));
        return faces.map((f, i) => ({family: f.family.replace(/"/g, ''), weight: f.weight, status: res[i]}));
      });
      report.fonts = fonts;
      assert.ok(fonts.length >= 7, `font faces declared: ${fonts.length}`);
      assert.deepEqual(fonts.filter(f => f.status !== 'loaded'), [], 'every @font-face loads');
      const used = await page.evaluate(() => ['TK Gothic', 'Serif Flight', 'TK Mincho'].map(f => [f, document.fonts.check(`16px "${f}"`, '淡江航太 0.123')]));
      assert.deepEqual(used.filter(([, ok]) => !ok), [], 'the site fonts render the page text');

      await page.evaluate(() => switchMainTab('tabCompare'));
      await page.waitForTimeout(1500);
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      report.compare390 = {height: h, cap: 5120, headroom: 5120 - h};
      assert.ok(h <= 5120, `phone Compare height ${h} <= 5120`);
      if (5120 - h < 50) console.log(`warning K-33: phone Compare headroom only ${5120 - h} px`);

      await page.evaluate(() => switchMainTab('tabProfile'));
      await page.waitForTimeout(1200);
      await page.evaluate(() => window.scrollTo(0, 254));
      await page.waitForTimeout(600);
      const left = await page.evaluate(() => scrollY);
      await page.evaluate(() => switchMainTab('tabLeaderboard'));
      await page.waitForTimeout(1200);
      await page.evaluate(() => switchMainTab('tabProfile'));
      await page.waitForTimeout(1200);
      const back = await page.evaluate(() => scrollY);
      report.scrollBack = {left, back};
      console.log(`PK21-1 phone Profile scroll left at ${left}, back at ${back}`);
      assert.ok(Number.isFinite(back) && back >= 0);
      assert.deepEqual(errors, []);
      await context.close();
    }

    // ---------- B06 (desktop: all sections shown) ----------
    {
      const {context, page, errors} = await openPage(browser, 1440, 900);
      const team = await page.evaluate(() => { const a = getAggregatedStats(allLogs); return {ops: a.teamOps, obp: a.teamObp, avg: a.teamAvg}; });
      const f3 = x => Number(x).toFixed(3), bare = x => f3(x).replace(/^0/, '');
      await page.evaluate(() => switchMainTab('tabProfile'));
      await page.waitForTimeout(1200);
      const profileOps = await page.evaluate(() => (document.getElementById('panelProfile').innerText.match(/打擊率\s*\.?\d*\.\d{3}\s*隊 (\.\d{3})/) || [])[1]);
      await page.evaluate(() => switchMainTab('tabLineup'));
      await page.waitForTimeout(1200);
      const lineup = await page.evaluate(() => { const box = document.getElementById('lineupEvalMetrics'); box.querySelectorAll('details').forEach(d => { d.open = true; }); const t = box.innerText; return {ops: (t.match(/\(隊平均 (\d*\.\d{3})\)/) || [])[1], obp: (t.match(/隊平均: (\d*\.\d{3})/) || [])[1]}; }); // 12/24: the on-base card opens under 看各段數字; rates drop the leading 0
      report.teamAverage = {team, profileOps, lineup};
      assert.equal(profileOps, bare(team.avg), 'Profile team average = aggregate (WO-37: the five lines beside the team)');
      assert.equal(lineup.ops, f3(team.ops), 'Lineup team OPS = aggregate');
      assert.equal(lineup.obp, bare(team.obp), 'Lineup team OBP = aggregate');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // ---------- B16 (phone 390 and desktop 1440) ----------
    for (const [w, h] of [[390, 844], [1440, 900]]) {
      const clicks = {};
      for (const code of Object.keys(CLICKS_MAX)) {
        const {context, page, errors} = await openPage(browser, w, h);
        await page.waitForFunction(() => window.uiV2 && window.uiV2.live);
        await page.evaluate(() => switchMainTab('tabScorebook'));
        await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup .v2u-start'));
        await page.evaluate(() => {
          const {teamNames, guestNames} = getAllAvailablePlayerNames(); const all = [...teamNames, ...guestNames]; const n = isDhEnabled ? 11 : 10;
          if (setupLineupList.length !== n) loadLineupIntoGameSetup('custom');
          while (setupLineupList.length < n) setupLineupList.push(all.find(x => !setupLineupList.includes(x)) || all[0] || '選手');
          if (setupLineupList.length > n) setupLineupList = setupLineupList.slice(0, n);
          if (setupLineupPositions.length !== n) {
            if (!setupLineupPositions.length) suggestSetupPositions();
            setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled);
            const missing = POSITIONS.map(p => p.key).concat(isDhEnabled ? ['DH'] : []).filter(p => !setupLineupPositions.includes(p));
            setupLineupPositions = setupLineupPositions.map(p => p || missing.shift() || '');
          }
          setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled);
          const s = window.uiV2.live.state.setup; s.dh = !!isDhEnabled; const k = s.dh ? 11 : 10;
          s.lineup = setupLineupList.slice(0, k); s.pos = setupLineupPositions.slice(0, k); s.touched = true;
          window.uiV2.live.render();
          const el = document.querySelector('.v2l-setup [data-su="opponent"]'); el.value = '點擊數測試'; el.dispatchEvent(new Event('input', {bubbles: true}));
          window.uiV2.live.state.busyUntil = 0; document.querySelector('.v2l-setup [data-act="su-start"]').click();
        });
        await page.waitForFunction(() => document.body.classList.contains('v2-live-on') && !document.querySelector('.v2-live').getAnimations().length);
        const records = () => page.evaluate(() => (activeGame.innings || []).reduce((n, inn) => n + (inn.plateAppearances || []).length, 0));
        // Setup (not counted): runners for FC / DP (a single) and SF (a triple).
        const prep = {FC: '1H', DP: '1H', SF: '3H'}[code];
        if (prep) {
          await page.evaluate(c => { window.uiV2.live.state.busyUntil = 0; document.querySelector(`.v2-live [data-act="off"][data-code="${c}"]`).click(); }, prep);
          await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; document.querySelector('.v2l-sheet [data-act="pa-submit"]')?.click(); });
          await settle(page);
        }
        const before = await records();
        const key = page.locator(`.v2-live [data-act="off"][data-code="${code}"]`);
        if (!(await key.count()) || await key.first().isDisabled()) { clicks[code] = 'disabled'; await context.close(); continue; }
        let n = 0;
        await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; });
        await key.first().click({timeout: 3000}); n++;
        for (let step = 0; step < 4 && (await records()) === before; step++) {
          await settle(page);
          const submit = page.locator('.v2l-sheet [data-act="pa-submit"]');
          if (!(await submit.count())) break;
          await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; });
          await submit.first().click({timeout: 3000}); n++;
        }
        clicks[code] = (await records()) > before ? n : `not saved after ${n}`;
        assert.deepEqual(errors, [], `${w} ${code}`);
        await context.close();
      }
      report[`clicks${w}`] = clicks;
      console.log(`B16 ${w}: ${JSON.stringify(clicks)}`);
      for (const [code, max] of Object.entries(CLICKS_MAX)) {
        if (clicks[code] === 'disabled') continue;
        assert.ok(typeof clicks[code] === 'number' && clicks[code] <= max, `${w} ${code}: ${clicks[code]} clicks (baseline ${max})`);
      }
    }
    // ---------- SNAP: computed values screenshots cannot hold (4 layouts; ?motion; reduced motion) ----------
    let webkitBrowser = null;
    try {
      const got = {};
      for (const [name, w, h, q, extra] of [['phone390', 390, 844, '', {}], ['tabletP', 820, 1180, '', {}], ['tabletL', 1180, 820, '', {}], ['desktop', 1440, 900, '', {}],
        ['phone390-motion', 390, 844, '?motion&clawd', {}], ['desktop-motion', 1440, 900, '?motion&clawd', {}], ['phone390-reduce', 390, 844, '?motion', {reducedMotion: 'reduce'}],
        // WebKit: the per-page scene keyframes (fl-scene-<page>) are what plays where scroll-driven animations are missing.
        ['webkit-desktop-motion', 1440, 900, '?motion', {engine: 'webkit'}], ['webkit-phone390-motion', 390, 844, '?motion', {engine: 'webkit'}]]) {
        const {engine, ...opts} = extra;
        // The browser itself sometimes dies on the online test machine (KI-G3-WEBKIT-CRASH). Only a dead browser gets one
        // fresh start, and the log says which layout; a wrong value never reaches this path and still fails.
        for (let attempt = 1; ; attempt++) try {
          const b = engine === 'webkit' ? (webkitBrowser ||= await webkit.launch({headless: true})) : browser;
          const context = await b.newContext({viewport: {width: w, height: h}, isMobile: engine !== 'webkit' && w < 768, hasTouch: w < 1200, ...opts});
          await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
          const page = await context.newPage();
          await page.goto(url + '/' + q);
          await page.waitForFunction(() => window.teamRecords && typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
          await page.evaluate(() => document.fonts.ready);
          got[name] = await computedSnapshot(page);
          await context.close();
          break;
        } catch (e) {
          console.log(`SNAP ${name} attempt ${attempt}: ${e.message.split('\n')[0]}`);
          if (attempt > 1 || engine !== 'webkit' || !/Page crashed|has been closed/.test(e.message)) throw e;
          await webkitBrowser?.close().catch(() => {});
          webkitBrowser = null;
        }
      }
      report.snapshot = got;
      if (process.env.WO17_SNAPSHOT_WRITE === '1') {
        fs.writeFileSync(SNAP_FILE, JSON.stringify(got, null, 1) + '\n');
        console.log('SNAP written', SNAP_FILE);
      } else {
        const want = JSON.parse(fs.readFileSync(SNAP_FILE, 'utf8'));
        for (const layout of Object.keys(want)) for (const key of Object.keys(want[layout])) {
          assert.deepEqual(got[layout]?.[key], want[layout][key], `${layout} ${key}`);
        }
      }
    } finally { if (webkitBrowser) await webkitBrowser.close(); }
  } finally {
    fs.writeFileSync(path.join(output, 'ui-wo17-g2.json'), JSON.stringify(report, null, 1));
    await browser.close();
  }
  console.log('ui-wo17-g2: fonts, compare height, scroll-back record, team average, clicks per PA, computed snapshot OK');
})().catch(e => { console.error(e); process.exit(1); });
