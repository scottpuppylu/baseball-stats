// Isolated preview only: WO-17 G2 checks that add tests without changing the screen.
// C8   every @font-face the site declares really loads (document.fonts), and the page's own text uses them.
// K-33 phone 390 Compare page height and its headroom under the 5120 px cap (warn under 50 px).
// PK21-1 phone: the scroll position after leaving a page and coming back is recorded (the fix belongs to WO-19).
// B06  the team average shown on different pages is one number (Profile, Lineup = getAggregatedStats).
// B16  real clicks per plate appearance in the v2 scorebook for each result key (baseline; PO-29/104: no new inputs).
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {chromium} = require('playwright');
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
  page.on('dialog', d => d.accept());
  await page.goto(url + '/');
  await page.waitForFunction(() => window.teamRecords && typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
  return {context, page, errors};
}
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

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
      const f3 = x => Number(x).toFixed(3);
      await page.evaluate(() => switchMainTab('tabProfile'));
      await page.waitForTimeout(1200);
      const profileOps = await page.evaluate(() => (document.getElementById('playerProfileCard').innerText.match(/隊平均 OPS (\d+\.\d{3})/) || [])[1]);
      await page.evaluate(() => switchMainTab('tabLineup'));
      await page.waitForTimeout(1200);
      const lineup = await page.evaluate(() => { const t = document.getElementById('lineupEvalMetrics').innerText; return {ops: (t.match(/\(隊平均 (\d+\.\d{3})\)/) || [])[1], obp: (t.match(/隊平均: (\d+\.\d{3})/) || [])[1]}; });
      report.teamAverage = {team, profileOps, lineup};
      assert.equal(profileOps, f3(team.ops), 'Profile team OPS = aggregate');
      assert.equal(lineup.ops, f3(team.ops), 'Lineup team OPS = aggregate');
      assert.equal(lineup.obp, f3(team.obp), 'Lineup team OBP = aggregate');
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
  } finally {
    fs.writeFileSync(path.join(output, 'ui-wo17-g2.json'), JSON.stringify(report, null, 1));
    await browser.close();
  }
  console.log('ui-wo17-g2: fonts, compare height, scroll-back record, team average, clicks per PA OK');
})().catch(e => { console.error(e); process.exit(1); });
