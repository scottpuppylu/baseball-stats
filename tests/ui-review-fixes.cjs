// Isolated preview only: the 2026/10/10 review fix set (expected stats, leaderboard, glossary, pitching,
// custom-lineup model, live diamond, runner-out undo, FC outs, opponent line score, corrupted storage).
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');
const url=process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output=process.env.UI_QA_OUTPUT || path.join(os.tmpdir(),'baseball-ui-qa');
async function click(page,selector){
  const target=page.locator(selector).first();
  await target.evaluate(element=>element.scrollIntoView({block:'center'}));
  await target.click();
}
async function tab(page,name){
  if (await page.locator('#uiDrawerToggle').isVisible()) await click(page,'#uiDrawerToggle');
  await click(page,`#btnTab${name}`);
}
const state=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('rebas_active_game')));
// B8-3：場記只有新版（scorebook-v2）。真的點按鍵；點之前清掉防連點 400 ms，點完等 sheet 動畫停下。
async function v2(page,selector){
  await page.evaluate(()=>{window.uiV2.live.state.busyUntil=0;});
  await click(page,selector);
  await page.waitForFunction(()=>{const l=document.querySelector('.v2-live .v2l-layer');return !l||l.hidden||!l.getAnimations({subtree:true}).some(a=>a.playState==='running');});
}
// 「出局、壘包、對手分數」sheet：打開、依序按、關掉。
async function sit(page,...selectors){
  await v2(page,'.v2-live [data-act="sit"]');
  for (const sel of selectors) await v2(page,`.v2l-sheet ${sel}`);
  await v2(page,'.v2l-sheet [data-act="close"]');
}
(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:900}});
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
    await context.addInitScript(()=>{window.confirm=()=>true;window.alert=()=>{};});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(()=>allLogs.some(l=>String(l.id).startsWith('log_game_')));

    // Team logo: tab icon, home-screen icon, header and sidebar all load the badge.
    const logo=await page.evaluate(async()=>{
      const img=document.querySelector('.ui-team-logo');
      await img.decode().catch(()=>{});
      const ok=async href=>{const r=await fetch(href);return r.ok&&/^image\//.test(r.headers.get('content-type')||'');};
      // Flight design (2026/10/25): on a desktop with a mouse the badge moves from the header into the glass sidebar.
      const sidebarBadge=getComputedStyle(document.getElementById('mainNavigation'),'::before').backgroundImage.includes('logo-256.webp')&&document.getElementById('mainNavigation').getBoundingClientRect().width>0;
      return {header:img.naturalWidth>0&&(img.getBoundingClientRect().width>0||sidebarBadge),
        icon:await ok(document.querySelector('link[rel="icon"]').href),touch:await ok(document.querySelector('link[rel="apple-touch-icon"]').href),
        sidebar:getComputedStyle(document.getElementById('mainNavigation'),'::before').backgroundImage.includes('logo-256.webp'),
        sidebarFile:await ok('assets/logo-128.webp'),imageFile:await ok('assets/logo-256.webp')};
    });
    assert.deepEqual(logo,{header:true,icon:true,touch:true,sidebar:true,sidebarFile:true,imageFile:true},'team logo assets load everywhere');

    // Classification and order: navigation groups, one metric taxonomy everywhere, glossary categories, profile order.
    const order=await page.evaluate(()=>{
      const nav=[...document.getElementById('mainNavigation').children].filter(c=>c.classList.contains('ui-nav-group')||c.id.startsWith('btnTab')).map(c=>c.classList.contains('ui-nav-group')?`[${c.textContent}]`:c.id.replace('btnTab',''));
      const groupsOf=id=>[...document.querySelectorAll(`#${id} optgroup`)].map(g=>g.label);
      switchMainTab('tabCompare');
      const compareGroups=[...document.querySelectorAll('#compareTableBody .ui-group-row')].map(r=>r.textContent.trim());
      const compareRows=[...document.querySelectorAll('#compareTableBody tr:not(.ui-group-row)')].reduce((n,r)=>n+(Number(r.dataset.compareEmpty)||1),0); // G3 round 2 (AUDIT_1215 10): a folded empty row stands for 3 or 4 metrics
      switchMainTab('tabProfile');
      const profile=[...document.querySelectorAll('#panelProfile > section:not(.fl-merged)')].map(s=>s.id||(s.querySelector('#diagnosticsCardsContainer')?'diagnostics':s.querySelector('#profileBattedBallChart')?'battedBall':s.querySelector('#profileSprayPointsContainer')?'spray':'profile'));
      const glossary=[...document.querySelectorAll('#panelGlossary h3')].map(h=>h.textContent.trim().replace(/（.*$/,''));
      const cards=[...document.querySelectorAll('#panelGlossary .grid > div')].length;
      switchMainTab('tabOverview');
      return {nav,lb:groupsOf('leaderboardMetricSelect'),x:groupsOf('customXVar'),y:groupsOf('customYVar'),compareGroups,compareRows,profile,glossary,cards};
    });
    // 2026/11/12 (WO-03 B2, PO-23, 總監 DD-21): the sidebar group head reads 「球隊」; data-group stays 球隊數據.
    // WO-20 G2 (R5): the drawer follows the bottom bar — 球員, 比賽, 球隊.
    assert.deepEqual(order.nav,['Home','[球員]','Profile','Leaderboard','Compare','Health','[比賽]','Scorebook','Games','Lineup','[球隊]','Overview','Analytics','Pitching','Records','[參考]','Glossary','Changelog'],'navigation groups and order');
    const TAX=['綜合產值','打擊三圍與長打','紀律與接觸','擊球品質與方向（場記擊球型態）','基礎累積'];
    assert.deepEqual(order.lb,TAX,'leaderboard menu uses the shared groups');
    for(const g of [order.x,order.y]) assert.deepEqual(g,TAX.filter(t=>g.includes(t)),'custom chart menus use the shared groups in the same order');
    assert.deepEqual(order.compareGroups,TAX,'comparison table grouped the same way');
    // R72 (WO-23 item 3): wRC+ was taken off every page, so the comparison table drops that one row (31 -> 30).
    // R72 (WO-24 G2): SDI, xBA, xSLG, xwOBA and AVG-xBA were taken off the pages (item 7), so five more rows go (30 -> 25).
    assert.equal(order.compareRows,25,'all 25 comparison metrics kept (wRC+, SDI, xBA, xSLG, xwOBA, luck retired)');
    // WO-20 G2 (R5, G1 PF-04): 擊球型態 and 落點 are one section 「擊球分布」 now (the emptied batted-ball shell is hidden),
    // and a pitcher's own numbers moved here from the pitching page (R14) as the 投球 view at the end.
    assert.deepEqual(order.profile,['profile','insightGameLogSection','diagnostics','battedBall','insightCareerSection','profilePitching'],'profile: now → detail → history');
    assert.deepEqual(order.glossary,['一、基礎數據與打擊三圍','二、綜合產值','三、紀律、擊球品質與方向','四、慢壘規則與本站模型','五、投手指標','已下架的指標'],'glossary categories (plus the retired-metrics shelf, WO-24 G3)');
    // R72 (WO-23 item 3): the wRC+ glossary entry was retired (37 -> 36); its number lives on only in the hidden woba_idx.
    // R72 (WO-24 G2): the glossary cards of metrics removed in item 7 are gone (36 -> 35 cards drawn).
    // R72 (WO-24 G3, PO-108): two cards added (單場最佳打者 MVP, 個人診斷（觀察）) -> 37 live cards, plus a new
    // 已下架的指標 section with 4 retired cards (wRC+, SDI, xStats/luck, sFIP) pointing to their replacements -> 41 drawn.
    // R72 (WO-25 G3 item 5, director order): +2 live cards 學年度 and 能力卡分數 (A02 source) -> 43 drawn.
    // R72 (WO-28 G2 item 15): +2 live cards 綜合打擊 (wOBA+, PO-130) and 保送率（投手） (PO-116) -> 45 drawn.
    // R72 (WO-20 G3 pitcher stability): +1 live card 保送失控局 (gloss-pitch-walk-run) -> 46 drawn.
    // R72 (WO-20 G3, 總監 12/19, PO-255): the PR card was deleted (no screen shows PR) -> 45 drawn, 41 live.
    // G3 round 2 戊: card count baseline changed because the glossary keeps only our own metrics (r, fielding, dh, runner-out removed) -> 41 drawn, 37 live.
    assert.equal(order.cards,41,'37 live glossary entries + 4 retired-metric cards');
    assert.ok(await page.locator('#uiLineupDefense').count(),'lineup page has its own 守位設定 entry');

    // Every sidebar entry keeps the page title it opens as its full name (search reads it); WO-20 G2 (R9): what shows is
    // the short name, the same word as the segmented control under the title.
    const names=[];
    for (const key of ['Overview','Profile','Leaderboard','Analytics','Compare','Lineup','Scorebook','Pitching','Records','Glossary']) {
      const label=(await page.locator(`#btnTab${key} > span.ui-nav-full`).textContent()).trim();
      const short=(await page.locator(`#btnTab${key} > span.ui-nav-short`).textContent()).trim();
      assert.equal(short,await page.evaluate(k=>window.uiNavigation.labels[k],key),`${key}: short name`);
      await page.evaluate(k=>switchMainTab(`tab${k}`),key);
      // The heading follows the tab asynchronously; wait briefly, then compare whatever it shows.
      await page.waitForFunction(l=>document.getElementById('uiPageTitle').textContent.trim()===l,label,{timeout:2000}).catch(()=>{});
      names.push([label,(await page.locator('#uiPageTitle').textContent()).trim()]);
    }
    for (const [label,title] of names) assert.equal(label,title,`sidebar "${label}" matches page title "${title}"`);
    assert.ok(names.every(([label])=>label.length<=5),'tab names stay short');
    await page.evaluate(()=>switchMainTab('tabOverview'));

    // R72 (WO-24 G2): xBA / xSLG / xwOBA and the AVG-xBA luck reading were removed (WO-24 item 7), so only the
    // tracked / untracked split is checked here; the untracked player still gets the no-data line instead of fake Statcast.
    const stats=await page.evaluate(()=>{
      document.getElementById('filterStartDate').value='';document.getElementById('filterEndDate').value='';renderAll();
      const players=getFullAgg().players.filter(p=>p.pa>0);
      const tracked=players.filter(p=>p.tracked);
      return {tracked:tracked.length,untracked:players.filter(p=>!p.tracked).map(p=>p.name),
        gone:players.every(p=>p.xba===undefined&&p.xslg===undefined&&p.xwoba===undefined)};
    });
    assert.ok(stats.tracked>=5,'tracked players present');
    assert.ok(stats.gone,'expected stats are no longer computed');
    if (stats.untracked.length) {
      const text=await page.evaluate(name=>{selectedPlayerName=name;renderPlayerProfile(getFullAgg());return document.getElementById('panelProfile').textContent;},stats.untracked[0]);
      // R72 (WO-28 B21): the panel is no longer called Statcast; old /Statcast 擊球型態：無資料/.
      assert.match(text,/擊球型態：還沒有資料/,'manual-only player shows no-data instead of fake batted-ball shares');
    }

    // Leaderboard and glossary: no duplicate metric options, rate stats shown as rates, 5 categories.
    const board=await page.evaluate(()=>{
      const values=[...document.querySelectorAll('#leaderboardMetricSelect option')].map(o=>o.value);
      const select=document.getElementById('leaderboardMetricSelect');
      select.value='avg';select.dispatchEvent(new Event('change'));
      const firstAvg=document.querySelector('#leaderboardTableBody tr td:last-child')?.textContent.trim()||'';
      return {values,dupes:values.filter((v,i)=>values.indexOf(v)!==i),firstAvg,
        glossary:document.getElementById('panelGlossary').textContent};
    });
    assert.deepEqual(board.dupes,[],'leaderboard metric options are unique');
    // R72 (WO-24 G3): the header now states the real count (37 live cards; it said 37 while 35 were drawn) and the retired count.
    // R72 (WO-25 G3 item 5): header follows the 2 new live cards (37 -> 39).
    // R72 (WO-28 G2 item 15): +2 live cards (綜合打擊 wOBA+, 保送率（投手）) -> 共 41 項; old /共 39 項說明/.
    // R72 (WO-20 G3 pitcher stability): +1 live card 保送失控局 -> 共 42 項.
    // R72 (WO-20 G3, 總監 12/19): PR card deleted -> 共 41 項.
    // G3 round 2 戊: header count baseline changed because the glossary keeps only our own metrics -> 共 37 項.
    assert.match(board.glossary,/5 大分類・共 37 項說明/); // G3 round 2 (AUDIT 85): retired count left the header
    assert.doesNotMatch(board.glossary,/超級二棒/,'glossary no longer teaches the super #2 doctrine');

    // Pitching appearances count distinct games, not one per season (the fixture's pitcher is a guest, so use a team copy).
    const pitching=await page.evaluate(()=>{
      const original=allGames;
      const name=getFullAgg().players.find(p=>!isGuestPlayerName(p.name)).name;
      allGames=window.allGames=original.map(g=>({...JSON.parse(JSON.stringify(g)),pitcherName:name}));
      const p=getAggregatedPitcherStats().find(x=>x.name===name);
      const expected=allGames.filter(g=>(g.innings||[]).some(i=>!isInningOurBat(g.ourRole,i.topBottom))).length;
      allGames=window.allGames=original;
      return {games:p&&p.games,expected};
    });
    assert.ok(pitching.expected>1,'fixture has several games');
    assert.equal(pitching.games,pitching.expected,'pitcher appearances = distinct games pitched');

    // Custom lineup is graded by the same timed-game model as the recommendation.
    await tab(page,'Lineup');
    await click(page,'button[onclick="selectAllAttendance()"]');
    await click(page,'#btnRuleWithDh');
    // B8-3：新版打線頁進頁不算推薦；先按「更多 → 建議打線 → 計算」（同 ui-v2-lineup-rec），再套用到自訂打線。
    for (const sel of ['.v2lu-more','.v2lu-layer [data-lu="rec"]','.v2lu-layer [data-lu="calc"]']) {
      await page.locator(sel).first().click({timeout:5000});
      await page.waitForFunction(()=>!document.querySelector('.v2lu-layer')||!document.querySelector('.v2lu-layer').getAnimations({subtree:true}).some(a=>a.playState==='running'));
    }
    await page.waitForFunction(()=>document.querySelector('[data-v2-rec]')?.dataset.v2Rec==='shown'&&!document.querySelector('.v2lu-layer')&&window.uiV2LineupRec?.loaded,null,{timeout:20000});
    await click(page,'button[onclick="applyRecommendedToCustom()"]');
    const evalText=await page.locator('#lineupEvalMetrics').textContent();
    // R72 (WO-28 第 14 項，old /推薦打線 \d+\.\d{2} 分/)：只講和基準打序的相對差（差不到 0.05 分寫「一樣」），不顯示絕對得分。
    assert.match(evalText,/和基準打序比[\s\S]*(和基準打序一樣|比基準打序每場[多少]約 \d+\.\d{2} 分)/,'custom lineup shows runs relative to the baseline order');
    assert.doesNotMatch(evalText,/推薦打線 \d+\.\d{2} 分/,'no absolute runs per game');
    assert.doesNotMatch(await page.locator('#panelLineup').textContent(),/超級二棒/);

    // Live game: diamond layout, runner-out undo, FC outs, opponent line score.
    // B8-3：舊開賽表單與舊實況畫面已刪，改用新版場記。日期、對手、先後攻在新版開賽頁填；自訂打線照舊版
    // 「載入自訂打線」（loadLineupIntoGameSetup('custom')，再照 initNewGameSetup 補滿名單與守位）帶進開賽頁。
    await tab(page,'Scorebook');
    await page.waitForFunction(()=>document.body.classList.contains('v2-setup-on')&&document.querySelector('.v2l-setup [data-act="su-start"]'));
    await page.evaluate(()=>{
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
      const s=window.uiV2.live.state.setup; s.dh=!!isDhEnabled; const n=s.dh?11:10;
      s.lineup=setupLineupList.slice(0,n); s.pos=setupLineupPositions.slice(0,n); s.touched=true;
      window.uiV2.live.render();
    });
    await page.locator('.v2l-setup [data-su="date"]').fill('2026-10-04');
    await page.locator('.v2l-setup [data-su="opponent"]').fill('隔離測試-修正驗證');
    await click(page,'.v2l-setup [data-act="su-role"][data-v="先攻"]');
    await click(page,'.v2l-setup [data-act="su-start"]');
    await page.waitForFunction(()=>document.body.classList.contains('v2-live-on'));
    // 壘包圖（記分板上的小菱形）：一個一個放跑者，記下剛亮起的那一格是哪個壘，再比位置。
    const boxes={};
    let lit=[];
    for (const base of ['first','second','third']) {
      await sit(page,`[data-act="base"][data-base="${base}"]`);
      const on=await page.evaluate(()=>[...document.querySelectorAll('.v2-live .v2l-mini rect')].map(r=>r.classList.contains('on')));
      const i=on.findIndex((v,j)=>v&&!lit[j]);
      lit=on;
      boxes[base]=await page.locator('.v2-live .v2l-mini rect').nth(i).boundingBox();
    }
    const [d1,d2,d3]=[boxes.first,boxes.second,boxes.third];
    assert.ok(d2.y<d1.y&&d2.y<d3.y,'second base sits above first and third');
    assert.ok(d3.x<d2.x&&d2.x<d1.x,'third left, second centre, first right');
    await page.screenshot({path:path.join(output,'review-fixes-diamond.png')});
    await sit(page,'[data-act="base"][data-base="first"]','[data-act="base"][data-base="second"]','[data-act="base"][data-base="third"]');

    await v2(page,'.v2-live [data-act="off"][data-code="BB"]');
    // Runners are placed by hand (the scorer does not auto-advance runners), as at the field.
    await sit(page,'[data-act="base"][data-base="first"]');
    const afterWalk=await state(page);
    assert.ok(afterWalk.currentBases.first,'runner on first');
    await v2(page,'.v2-live [data-act="off"][data-code="RO"]');
    const afterOut=await state(page);
    assert.equal(afterOut.currentOuts,1);
    assert.equal(afterOut.currentBatterIdx,afterWalk.currentBatterIdx,'runner out keeps the batter');
    assert.equal(afterOut.currentBases.first,null);
    // B8-3：撤銷改按新版記完後的「復原」（新版的撤銷同樣走 deleteInningPlay）。
    await v2(page,'.v2l-snack [data-act="snack-undo"]');
    const undone=await state(page);
    assert.equal(undone.currentOuts,0,'undo recounts outs');
    assert.equal(undone.currentBatterIdx,afterWalk.currentBatterIdx,'undoing a runner out keeps the batter');
    assert.ok(undone.currentBases.first,'undoing a runner out puts the runner back');

    await v2(page,'.v2-live [data-act="off"][data-code="FC"]');
    const field=page.locator('.v2l-sheet [data-v2-field]');
    const fieldBox=await field.boundingBox();
    await field.click({position:{x:fieldBox.width*.5,y:fieldBox.height*.6}});
    await v2(page,'.v2l-sheet [data-act="traj"][data-traj="grounder"]');
    await v2(page,'.v2l-sheet [data-act="pa-submit"]');
    assert.equal((await state(page)).currentOuts,1,'FC adds one out');

    await v2(page,'.v2-live [data-act="menu"]');
    await v2(page,'.v2l-sheet [data-act="inning-direct"]');
    await sit(page,'[data-act="opp"][data-d="1"]','[data-act="opp"][data-d="1"]','[data-act="opp"][data-d="-1"]');
    const opp=await state(page);
    const oppRuns=opp.innings.filter(i=>i.topBottom==='bottom').reduce((s,i)=>s+(i.runs||0),0);
    assert.equal(opp.finalScore.opp,1);
    assert.equal(oppRuns,1,'opponent ± also updates the line score');

    // Review editor keeps runner outs as runner outs.
    // B8-3：舊覆盤編輯器（#panelGames）在新版被藏起來；改用新版覆盤（review-v2）的編輯 sheet。
    await page.evaluate(()=>{localStorage.removeItem('rebas_active_game');});
    await page.evaluate(()=>switchMainTab('tabGames'));
    await page.waitForFunction(()=>window.reviewV2&&document.querySelector('.v2r[data-v2r]'));
    await page.evaluate(()=>Promise.all([window.reviewV2.need('reviewV2Detail','review-v2/review-detail.js'),window.reviewV2.need('reviewV2Edit','review-v2/review-edit.js')]));
    const openEdit=async(fn,id,innIdx,i)=>{
      await page.evaluate(([fn,id,innIdx,i])=>{window.reviewV2.ui.id=id;window.reviewV2.redraw();window.reviewV2Edit[fn](id,innIdx,i);},[fn,id,innIdx,i]);
      await page.waitForSelector('.v2r-sheet [data-r="save"]',{state:'visible'});
    };
    const sheetOpen=()=>page.evaluate(()=>!!window.reviewV2.ui.sheetName);
    const idle=()=>page.evaluate(()=>window.reviewV2Edit.idle());
    const outRef=await page.evaluate(()=>{
      const game=allGames.find(g=>g.innings.some(i=>(i.plateAppearances||[]).some(p=>p.result==='OUT')));
      if (!game) return null;
      const innIdx=game.innings.findIndex(i=>(i.plateAppearances||[]).some(p=>p.result==='OUT'));
      const pas=game.innings[innIdx].plateAppearances;
      return {id:game.id,innIdx,i:pas.findIndex(p=>p.result==='OUT'),other:pas.findIndex(p=>p.result!=='OUT')};
    });
    if (outRef!==null) {
      const resultChips=()=>page.evaluate(()=>[...document.querySelectorAll('.v2r-sheet [data-r="set"][data-k="result"]')].map(c=>({v:c.dataset.v,on:c.getAttribute('aria-pressed')==='true'})));
      await openEdit('openPa',outRef.id,outRef.innIdx,outRef.i);
      const onOut=await resultChips();
      await click(page,'.v2r-sheet [data-r="close"]');
      await openEdit('openPa',outRef.id,outRef.innIdx,outRef.other);
      const onOther=await resultChips();
      await click(page,'.v2r-sheet [data-r="close"]');
      const optionOk=onOut.some(c=>c.v==='OUT'&&c.on)&&[onOut,onOther].every(list=>list.some(c=>c.v==='1H')&&list.some(c=>c.v==='OUT'));
      assert.ok(optionOk,'review editor offers and preserves the runner-out option');
    }
    // Review editing: cancel restores the game, add/delete keep typed values, switching games discards edits.
    // 新版是一筆一筆改（sheet），刪除會立刻寫入並給 6 秒「復原」；沒按儲存就關 sheet 等於取消。
    const ref=await page.evaluate(()=>{
      const game=allGames.find(g=>g.innings.some(i=>(i.plateAppearances||[]).length>1));
      return {id:game.id,innIdx:game.innings.findIndex(i=>(i.plateAppearances||[]).length>1),
        defInn:game.innings.findIndex(i=>!window.reviewV2.ourBat(game,i)),other:allGames.find(g=>g.id!==game.id).id,
        original:JSON.stringify(game),stored:localStorage.getItem('rebas_all_games')};
    });
    const gameNow=()=>page.evaluate(id=>JSON.stringify(allGames.find(g=>g.id===id)),ref.id);
    // 新增防守事件的 sheet：先打說明，再換類型（sheet 重畫）→ 打好的字還在；關掉不存 → 比賽不變。
    await openEdit('openDef',ref.id,ref.defInn>=0?ref.defInn:ref.innIdx,null);
    await page.locator('.v2r-sheet [data-f="desc"]').fill('尚未儲存的對手');
    await click(page,'.v2r-sheet [data-r="set"][data-k="type"][data-v="FO"]');
    const kept=await page.locator('.v2r-sheet [data-f="desc"]').inputValue();
    await click(page,'.v2r-sheet [data-r="close"]');
    const closedUnchanged=(await gameNow())===ref.original;
    // 刪一筆打席 → 立刻少一筆；按「復原」→ 整場回到原樣（本機存檔也一樣）。
    const before=JSON.parse(ref.original).innings[ref.innIdx].plateAppearances.length;
    await openEdit('openPa',ref.id,ref.innIdx,0);
    await click(page,'.v2r-sheet [data-r="del"]');
    await idle();
    const afterDelete=await page.evaluate(([id,innIdx])=>allGames.find(g=>g.id===id).innings[innIdx].plateAppearances.length,[ref.id,ref.innIdx]);
    await click(page,'.v2r-snackbox [data-r="undo"]');
    await idle();
    const restored=(await gameNow())===ref.original;
    const storage=await page.evaluate(([id,stored,original])=>localStorage.getItem('rebas_all_games')===stored||JSON.stringify(JSON.parse(localStorage.getItem('rebas_all_games')).find(g=>g.id===id))===original,[ref.id,ref.stored,ref.original]);
    const review={cancel:{kept,deleted:afterDelete===before-1,restored:closedUnchanged&&restored,storage,editing:await sheetOpen()}};
    // Opening another game while editing throws the unsaved edits away.
    await openEdit('openPa',ref.id,ref.innIdx,0);
    await click(page,'.v2r-sheet [data-r="set"][data-k="result"][data-v="HR"]');
    await page.evaluate(other=>document.querySelector(`.v2r .v2r-gitem[data-id="${other}"]`).click(),ref.other);
    review.switched={restored:(await gameNow())===ref.original,editing:await sheetOpen()};
    // Saving keeps a runner out's own location instead of turning it into P.
    if (outRef!==null) {
      await openEdit('openPa',outRef.id,outRef.innIdx,outRef.i);
      await click(page,'.v2r-sheet [data-r="inc"][data-k="runsScored"][data-d="1"]');
      await click(page,'.v2r-sheet [data-r="save"]');
      await idle();
      const outPlay=await page.evaluate(r=>allGames.find(g=>g.id===r.id).innings[r.innIdx].plateAppearances[r.i],outRef);
      assert.equal(outPlay.runsScored,1,'the runner-out edit was saved');
      review.outLocation=outPlay.location;
      review.editingAfterSave=await sheetOpen();
    }
    assert.equal(review.cancel.kept,'尚未儲存的對手','deleting a row keeps values typed elsewhere');
    assert.ok(review.cancel.deleted,'the row was deleted while editing');
    assert.ok(review.cancel.restored,'cancel restores the game exactly');
    assert.ok(review.cancel.storage,'cancel leaves the saved copy unchanged');
    assert.equal(review.cancel.editing,false);
    assert.deepEqual(review.switched,{restored:true,editing:false},'opening another game discards unsaved edits');
    assert.equal(review.outLocation,'Bases','runner out keeps its location after saving');
    assert.equal(review.editingAfterSave,false);

    // Avatars are shared blob: URLs, not repeated base64 strings.
    const avatars=await page.evaluate(async()=>{
      renderAll();
      const imgs=[...document.querySelectorAll('img[alt]')].filter(i=>Object.keys(playerAvatars).includes(i.alt));
      await Promise.all(imgs.map(i=>i.decode().catch(()=>{})));
      const html=document.documentElement.outerHTML;
      const lineupSize=[...document.querySelectorAll('.v2l-setup, .v2-live')].reduce((sum,el)=>sum+el.outerHTML.length,0);
      // App shell (2026/10/26): top bar, tools panel, tab bar, segmented control and sidebar badge have their own budget too.
      const shellSize=[...document.querySelectorAll('#flTopbar, #flTools, .ui-mobile-nav, .fl-subnav, .fl-side-brand, #panelHome, #panelChangelog, svg:has(> filter[id^="flLens"])')].reduce((sum,el)=>sum+el.outerHTML.length,0);
      // WO-20 G3 (PO: GPT glass on every control and card): each glass control carries one decorative refraction layer
      // (span[data-lg-layer], aria-hidden). Those layers have their own budget: at most 2.5K characters each.
      const glass=[...document.querySelectorAll('[data-lg-layer]')].filter(el=>!el.closest('.v2l-setup, .v2-live, #flTopbar, #flTools, .ui-mobile-nav, .fl-subnav, .fl-side-brand, #panelHome, #panelChangelog'));
      const glassSize=glass.reduce((sum,el)=>sum+el.outerHTML.length,0);
      return {count:imgs.length,blob:imgs.every(i=>i.src.startsWith('blob:')),loaded:imgs.filter(i=>i.complete&&i.naturalWidth>0).length,
        dataUris:(html.match(/data:image\/[a-z]+;base64/g)||[]).length,size:html.length,lineupSize,shellSize,glassSize,glassCount:glass.length};
    });
    assert.ok(avatars.count>0,'fixture avatars are shown');
    assert.ok(avatars.blob,'avatar images use blob: URLs');
    assert.equal(avatars.loaded,avatars.count,'every avatar image decodes');
    assert.equal(avatars.dataUris,0,'no base64 avatars left in the page');
    // The authorized lineup/field controls have a separate bounded markup budget.
    // The original pages retain their 1M-character ceiling; no avatar may embed base64.
    assert.ok(avatars.lineupSize<100000,`lineup markup stays below 100K characters (${avatars.lineupSize})`);
    assert.ok(avatars.shellSize<60000,`app shell markup (incl. refraction lens filters) stays below 60K characters (${avatars.shellSize})`);
    assert.ok(avatars.glassSize<=avatars.glassCount*2500,`each glass layer stays under 2.5K characters (${avatars.glassSize} for ${avatars.glassCount})`);
    assert.ok(avatars.size-avatars.lineupSize-avatars.shellSize-avatars.glassSize<1000000,`existing page HTML stays small (${avatars.size-avatars.lineupSize-avatars.shellSize-avatars.glassSize})`);
    assert.deepEqual(errors,[],'runtime errors');
    await context.close();

    // Corrupted browser storage must not break the page.
    const broken=await browser.newContext({viewport:{width:1024,height:768}});
    await broken.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
    await broken.addInitScript(()=>{
      if (sessionStorage.getItem('qa_seeded')) return;
      sessionStorage.setItem('qa_seeded','1');
      for (const key of ['rebas_active_game','rebas_player_tags','rebas_player_avatars','rebas_defense_rankings','rebas_has_dh']) localStorage.setItem(key,'{not json');
    });
    const brokenPage=await broken.newPage();
    const brokenErrors=[];
    brokenPage.on('pageerror',e=>brokenErrors.push(e.message));
    await brokenPage.goto(url);
    await brokenPage.waitForFunction(()=>typeof allLogs!=='undefined'&&allLogs.length>0&&document.getElementById('uiPageTitle'));
    assert.deepEqual(brokenErrors,[],'corrupted storage runtime errors');
    await broken.close();
    console.log('review fixes: expected-stats, leaderboard, glossary, pitching-games, custom-model, diamond, runner-out-undo, fc-out, opp-line-score, review-out-option, review-cancel-restore, review-keeps-typed, review-switch-discard, runner-out-location, avatar-blob-urls, corrupted-storage');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
