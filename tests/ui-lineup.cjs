// Isolated preview only: checks the simulation-based lineup recommendation on the lineup page.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');
const url=process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output=process.env.UI_QA_OUTPUT || path.join(os.tmpdir(),'baseball-ui-qa');
(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  const report={};
  try {
    for(const [width,height] of [[1440,900],[390,844]]) {
      const page=await browser.newPage({viewport:{width,height},hasTouch:width<768});
      // WO-29: without Worker the search runs in place, so every check below reads the answer at once (this is also the
      // fallback for a browser without workers); the background path is checked in ui-v2-lineup-rec.
      await page.addInitScript(()=>{delete window.Worker;});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('dialog',d=>d.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
      await page.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
      await page.goto(url);
      await page.waitForFunction(()=>window.LineupModel && allLogs.some(l=>String(l.id).startsWith('log_game_')));
      // First visit: default attendance is re-picked from cloud data (PA >= 14), grid included.
      const attendance=await page.evaluate(()=>{
        const hist={};
        allLogs.forEach(l=>{hist[l.name]=(hist[l.name]||0)+(Number(l.pa)||0);});
        // R72 (WO-29, PO-138 C-07): whoever batted in the latest game counts as coming too.
        const latest=allLogs.reduce((d,l)=>/^\d{4}-\d\d-\d\d$/.test(l.date)&&l.date>d?l.date:d,'');
        const played=new Set(allLogs.filter(l=>l.date===latest&&Number(l.pa)>0).map(l=>l.name));
        const expected=Object.values(JERSEY_TO_NAME).filter(n=>(hist[n]||0)>=14||played.has(n)).sort();
        return {present:[...presentPlayersSet].sort(),expected,badge:document.getElementById('attendanceCountBadge').textContent,
          button:[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='打席 14 以上')};
      });
      assert.equal(attendance.expected.length>=10,true);
      assert.deepEqual(attendance.present,attendance.expected);
      assert.ok(attendance.present.includes('陳泓銘'));
      assert.ok(attendance.badge.includes(`${attendance.expected.length} 人`));
      assert.ok(attendance.button);
      // WO-52: an absent player is marked in the custom order's lists and beside his slot; every slot of the chart shows its plate appearances.
      const away=await page.evaluate(()=>{
        const old=customLineup[2],name=Object.values(JERSEY_TO_NAME).find(n=>!presentPlayersSet.has(n)&&!customLineup.includes(n));
        updateCustomLineupSlot(2,name);
        const selects=()=>[...document.querySelectorAll('#customLineupPickersContainer select')];
        const marked=[...selects()[2].options].filter(o=>o.textContent.includes('（未出席）')).map(o=>o.value).sort();
        const notes=document.querySelectorAll('[data-slot-away]').length,beside=!!selects()[2].parentElement.querySelector('[data-slot-away]');
        updateCustomLineupSlot(2,old);
        return {name,marked,absent:Object.values(JERSEY_TO_NAME).filter(n=>!presentPlayersSet.has(n)).sort(),notes,beside,after:document.querySelectorAll('[data-slot-away]').length};
      });
      assert.ok(away.name);
      assert.deepEqual(away.marked,away.absent);
      assert.ok(away.beside&&away.notes>=1);
      assert.equal(away.after,away.notes-1);
      // A coach's own attendance choice survives a later cloud refresh.
      const kept=await page.evaluate(async()=>{toggleAttendancePlayer('陳泓銘');await loadLogsFromGitHub();return presentPlayersSet.has('陳泓銘');});
      assert.equal(kept,false);
      // With more players present than slots, the player fielding P must come from the pitcher ranking.
      // WO-05B8 (option B): the model loads the first time 打線 opens; open it and wait before asking for the recommendation.
      // R72 (WO-29): the page works the order out by itself; no 更多 → 計算 any more.
      await page.evaluate(()=>switchMainTab('tabLineup'));
      await page.waitForFunction(() => document.getElementById('luRec')?.dataset.luState === 'ready' && window.uiV2LineupRec?.loaded, null, {timeout: 20000});
      const pitching=await page.evaluate(()=>{
        const r=calculateRecommendedLineup(getFullAgg().players);
        const ranks=defenseRankings.P||DEFAULT_DEFENSE_RANKINGS.P||[];
        return {pitcher:r.items.find(i=>i.posInfo.posKey==='P')?.player.name,ranks,present:[...presentPlayersSet]};
      });
      if(pitching.ranks.some(n=>pitching.present.includes(n))) assert.ok(pitching.ranks.includes(pitching.pitcher),`P is ${pitching.pitcher}`);
      const rec=await page.evaluate(()=>{
        localStorage.removeItem('rebas_lineup_sim_settings');
        localStorage.removeItem('rebas_lineup_locks');
        setDhRule(false);
        selectAllAttendance();
        switchMainTab('tabLineup');
        const r=calculateRecommendedLineup(getFullAgg().players);
        return {n:r.items.length,target:r.targetSize,names:r.items.map(i=>i.player.name),pitcher:r.items.some(i=>i.posInfo.posKey==='P'),
          runs:r.model.runs,legacy:r.model.legacyRuns,book:r.model.bookRuns,random:r.model.randomRuns,innings:r.model.detail.innings,pa:r.model.detail.paBySlot,third:r.model.detail.paAtLeast.map(x=>x[2]),
          rows:document.querySelectorAll('#recommendedLineupBody tr').length,summary:document.getElementById('lineupModelSummary').textContent,
          roles:r.items.map(i=>i.role),reasons:r.items.map(i=>i.reason)};
      });
      assert.equal(rec.n,rec.target);
      assert.equal(rec.rows,rec.target);
      assert.equal(new Set(rec.names).size,rec.n,'no duplicate hitters');
      assert.ok(rec.pitcher,'a pitcher bats');
      assert.ok(rec.runs>=rec.legacy-1e-9 && rec.runs>=rec.book-1e-9 && rec.runs>rec.random,'recommended order scores at least as much as every baseline');
      assert.ok(rec.innings>2 && rec.innings<=7);
      for(let i=1;i<rec.pa.length;i++) assert.ok(rec.pa[i]<=rec.pa[i-1]+1e-9,'plate appearances fall down the order');
      // R72 (WO-28 item 14): only the difference from the base order (The Book) is shown, never runs per game.
      assert.ok(rec.summary.includes('常見排法') && !rec.summary.includes('分／場') && rec.summary.includes('怎麼算的'));
      assert.ok(rec.roles.every(r=>/每場 [\d.]+ 打席/.test(r)) && rec.reasons.every(r=>r.includes('估計上壘率')));
      // R72 (WO-29): the chance of a third plate appearance read 5.84 slots where 3.89 got one, so it is off the page; the model keeps it, falling down the order.
      assert.ok(rec.roles.every(r=>!r.includes('第 3 次'))&&!rec.summary.includes('第 3 次'));
      for(let i=1;i<rec.third.length;i++) assert.ok(rec.third[i]<=rec.third[i-1]+1e-9);
      assert.ok(rec.third[0]>0.5 && rec.third[0]-rec.third[rec.third.length-1]>0.3);
      assert.ok(/全隊每場大約 \d+～\d+ 個打席/.test(rec.summary));
      // R72 (WO-28 PO-131b): the game is always 60 minutes. There is no game-length input, and an old stored length (90) is ignored.
      const fixed=await page.evaluate(()=>{
        localStorage.setItem('rebas_lineup_sim_settings',JSON.stringify({timeLimit:90,maxInnings:7,rule:'noNewInning'}));
        const r=calculateRecommendedLineup(getFullAgg().players);renderLineupAnalysis(getFullAgg());
        return {timeLimit:r.model.cfg.timeLimit,innings:r.model.detail.innings,input:!!document.getElementById('lineupSimTime'),
          shown:document.getElementById('lineupSimMinutes')?.textContent||'',subtitle:document.getElementById('recLineupSubtitle').textContent};
      });
      assert.equal(fixed.timeLimit,60);
      assert.equal(fixed.input,false,'no game-length input');
      assert.ok(fixed.shown.includes('60 分鐘') && fixed.subtitle.includes('60 分鐘'));
      assert.ok(Math.abs(fixed.innings-rec.innings)<1e-9,'a stored 90 changes nothing');
      await page.evaluate(()=>localStorage.removeItem('rebas_lineup_sim_settings'));
      // The custom lineup card compares against the recommendation, and applying it gives the same value.
      const custom=await page.evaluate(()=>{
        const before=document.getElementById('customLineupModelCard').textContent;
        applyRecommendedToCustom();
        const applied=document.getElementById('customLineupModelCard').textContent;
        const reversed=[...customLineup].reverse();
        reversed.forEach((n,i)=>{customLineup[i]=n;});
        evaluateCustomLineup(getFullAgg());
        return {before:before.length>0,applied,reversed:document.getElementById('customLineupModelCard').textContent};
      });
      assert.ok(custom.before && custom.applied.includes('和建議的棒次一樣') && custom.applied.includes('常見排法'));
      assert.ok(custom.reversed.includes('比建議的棒次每場少約'));
      assert.ok(!/分／場|推薦/.test(custom.applied+custom.reversed),'relative difference only, no 推薦');
      // Loading the recommendation into game setup uses the optimised order.
      const setup=await page.evaluate(()=>{loadLineupIntoGameSetup('recommended');return [...setupLineupList];});
      assert.deepEqual(setup,rec.names);
      // Slot locks: the locked hitter stays put, the rest is re-optimised, and the cost is shown.
      const lock=await page.evaluate(()=>{
        clearLineupLocks();
        const free=calculateRecommendedLineup(getFullAgg().players);
        setLineupLock('簡承均',2);
        const r=calculateRecommendedLineup(getFullAgg().players);
        const out={freeRuns:free.model.runs,lockedRuns:r.model.runs,freeRunsAfter:r.model.freeRuns,second:r.items[1].player.name,role:r.items[1].role,
          reason:r.items[1].reason,cost:document.getElementById('lineupLockCost')?.textContent||'',row:document.querySelectorAll('#recommendedLineupBody tr')[1].textContent,
          select:document.querySelector('[data-lock-name="簡承均"]').value};
        // Locking another hitter to the same slot replaces the first lock.
        setLineupLock('盧宣嘉',2);
        const replaced=calculateRecommendedLineup(getFullAgg().players);
        out.replacedSecond=replaced.items[1].player.name;
        out.stored=JSON.parse(localStorage.getItem('rebas_lineup_locks'));
        // Locking a present bench player makes them start in that slot.
        out.bench=[...presentPlayersSet].find(n=>getFullAgg().players.some(p=>p.name===n)&&!replaced.items.some(i=>i.player.name===n))||null;
        if(out.bench){setLineupLock(out.bench,9);out.benchSlot9=calculateRecommendedLineup(getFullAgg().players).items[8].player.name;}
        // A lock beyond the lineup length is reported, not applied.
        setLineupLock('簡承均',11);
        out.ignored=calculateRecommendedLineup(getFullAgg().players).model.ignoredLocks.join('|');
        // B10: only 9 hitters present in a 10/11-slot format, and the last slot locked: reported, never a crash.
        clearLineupLocks();
        const savedPresent=new Set(presentPlayersSet);selectAllAttendance();
        const inAgg=[...presentPlayersSet].filter(n=>getFullAgg().players.some(p=>p.name===n));
        inAgg.slice(9).forEach(n=>toggleAttendancePlayer(n));
        const nine=calculateRecommendedLineup(getFullAgg().players).items.map(i=>i.player.name);
        const lastSlot=isDhEnabled?11:10;
        setLineupLock(nine[3],lastSlot);
        try{const r=calculateRecommendedLineup(getFullAgg().players);out.nine={len:r.items.length,ignored:r.model.ignoredLocks.join('|'),slot:lastSlot,
          shown:(renderLineupAnalysis(getFullAgg()),/今天 9 個人，先排 9 棒，再來 \d 個就排滿/.test(document.getElementById('luBoard').textContent)&&document.querySelectorAll('#luBoard .lu-row').length===9)};}catch(e){out.nine={error:String(e)};}
        clearLineupLocks();
        for(const n of [...presentPlayersSet])if(!savedPresent.has(n))toggleAttendancePlayer(n);
        for(const n of savedPresent)if(!presentPlayersSet.has(n))toggleAttendancePlayer(n);
        clearLineupLocks();
        const cleared=calculateRecommendedLineup(getFullAgg().players);
        out.clearedRuns=cleared.model.runs;out.clearedLocked=cleared.model.lockedSlots.length;out.costAfterClear=!!document.getElementById('lineupLockCost');
        return out;
      });
      assert.equal(lock.second,'簡承均');
      assert.equal(lock.select,'2');
      assert.ok(lock.role.includes('🔒') && lock.row.includes('🔒') && lock.reason.includes('教練鎖定第 2 棒'));
      assert.ok(Math.abs(lock.freeRunsAfter-lock.freeRuns)<1e-9 && lock.lockedRuns<=lock.freeRuns+1e-9);
      assert.ok(lock.cost.includes('不鎖定'));
      assert.equal(lock.replacedSecond,'盧宣嘉');
      assert.deepEqual(lock.stored,{'盧宣嘉':2});
      if(lock.bench) assert.equal(lock.benchSlot9,lock.bench);
      assert.ok(lock.ignored.includes('簡承均') && lock.ignored.includes('11'));
      assert.ok(!lock.nine.error, `B10 crash: ${lock.nine.error}`);
      assert.equal(lock.nine.len,9);
      assert.ok(lock.nine.ignored.includes('只排得出 9 棒') && lock.nine.ignored.includes(`第 ${lock.nine.slot} 棒`), lock.nine.ignored);
      assert.ok(lock.nine.shown,'the page renders and explains the short lineup');
      assert.ok(Math.abs(lock.clearedRuns-lock.freeRuns)<1e-9 && lock.clearedLocked===0 && !lock.costAfterClear);
      report[`${width}-lock`]={freeRuns:lock.freeRuns,lockedRuns:lock.lockedRuns,cost:lock.freeRuns-lock.lockedRuns};
      // Bench attendance changes refresh the lock controls without changing the starting lineup or score.
      const benchAttendance=await page.evaluate(()=>{
        const saved=new Set(presentPlayersSet);selectAllAttendance();
        const before=calculateRecommendedLineup(getFullAgg().players);
        const names=before.items.map(i=>i.player.name);
        const bench=before.model.present.find(n=>!names.includes(n));
        const listed=()=>!!document.querySelector(`[data-lock-name="${CSS.escape(bench)}"]`);
        const initial=listed();toggleAttendancePlayer(bench);
        const removed=calculateRecommendedLineup(getFullAgg().players);
        const afterRemove=listed();toggleAttendancePlayer(bench);
        const added=calculateRecommendedLineup(getFullAgg().players);
        const afterAdd=listed();
        for(const name of [...presentPlayersSet])if(!saved.has(name))toggleAttendancePlayer(name);
        return {bench,initial,afterRemove,afterAdd,names,removed:removed.items.map(i=>i.player.name),added:added.items.map(i=>i.player.name),runs:[before.model.runs,removed.model.runs,added.model.runs]};
      });
      assert.ok(benchAttendance.bench&&benchAttendance.initial,'present bench player has a lock control');
      assert.equal(benchAttendance.afterRemove,false,'absent bench player disappears');
      assert.equal(benchAttendance.afterAdd,true,'returning bench player reappears');
      assert.deepEqual(benchAttendance.removed,benchAttendance.names);
      assert.deepEqual(benchAttendance.added,benchAttendance.names);
      assert.ok(benchAttendance.runs.every(v=>Math.abs(v-benchAttendance.runs[0])<1e-9),'recommendation score unchanged');
      // DH format: 11 hitters, one designated hitter.
      const dh=await page.evaluate(()=>{setDhRule(true);const r=calculateRecommendedLineup(getFullAgg().players);const out={n:r.items.length,dh:r.items.filter(i=>i.posInfo.isDh).length,rows:document.querySelectorAll('#recommendedLineupBody tr').length};setDhRule(false);return out;});
      assert.deepEqual(dh,{n:11,dh:1,rows:11});
      await page.evaluate(()=>{document.getElementById('luAll').open=true;}); // the full table and the model summary live in this box (WO-29)
      await page.locator('#lineupModelSummary').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,`${width}-LineupModel.png`)});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'page must not overflow');
      assert.deepEqual(errors,[]);
      assert.deepEqual(await page.evaluate(()=>window.__previewWrites),[]);
      report[width]={runs:rec.runs,legacy:rec.legacy,book:rec.book,random:rec.random,innings:rec.innings,order:rec.names};
      await page.close();
    }
    fs.writeFileSync(path.join(output,'lineup-report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({passed:true,viewports:Object.keys(report).filter(k=>!k.endsWith('-lock')).length,output}));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
