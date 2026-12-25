// Real UI interactions against the isolated preview; all cloud writes stay in memory.
// B8-3：舊開賽表單（#setupLineupGrid、#setupLineupField）和舊實況打序卡（#liveLineupCard）已刪，場記只有新版（scorebook-v2）。
//   同一組打線資料規則改在新版開賽頁和打序 sheet 上測。舊打序卡的「收合偏好重整後保留」和「控制項 ≥74.5×43.5」照
//   B8-3-delete-list §8 刪掉（新版沒有收合；尺寸由 ui-v2-lineup-access AC-6 測）。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {chromium, webkit} = require('playwright');
const {watchCancelledScripts} = require('./helpers/webkit-cancelled-script.cjs');
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('rebas_active_game')));
const setup = page => page.evaluate(() => JSON.parse(JSON.stringify(window.uiV2.live.state.setup)));
const sheet = page => page.evaluate(() => window.uiV2.live.state.sheet);
async function click(page, selector) {
  try { await page.locator(selector).first().click({timeout: 15000}); }
  catch (error) {
    // Diagnostics for CI: is the element still moving, and is something on the page changing continuously?
    console.error('CLICK_DIAG', selector, JSON.stringify(await page.evaluate(async sel => {
      const el = document.querySelector(sel); const boxes = [];
      if (!el) return {missing: true};
      let changes = 0; const kinds = {};
      const mo = new MutationObserver(rs => { for (const r of rs) { changes++; const k = r.type + ':' + (r.attributeName || '') + ':' + (r.target.id || String(r.target.className).slice(0, 30)); kinds[k] = (kinds[k] || 0) + 1; } });
      mo.observe(document.body, {subtree: true, childList: true, attributes: true});
      for (let i = 0; i < 8; i++) { const b = el.getBoundingClientRect(); boxes.push([Math.round(b.top), Math.round(b.left), Math.round(scrollY)].join('/')); await new Promise(r => requestAnimationFrame(r)); }
      mo.disconnect();
      return {boxes, changes, animations: document.getAnimations().map(a => (a.effect?.target?.id || String(a.effect?.target?.className || '').slice(0, 30)) + ':' + (a.animationName || a.constructor.name)).slice(0, 8), top: Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 5)};
    }, selector)));
    throw error;
  }
}
// 新版按鍵：點之前清掉防連點 400 ms，真的點，點完等 sheet 動畫停下。
async function v2(page, selector) {
  await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; });
  await click(page, selector);
  await page.waitForFunction(() => { const l = document.querySelector('.v2l-layer'); return !l || l.hidden || !l.getAnimations({subtree: true}).some(a => a.playState === 'running'); });
}
// 打序 sheet：點打者卡（投手卡）打開；關掉用 sheet 右上的 ×。
async function openLineup(page) {
  if (await sheet(page) !== 'lineup') await v2(page, '.v2-live .v2l-card[data-act="lineup"]');
  assert.equal(await sheet(page), 'lineup');
}
async function closeSheet(page) { if (await sheet(page)) await v2(page, '.v2l-sheet .v2s-x'); }
// 目前那一棒（1 起算，同舊版 .lineup-current 的 data-slot）：打序 sheet 裡標成 on 的那一列。
async function current(page) {
  await openLineup(page);
  const row = Number(await page.locator('.v2l-sheet .v2s-lrow.on').getAttribute('data-v2-row'));
  await closeSheet(page);
  return row + 1;
}
async function menu(page, act) { await v2(page, '.v2-live [data-act="menu"]'); await v2(page, `.v2l-sheet [data-act="${act}"]`); }
// 打序 sheet → 換投 → 點那位球員（新版換投；同一個 changeDefensePitcher／alignLineupPitcher）。
async function pickPitcher(page, name) {
  await openLineup(page);
  await v2(page, '.v2l-sheet [data-act="pitcher"]');
  await v2(page, `.v2l-sheet [data-act="pick-pitcher"][data-name="${name}"]`);
  if (await sheet(page) === 'pitcher-confirm') await v2(page, '.v2l-sheet [data-act="pitcher-yes"]');
}
async function toggleDh(page) { await openLineup(page); await v2(page, '.v2l-sheet [data-act="dh"]'); await v2(page, '.v2l-sheet [data-act="dh-yes"]'); }
// 目前那一列在打序 sheet 的捲動範圍裡看得到；有捲動時回報 scrollTop。
const currentRowView = page => page.locator('.v2l-sheet .v2s-lrow.on').evaluate(row => {
  let s = row.parentElement;
  while (s && !(s.scrollHeight > s.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
  const r = row.getBoundingClientRect(), box = s ? s.getBoundingClientRect() : {top: 0, bottom: innerHeight};
  return {row: Number(row.dataset.v2Row), inView: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.top >= -1 && r.bottom <= innerHeight + 1, scrolls: !!s, scrollTop: s ? s.scrollTop : 0, mark: !!row.querySelector('.v2s-lmark.cur')};
});
async function newGame(page, dh, role = '先攻') {
  await page.evaluate(dh => {
    activeGame = window.activeGame = null;
    localStorage.removeItem('rebas_active_game');
    setDhRule(dh);
    switchMainTab('tabScorebook');
    window.uiV2.live.render();
  }, dh);
  await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup [data-act="su-start"]'));
  // 舊版：loadLineupIntoGameSetup('recommended') 帶推薦打線進開賽表單。新版開賽頁本身不載推薦，照同一個函式準備好名單與守位
  // （B8-3：照 tests/ui-v2-ready 的 initNewGameSetup 前置補滿），再放進新版開賽頁。
  await page.evaluate(role => {
    loadLineupIntoGameSetup('recommended');
    { const {teamNames, guestNames} = getAllAvailablePlayerNames(); const all = [...teamNames, ...guestNames]; const n = isDhEnabled ? 11 : 10;
      if (setupLineupList.length !== n) loadLineupIntoGameSetup('custom'); // 舊版進場記頁時 initNewGameSetup 做的事
      while (setupLineupList.length < n) setupLineupList.push(all.find(x => !setupLineupList.includes(x)) || all[0] || '選手');
      if (setupLineupList.length > n) setupLineupList = setupLineupList.slice(0, n);
      if (setupLineupPositions.length !== n) {
        if (!setupLineupPositions.length) suggestSetupPositions();
        setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled);
        const missing = POSITIONS.map(p => p.key).concat(isDhEnabled ? ['DH'] : []).filter(p => !setupLineupPositions.includes(p));
        setupLineupPositions = setupLineupPositions.map(p => p || missing.shift() || '');
      }
      setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled); }
    const s = window.uiV2.live.state.setup;
    s.dh = !!isDhEnabled; const n = s.dh ? 11 : 10;
    s.lineup = setupLineupList.slice(0, n); s.pos = setupLineupPositions.slice(0, n); s.role = role; s.touched = true; s.error = '';
    window.uiV2.live.render();
  }, role);
}
async function start(page) {
  await v2(page, '.v2l-setup [data-act="su-start"]');
  await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
}
(async () => {
  fs.mkdirSync(output, {recursive:true});
  const results = [];
  for (const [engine,width,height] of [['chrome',320,740],['chrome',390,844],['chrome',768,1024],['chrome',1440,1000],['webkit',390,844]]) {
    const browser = await (engine === 'webkit' ? webkit.launch() : chromium.launch({channel:'chrome',headless:true}));
    try {
      const context = await browser.newContext({viewport:{width,height},hasTouch:width<1024});
      await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => route.abort());
      const page = await context.newPage(), errors = [];
      // WebKit's reload-cancelled script loads (lineup-model.js): shared rule, tests/helpers/webkit-cancelled-script.cjs.
      const cancelledScript = watchCancelledScripts(page, browser.browserType().name(), url);
      page.on('pageerror', e => { if (!cancelledScript(e)) errors.push(e.message); });
      page.on('dialog', d => d.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
      await page.goto(url);
      await page.waitForFunction(() => window.LineupModel && window.uiV2 && window.uiV2.live && allLogs.some(l => String(l.id).startsWith('log_game_')));
      await newGame(page, true);
      // 新版開賽頁：一棒一列，每列有球員（含背號）和守位。
      assert.equal(await page.locator('.v2l-setup .v2u-row').count(), 11);
      assert.equal(await page.locator('.v2l-setup .v2u-row [data-act="su-player"] .v2s-jersey').count(), 11);
      const rows = await page.locator('.v2l-setup .v2u-row').evaluateAll(nodes => nodes.map(n => {const r=n.getBoundingClientRect();return {x:r.x,y:r.y,b:r.bottom};}));
      // Half a pixel of tolerance: the page may still be sliding in, and its fractional offset rounds each row's edges on its own.
      assert.ok(rows.every((r,i) => Math.abs(r.x - rows[0].x) < 0.5 && (!i || r.y > rows[i-1].b - 0.5)), 'one slot per row ' + JSON.stringify(rows));
      // Name swaps preserve unique hitters and update the slot immediately.
      const initial = await page.evaluate(() => { const s = window.uiV2.live.state.setup; return {names:[...s.lineup],positions:[...s.pos]}; });
      await v2(page, '.v2l-setup [data-act="su-player"][data-i="0"]');
      await v2(page, `.v2l-sheet [data-act="su-pick"][data-name="${initial.names[1]}"]`);
      assert.deepEqual((await setup(page)).lineup.slice(0,2), [initial.names[1],initial.names[0]]);
      const position = initial.positions[0];
      const shown = position === 'DH' ? initial.positions[1] : position;
      const shownRow = page.locator('.v2l-setup .v2u-row').nth(initial.positions.indexOf(shown));
      assert.ok((await shownRow.locator('[data-act="su-pos"]').textContent()).includes(shown));
      assert.ok((await shownRow.locator('[data-act="su-player"]').textContent()).includes(position === 'DH' ? initial.names[0] : initial.names[1]));
      // Swapping P with DH changes both positions and uses the actual P at start.
      const dhIdx = initial.positions.indexOf('DH');
      const oldPitcher = initial.positions.indexOf('P');
      const setPos = async (i, pos) => { await v2(page, `.v2l-setup [data-act="su-pos"][data-i="${i}"]`); await v2(page, `.v2l-sheet [data-act="su-setpos"][data-pos="${pos}"]`); };
      await setPos(dhIdx, '');
      await v2(page, '.v2l-setup [data-act="su-start"]');
      assert.equal(await state(page),null,'missing position blocks setup');
      await setPos(dhIdx, 'DH');
      await setPos(dhIdx, 'P');
      assert.ok((await page.locator(`.v2l-setup [data-act="su-pos"][data-i="${oldPitcher}"]`).textContent()).includes('DH'));
      await page.screenshot({path:path.join(output,`${engine}-${width}-lineup-setup.png`),fullPage:true});
      await page.locator('.v2l-setup .v2u-lineup').screenshot({path:path.join(output,`${engine}-${width}-lineup-field.png`)});
      await start(page);
      let game = await state(page);
      assert.equal(game.pitcherName,game.lineup[dhIdx]);
      assert.equal(game.dhSlot,oldPitcher+1);
      assert.deepEqual(game.lineupPositions,game.startingPositions);
      // 舊版打序卡一開始收合；新版開賽後打序 sheet 不會自己打開，打者卡寫第 1 棒。打開／關掉只是顯示。
      assert.equal(await sheet(page),null,'lineup starts closed');
      assert.equal(await page.locator('.v2l-sheet [data-v2-row]').count(),0);
      assert.ok((await page.locator('.v2-live .v2l-card[data-act="lineup"]').textContent()).includes('第 1 棒'));
      await page.locator('.v2-live .v2l-card[data-act="lineup"]').screenshot({path:path.join(output,`${engine}-${width}-lineup-collapsed.png`)});
      const beforeDisclosure = JSON.stringify(await state(page));
      await page.locator('.v2-live .v2l-card[data-act="lineup"]').focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => { const l = document.querySelector('.v2l-layer'); return l && !l.hidden && !l.getAnimations({subtree: true}).some(a => a.playState === 'running'); });
      assert.equal(await page.locator('.v2l-sheet [data-v2-row]').first().isVisible(),true);
      await closeSheet(page);
      assert.equal(JSON.stringify(await state(page)),beforeDisclosure,'opening the lineup is only a display action');
      const starters = game.startingLineup, startingPositions = game.startingPositions;
      assert.equal(await current(page),1);
      await v2(page,'.v2-live [data-act="off"][data-code="BB"]');
      game = await state(page);
      const play = JSON.stringify(game.innings[0].plateAppearances[0]);
      assert.equal(await current(page),2);
      // Replace a non-current slot through its row. The current batter must not move.
      await openLineup(page);
      await v2(page,'.v2l-sheet [data-act="sub-slot"][data-i="5"]');
      assert.ok((await page.locator('.v2l-sheet .v2s-title').textContent()).includes('第 6 棒'));
      const replacement = await page.locator('.v2l-sheet [data-act="sub-pick"]').evaluateAll((btns, names) => btns.map(b => b.dataset.name).find(n => !n.startsWith('__') && !names.includes(n)), game.lineup);
      await v2(page,`.v2l-sheet [data-act="sub-pick"][data-name="${replacement}"]`);
      game = await state(page);
      assert.equal(game.lineup[5],replacement);
      assert.equal(game.currentBatterIdx,1);
      assert.equal(game.substitutions.at(-1).slot,6);
      assert.deepEqual(game.startingLineup,starters);
      assert.deepEqual(game.startingPositions,startingPositions);
      assert.equal(JSON.stringify(game.innings[0].plateAppearances[0]),play);
      // Fielding edits and pitcher UI use one source of truth.（新版場上沒有逐棒守位選單：第 6 棒改守 P 走打序 sheet 的「換投」）
      await pickPitcher(page, replacement);
      game = await state(page);
      assert.equal(game.pitcherName,replacement);
      assert.equal(new Set(game.lineupPositions).size,11);
      await menu(page,'inning-direct');
      await openLineup(page);
      assert.ok((await page.locator('.v2l-sheet .v2s-lrow.on').textContent()).includes('下局先打'));
      assert.equal(await page.locator('.v2l-sheet .v2s-lpos').evaluateAll(nodes => nodes.filter(n => n.textContent.trim() !== 'DH').length),10);
      assert.equal(await page.locator('.v2l-sheet select').count(),0);
      await closeSheet(page);
      assert.equal(await page.locator('.v2l-sheet [data-v2-row]').count(),0);
      assert.equal(await page.locator('.v2-live [data-act="def"]').first().isVisible(),true,'defense keys are independent of the lineup sheet');
      assert.equal(await page.locator('.v2-live [data-act="off"]').count(),0,'batting keys are hidden on defense');
      const beforeFieldClick = JSON.stringify(await state(page));
      const beforeInput = await page.evaluate(() => JSON.stringify(currentPlayInput));
      await openLineup(page); await closeSheet(page);
      assert.equal(JSON.stringify(await state(page)),beforeFieldClick,'the lineup sheet cannot create events or change positions');
      assert.equal(await page.evaluate(() => JSON.stringify(currentPlayInput)),beforeInput,'the lineup sheet cannot change batting input');
      await pickPitcher(page, game.lineup[2]);
      game = await state(page);
      assert.equal(game.lineupPositions[2],'P');
      await v2(page,'.v2-live [data-act="def"][data-code="GO"]');
      const defense = (await state(page)).innings.at(-1).defensiveEvents[0];
      assert.equal(defense.pitcher,game.lineup[2]);
      // Reload restores the edited order and position history.
      const saved = await state(page);
      await page.reload();
      await page.waitForFunction(() => window.LineupModel && window.uiV2 && window.uiV2.live);
      await page.evaluate(() => switchMainTab('tabScorebook'));
      await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
      assert.deepEqual(await state(page),saved);
      assert.equal(await page.locator('.v2-live [data-act="def"]').first().isVisible(),true);
      await openLineup(page);
      assert.equal((await page.locator('.v2l-sheet [data-v2-row="2"] .v2s-lpos').textContent()).trim(),'P');
      await page.locator('.v2-live').screenshot({path:path.join(output,`${engine}-${width}-defense-field.png`)});
      await page.locator('.v2l-sheet').screenshot({path:path.join(output,`${engine}-${width}-lineup-live.png`)});
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth+1);
      assert.equal(overflow,false,'no horizontal page overflow');
      await closeSheet(page);
      // In-game DH toggle preserves the original snapshots and normalizes current positions.
      await toggleDh(page);
      game = await state(page);
      assert.equal(game.lineup.length,10);
      assert.equal(game.lineupPositions.includes('DH'),false);
      assert.deepEqual(game.startingPositions,startingPositions);
      await toggleDh(page);
      game = await state(page);
      assert.equal(game.lineup.length,11);
      assert.equal(game.lineupPositions.filter(p=>p==='DH').length,1);
      // Runner outs do not advance the highlight; undo restores the correct batter.
      await menu(page,'inning-direct');
      assert.equal(await page.locator('.v2-live [data-act="def"]').count(),0);
      assert.equal(await page.locator('.v2-live [data-act="off"]').first().isVisible(),true,'batting keys return on offense');
      await v2(page,'.v2-live [data-act="off"][data-code="BB"]');
      const beforeRunner = (await state(page)).currentBatterIdx;
      await v2(page,'.v2-live [data-act="off"][data-code="RO"]');
      assert.equal((await state(page)).currentBatterIdx,beforeRunner);
      await page.evaluate(() => {const inn=activeGame.innings.at(-1); deleteInningPlay(inn.plateAppearances.length-1); deleteInningPlay(inn.plateAppearances.length-1); window.uiV2.live.render();});
      assert.equal(await current(page),beforeRunner);
      // Guest replacement uses the same row/position path and stays outside the official roster.
      await page.evaluate(() => {guestPlayers.push({name:'測試支援',jersey:'999'});syncJerseyMaps();});
      await openLineup(page);
      await v2(page,'.v2l-sheet [data-act="sub-slot"][data-i="2"]');
      await v2(page,'.v2l-sheet [data-act="sub-pick"][data-name="測試支援"]');
      game = await state(page);
      assert.equal(game.pitcherName,'測試支援');
      assert.equal(game.lineup[2],'測試支援');
      assert.equal(await page.evaluate(() => Object.values(JERSEY_TO_NAME).includes('測試支援')),false);
      // Duplicate substitution is blocked even if injected into the list, and no-op is not recorded.
      // 新版清單本來就不列場上的人：硬塞一顆「換上場上的人」再點；舊版換人 modal（保留）也照舊版硬塞 option 再確認。
      const beforeDuplicate = JSON.stringify(await state(page));
      const injectPick = name => page.evaluate(name => { const b = document.createElement('button'); b.type = 'button'; b.className = 'v2s-item'; b.dataset.act = 'sub-pick'; b.dataset.name = name; b.textContent = name; document.querySelector('.v2l-sheet').append(b); }, name);
      const lead = game.lineup[0];
      await openLineup(page);
      await v2(page,'.v2l-sheet [data-act="sub-slot"][data-i="2"]');
      await injectPick(lead);
      await v2(page,`.v2l-sheet [data-act="sub-pick"][data-name="${lead}"]`);
      assert.equal(JSON.stringify(await state(page)),beforeDuplicate);
      await page.evaluate(async () => {
        openSubstituteModal(2);
        const select=document.getElementById('substituteNewPlayerSelect');
        select.add(new Option(activeGame.lineup[0],activeGame.lineup[0])); select.value=activeGame.lineup[0];
        await confirmSubstitution(); closeSubstituteModal();
      });
      assert.equal(JSON.stringify(await state(page)),beforeDuplicate);
      if (await sheet(page) !== 'lineup' || !await page.locator('.v2l-sheet [data-act="sub-back"]').count()) { await closeSheet(page); await openLineup(page); await v2(page,'.v2l-sheet [data-act="sub-slot"][data-i="2"]'); }
      await injectPick('測試支援');
      await v2(page,'.v2l-sheet [data-act="sub-pick"][data-name="測試支援"]');
      assert.equal(JSON.stringify(await state(page)),beforeDuplicate);
      await page.evaluate(async () => {
        openSubstituteModal(2);
        const select=document.getElementById('substituteNewPlayerSelect');
        if (![...select.options].some(o => o.value === '測試支援')) select.add(new Option('測試支援','測試支援'));
        select.value='測試支援';
        await confirmSubstitution(); closeSubstituteModal();
      });
      assert.equal(JSON.stringify(await state(page)),beforeDuplicate);
      await closeSheet(page);
      // Advancing across 11 -> 1 keeps the highlight visible within the scrolling lineup sheet.
      await page.evaluate(() => { changeCurrentBatterIndex(10); window.uiV2.live.render(); });
      await openLineup(page);
      let view = await currentRowView(page);
      assert.equal(view.row + 1,11);
      assert.ok(view.inView,`current slot is scrolled into view ${JSON.stringify(view)}`); // 列在 sheet 的捲動範圍裡看得到（放得下 11 列的尺寸不必捲）
      // §8 新增：打序 sheet 捲動後目前打者標示仍在。
      await page.locator('.v2l-sheet .v2s-lrow').first().evaluate(row => { let s = row.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 1)) s = s.parentElement; if (s) s.scrollTop = 0; });
      view = await currentRowView(page);
      assert.ok(view.row === 10 && view.mark,`current mark stays after scrolling ${JSON.stringify(view)}`);
      await closeSheet(page);
      await page.reload(); await page.waitForFunction(() => window.LineupModel && window.uiV2 && window.uiV2.live);
      await page.evaluate(() => switchMainTab('tabScorebook'));
      await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
      await openLineup(page);
      view = await currentRowView(page);
      assert.ok(view.row === 10 && view.inView,`restored current slot is visible ${JSON.stringify(view)}`);
      await closeSheet(page);
      await v2(page,'.v2-live [data-act="off"][data-code="BB"]');
      assert.equal(await current(page),1);
      // Legacy games show only known positions, never invented assignments.
      await page.evaluate(() => {delete activeGame.lineupPositions; delete activeGame.startingPositions; window.uiV2.live.render();});
      await openLineup(page);
      assert.ok(await page.locator('.v2l-sheet [data-v2-row]').evaluateAll(nodes => nodes.filter(n => !n.querySelector('.v2s-lpos')).length >= 8));
      await closeSheet(page);
      // No-DH home start: 10 unique fielders and a next-up label during our defense.
      await newGame(page,false,'後攻');
      await start(page);
      game = await state(page);
      assert.equal(game.lineupPositions.length,10);
      assert.equal(new Set(game.lineupPositions).size,10);
      await openLineup(page);
      assert.ok((await page.locator('.v2l-sheet .v2s-lrow.on').textContent()).includes('下局先打'));
      await closeSheet(page);
      assert.deepEqual(errors,[]);
      results.push({engine,width,passed:true});
    } finally { await browser.close(); }
  }
  console.log(JSON.stringify({passed:true,results}));
})().catch(e => {console.error(e);process.exitCode=1;});
