const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');
const {chromium}=require('playwright');
const base=process.env.UI_PREVIEW_URL;
const output=process.env.UI_QA_OUTPUT||os.tmpdir();
(async()=>{
 const b=await chromium.launch({channel:'chrome'});const c=await b.newContext();
 try{
  let p=await c.newPage();await p.request.get(base+'/__preview/legacy?enabled=1');
  await p.goto(base+'/baseball-stats/?pwa');
  await p.waitForFunction(()=>window.__pwaRegistration?.active&&window.teamRecords);
  await p.reload();await p.waitForFunction(()=>window.__pwaRegistration&&window.teamRecords);
  assert.equal(await p.locator('meta[name="baseball-release"]').count(),0);
  await p.evaluate(()=>{switchMainTab('tabScorebook');
   // B8-3：舊開賽表單已刪；照舊版進場記頁時 initNewGameSetup 的做法準備開賽名單，再直接呼叫保留的寫入函式開賽、記一個三振。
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
   startNewGameFromSetup();recordQuickStrikeout('K');});
  await p.waitForFunction(()=>document.body.classList.contains('v2-live-on'));
  const game=await p.evaluate(()=>localStorage.getItem('rebas_active_game'));
  const next=(await(await p.request.get(base+'/__preview/legacy')).json()).version;
  await p.evaluate(()=>window.__pwaRegistration.update());
  // B8-3（§7）：新版記分中不跳更新條，只在 ⋯ 標「有新版」小圓點；離開場記（切到比賽頁）後更新條才出現，再按立即更新。
  await p.waitForSelector('#uiUpdateBar',{state:'attached'});
  await p.waitForSelector('[data-act="menu"] [data-v2-update]');
  assert.equal(await p.locator('#uiUpdateBar').isVisible(),false,'記分中不顯示更新條');
  await p.evaluate(()=>switchMainTab('tabGames'));
  await p.waitForSelector('#uiUpdateBar');
  await p.click('#uiUpdateBar [data-act="update"]');
  await p.waitForFunction(()=>window.__pwaRegistration.waiting?.state==='installed');
  assert.equal(await p.locator('meta[name="baseball-release"]').count(),0,'legacy unguarded update does not force refresh');
  assert.equal(await p.evaluate(()=>JSON.stringify(activeGame)),game);
  await p.close();p=await c.newPage();await p.goto(base+'/__preview/release');
  // polled by hand: waitForFunction takes an async predicate's promise as a yes
  for(let i=0;await p.evaluate(async app=>Boolean((await navigator.serviceWorker.getRegistration(app))?.waiting),base+'/baseball-stats/');i++){assert.ok(i<150,'the new release never took over');await p.waitForTimeout(200);}
  await p.goto(base+'/baseball-stats/?pwa');
  await p.waitForFunction(()=>window.__pwaRegistration&&window.teamRecords);
  assert.equal(await p.locator('meta[name="baseball-release"]').getAttribute('content'),next);
  assert.equal(await p.evaluate(()=>JSON.stringify(activeGame)),game);
  assert.match(await p.evaluate(()=>BASEBALL_PWA_STATUS().updateBlocked),/場記進行中/);
  assert.deepEqual(await p.evaluate(()=>caches.keys()),['tkaero-shell-'+next]);
  const report={passed:true,legacy:'e1fdb9d',version:next,checks:['real-legacy-worker-and-client','legacy-unguarded-update-refused','no-reinstall-close-reopen','actual-game-restored','new-guard-active','legacy-cache-cleaned']};
  fs.writeFileSync(path.join(output,'pwa-migration-result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await c.close();await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
