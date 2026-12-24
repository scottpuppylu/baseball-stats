// UI + cloud + statistics integration, isolated in-memory preview only.
const assert = require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), os=require('node:os'), crypto=require('node:crypto');
const {chromium,webkit}=require('playwright');
const {watchCancelledScripts}=require('./helpers/webkit-cancelled-script.cjs');
const url=process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output=process.env.UI_QA_OUTPUT || path.join(os.tmpdir(),'baseball-ui-qa');
const formal=path.join(__dirname,'../data');
const hashes=()=>Object.fromEntries(fs.readdirSync(formal).map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(path.join(formal,f))).digest('hex')]));
const before=hashes();
const ready=p=>p.waitForFunction(()=>window.teamRecords && PlayerHealthStore.status().ready && !syncStatusBadge.textContent.includes('連線同步中'));
const open=p=>p.evaluate(()=>switchMainTab('tabHealth'));
const player=p=>p.evaluate(()=>getFullAgg().players.find(p=>p.bip>2).name);
const stats=(p,name)=>p.evaluate(n=>{const p=getFullAgg().players.find(p=>p.name===n);return Object.fromEntries(['pa','ab','h','bip','pull','cent','oppo','direction_n','directionTracked','avg','ops'].map(k=>[k,p[k]]));},name);
async function save(p,bats) {
  await p.locator('[name="bats"]').selectOption(bats);
  await p.locator('[data-health-form] button[type="submit"]').click();
  await p.waitForFunction(()=>!PlayerHealthStore.status().busy && !PlayerHealthStore.status().pending);
}
(async()=>{
  fs.mkdirSync(output,{recursive:true});const results=[];
  for(const [engine,width] of [['chrome',320],['chrome',390],['chrome',768],['chrome',1440],['webkit',390]]) {
    const browser=await(engine==='webkit'?webkit.launch():chromium.launch({channel:'chrome',headless:true}));
    try {
      const c=await browser.newContext({viewport:{width,height:900},hasTouch:width<1024});
      let external=0;await c.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,r=>{external++;return r.abort();});
      const p=await c.newPage(),errors=[];
      // WebKit's reload-cancelled script loads (lineup-model.js): shared rule, tests/helpers/webkit-cancelled-script.cjs.
      const cancelledScript=watchCancelledScripts(p,browser.browserType().name(),url);p.on('pageerror',e=>{if(!cancelledScript(e))errors.push(e.message);});await p.goto(url);await ready(p);await open(p);
      const name=await player(p);await p.locator('[data-health-player]').selectOption(name);
      const identityPhoto=p.locator('[data-health-identity] > :first-child');
      assert.deepEqual(await identityPhoto.evaluate(e=>[e.offsetWidth,e.offsetHeight]),[96,96],'health editor avatar is enlarged');
      // Earlier viewport cases may have saved measurements for the first two players.
      // KI-AUD1215-70 (G3 丁): an unfilled field is left out of the roster card (no 「未填寫」), so its row is empty.
      const missing=p.locator('[data-health-name]').filter({hasNotText:/身高|體重/}).first();
      assert.equal((await missing.locator('[data-roster-measurements]').textContent()).trim(),'');
      assert.ok(!/未填寫/.test(await p.locator('[data-health-roster]').textContent()),'no 未填寫 on roster cards');
      const rosterLayout=await p.locator('[data-health-name]').evaluateAll(cards=>cards.map(card=>{
        const photo=card.firstElementChild,box=card.getBoundingClientRect();
        return {photo:[photo.offsetWidth,photo.offsetHeight],fits:card.scrollWidth<=card.clientWidth+1 && box.left>=0 && box.right<=innerWidth};
      }));
      assert.ok(rosterLayout.length>0);
      for(const card of rosterLayout){assert.deepEqual(card.photo,[44,44] /* 12/24 REVIEW 26: half as tall */);assert.equal(card.fits,true,'roster card contents fit viewport');}
      assert.ok(!/公開讀取/.test(await p.locator('#panelHealth').textContent()),'no public-read notice');
      assert.match(await p.locator('[data-health-summary]').textContent(),/打擊側已設定 \d+／\d+ 位/);
      assert.equal(await p.locator('#btnTabCompare').evaluate(e=>e.nextElementSibling.id),'btnTabHealth','健康 sits in the 球員 group after 比較');
      // 2026/11/12 (WO-03 B2, 總監 DD-22): the page is titled 球員名冊; the check is unchanged.
      await p.waitForFunction(()=>uiPageTitle.textContent==='球員名冊');
      await p.locator('[name="heightCm"]').fill('178.5');await p.locator('[name="weightKg"]').fill('72.3');
      await p.locator('[name="birthDate"]').fill('2004-02-29');await p.locator('[name="throws"]').selectOption('R');
      await save(p,'R');const right=await stats(p,name);
      await save(p,'L');const left=await stats(p,name);
      assert.equal(left.pull,right.oppo);assert.equal(left.oppo,right.pull);assert.equal(left.cent,right.cent);
      for(const k of ['pa','ab','h','bip','avg','ops'])assert.equal(left[k],right[k],k+' unchanged');
      const cloud=await p.evaluate(async()=> (await fetchGitHubContent('data/health.json')).content);
      assert.equal(cloud[name].heightCm,178.5);assert.equal(cloud[name].weightKg,72.3);assert.equal(cloud[name].birthDate,'2004-02-29');
      assert.match(await p.locator('[data-health-birthday]').textContent(),/雙魚座/);
      const rosterBirthday = await p.locator(`[data-health-name="${name}"] [data-roster-birthday]`).textContent();
      assert.match(rosterBirthday,/\d+ 歲/);assert.match(rosterBirthday,/♓ 雙魚座/);
      const card=p.locator(`[data-health-name="${name}"]`);
      assert.match(await card.locator('[data-roster-measurements]').textContent(),/身高 178\.5 cm.*體重 72\.3 kg/s);
      assert.match(await card.locator('[data-roster-bats]').textContent(),/右投・左打/);
      const otherName=await p.locator('[data-health-name]').evaluateAll((cards,n)=>cards.find(c=>c.dataset.healthName!==n).dataset.healthName,name);
      await p.locator(`[data-health-name="${otherName}"] > :first-child`).click();
      assert.equal(await p.locator('[data-health-player]').inputValue(),otherName,'clicking roster avatar chooses that player');
      await card.click();
      assert.equal(await p.locator('[name="heightCm"]').inputValue(),'178.5','roster card returns to saved profile');
      assert.equal(await card.getAttribute('aria-pressed'),'true','selected roster card is highlighted');
      await p.waitForFunction(()=>{const r=document.querySelector('[data-health-identity]').getBoundingClientRect();const h=document.querySelector('header')?.getBoundingClientRect().bottom||0;return r.top>=h-1&&r.bottom<=innerHeight;},null,{timeout:8000}).catch(async error=>{ // tapping a roster card shows the form below the sticky header
        console.error('HEALTH_SCROLL_DIAG',engine,width,JSON.stringify(await p.evaluate(async()=>{
          const at=()=>{const r=document.querySelector('[data-health-identity]').getBoundingClientRect();return [Math.round(r.top),Math.round(r.bottom),Math.round(scrollY)].join('/');};
          let changes=0;const kinds={};const mo=new MutationObserver(rs=>{for(const r of rs){changes++;const k=r.type+':'+(r.attributeName||'')+':'+(r.target.id||String(r.target.className).slice(0,30));kinds[k]=(kinds[k]||0)+1;}});
          mo.observe(document.body,{subtree:true,childList:true,attributes:true});const samples=[];
          for(let i=0;i<6;i++){samples.push(at());await new Promise(r=>setTimeout(r,170));}
          mo.disconnect();return {header:Math.round(document.querySelector('header')?.getBoundingClientRect().bottom||0),viewport:innerHeight,samples,changes,top:Object.entries(kinds).sort((a,b)=>b[1]-a[1]).slice(0,5)};
        })));throw error;});
      await p.screenshot({path:path.join(output,`${engine}-${width}-health.png`),fullPage:true});
      await p.evaluate(n=>{selectedPlayerName=n;switchMainTab('tabProfile');},name);
      const bio = p.locator('#playerProfileBio [data-profile-health]');
      assert.match(await bio.textContent(),/身高 178\.5 cm/);assert.match(await bio.textContent(),/體重 72\.3 kg/);
      // PO-360: readable without opening 管理; nicknames too, and removing one is a word, not a ×.
      assert.equal(await bio.isVisible(),true,'personal data shows without opening 管理');
      assert.deepEqual(await p.evaluate(()=>[(document.querySelector('#playerProfileBio .ua-nicks')?.textContent||'')===(playerTags[selectedPlayerName]||[]).join('・'),[...document.querySelectorAll('#playerProfileBio .pf-tags button')].some(b=>/[×✕]/.test(b.textContent))]),[true,false],'nicknames are listed, no × buttons');
      assert.match(await bio.textContent(),/\d+ 歲/);assert.match(await bio.textContent(),/♓ 雙魚座/);
      const portrait = p.locator('#playerProfileBio div[onclick="triggerAvatarUpload()"] > :first-child');
      // Existing hover:scale-105 is animated. Compare fixed layout dimensions, not a mid-transition transform.
      await p.mouse.move(0,0);
      const layoutSize = () => portrait.evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight}));
      const withInfo = await layoutSize();
      assert.deepEqual([withInfo.width,withInfo.height],width<1280 ? [136,136] : [160,160]);
      await bio.evaluate(el=>el.remove());
      const withoutInfo = await layoutSize();
      assert.deepEqual([withInfo.width,withInfo.height],[withoutInfo.width,withoutInfo.height],'health info must not resize the original avatar');
      await p.evaluate(()=>renderPlayerProfile(getAnalysisAgg()));
      assert.equal(await p.locator('#playerProfileBio [data-profile-health]').count(),1,'rerender never duplicates health information');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'profile health fits viewport');
      await portrait.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
      await p.screenshot({path:path.join(output,`${engine}-${width}-profile-health.png`)});
      await open(p);
      await p.reload();await ready(p);await open(p);await p.locator('[data-health-player]').selectOption(name);
      assert.equal(await p.locator('[name="heightCm"]').inputValue(),'178.5');assert.equal(await p.locator('[name="bats"]').inputValue(),'L');
      // Unknown sides show missing values instead of classifying everyone as right handed.
      await save(p,'U');assert.equal((await stats(p,name)).directionTracked,false);
      const unknown=await p.evaluate(n=>{selectedPlayerName=n;renderPlayerProfile(getFullAgg());return playerProfileCard.textContent;},name);
      // R72 (WO-28 G3 fix1, LAYMAN_R1 §3-9): plain words for the same state (was 打擊側或方向樣本待補).
      assert.match(unknown,/還沒設定左右打/); // R72 (WO-38): 打擊側或方向還沒記，先不判斷 → 還沒設定左右打
      // A failed write survives a reload and can be retried without losing entered measurements.
      await open(p);await p.evaluate(()=>window.__previewFailWrites=true);
      await p.locator('[name="weightKg"]').fill('74.5');await p.locator('[data-health-form] button[type="submit"]').click();
      await p.waitForFunction(()=>PlayerHealthStore.status().pending===1 && !PlayerHealthStore.status().busy);
      await p.reload();await ready(p);await open(p);await p.locator('[data-health-player]').selectOption(name);
      assert.equal(await p.locator('[name="weightKg"]').inputValue(),'74.5');
      await p.locator('[data-health-retry]').click();await p.waitForFunction(()=>!PlayerHealthStore.status().pending);
      await save(p,'S');
      const tap=sel=>p.evaluate(sel=>{window.uiV2.live.state.busyUntil=0;const b=document.querySelector(sel);if(!b)throw new Error('missing '+sel);b.click();},sel);
      const recordPa=async code=>{await tap(`.v2-live [data-act="off"][data-code="${code}"]`);await p.waitForSelector('.v2l-sheet [data-act="pa-submit"]');await p.evaluate(()=>{const svg=document.querySelector('.v2l-sheet [data-v2-field]');const r=svg.getBoundingClientRect();svg.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*.62,clientY:r.top+r.height*.35}));});await tap('.v2l-sheet [data-act="pa-submit"]');await p.waitForFunction(()=>!document.querySelector('.v2l-sheet [data-act="pa-submit"]'));};
      // B8-3：舊版實況場記已刪，改在新版場記上測。新版不記每打席的打擊側（PO-29／PO-31）：S 打者照常記、紀錄不寫 battingSide，
      // 統計照健康頁的打擊側設定；覆盤改一筆也不碰既有的 battingSide。
      // WO-05B8 (option B): 載入最佳推薦 first loads the model, so it returns a promise; edit the lineup after it lands.
      await p.evaluate(async n=>{setDhRule(false);switchMainTab('tabScorebook');await loadLineupIntoGameSetup('recommended');const i=setupLineupList.indexOf(n);if(i>=0)[setupLineupList[0],setupLineupList[i]]=[setupLineupList[i],setupLineupList[0]];else setupLineupList[0]=n;},name);
      await p.waitForFunction(()=>document.body.classList.contains('v2-setup-on')&&document.querySelector('.v2l-setup [data-act="su-start"]'));
      await p.evaluate(()=>{
        // 舊版進場記頁時 initNewGameSetup 補滿名單與守位的做法（同 ui-v2-po52 open()），再帶進 v2 開賽頁。
        const {teamNames,guestNames}=getAllAvailablePlayerNames();const all=[...teamNames,...guestNames];const n=isDhEnabled?11:10;
        while(setupLineupList.length<n)setupLineupList.push(all.find(x=>!setupLineupList.includes(x))||all[0]||'選手');
        if(setupLineupList.length>n)setupLineupList=setupLineupList.slice(0,n);
        if(setupLineupPositions.length!==n){if(!setupLineupPositions.length)suggestSetupPositions();setupLineupPositions=normalizeLineupPositions(setupLineupList,setupLineupPositions,isDhEnabled);const missing=POSITIONS.map(p=>p.key).concat(isDhEnabled?['DH']:[]).filter(p=>!setupLineupPositions.includes(p));setupLineupPositions=setupLineupPositions.map(p=>p||missing.shift()||'');}
        setupLineupPositions=normalizeLineupPositions(setupLineupList,setupLineupPositions,isDhEnabled);
        const s=window.uiV2.live.state.setup;s.dh=!!isDhEnabled;s.role='先攻';s.lineup=setupLineupList.slice(0,n);s.pos=setupLineupPositions.slice(0,n);s.touched=true;window.uiV2.live.render();
      });
      await p.locator('.v2l-setup [data-su="opponent"]').fill('隔離健康資料QA');
      await tap('.v2l-setup [data-act="su-start"]');
      await p.waitForFunction(()=>document.body.classList.contains('v2-live-on'));
      assert.equal(await p.evaluate(()=>activeGame.lineup[0]),name,'switch hitter bats first');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'live card has no page overflow');
      await p.locator('.v2-live .v2l-card[data-act="lineup"]').screenshot({path:path.join(output,`${engine}-${width}-health-live-side.png`)});
      // 舊：S 打者沒選邊不能送、選 L 存 battingSide L、不外洩到下一棒。新：沒有每打席選邊的控制項，記下來的打席沒有 battingSide。
      assert.equal(await p.locator('[data-live-batting-side]').count(),0,'v2 has no per-PA batting-side control');
      await recordPa('1H');
      assert.equal(await p.evaluate(()=>activeGame.innings[0].plateAppearances.length),1,'switch hitter PA recorded without a side');
      assert.equal(await p.evaluate(()=>'battingSide' in activeGame.innings[0].plateAppearances[0]),false,'v2 never writes battingSide (S hitter)');
      // A fixed-side batter without a per-PA choice stores no side, so correcting the setting later re-corrects the play.
      await recordPa('FO');
      assert.equal(await p.evaluate(()=>'battingSide' in activeGame.innings[0].plateAppearances[1]),false);
      // 統計照健康頁的打擊側：S 打者的這個打席有算進去（沒有因為沒選邊被丟掉）。
      assert.ok(await p.evaluate(n=>{const g=JSON.parse(JSON.stringify(activeGame));return buildGameLogs(g).some(l=>l.name===n&&l.pa>=1);},name),'S hitter PA counted from the health-page side');
      // Review: 舊編輯器可改 edit_play_side；新版覆盤沒有打擊側欄位，改一筆時保留既有紀錄的 battingSide（舊紀錄不動）。
      // WO-05B8 CI: the copy must never reach the (preview) cloud. Every games upload sends allGames by reference and only
      // serialises it after reading the cloud, so an upload already on its way when the copy is pushed would carry it; and
      // each failed write stages it as a pending 'put'. So: no upload in flight, writes fail from push until clean-up.
      await p.waitForFunction(()=>gamesWritesInFlight===0);
      await p.evaluate(()=>window.__previewFailWrites=true);
      const reviewId=await p.evaluate(()=>{const g=JSON.parse(JSON.stringify(activeGame));g.id=g.id+'_review';g.status='finished';g.innings[0].plateAppearances[0].battingSide='R';allGames.push(g);switchMainTab('tabGames');return g.id;});
      await p.waitForFunction(()=>window.reviewV2&&document.querySelector('.v2r[data-v2r]'));
      await p.evaluate(()=>Promise.all([window.reviewV2.need('reviewV2Detail','review-v2/review-detail.js'),window.reviewV2.need('reviewV2Edit','review-v2/review-edit.js')]));
      await p.evaluate(id=>{window.reviewV2.ui.id=id;window.reviewV2.redraw();document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click();},reviewId);
      await p.evaluate(()=>document.querySelector('.v2r [data-r="pa"][data-inn="0"][data-i="0"]').click());
      await p.waitForSelector('.v2r-sheet [data-r="edit"]',{state:'visible'});
      await p.evaluate(()=>document.querySelector('.v2r-sheet [data-r="edit"]').click());
      await p.waitForSelector('.v2r-sheet [data-r="save"]',{state:'visible'});
      assert.equal(await p.locator('.v2r-sheet [data-f="battingSide"], .v2r-sheet [data-k="battingSide"]').count(),0,'v2 review has no batting-side field');
      await p.evaluate(()=>document.querySelector('.v2r-sheet [data-r="inc"][data-k="runsScored"][data-d="1"]').click());
      // 覆盤存檔會同步到（預覽的）雲端；這場是測試用的複本，讓寫入失敗、只留在本機，不影響下一個尺寸的統計（舊版這一步本來就不上傳）。
      await p.evaluate(()=>document.querySelector('.v2r-sheet [data-r="save"]').click());
      await p.evaluate(()=>window.reviewV2Edit.idle());
      const review=await p.evaluate(id=>{const g=allGames.find(x=>x.id===id);const pa=g.innings[0].plateAppearances[0];return {side:pa.battingSide,runs:pa.runsScored,second:'battingSide' in g.innings[0].plateAppearances[1],direction:buildGameLogs(g)[0]};},reviewId);
      assert.equal(review.runs,1,'review edit saved');
      assert.equal(review.side,'R','review edit keeps the existing battingSide');
      assert.equal(review.second,false,'review edit does not add a side to other plays');
      // WO-05B8 release: every games upload sends all of allGames, so the local-only copy (battingSide R) would ride along
      // with the next successful write and reach the preview cloud, changing the next size's pull/oppo counts. Drop it.
      await p.evaluate(id=>{allGames=window.allGames=allGames.filter(g=>g.id!==id);localCache.set('rebas_all_games',JSON.stringify(allGames));syncAllGamesToTeamLogs();
        const ops=pendingStore()['data/games.json'];if(ops){delete ops[id];savePendingSync();}},reviewId);
      await p.waitForFunction(()=>gamesWritesInFlight===0);
      await p.evaluate(()=>window.__previewFailWrites=false);
      const leaked=await p.evaluate(async id=>{const c=(await fetchGitHubContent('data/games.json')).content;return Array.isArray(c)&&c.some(g=>g&&g.id===id);},reviewId);
      assert.equal(leaked,false,'the local-only review copy never reaches the cloud');
      if(engine==='chrome' && width===1440) {
        // An independent device loaded before A saves must preserve A's profile when saving another player.
        const other=await browser.newContext({viewport:{width:1440,height:900}});
        await other.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,r=>r.abort());
        const b=await other.newPage();await b.goto(url);await ready(b);await open(b);
        const names=await b.locator('[data-health-player] option').evaluateAll(o=>o.map(x=>x.value));
        const second=names.find(n=>n!==name);await b.locator('[data-health-player]').selectOption(second);
        await open(p);await p.locator('[data-health-player]').selectOption(name);await p.locator('[name="weightKg"]').fill('79.1');await save(p,'R');
        // WO-17 G3 (B37 sibling, 74.5 !== 79.1 seen twice under full-suite load, not reproduced since): say which step lost
        // the value, A's save not reaching the cloud or B's save overwriting it. Investigation: out\WO-17\g3\HEALTH_181.md.
        assert.equal(await p.evaluate(async n=>(await fetchGitHubContent('data/health.json',15000)).content[n].weightKg,name),79.1,'device A save reached the cloud');
        await b.locator('[name="weightKg"]').fill('81.2');await save(b,'L');
        const merged=await b.evaluate(async()=> (await fetchGitHubContent('data/health.json')).content);
        assert.equal(merged[name].weightKg,79.1);assert.equal(merged[second].weightKg,81.2);
        await other.close();
      }
      // Health page is usable at narrow widths, with all ten existing pages still present.
      await open(p);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page overflow');
      assert.deepEqual(errors,[]);assert.equal(external,0);
      results.push({engine,width,passed:true});await c.close();
    }finally{await browser.close();}
  }
  assert.deepEqual(hashes(),before,'formal data files stay byte-identical');
  console.log(JSON.stringify({passed:results.length,results}));
})().catch(e=>{console.error(e);process.exitCode=1;});
