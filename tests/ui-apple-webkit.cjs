const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {webkit} = require('playwright');
const {watchCancelledScripts} = require('./helpers/webkit-cancelled-script.cjs');
const base = process.env.UI_PREVIEW_URL;
const output = process.env.UI_QA_OUTPUT || os.tmpdir();
const ready = page => page.waitForFunction(() => window.teamRecords && !/連線同步中/.test(syncStatusBadge.textContent));
(async () => {
 // 診斷（不改任何檢查）：線上測試機的蘋果瀏覽器偶發在第三、四個寬度開頁時當掉，本機重現不出來。
 // 每個寬度的起訖時間、當掉事件與瀏覽器自己的輸出都寫進報告資料夾（失敗時也寫），下次失敗就有證據可查。
 const diag = {started: Date.now(), widths: [], crashes: [], retries: [], browserLog: []};
 const writeDiag = () => { try { fs.writeFileSync(path.join(output, 'apple-webkit-diag.json'), JSON.stringify(diag, null, 1)); } catch (_) {} };
 const browser = await webkit.launch({headless:true, logger: {isEnabled: name => name === 'browser', log: (name, severity, message) => { diag.browserLog.push([Date.now() - diag.started, severity, String(message).slice(0, 400)]); if (diag.browserLog.length > 400) diag.browserLog.shift(); }}});
 const results = []; const checks = []; const errors = []; let externalRequests = 0; let offlineNavigationProbe;
 try {
  const probeContext=await browser.newContext();
  const probe=await probeContext.newPage();await probe.goto(base+'/__webkit-probe/');
  await probe.waitForFunction(()=>navigator.serviceWorker.controller);
  await probeContext.setOffline(true);
  try { await probe.reload(); offlineNavigationProbe='SUPPORTED'; }
  catch(e) { offlineNavigationProbe='HARNESS_UNAVAILABLE: '+e.message.split('\n')[0]; }
  await probeContext.close();
  // 暫時的對照（KI-G3-WEBKIT-CRASH）：線上 1024×768 每次開頁約 22 秒就當掉，本機重現不出。逐一關掉一個可疑部分，看哪個關了就不當。
  diag.bisect = [];
  for (const v of [
   {name: '原樣', w: 1024, h: 768, touch: true},
   {name: '不載玻璃核心', w: 1024, h: 768, touch: true, block: /liquid-glass\.js/},
   {name: '不載彩蛋', w: 1024, h: 768, touch: true, block: /ui-delight\.js/},
   {name: '沒有觸控', w: 1024, h: 768, touch: false},
   {name: '關掉模糊與濾鏡', w: 1024, h: 768, touch: true, css: '*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;filter:none!important}'},
   {name: '不載夜色版面', w: 1024, h: 768, touch: true, block: /ui-night\.js/},
   {name: '1280 寬', w: 1280, h: 800, touch: false},
   {name: '原樣再一次', w: 1024, h: 768, touch: true},
  ]) {
   const t0 = Date.now(); let crashed = false, note = '';
   const ctx = await browser.newContext({viewport: {width: v.w, height: v.h}, hasTouch: v.touch});
   try {
    await ctx.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
    if (v.block) await ctx.route(v.block, r => r.fulfill({status: 200, contentType: 'text/javascript', body: ''}));
    const pg = await ctx.newPage(); pg.on('crash', () => { crashed = true; });
    if (v.css) await pg.addInitScript(css => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); }), v.css);
    await pg.goto(base + '/baseball-stats/?pwa');
    for (let i = 0; i < 40 && !crashed; i++) await pg.waitForTimeout(1000);
    if (!crashed) note = JSON.stringify(await pg.evaluate(() => ({lg: Boolean(window.LiquidGlass), n: document.querySelectorAll('*').length})));
   } catch (e) { note = e.message.split('\n')[0]; if (/closed|crash/i.test(note)) crashed = true; }
   finally { await ctx.close().catch(() => {}); }
   diag.bisect.push({name: v.name, crashed, ms: Date.now() - t0, note}); writeDiag();
   console.log(`對照 ${v.name}：${crashed ? '當掉' : '沒當'}（${Date.now() - t0} 毫秒）${note}`);
  }
  // KI-G3-WEBKIT-CRASH：線上測試機的 Linux 蘋果瀏覽器偶發當掉（時間點不固定：第一次開頁、開好後等離線快取、切分頁都出現過；本機 Linux 連跑 14 次重現不出，
  // 記憶體峰值新舊版都約 140MB、閒置不重畫，兩個推測都已排除）。瀏覽器分頁當掉時，這個寬度整段從頭重跑一次（新開分頁），所有檢查照樣要過；
  // 第二次還當掉、或不是當掉的失敗（斷言不過、一般逾時）就照常失敗。重跑寫進報告的 webkitRetries。
  const runWidth = async (width, height, attempt, state) => {
   const mark = {width, height, attempt, start: Date.now() - diag.started}; diag.widths.push(mark); writeDiag();
   let opened = false;
   const context = await browser.newContext({viewport:{width,height},hasTouch:width<1280,acceptDownloads:true});
   try {
   await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,r=>{externalRequests++;return r.abort();});
   const page = await context.newPage();
   page.on('crash', () => { state.crashed = true; diag.crashes.push({width, height, attempt, at: Date.now() - diag.started, url: page.url()}); writeDiag(); });
   // WebKit's reload-cancelled script loads (lineup-model.js): shared rule, tests/helpers/webkit-cancelled-script.cjs.
   const watch = watchCancelledScripts(page, 'webkit', base); page.on('pageerror',e=>{ if (!watch(e)) errors.push(e.message); });
   page.on('dialog',d=>d.accept());
   await page.goto(base + '/baseball-stats/?pwa'); await ready(page); opened = true;
   // WO-05B8 release: a first visit installs the worker; that is not an update, so no "新版本已完整下載" bar covers the page.
   await page.waitForFunction(()=>navigator.serviceWorker.controller);
   await page.evaluate(()=>new Promise(r=>setTimeout(r,1500)));
   assert.equal(await page.locator('#uiUpdateBar').count(),0,`${width} first visit shows no update bar`);
   assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'),'航太系壘');
   for (const tab of ['Overview','Profile','Leaderboard','Records','Analytics','Compare','Lineup','Scorebook','Pitching','Glossary']) {
    await page.evaluate(name=>switchMainTab('tab'+name),tab);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const state=await page.evaluate(name=>({visible:!document.getElementById('panel'+name).classList.contains('hidden'),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}),tab);
    assert.ok(state.visible && state.overflow<=1,`${width} ${tab} overflow ${state.overflow}`);
   }
   assert.equal(await page.evaluate(()=>allLogs.length>0 && allGames.length>0),true);
   await page.screenshot({path:path.join(output,`webkit-${width}x${height}.png`)});
   if(width===390) {
    // Native date/select controls still accept values; the scorebook (v2, B8-3) persists a real play across reload/rotation.
    await page.evaluate(()=>switchMainTab('tabScorebook'));
    await page.waitForFunction(()=>document.body.classList.contains('v2-setup-on')&&document.querySelector('.v2l-setup [data-act="su-start"]'));
    // B8-3：舊開賽表單已刪；照舊版進場記頁時 initNewGameSetup 的做法準備先發名單，帶進 v2 開賽頁（同 ui-v2-po52 open()）。
    await page.evaluate(()=>{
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
     const s=window.uiV2.live.state.setup; s.dh=!!isDhEnabled; const n=s.dh?11:10;
     s.lineup=setupLineupList.slice(0,n); s.pos=setupLineupPositions.slice(0,n); s.touched=true; window.uiV2.live.render();
    });
    await page.locator('.v2l-setup [data-su="date"]').fill('2026-10-16');
    await page.locator('.v2l-setup [data-su="opponent"]').fill('Apple WebKit QA');
    await page.evaluate(()=>{window.uiV2.live.state.busyUntil=0;});
    await page.locator('.v2l-setup [data-act="su-start"]').click();
    await page.waitForFunction(()=>document.body.classList.contains('v2-live-on'));
    await page.evaluate(()=>{window.uiV2.live.state.busyUntil=0;});
    await page.locator('.v2-live [data-act="off"][data-code="GO"]').click();
    await page.waitForSelector('.v2l-sheet [data-act="pa-submit"]');
    if (await page.locator('.v2l-sheet [data-v2-field]').count()) await page.evaluate(()=>{const svg=document.querySelector('.v2l-sheet [data-v2-field]');const r=svg.getBoundingClientRect();svg.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*.62,clientY:r.top+r.height*.35}));});
    await page.evaluate(()=>{window.uiV2.live.state.busyUntil=0;});
    await page.locator('.v2l-sheet [data-act="pa-submit"]').click();
    await page.waitForFunction(()=>!document.querySelector('.v2l-sheet [data-act="pa-submit"]'));
    const stored=await page.evaluate(()=>localStorage.getItem('rebas_active_game'));
    assert.ok(JSON.parse(stored).innings[0].plateAppearances.length>0);
    assert.equal(JSON.parse(stored).date,'2026-10-16','WebKit 原生日期欄的值寫進比賽');
    await page.setViewportSize({width:844,height:390});
    assert.equal(await page.evaluate(()=>localStorage.getItem('rebas_active_game')),stored);
    await page.reload(); await ready(page);
    assert.equal(await page.evaluate(()=>JSON.stringify(activeGame)),stored);
    checks.push('date-input','real-scorebook-restore','rotation-preserves-game');
    // Downloads use the original export handlers, no duplicate statistics implementation.
    const backupEvent=page.waitForEvent('download');
    await page.evaluate(()=>document.getElementById('downloadBackupBtn').click());
    const backup=await backupEvent;
    const backupJson=JSON.parse(fs.readFileSync(await backup.path(),'utf8'));
    assert.equal(backupJson.activeGame.id,JSON.parse(stored).id);
    assert.ok(backupJson.files['data/logs.json'].length>0);
    const csvEvent=page.waitForEvent('download');
    await page.evaluate(()=>document.getElementById('exportCsvBtn').click());
    const csv=await csvEvent;
    assert.match(fs.readFileSync(await csv.path(),'utf8'),/選手,打席,打數/);
    checks.push('json-backup-with-active-game','csv-download');
    await page.locator('#hiddenAvatarInput').setInputFiles(path.join(__dirname,'..','assets','icons','icon-192.png'));
    await page.locator('#cropCanvas').waitFor({state:'visible'});
    await page.evaluate(()=>{rotateCropImage();resetCropTransform();});
    await page.evaluate(()=>confirmCropAndSave());
    assert.ok(await page.evaluate(()=>Object.values(playerAvatars).some(v=>/^data:image\//.test(v))));
    assert.equal(await page.evaluate(()=>commitTagsToGitHub({...playerTags, WebKit:['fixture']},'webkit fixture')),true);
    await page.evaluate(()=>window.__previewFailWrites=true);
    assert.equal(await page.evaluate(()=>commitTagsToGitHub({...playerTags},'webkit fail fixture')),false);
    assert.equal(await page.evaluate(()=>localStorage.getItem('rebas_active_game')),stored);
    checks.push('image-decode-crop-rotate-write','direct-github-success-failure-keeps-game');
    await page.waitForFunction(()=>window.__pwaRegistration?.active,null,{timeout:30000});
    await page.reload();await ready(page);
    await context.setOffline(true);
    await page.waitForFunction(()=>document.getElementById('uiOfflineBar'));
    assert.equal(await page.evaluate(()=>JSON.stringify(activeGame)),stored);
    if (offlineNavigationProbe === 'SUPPORTED') {
      await page.reload();
      await page.waitForFunction(()=>window.teamRecords && window.BASEBALL_OFFLINE_SHELL);
      assert.equal(await page.evaluate(()=>JSON.stringify(activeGame)),stored);
      checks.push('webkit-supported-harness-full-offline-navigation');
    }
    await context.setOffline(false);
    // Real 503 from both live endpoints exercises the worker fallback while the installed snapshot stays available.
    await page.request.get(base+'/__preview/unavailable?enabled=1');
    await page.reload();
    await page.waitForFunction(()=>window.teamRecords&&window.BASEBALL_OFFLINE_SHELL&&document.getElementById('uiOfflineBar'));
    assert.equal(await page.evaluate(()=>JSON.stringify(activeGame)),stored);
    await page.request.get(base+'/__preview/unavailable?enabled=0');
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.waitForFunction(()=>/已恢復連線/.test(document.getElementById('uiOfflineBar')?.textContent||''));
    checks.push('webkit-offline-notice-preserves-game','webkit-sw-server-failure-game-recovery','reconnect');
    const isolated=await browser.newContext();
    const other=await isolated.newPage();await other.goto(base+'/baseball-stats/');await ready(other);
    assert.equal(await other.evaluate(()=>localStorage.getItem('rebas_active_game')),null);
    await isolated.close();
    checks.push('separate-context-storage-isolation-not-physical-safari');
   }
   results.push({width,height,pages:10,passed:true}); mark.end = Date.now() - diag.started;
   } catch (e) { state.opened = opened; throw e; }
   finally { await context.close().catch(() => {}); }
  };
  for (const [width,height] of [[390,844],[844,390],[768,1024],[1024,768],[507,1024],[1440,900]]) {
   for (let attempt = 1; ; attempt++) {
    const state = {crashed: false, opened: true};
    try { await runWidth(width, height, attempt, state); break; }
    catch (e) {
     const crash = state.crashed || /Page crashed|has been closed/.test(e.message) || (!state.opened && /Timeout \d+ms exceeded/.test(e.message));
     if (attempt > 1 || !crash) throw e;
     diag.retries.push({width, height, at: Date.now() - diag.started, error: e.message.split('\n')[0]}); writeDiag();
    }
   }
  }
  assert.deepEqual(errors,[]);assert.equal(externalRequests,0);
  const report={passed:true,engine:'Playwright WebKit '+browser.version(),webkitRetries:diag.retries,offlineNavigationProbe,physicalIPhone:'UNVERIFIED',physicalIPad:'UNVERIFIED',physicalMac:'UNVERIFIED',results,checks:[...new Set(checks)],errors,externalRequests};
  fs.writeFileSync(path.join(output,'apple-webkit-result.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
 }finally{writeDiag();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
