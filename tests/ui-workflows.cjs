const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {chromium} = require('playwright');
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
fs.mkdirSync(output, {recursive:true});
let browser;
const contexts = [], results = [];
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
async function click(page, selector) {
  const target = page.locator(selector).first();
  await target.evaluate(element => element.scrollIntoView({block:'center'}));
  await target.click();
}
async function tab(page, name, mobile) {
  if (mobile) await click(page, '#uiMoreNavigation');
  else if (await page.locator('#uiDrawerToggle').isVisible()) await click(page,'#uiDrawerToggle');
  await click(page, `#btnTab${name}`);
}
async function state(page) { return page.evaluate(() => JSON.parse(localStorage.getItem('rebas_active_game'))); }
// B8-3：場記只有新版（scorebook-v2）。真的點按鍵（同 click()）；點之前清掉防連點 400 ms，點完等 sheet 動畫停下。
async function v2(page, selector) {
  await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; });
  await click(page, selector);
  await page.waitForFunction(() => { const l = document.querySelector('.v2-live .v2l-layer'); return !l || l.hidden || !l.getAnimations({subtree:true}).some(a => a.playState === 'running'); });
}
// ⋯ 選單裡的一項。
async function menu(page, act) { await v2(page, '.v2-live [data-act="menu"]'); await v2(page, `.v2l-sheet [data-act="${act}"]`); }
(async () => {
  browser = await chromium.connectOverCDP(process.env.UI_CDP_URL || 'http://127.0.0.1:7293');
  for (const [width,height,role,dh] of [[390,844,'先攻',false],[768,1024,'後攻',true],[1440,900,'先攻',true]]) {
    const context = await browser.newContext({viewport:{width,height},hasTouch:width<1024});
    contexts.push(context);
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => route.abort());
    await context.addInitScript(games => localStorage.setItem('rebas_all_games', JSON.stringify(games)), JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','data','games.json'),'utf8')));
    await context.addInitScript(() => { window.confirm = () => true; window.alert = () => {}; });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('uiPageTitle') && document.getElementById('syncStatusBadge').textContent.includes('同步'));
    const mobile = width < 768;
    await tab(page,'Lineup',mobile);
    await click(page,'button[onclick="selectAllAttendance()"]');
    await click(page,dh?'#btnRuleWithDh':'#btnRuleNoDh');
    // B8-3：新版打線頁進頁不算推薦；先按「更多 → 建議打線 → 計算」（同 ui-v2-lineup-rec），再套用到自訂打線。
    for (const sel of ['.v2lu-more','.v2lu-layer [data-lu="rec"]','.v2lu-layer [data-lu="calc"]']) {
      await page.locator(sel).first().click({timeout:5000});
      await page.waitForFunction(() => !document.querySelector('.v2lu-layer') || !document.querySelector('.v2lu-layer').getAnimations({subtree:true}).some(a => a.playState === 'running'));
    }
    await page.waitForFunction(() => document.querySelector('[data-v2-rec]')?.dataset.v2Rec === 'shown' && !document.querySelector('.v2lu-layer') && window.uiV2LineupRec?.loaded, null, {timeout:20000});
    await click(page,'button[onclick="applyRecommendedToCustom()"]');
    assert.equal(await page.locator('#customLineupPickersContainer select').count(),dh?11:10);
    await tab(page,'Scorebook',mobile);
    // B8-3：舊開賽表單已刪，改用新版開賽頁。日期、對手、先後攻在開賽頁填；自訂打線照舊版「載入自訂打線」（loadLineupIntoGameSetup('custom')，
    // 再照 initNewGameSetup 補滿名單與守位）帶進開賽頁。
    await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup [data-act="su-start"]'));
    await page.evaluate(() => {
      loadLineupIntoGameSetup('custom');
      { const {teamNames, guestNames} = getAllAvailablePlayerNames(); const all = [...teamNames, ...guestNames]; const n = isDhEnabled ? 11 : 10;
        if (setupLineupList.length !== n) loadLineupIntoGameSetup('custom');
        while (setupLineupList.length < n) setupLineupList.push(all.find(x => !setupLineupList.includes(x)) || all[0] || '選手');
        if (setupLineupList.length > n) setupLineupList = setupLineupList.slice(0, n);
        if (setupLineupPositions.length !== n) {
          if (!setupLineupPositions.length) suggestSetupPositions();
          setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled);
          const missing = POSITIONS.map(p => p.key).concat(isDhEnabled ? ['DH'] : []).filter(p => !setupLineupPositions.includes(p));
          setupLineupPositions = setupLineupPositions.map(p => p || missing.shift() || '');
        }
        setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled); }
      const s = window.uiV2.live.state.setup; s.dh = !!isDhEnabled; const n = s.dh ? 11 : 10;
      s.lineup = setupLineupList.slice(0, n); s.pos = setupLineupPositions.slice(0, n); s.touched = true;
      window.uiV2.live.render();
    });
    await page.locator('.v2l-setup [data-su="date"]').fill('2026-10-04');
    await page.locator('.v2l-setup [data-su="opponent"]').fill(`隔離測試-${width}-${role}`);
    await click(page,`.v2l-setup [data-act="su-role"][data-v="${role}"]`);
    assert.equal(await page.locator('.v2l-setup [data-act="su-player"]').count(),dh?11:10);
    await click(page,'.v2l-setup [data-act="su-start"]');
    await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
    let game = await state(page);
    assert.equal(game.lineup.length,dh?11:10);
    assert.equal(game.currentHalf,'top');
    const gameId = game.id;
    if (role === '後攻') await menu(page,'inning-direct');
    await v2(page,'.v2-live [data-act="off"][data-code="BB"]');
    const beforeRunner = await state(page);
    await v2(page,'.v2-live [data-act="off"][data-code="RO"]');
    assert.equal((await state(page)).currentBatterIdx,beforeRunner.currentBatterIdx);
    // 換人：⋯ → 換人 → 目前這一棒「換人」→ 換上第一位場下球員（新版呼叫同一個 openSubstituteModal／confirmSubstitution）。
    await menu(page,'sub');
    const slot = await page.evaluate(() => (activeGame.currentBatterIdx || 0) % activeGame.lineup.length);
    await v2(page,`.v2l-sheet [data-act="sub-slot"][data-i="${slot}"]`);
    await v2(page,'.v2l-sheet [data-act="sub-pick"]');
    assert.equal((await state(page)).substitutions.length,1);
    // 擊球：全壘打 → 點球場落點 → 平飛 → 得分 2 → 送出。
    await v2(page,'.v2-live [data-act="off"][data-code="HR"]');
    const field = page.locator('.v2l-sheet [data-v2-field]');
    const fieldBox = await field.boundingBox();
    await field.click({position:{x:fieldBox.width*.3,y:fieldBox.height*.35}});
    await v2(page,'.v2l-sheet [data-act="traj"][data-traj="line"]');
    for (let i = 0; i < 2; i++) await v2(page,'.v2l-sheet [data-act="runs"][data-d="1"]');
    assert.equal((await page.locator('.v2l-sheet [data-v2-runs]').textContent()).trim(),'2');
    await v2(page,'.v2l-sheet [data-act="pa-submit"]');
    assert.equal((await state(page)).finalScore.us,2);
    await menu(page,'upload');
    await page.waitForFunction(() => window.__previewWrites.includes('data/games.json'));
    // Rotate while scoring: the full local state must survive intact.
    const saved = await state(page);
    await page.setViewportSize({width:height,height:width});
    assert.deepEqual(await state(page),saved);
    await page.setViewportSize({width,height});
    await menu(page,'inning-direct');
    await page.evaluate(() => openPitcherChangeModal());
    // B8-3：換投 modal 還在（新版的換投也呼叫同一個 confirmPitcherChange），但記分中被新版全畫面蓋住；選模式後直接呼叫確認，選項與預設投手照舊。
    await page.evaluate(() => { document.getElementById('pitcherModePitchOnly').checked = true; togglePitcherReplaceSlotUi(); confirmPitcherChange(); });
    assert.equal((await state(page)).substitutions.length,1);
    await page.evaluate(() => openPitcherChangeModal());
    await page.evaluate(() => { document.getElementById('pitcherModeReplace').checked = true; togglePitcherReplaceSlotUi(); confirmPitcherChange(); });
    assert.equal((await state(page)).substitutions.length,2);
    await page.evaluate(() => window.uiV2.live.render());
    for (const code of ['GO','HIT','R1','DP']) await v2(page,`.v2-live [data-act="def"][data-code="${code}"]`);
    game = await state(page);
    assert.equal(game.currentOuts,3);
    assert.equal(game.finalScore.opp,1);
    await page.screenshot({path:path.join(output,`${width}-LiveDefense.png`)});
    // Failed finish must remain retryable after leaving and returning to the live scorer.
    // 新版：⋯ → 結束比賽 → 結束並同步。失敗時新版不跳 toast，改開「結束比賽沒有完成」說明（附重試鍵），比賽保持進行中。
    await page.evaluate(() => { window.__previewFailWrites = true; });
    await menu(page,'end');
    await v2(page,'.v2l-sheet [data-act="end-yes"]');
    await page.waitForFunction(() => window.uiV2.live.state.failed === 'end' && /結束比賽沒有完成/.test(document.querySelector('.v2l-sheet')?.textContent || '') && document.querySelector('.v2l-sheet [data-act="retry"]'));
    await v2(page,'.v2l-sheet [data-act="close"]');
    // 新版記分中把網站導覽收起來；按「離開」回首頁，再從導覽列進其他頁、回場記。
    await click(page,'.v2l-head [data-act="leave"]');
    await tab(page,'Overview',mobile);
    await tab(page,'Scorebook',mobile);
    assert.equal(await page.locator('#btnScoreSubLive').isVisible(),false,'場記 has no sub-page switch any more (one view: the live scorer)');
    assert.equal((await state(page)).status,'in_progress');
    assert.ok(await page.locator('.v2-live').isVisible(),'live scorer remains reachable after failed finish');
    await v2(page,'.v2-live [data-act="menu"]');
    assert.ok(await page.locator('.v2l-sheet [data-act="end"]').isVisible(),'finish retry still visible');
    await page.evaluate(() => { window.__previewFailWrites = false; });
    await v2(page,'.v2l-sheet [data-act="end"]');
    await v2(page,'.v2l-sheet [data-act="end-yes"]');
    await page.waitForFunction(() => localStorage.getItem('rebas_active_game') === null);
    assert.equal(await page.evaluate(id=>allGames.filter(g=>g.id===id).length,gameId),1,'retry does not duplicate the game');
    const cloudLineup = await page.evaluate(async id => {
      const r = await fetch('/__mock-api/data/games.json?ref=data');
      return JSON.parse(base64ToUtf8((await r.json()).content)).find(g => g.id === id);
    }, gameId);
    assert.deepEqual(cloudLineup.lineupPositions,game.lineupPositions,'positions survive finish and cloud retry');
    assert.deepEqual(cloudLineup.startingPositions,game.startingPositions,'starting positions preserved');
    assert.deepEqual(cloudLineup.positionChanges,game.positionChanges,'fielding history preserved');
    // B8-3：舊覆盤編輯器（#panelGames）在新版被藏起來；改走新版覆盤「⋯ → 編輯比賽資訊 → 儲存」。
    await tab(page,'Games',mobile);
    await page.waitForFunction(() => window.reviewV2 && document.querySelector('.v2r[data-v2r]'));
    await page.evaluate(id => { window.reviewV2.ui.id = id; window.reviewV2.redraw(); }, gameId);
    await click(page,'.v2r [data-r="menu"]');
    await click(page,'.v2r-sheet [data-r="info"]');
    await page.waitForSelector('.v2r-sheet [data-r="save"]', {state:'visible'});
    await page.locator('.v2r-sheet [data-f="opponent"]').fill(`覆盤修改-${width}`);
    await page.evaluate(() => { window.__previewFailWrites = true; });
    await click(page,'.v2r-sheet [data-r="save"]');
    // Wait for this save's own message: the finish-failure toast above can still be on screen (errors stay 6 s).
    await page.waitForFunction(() => document.querySelector('#globalToastContainer')?.textContent.includes('修改資料尚未完整同步'));
    await page.evaluate(() => window.reviewV2Edit.idle());
    // 舊：編輯框還開著（本機修改沒丟）。新版存檔會關 sheet，改驗本機資料保留＋提示「尚未完整同步」。
    assert.equal(await page.evaluate(id => allGames.find(g => g.id === id).opponent, gameId), `覆盤修改-${width}`, 'failed review save keeps the local edit');
    assert.match(await page.locator('.v2r-snackbox').textContent(), /尚未完整同步/);
    await page.evaluate(() => { window.__previewFailWrites = false; });
    // 新版存檔沒有差異時不會再寫，重試走工具選單的「重新同步」（retryPendingSync）。
    assert.equal(await page.evaluate(() => window.retryPendingSync()), true, 'retry after the failed review save succeeds');
    await page.evaluate(() => window.reviewV2.redraw());
    assert.match(await page.locator('.v2r').first().textContent(),new RegExp(`覆盤修改-${width}`));
    await page.screenshot({path:path.join(output,`${width}-Review.png`)});
    // The spray chart lives in 數據分析 → 全隊落點 (場記 no longer has its own copy): tapping a point shows its detail.
    await tab(page,'Analytics',mobile);
    // B37 (WO-17 G3): the point was clicked with force at the spot it had right after scrollIntoView, but the page above
    // the chart keeps growing for ~0.3 s (charts still drawing), so the 9 px circle could move out from under the click and
    // nothing opened. Now: a titled point that is on top at its own centre, clicked normally (Playwright waits until it stops
    // moving and checks the click lands on it), then wait for the layer. Proof: out\WO-17\g3 b37-shift*.json.
    const points = page.locator('#teamSpatialPointsContainer circle');
    await points.first().evaluate(element => element.scrollIntoView({block:'center'}));
    const pointIndex = await page.evaluate(() => [...document.querySelectorAll('#teamSpatialPointsContainer circle')].findIndex(circle => {
      if (!circle.querySelector('title')?.textContent.trim()) return false;
      const box = circle.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === circle;
    }));
    assert.ok(pointIndex >= 0, 'a spray point with a detail can be tapped');
    await points.nth(pointIndex).click();
    await page.locator('.ui-touch-detail').waitFor({state:'visible',timeout:5000});
    await click(page,'.ui-touch-detail button');
    assert.deepEqual(errors,[],`${width} workflow runtime errors`);
    results.push({width,height,role,dh,passed:['recommended-custom-lineup','start-game','walk','runner-out-batter-preserved','substitution','field-hit-rbi-score','inning-sync','rotate-state-preserved','pitch-only','pitcher-replace-slot','defense-events','finish-sync','review-edit-failure-retry','touch-spray-detail']});
    await context.close();
  }
  fs.writeFileSync(path.join(output,'workflow-report.json'),JSON.stringify(results,null,2));
  console.log(JSON.stringify({workflows:results.length,checks:results.reduce((sum,result)=>sum+result.passed.length,0),output}));
  await browser.close();
})().catch(async error => {
  console.error(error.stack);
  for (const context of contexts) for (const page of context.pages()) await page.screenshot({path:path.join(output,'workflow-failure.png')}).catch(()=>{});
  await Promise.allSettled(contexts.map(context=>context.close()));
  await browser?.close();
  process.exitCode=1;
});
