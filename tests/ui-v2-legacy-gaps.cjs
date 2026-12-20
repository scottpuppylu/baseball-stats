// WO-05 B8-3（PO-51）：舊場記測試裡有、新版原本沒有對應的 4 條斷言，搬到新版上測（意思不放寬）。
//   G1 沒有登板投手時，守備事件被擋下：資料沒多一筆、出局數不變、紅色提示說要先選投手（舊：ui-data-safety「登板投手：尚未選擇」）。
//   G2 覆盤改一筆守備事件的類型，出局數回到該類型的預設（舊：ui-data-safety 舊編輯器 def 類型改 → outs 重設）。
//   G3 覆盤「改一筆」的 sheet 開著時不能出賽後圖：圖鈕被 sheet 蓋住，按那個位置不會打開賽後圖（舊：ui-insights「編輯中沒有圖鈕」）。
//   G4 打序 sheet 捲動後，目前打者的標示還在、只有一列；改成從最後一棒打再打開，目前那一棒在 sheet 可見範圍內
//      （舊：ui-scorebook-lineup 打序卡捲動後目前打者標示不跳掉）。
// 用法：node tests/ui-v2-legacy-gaps.cjs（自己起隔離預覽，port 54522）；GitHub 用預覽的假 API，不寫 data/*.json。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}

// 覆盤用的已結束比賽：先攻，1 上我方打、1 下我方守（守備一筆 GO，出局 1）。
const DONE = {id: 'game_gaps_done', date: '2026-11-03', opponent: '缺口測試隊', tag: '友誼賽', ourRole: '先攻', status: 'finished', hasDh: false,
  lineup: ['劉憬翰', '陳泓銘'], pitcherName: '劉憬翰', finalScore: {us: 1, opp: 0},
  innings: [
    {inningNum: 1, topBottom: 'top', runs: 1, hits: 1, plateAppearances: [
      {playId: 'p1', batterName: '劉憬翰', slot: 1, result: '1H', trajectory: 'line', location: 'LF', runsScored: 1, outsAdded: 0, outsAtEnd: 0, desc: '劉憬翰 擊出一壘安打'}]},
    {inningNum: 1, topBottom: 'bottom', runs: 0, hits: 0, defensiveEvents: [
      {id: 'd1', pitcher: '劉憬翰', type: 'GO', runs: 0, outsAdded: 1, outsAtEnd: 1, desc: '內野滾地刺殺 (+1 出局)'}]}]};

(async () => {
  const diskBefore = hashes();
  const passed = [];
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { preview = await startPreview(54522); url = 'http://127.0.0.1:54522'; }
  const browser = await chromium.launch({headless: true, channel: 'chrome', args: process.env.UI_NO_GPU ? ['--disable-gpu'] : []});
  const errors = [];
  let externalGitHub = 0;
  const context = async (w, h) => {
    const c = await browser.newContext({viewport: {width: w, height: h}, isMobile: w < 768, hasTouch: w < 1200});
    await c.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
    const page = await c.newPage();
    // UI_CPU_THROTTLE=4 replays a slow machine (CPU slowed 4x), UI_NO_GPU=1 the CI runner's software raster; both unset in npm test.
    if (+process.env.UI_CPU_THROTTLE > 1) await (await c.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', {rate: +process.env.UI_CPU_THROTTLE});
    page.on('dialog', dialog => dialog.accept());
    page.on('pageerror', error => errors.push(`${w}x${h}: ${error.message}`));
    await page.goto(url + '/');
    await page.waitForFunction(() => window.teamRecords && window.uiV2 && window.uiV2.live && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    return {c, page};
  };
  const tap = (page, sel) => page.evaluate(sel => { window.uiV2.live.state.busyUntil = 0; const b = document.querySelector(sel); if (!b) throw new Error('missing ' + sel); b.click(); }, sel);
  const has = (page, sel) => page.evaluate(sel => !!document.querySelector(sel), sel);
  const settle = page => page.waitForFunction(() => !document.querySelector('.v2-live').getAnimations({subtree: true}).some(a => a.playState === 'running' && !(a.effect && a.effect.getTiming().iterations === Infinity)));
  // 開一場新比賽：打線直接取隊上前 10 人、守位固定（不靠舊開賽頁的 setupLineupList）。
  const startGame = async page => {
    await page.evaluate(() => switchMainTab('tabScorebook'));
    await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup .v2u-start'));
    await page.evaluate(() => {
      const s = window.uiV2.live.state.setup;
      s.dh = false;
      s.lineup = getAllAvailablePlayerNames().teamNames.slice(0, 10);
      s.pos = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'];
      s.touched = true;
      window.uiV2.live.render();
      const el = document.querySelector('.v2l-setup [data-su="opponent"]'); el.value = '缺口測試'; el.dispatchEvent(new Event('input', {bubbles: true}));
    });
    assert.equal(await page.evaluate(() => window.uiV2.live.state.setup.lineup.length), 10, 'setup lineup filled');
    await tap(page, '.v2l-setup [data-act="su-start"]');
    await page.waitForFunction(() => document.body.classList.contains('v2-live-on') && !document.querySelector('.v2-live').getAnimations().length);
  };
  const weBat = page => page.evaluate(() => document.querySelector('.v2-live').classList.contains('v2l-bat'));
  const defCount = page => page.evaluate(() => { const i = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf); return i ? (i.defensiveEvents || []).length : 0; });

  try {
    // ---------- G1：沒有登板投手 → 守備事件被擋下 ----------
    {
      const {c, page} = await context(390, 844);
      await startGame(page);
      if (await weBat(page)) await page.evaluate(() => { switchInningNext(); window.uiV2.live.render(); });
      assert.equal(await weBat(page), false, 'G1: we are fielding');
      // 舊資料或換投途中可能沒有投手：直接清空（資料層的狀態，不是畫面）。
      await page.evaluate(() => { activeGame.pitcherName = ''; localStorage.setItem('rebas_active_game', JSON.stringify(activeGame)); window.uiV2.live.render(); });
      await settle(page);
      const before = {n: await defCount(page), outs: await page.evaluate(() => activeGame.currentOuts || 0)};
      await tap(page, '.v2-live [data-act="def"][data-code="K"]');
      const after = await page.evaluate(() => ({outs: activeGame.currentOuts || 0, snack: document.querySelector('.v2l-snack')?.textContent || '', err: !!document.querySelector('.v2-live [data-act="def"][data-code="K"].v2-err'), saved: JSON.parse(localStorage.getItem('rebas_active_game')).pitcherName}));
      assert.equal(await defCount(page), before.n, 'G1: no defensive event without a pitcher');
      assert.equal(after.outs, before.outs, 'G1: outs unchanged');
      assert.match(after.snack, /先選登板投手/, 'G1: error tells the scorer to pick a pitcher');
      assert.equal(after.err, true, 'G1: the key shows the error shake');
      assert.equal(after.saved, '', 'G1: no pitcher was filled in automatically');
      await c.close();
      passed.push('G1 沒有投手時守備事件被擋下');
    }

    // ---------- G2、G3：覆盤「改一筆」 ----------
    for (const [w, h] of [[390, 844], [1180, 820]]) {
      const {c, page} = await context(w, h);
      await page.evaluate(done => {
        const i = allGames.findIndex(x => x.id === done.id); if (i >= 0) allGames[i] = done; else allGames.push(done);
        renderAll(); window.__previewWrites.length = 0;
      }, DONE);
      await page.evaluate(() => switchMainTab('tabGames'));
      await page.waitForFunction(() => window.reviewV2 && document.querySelector('.v2r[data-v2r]'));
      await page.evaluate(() => Promise.all([window.reviewV2.need('reviewV2Detail', 'review-v2/review-detail.js'), window.reviewV2.need('reviewV2Edit', 'review-v2/review-edit.js')]));
      await page.evaluate(id => { window.reviewV2.ui.id = id; window.reviewV2.redraw(); }, DONE.id);
      await page.evaluate(() => document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click());
      const openEdit = async () => {
        await page.locator('.v2r [data-r="def"][data-inn="1"][data-i="0"]').first().click();
        await page.waitForSelector('.v2r-sheet [data-r="edit"]', {state: 'visible'});
        await page.locator('.v2r-sheet [data-r="edit"]').click();
        await page.waitForSelector('.v2r-sheet [data-r="save"]', {state: 'visible'});
      };
      const outsShown = () => page.evaluate(() => Number(document.querySelector('.v2r-sheet [data-k="outsAdded"]')?.closest('.v2s-group')?.querySelector('.v2r-stepper b')?.textContent));
      // G2：GO（1 出局）→ 出局數手動改成 2 → 類型改 BB → 出局數回到 0；再改 DP → 2。存檔後資料一致。
      await openEdit();
      assert.equal(await outsShown(), 1, `G2 ${w}: GO starts at 1 out`);
      await page.locator('.v2r-sheet [data-r="inc"][data-k="outsAdded"][data-d="1"]').click();
      assert.equal(await outsShown(), 2, `G2 ${w}: stepper moved to 2`);
      await page.locator('.v2r-sheet [data-r="set"][data-k="type"][data-v="BB"]').click();
      assert.equal(await outsShown(), 0, `G2 ${w}: changing the type to BB resets outs to 0`);
      await page.locator('.v2r-sheet [data-r="set"][data-k="type"][data-v="DP"]').click();
      assert.equal(await outsShown(), 2, `G2 ${w}: changing the type to DP resets outs to 2`);
      await page.locator('.v2r-sheet [data-r="set"][data-k="type"][data-v="BB"]').click();
      await page.locator('.v2r-sheet [data-r="save"]').click();
      await page.evaluate(() => window.reviewV2Edit && window.reviewV2Edit.idle());
      const saved = await page.evaluate(id => allGames.find(g => g.id === id).innings[1].defensiveEvents[0], DONE.id);
      assert.deepEqual({type: saved.type, outsAdded: saved.outsAdded}, {type: 'BB', outsAdded: 0}, `G2 ${w}: saved type and outs`);

      // G3：改一筆的 sheet 開著 → 圖鈕被蓋住，按那個位置不會打開賽後圖。
      // 存檔後覆盤頁會整頁重畫一次，時間不固定（已上線版也會遇到）；重畫中拿到的按鈕會被換掉，所以換掉了就重找一次，最多三次。檢查內容不變。
      const image = page.locator('.v2r [data-r="image"]').first();
      let box = null;
      for (let tries = 0; tries < 3 && !box; tries++) {
        try { await image.scrollIntoViewIfNeeded({timeout: 2000}); await page.waitForTimeout(150); box = await image.boundingBox(); }
        catch (error) { if (!/not attached|detached/i.test(String(error && error.message))) throw error; await page.waitForTimeout(300); }
      }
      assert.ok(box && box.width > 0, `G3 ${w}: the image button exists before editing`);
      await openEdit();
      assert.equal(await has(page, '.v2r-sheet [data-r="image"]'), false, `G3 ${w}: the edit sheet has no image action`);
      const covered = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return !el || !el.closest('[data-r="image"]'); }, [box.x + box.width / 2, box.y + box.height / 2]);
      assert.equal(covered, true, `G3 ${w}: the image button is covered while the edit sheet is open`);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(400);
      assert.equal(await page.locator('#insightImageModal').count(), 0, `G3 ${w}: no post-game image while editing`);
      await c.close();
    }
    passed.push('G2 改守備類型出局數回到預設', 'G3 改一筆開著時不能出賽後圖');

    // ---------- G4：打序 sheet 捲動後目前打者標示仍在 ----------
    {
      const {c, page} = await context(390, 600);
      await startGame(page);
      await tap(page, '.v2-live .v2l-card[data-act="lineup"]');
      await page.waitForSelector('.v2l-sheet [data-v2-row]', {state: 'visible'});
      const look = () => page.evaluate(() => {
        const sheet = document.querySelector('.v2l-sheet');
        const on = [...sheet.querySelectorAll('.v2s-lrow.on')];
        const cur = (activeGame.currentBatterIdx || 0) % activeGame.lineup.length;
        const row = sheet.querySelector(`[data-v2-row="${cur}"]`);
        const sr = sheet.getBoundingClientRect(), rr = row.getBoundingClientRect();
        return {on: on.map(r => Number(r.dataset.v2Row)), cur, aria: row.querySelector('[data-act="pick-batter"]').getAttribute('aria-current'),
          scrollable: sheet.scrollHeight > sheet.clientHeight + 1, top: sheet.scrollTop, visible: rr.top >= sr.top - 1 && rr.bottom <= sr.bottom + 1};
      });
      const first = await look();
      assert.equal(first.scrollable, true, 'G4: the lineup sheet scrolls at 390x600');
      await page.evaluate(() => { const s = document.querySelector('.v2l-sheet'); s.scrollTop = s.scrollHeight; s.dispatchEvent(new Event('scroll')); });
      await page.waitForTimeout(200);
      const scrolled = await look();
      assert.ok(scrolled.top > 0, 'G4: sheet scrolled');
      assert.deepEqual(scrolled.on, [scrolled.cur], 'G4: after scrolling, exactly the current batter is marked');
      assert.equal(scrolled.aria, 'true', 'G4: aria-current stays on the current batter');
      // 從最後一棒打，再打開打序：目前那一棒有標示，而且捲到看得到。
      await tap(page, '.v2l-sheet [data-act="pick-batter"][data-i="9"]');
      await page.waitForFunction(() => activeGame.currentBatterIdx === 9);
      if (await has(page, '.v2l-sheet')) await page.evaluate(() => { const x = document.querySelector('.v2l-sheet [data-act="close"]'); if (x) x.click(); });
      await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-v2-row]'));
      await tap(page, '.v2-live .v2l-card[data-act="lineup"]');
      await page.waitForSelector('.v2l-sheet [data-v2-row]', {state: 'visible'});
      await page.waitForTimeout(300);
      const reopened = await look();
      assert.deepEqual(reopened.on, [9], 'G4: reopened sheet marks the 10th batter');
      assert.equal(reopened.visible, true, 'G4: the current batter row is scrolled into view');
      await c.close();
      passed.push('G4 打序 sheet 捲動後目前打者標示仍在');
    }

    assert.deepEqual(errors, [], 'no page errors');
    assert.equal(externalGitHub, 0, 'no external GitHub traffic');
    assert.deepEqual(hashes(), diskBefore, 'data/*.json unchanged');
    for (const p of passed) console.log('PASS', p);
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
