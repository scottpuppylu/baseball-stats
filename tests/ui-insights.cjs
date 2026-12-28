// Isolated preview only: checks the read-only insight layer (game log, sample notes, post-game image).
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
      const page=await browser.newPage({viewport:{width,height},hasTouch:width<768,acceptDownloads:true});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
      await page.goto(url);
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('rebas_all_games')||'[]').length>0);
      // First visit (empty cache): scorebook games must already count, not only after a second load.
      await page.waitForFunction(()=>allLogs.some(l=>String(l.id).startsWith('log_game_')));
      assert.ok(await page.evaluate(()=>window.allGames===allGames && window.allLogs===allLogs),'window copies stay live');
      const firstVisitPa=await page.evaluate(()=>getFullAgg().players.reduce((s,p)=>s+p.pa,0));
      // A returning visitor: scorebook games are cached before the logs are rebuilt.
      await page.reload();
      await page.waitForFunction(()=>window.teamInsights && allLogs.some(l=>String(l.id).startsWith('log_game_')));
      assert.equal(await page.evaluate(()=>getFullAgg().players.reduce((s,p)=>s+p.pa,0)),firstVisitPa,'first and returning visits show the same totals');
      const players=await page.evaluate(()=>{
        document.getElementById('filterStartDate').value='';
        document.getElementById('filterEndDate').value='';
        renderAll();
        switchMainTab('tabProfile');
        const agg=getAnalysisAgg();
        return agg.players.map(p=>{
          selectedPlayerName=p.name;
          renderPlayerProfile(agg);
          const games=teamInsights.playerGames(p.name);
          return {name:p.name,pa:p.pa,ops:p.ops.toFixed(3),
            logPa:games.reduce((s,g)=>s+g.stats.pa,0),lastOps:games.at(-1)?.careerToDate.ops.toFixed(3) ?? '0.000', /* R72 (WO-25 G2a item 5b): toDate is single games only; careerToDate keeps the summary rows the profile OPS includes */
            rows:document.querySelectorAll('#insightGameLogSection tbody tr').length,games:games.length,
            gameDates:games.filter(g=>!g.summary).map(g=>g.date),
            note:document.getElementById('insightSampleNote').textContent.trim().length>0};
        });
      });
      for(const p of players) {
        assert.equal(p.logPa,p.pa,`${p.name}: game log PA equals profile PA`);
        if(p.pa>0) assert.equal(p.lastOps,p.ops,`${p.name}: cumulative OPS ends at profile OPS`);
        assert.equal(p.rows,p.games,`${p.name}: one table row per game`);
        assert.equal(p.note,p.pa<20,`${p.name}: sample note only under 20 PA`);
      }
      // Two scorebook games on 2026-09-19 must stay separate.
      assert.ok(players.some(p=>p.gameDates.filter(d=>d==='2026-09-19').length===2));
      // The game log follows the date filter through the normal renderAll path.
      const filtered=await page.evaluate(()=>{
        document.getElementById('filterStartDate').value='2026-09-19';
        document.getElementById('filterEndDate').value='2026-09-19';
        document.getElementById('filterEndDate').dispatchEvent(new Event('change'));
        selectedPlayerName='簡承均';
        renderPlayerProfile(getAnalysisAgg());
        return [...document.querySelectorAll('#insightGameLogSection tbody tr td:first-child')].map(td=>td.textContent.trim());
      });
      assert.deepEqual(filtered,['2026-09-19','2026-09-19']);
      const compare=await page.evaluate(()=>{
        document.getElementById('filterStartDate').value='';
        document.getElementById('filterEndDate').value='';
        renderAll();
        switchMainTab('tabCompare');
        const agg=getFullAgg();
        const small=agg.players.find(p=>p.pa>0&&p.pa<20), big=agg.players.filter(p=>p.pa>=20);
        comparePlayerAName=small.name; comparePlayerBName=big[0].name; renderComparison(agg);
        const one=document.getElementById('insightCompareSampleNote').textContent;
        comparePlayerAName=big[0].name; comparePlayerBName=big[1].name; renderComparison(agg);
        return {one:one.includes(small.name)&&!one.includes(big[0].name),none:document.getElementById('insightCompareSampleNote').textContent.trim()===''};
      });
      assert.deepEqual(compare,{one:true,none:true});
      // Head-to-head game log on the compare page: every pair adds up to each player's own totals.
      const h2h=await page.evaluate(()=>{
        const agg=getFullAgg();
        const names=agg.players.filter(p=>p.pa>0).map(p=>p.name);
        const pairs=names.slice(1).map(n=>[names[0],n]).concat([[names[1],names[2]]]);
        const out=pairs.map(([a,b])=>{
          comparePlayerAName=a;comparePlayerBName=b;renderComparison(agg);
          const section=document.getElementById('insightCompareGameLogSection');
          const ga=teamInsights.playerGames(a),gb=teamInsights.playerGames(b);
          const keys=new Set([...ga,...gb].map(g=>g.key));
          const kb=new Set(gb.filter(g=>!g.summary).map(g=>g.key));
          const shared=ga.filter(g=>!g.summary&&kb.has(g.key));
          const sum=offset=>[...section.querySelectorAll('tbody tr')].reduce((s,tr)=>{
            const td=tr.querySelectorAll('td');
            // "未出賽" collapses a player's five cells into one.
            const cells=[...td].slice(2);
            const first=offset===0?cells[0]:(cells[0].colSpan>1?cells[1]:cells[5]);
            // R72 WO-28 G3 (D-04): the H/AB cell now reads 「安打／打數」 with a full-width slash.
            const m=first&&first.textContent.match(/^(\d+)[-／](\d+)$/);
            return m?{h:s.h+Number(m[1]),ab:s.ab+Number(m[2])}:s;
          },{h:0,ab:0});
          const pa=agg.players.find(p=>p.name===a),pb=agg.players.find(p=>p.name===b);
          const cards=[...section.querySelectorAll('[data-h2h-card]')].map(c=>c.textContent);
          const fa=teamInsights.form(ga);
          return {a,b,rows:section.querySelectorAll('tbody tr').length,keys:keys.size,
            sharedText:section.querySelector('[data-h2h-shared]').textContent.includes(`同場出賽 ${shared.length} 場`),
            sumA:sum(0),sumB:sum(1),totA:{h:pa.h,ab:pa.ab},totB:{h:pb.h,ab:pb.ab},
            cardOps:!fa.recent||cards[0].includes(`OPS ${fa.recent.ops.toFixed(3).replace(/^0\./,'.')}`),
            hot:section.querySelectorAll('[data-h2h-card] .text-emerald-300').length<=1,
            svg:section.querySelectorAll('svg polyline').length};
        });
        comparePlayerAName=names[0];comparePlayerBName=names[0];renderComparison(agg);
        const same=document.getElementById('insightCompareGameLogSection').textContent.includes('請在上方選擇兩位不同的球員');
        comparePlayerAName=names[0];comparePlayerBName=names[1];renderComparison(agg);
        document.getElementById('insightCompareGameLogSection').scrollIntoView();
        return {out,same,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};
      });
      for(const r of h2h.out) {
        assert.equal(r.rows,r.keys,`${r.a} vs ${r.b}: one row per game either played`);
        assert.ok(r.sharedText,`${r.a} vs ${r.b}: shared game count`);
        assert.deepEqual(r.sumA,r.totA,`${r.a}: H-AB cells add up to the profile totals`);
        assert.deepEqual(r.sumB,r.totB,`${r.b}: H-AB cells add up to the profile totals`);
        assert.ok(r.cardOps,`${r.a}: recent OPS matches the profile game log`);
        assert.ok(r.hot,'at most one player is marked hotter');
      }
      assert.ok(h2h.out.some(r=>r.svg===2),'dual OPS trend draws both players');
      assert.ok(h2h.same,'same player twice asks for two players');
      assert.ok(!h2h.overflow,'compare page must not overflow');
      await page.screenshot({path:path.join(output,`${width}-CompareGameLog.png`)});
      // Streaks, single-game highs and career milestones on the profile game log.
      const recs=await page.evaluate(()=>{
        document.getElementById('filterStartDate').value='';document.getElementById('filterEndDate').value='';renderAll();
        const agg=getAnalysisAgg();
        return agg.players.filter(p=>p.pa>0).map(p=>{
          selectedPlayerName=p.name;renderPlayerProfile(agg);
          const section=document.getElementById('insightGameLogSection');
          const games=teamInsights.playerGames(p.name);
          const single=games.filter(g=>!g.summary);
          // Independent hitting streak: games with an at-bat, counted back from the latest.
          let hit=0;for(const g of single.slice().reverse()){if(g.stats.ab===0)continue;if(g.stats.h>0)hit++;else break;}
          const career=teamInsights.playerGames(p.name,allLogs);
          const marks=teamInsights.milestones(career).filter(m=>m.kind==='hr');
          const gameHr=career.filter(g=>!g.summary).reduce((s,g)=>s+g.stats.hr,0);
          const totalHr=career.reduce((s,g)=>s+g.stats.hr,0);
          const cells=section.querySelector('[data-records]');
          const badges=section.querySelectorAll('[data-milestone]').length;
          const inRange=new Set(games.map(g=>g.key));
          const expectedBadges=teamInsights.milestones(career).filter(m=>inRange.has(m.key)).length;
          return {name:p.name,hit,shown:cells?cells.textContent.includes(`連續安打${hit} 場`)||cells.querySelector('[data-streaks] b').textContent===String(hit):single.length===0,
            hrMarks:marks.length,gameHr,consecutive:marks.every((m,i)=>i===0||m.n===marks[i-1].n+1),lastN:marks.length?marks.at(-1).n:0,totalHr,
            badges,expectedBadges,highs:!cells||cells.textContent.includes('本期單場最佳')};
        });
      });
      for(const r of recs){
        assert.ok(r.shown,`${r.name}: current hitting streak shown (${r.hit})`);
        assert.equal(r.hrMarks,r.gameHr,`${r.name}: one milestone per home run hit in a game`);
        assert.ok(r.consecutive&&r.lastN<=r.totalHr,`${r.name}: home run numbers count up to the career total`);
        assert.equal(r.badges,r.expectedBadges,`${r.name}: milestone badges in the game table`);
        assert.ok(r.highs,`${r.name}: single-game highs card`);
      }
      assert.ok(recs.some(r=>r.hrMarks>0),'fixture has at least one game home run milestone');
      // Batting diagnostics 3.0: every mode renders from the same analysis, cards carry evidence and a plan.
      const diag=await page.evaluate(()=>{
        switchMainTab('tabProfile');
        const agg=getAnalysisAgg();
        const {results}=PlayerDiagnostics.analyze(agg,null); // R72 (WO-24 G2): the batted-ball hit rates left with the expected stats
        const select=document.getElementById('diagFilterMode');
        const modes={};
        for(const o of select.options){
          select.value=o.value;select.dispatchEvent(new Event('change'));
          const cards=[...document.querySelectorAll('#diagnosticsCardsContainer [data-diag-card]')];
          modes[o.value]={names:cards.map(c=>c.dataset.diagCard),
            plans:cards.every(c=>c.querySelector('[data-diag-issue]')?c.querySelectorAll('[data-diag-plan]').length>=1:!c.querySelector('[data-diag-plan]')),
            bars:cards.every(c=>c.querySelectorAll('[data-diag-scores] > .fl-diag-row').length===StatsCore.RADAR_AXES.length)}; // R72 (WO-25 G2a item 20): bars follow RADAR_AXES (5→4); WO-47: the strikeout split now shows from the first strikeout and is not one of them
        }
        const expect=key=>results.filter({all:()=>true,urgent:r=>r.issues.some(x=>x.severity>=2),contact:r=>r.groups.includes('contact'),
          trajectory:r=>r.groups.includes('trajectory'),power:r=>r.groups.includes('power')}[key]).map(r=>r.name).sort();
        const sevSorted=modes.all.names.map(n=>results.find(r=>r.name===n).severity).every((v,i,a)=>i===0||a[i-1]>=v);
        select.value='all';select.dispatchEvent(new Event('change'));
        const strengthShown=results.filter(r=>r.strengths.length).every(r=>document.querySelector(`[data-diag-card="${CSS.escape(r.name)}"] [data-diag-strength]`));
        const issueShown=results.every(r=>document.querySelectorAll(`[data-diag-card="${CSS.escape(r.name)}"] [data-diag-issue]`).length===r.issues.length);
        const text=document.getElementById('diagnosticsCardsContainer').textContent;
        select.value='single';select.dispatchEvent(new Event('change'));
        return {modes,expect:Object.fromEntries(['all','urgent','contact','trajectory','power'].map(k=>[k,expect(k)])),sevSorted,strengthShown,issueShown,
          noPitchClaims:!/追打|壞球|球路/.test(text),guide:!!document.querySelector('#diagnosticsGuide [data-diag-guide]'),
          single:modes.single.names,selected:selectedPlayerName,players:agg.players.filter(p=>p.pa>0).length};
      });
      assert.deepEqual(diag.single,[diag.selected],'single mode shows the selected player');
      assert.equal(diag.modes.all.names.length,diag.players,'all mode lists every player with a plate appearance');
      for(const [k,names] of Object.entries(diag.expect)) assert.deepEqual([...diag.modes[k].names].sort(),names,`${k} mode lists the matching players`);
      assert.ok(Object.values(diag.modes).every(m=>m.plans&&m.bars),'every card with an observed weakness has a plan, the others say why not, and all have their bars');
      assert.ok(diag.sevSorted,'all mode is ordered by urgency');
      assert.ok(diag.strengthShown,'strengths are shown (they were computed but never rendered before)');
      assert.ok(diag.issueShown,'every issue is shown with its evidence');
      assert.ok(diag.noPitchClaims,'no claims about pitch locations the scorebook does not record');
      assert.ok(diag.guide,'reading guide present');
      // The avatar opens that player's profile and the panel follows.
      const other=diag.modes.all.names.find(n=>n!==diag.selected);
      await page.evaluate(()=>{const s=document.getElementById('diagFilterMode');s.value='all';s.dispatchEvent(new Event('change'));});
      await page.locator(`#diagnosticsCardsContainer [data-diag-player="${other}"]`).click();
      assert.equal(await page.evaluate(()=>selectedPlayerName),other);
      await page.evaluate(()=>{const s=document.getElementById('diagFilterMode');s.value='single';s.dispatchEvent(new Event('change'));});
      assert.deepEqual(await page.locator('#diagnosticsCardsContainer [data-diag-card]').evaluateAll(c=>c.map(x=>x.dataset.diagCard)),[other]);
      await page.locator('#diagnosticsCardsContainer').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,`${width}-Diagnostics.png`)});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'diagnostics must not overflow');

      // The post-game image lists the milestones reached in that game.
      const imageRecords=await page.evaluate(()=>allGames.map(g=>{
        const rows=teamInsights.gameSummary(g).rows;
        const rec=teamInsights.gameRecords(g,rows);
        const hrRows=rows.filter(r=>r.hr>0&&!isGuestPlayerName(r.name)).length;
        return {id:g.id,marks:rec.marks,hrRows,hrMarks:rec.marks.filter(m=>m.includes('全壘打')).length,hrTotal:rows.filter(r=>!isGuestPlayerName(r.name)).reduce((s,r)=>s+r.hr,0)};
      }));
      for(const g of imageRecords) assert.equal(g.hrMarks,g.hrTotal,`${g.id}: every team home run in the game is a numbered milestone`);
      assert.ok(imageRecords.some(g=>g.marks.length),'some game shows milestones on its image');

      // Attendance on the overview page.
      const att=await page.evaluate(()=>{
        switchMainTab('tabOverview');renderAll();
        const section=document.getElementById('insightAttendanceSection');
        const a=teamInsights.attendance();
        const finished=allGames.filter(g=>g.status!=='in_progress');
        // Manually logged games (no scorebook id) also count; a player appears in them with a plate appearance.
        const manual=new Map();
        for(const l of getFilteredLogs()){
          if(/總數據|彙總|總計|總結/.test(l.tag||'')||!(Number(l.pa)>0)||l.gameId||/^log_(game|auto)_/.test(l.id))continue;
          const k=`${l.date}|${l.tag||''}`;
          if(!manual.has(k))manual.set(k,new Set());
          manual.get(k).add(l.name);
        }
        const check=a.rows.map(r=>{
          const expected=finished.filter(g=>getGameAllBatters(g).includes(r.name)).length+[...manual.values()].filter(set=>set.has(r.name)).length;
          return {name:r.name,ok:r.played===expected&&r.start+r.sub<=r.played&&r.since<=a.games};
        });
        const rows=section.querySelectorAll('[data-attendance] tbody tr').length;
        document.getElementById('filterStartDate').value='2026-09-19';document.getElementById('filterEndDate').value='2026-09-19';
        document.getElementById('filterEndDate').dispatchEvent(new Event('change'));
        const narrowed=teamInsights.attendance().games;
        const header=document.getElementById('insightAttendanceSection').textContent.includes('共 2 場');
        document.getElementById('filterStartDate').value='';document.getElementById('filterEndDate').value='';renderAll();
        return {games:a.games,finished:finished.length+manual.size,rows,roster:a.rows.length,check,narrowed,header,
          sorted:a.rows.every((r,i)=>i===0||a.rows[i-1].played>=r.played),
          noGuests:a.rows.every(r=>!isGuestPlayerName(r.name)),
          after:section.previousElementSibling===document.getElementById('summaryTableBody').closest('section')};
      });
      assert.equal(att.games,att.finished,'every finished scorebook game counts once');
      assert.equal(att.rows,att.roster,'one row per team member');
      for(const c of att.check) assert.ok(c.ok,`${c.name}: games played match the lineups`);
      assert.deepEqual([att.narrowed,att.header],[2,true],'attendance follows the date range');
      assert.ok(att.sorted&&att.noGuests&&att.after,'sorted, team members only, below the summary table');
      await page.locator('#insightAttendanceSection').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,`${width}-Attendance.png`)});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'overview must not overflow');

      // Team game log and player form board on the analytics page.
      const team=await page.evaluate(()=>{
        switchMainTab('tabAnalytics');
        renderAll();
        const section=document.getElementById('insightTeamGameLogSection');
        const agg=getAnalysisAgg();
        const names=new Set(agg.players.map(p=>p.name));
        const summary=t=>/總數據|彙總|總計|總結/.test(String(t||''));
        const logs=getFilteredLogs().filter(l=>names.has(l.name)&&!summary(l.tag));
        const t=logs.reduce((s,l)=>{for(const k of ['pa','ab','h','h2','h3','hr','bb','sf'])s[k]+=Number(l[k])||0;return s;},{pa:0,ab:0,h:0,h2:0,h3:0,hr:0,bb:0,sf:0});
        const tb=t.h+t.h2+2*t.h3+3*t.hr;
        const ops=(t.h+t.bb)/(t.ab+t.bb+t.sf)+tb/t.ab;
        const cells=[...section.querySelectorAll('[data-team-log] tbody tr')].map(tr=>tr.querySelectorAll('td')[5].textContent.split('-').map(Number));
        const games=teamInsights.teamGames(names);
        const scored=games.filter(g=>g.game&&g.game.finalScore&&(g.game.finalScore.us||0)+(g.game.finalScore.opp||0)>0);
        const wins=scored.filter(g=>g.game.finalScore.us>g.game.finalScore.opp).length;
        const board=[...section.querySelectorAll('[data-form-board] tbody tr')].map(tr=>tr.querySelector('[data-insight-player]').dataset.insightPlayer);
        const expectedBoard=agg.players.filter(p=>teamInsights.playerGames(p.name).some(g=>!g.summary)).length;
        const order=teamInsights.formBoard(agg);
        const sorted=order.every((p,i)=>i===0||order[i-1].comparable>p.comparable||(order[i-1].comparable===p.comparable&&order[i-1].diff>=p.diff));
        return {rows:cells.length,keys:new Set(logs.filter(l=>Number(l.pa)>0).map(l=>l.gameId||(String(l.id).match(/^log_(?:game|auto)_(.+)_[^_]+$/)||[])[1]||`${l.date}|${l.tag||''}`)).size,
          h:cells.reduce((s,c)=>s+c[0],0),ab:cells.reduce((s,c)=>s+c[1],0),t,
          seasonOps:section.querySelector('[data-team-season]').textContent.includes(`OPS ${ops.toFixed(3).replace(/^0\./,'.')}`),
          record:scored.length?section.querySelector('[data-team-season]').textContent.includes(`${wins} 勝`):!section.querySelector('[data-team-season]').textContent.includes('戰績'),
          noFakeTies:![...section.querySelectorAll('[data-team-log] tbody tr')].some(tr=>tr.textContent.includes('0:0')),
          board:board.length,expectedBoard,sorted,first:board[0],
          after:section.previousElementSibling===document.querySelector('#panelAnalytics > section'),
          overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};
      });
      assert.equal(team.rows,team.keys,'one team row per single game');
      assert.deepEqual([team.h,team.ab],[team.t.h,team.t.ab],'team H-AB rows add up to the period totals');
      assert.ok(team.seasonOps,'team period OPS matches an independent calculation');
      assert.ok(team.record,'record shown only from recorded scores');
      assert.ok(team.noFakeTies,'unrecorded 0:0 finals are not shown as ties');
      assert.equal(team.board,team.expectedBoard,'form board lists every player with a single game');
      assert.ok(team.sorted,'form board sorted: comparable first, biggest rise first');
      assert.ok(team.after,'section sits right after the quadrant and custom charts');
      assert.ok(!team.overflow,'analytics page must not overflow');
      await page.locator('#insightTeamGameLogSection').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,`${width}-AnalyticsGameLog.png`)});
      // A name opens that player's profile and game log.
      await page.evaluate(()=>document.querySelectorAll('#insightTeamGameLogSection details.fl-all').forEach(d=>{d.open=true;}));
      await page.locator(`#insightTeamGameLogSection [data-insight-player="${team.first}"]`).click();
      assert.ok(await page.locator('#panelProfile').isVisible(),'name opens the profile');
      assert.match(await page.locator('#insightGameLogSection h3').textContent(),new RegExp(team.first));
      // The "exclude 簡承均" setting applies here like the rest of the analytics page.
      const excluded=await page.evaluate(()=>{
        if(includeChien) toggleChienFilter();
        switchMainTab('tabAnalytics');renderAll();
        const names=[...document.querySelectorAll('#insightTeamGameLogSection [data-insight-player]')].map(b=>b.dataset.insightPlayer);
        toggleChienFilter();renderAll();
        return {without:!names.includes('簡承均'),back:[...document.querySelectorAll('#insightTeamGameLogSection [data-insight-player]')].some(b=>b.dataset.insightPlayer==='簡承均')};
      });
      assert.deepEqual(excluded,{without:true,back:true},'form board follows the 簡承均 setting');
      // B8-3：舊場記覆盤（#panelGames「更多 → 賽後圖」）已刪；改走賽事頁新版覆盤（review-v2）這場的「賽後圖」鍵。
      await page.evaluate(()=>switchMainTab('tabGames'));
      await page.waitForFunction(()=>window.reviewV2&&document.querySelector('.v2r[data-v2r]'));
      await page.evaluate(()=>{window.reviewV2.ui.id='game_20260920_4922';window.reviewV2.redraw();});
      await page.locator('.v2r [data-r="image"]').click();
      await page.waitForSelector('#insightImageModal img');
      const image=await page.evaluate(()=>{const img=document.querySelector('#insightImageModal img');return {w:img.naturalWidth,h:img.naturalHeight};});
      assert.deepEqual(image,{w:1080,h:1920},'an Instagram story (9:16)');
      // Instagram covers the top (avatar, name, progress bar) and the bottom (reply bar): every text and the badge stay
      // inside teamInsights.SAFE (just clear of both), for a normal game and for an 18-batter one (which scales down instead of losing rows).
      const safe=await page.evaluate(()=>{
        const proto=CanvasRenderingContext2D.prototype,fill=proto.fillText,draw=proto.drawImage;
        const marks=[];
        proto.fillText=function(t,x,y,...rest){const m=this.getTransform();marks.push({t:String(t),y:m.d*y+m.f});return fill.call(this,t,x,y,...rest);};
        proto.drawImage=function(img,...rest){if(String(img.src||'').includes('logo')){const m=this.getTransform();marks.push({t:'logo',y:m.d*rest[1]+m.f});}return draw.call(this,img,...rest);};
        const game=allGames.find(g=>g.id==='game_20260920_4922');
        const big=JSON.parse(JSON.stringify(game));
        const inn=big.innings.find(i=>(i.plateAppearances||[]).length);
        for(let i=0;i<18;i++) inn.plateAppearances.push({batterName:'測試'+i,slot:i+1,result:['1H','2H','HR','BB','K','GO'][i%6]});
        const out=[game,big].map(g=>{
          marks.length=0;
          const cv=teamInsights.drawGameImage(g),rows=teamInsights.gameSummary(g).rows,texts=marks.filter(m=>m.t!=='logo');
          return {w:cv.width,h:cv.height,min:Math.min(...texts.map(m=>m.y)),max:Math.max(...texts.map(m=>m.y)),logo:marks.find(m=>m.t==='logo'),
            names:rows.every(r=>texts.some(m=>m.t.startsWith(r.name))),columns:['打席','打數','安打','長打','保送','三振','全隊打擊率'].every(c=>texts.some(m=>m.t===c))};
        });
        proto.fillText=fill;proto.drawImage=draw;
        return {out,zone:teamInsights.SAFE};
      });
      // WO-43 (PO-402): the image is rearranged, not cut. What the cells and numbers say gives back every fact the page holds.
      const facts=await page.evaluate(()=>{
        const proto=CanvasRenderingContext2D.prototype,fill=proto.fillText,wrong=[];let marks=[];
        proto.fillText=function(t,x,y,...rest){const m=this.getTransform();marks.push({t:String(t),x:m.a*x+m.e,y:m.d*y+m.f});return fill.call(this,t,x,y,...rest);};
        for(const g of allGames){
          marks=[];teamInsights.drawGameImage(g);
          const s=teamInsights.gameSummary(g),rec=teamInsights.gameRecords(g,s.rows),mvp=teamInsights.gameMvp(g,s.rows),all=marks.map(m=>m.t),scored=isGameScoreRecorded(g);
          const need=(ok,what)=>{if(!ok) wrong.push(g.id+' '+what);},total=f=>s.rows.reduce((a,r)=>a+f(r),0),long=r=>r.h2+r.h3+r.hr;
          const top=marks.find(m=>m.t==='每個打席').y,used=new Set();
          for(const r of s.rows){
            const at=marks.find(m=>m.y>top&&m.t===r.name&&!used.has(m.y));if(!at){need(false,r.name);continue;}used.add(at.y);
            const line=marks.filter(m=>m!==at&&Math.abs(m.y-at.y)<14&&m.t!=='★').sort((a,b)=>a.x-b.x).map(m=>m.t),count=(...w)=>line.filter(t=>w.includes(t)).length;
            const cells=line.filter(t=>/^[^0-9]+$/.test(t)&&t!=='替'),nums=line.slice(1).filter(t=>/^\d+$/.test(t));
            need(line[0]===String(r.isSub?'替':r.slot),'order '+r.name);
            need(cells.length===r.pa&&count('二安','三安','全壘打')===long(r)&&count('全壘打')===r.hr&&count('保送')===r.bb&&count('三振')===r.k&&count('一安','二安','三安','全壘打')===r.h,'cells '+r.name);
            need(nums[0]===String(r.ab)&&nums[1]===String(r.h),'numbers '+r.name);
            const runs=[rec.hitStreaks,rec.onBaseStreaks].map(l=>l.find(t=>t.startsWith(r.name+' '))).filter(Boolean).map(t=>t.slice(r.name.length+1));
            need(JSON.stringify(line.filter(t=>/ 場$/.test(t)))===JSON.stringify(runs),'streaks '+r.name);
          }
          for(const v of [total(r=>r.pa),total(r=>r.ab),total(r=>r.h),total(long),total(r=>r.bb),total(r=>r.k)]) need(all.includes(String(v)),'total '+v);
          for(const t of rec.marks) need(all.includes(t),t);
          need(scored?all.includes(String(+g.finalScore.us))&&all.includes(String(+g.finalScore.opp))&&all.includes('終場'):all.includes('這場比分待確認'),'score');
          if(g.ourRole) need(all.includes('先攻')&&all.includes('後攻'),'roles');
          if(mvp){
            for(const [v,label] of teamInsights.mvpCounts(mvp.actual)) need(all.includes(label)&&all.includes(String(v)),'best '+label);
            for(const t of mvp.tags) need(all.join('、').includes(t)||/^連續 /.test(t)||t==='擊出全壘打'||rec.marks.includes(mvp.name+' '+t),'reason '+t);
          }
        }
        proto.fillText=fill;return {wrong,games:allGames.length};
      });
      assert.ok(facts.games>0);assert.deepEqual(facts.wrong,[],'every fact of every game is on the image');
      // PO-395: the image wears the page's look, and the two looks are different pictures with the same words.
      const looks=await page.evaluate(()=>{const g=allGames.find(x=>x.id==='game_20260920_4922'),proto=CanvasRenderingContext2D.prototype,fill=proto.fillText;const of=look=>{const t=[];proto.fillText=function(s,...r){t.push(String(s));return fill.call(this,s,...r);};const cv=teamInsights.drawGameImage(g,{look});proto.fillText=fill;return {px:[...cv.getContext('2d').getImageData(20,1900,1,1).data],t:t.filter(x=>!x.includes('數據中心')&&!x.startsWith('照片 ')).join('|')};};const a=of('star'),b=of('sky');return {same:a.t===b.t,differs:a.px.join()!==b.px.join(),look:teamInsights.artLook()===(document.documentElement.classList.contains('art-sky')?'sky':'star')};});
      assert.deepEqual(looks,{same:true,differs:true,look:true},'星空 and 藍天 carry the same words on different pictures');
      assert.ok(safe.zone.top>=150&&safe.zone.bottom<=1740,'the safe zone clears Instagram\'s avatar row and reply bar');
      for(const s of safe.out){
        assert.deepEqual([s.w,s.h],[1080,1920]);
        assert.ok(s.min>=safe.zone.top&&s.max<=safe.zone.bottom,`text stays in the story safe zone (${s.min}–${s.max})`);
        assert.ok(s.logo&&s.logo.y>=safe.zone.top,'the badge is drawn, below Instagram\'s avatar row');
        assert.ok(s.names&&s.columns,'every batter and every box-score column is on the image');
      }
      // MVP: independent recalculation, tie rules, no MVP without a positive contribution, and the best batter on the image.
      const mvp=await page.evaluate(()=>{
        // R72: the oracle used one all-season baseline and gave every game an MVP. G48: the baseline is that game's rows
        // plus logs dated before it (undated logs stay in); G49: no MVP when the score is not recorded; G114 A19: SF +0.15.
        // R72 (WO-24 G2, item 11 / A17a / G82 / ruling 9): the baseline is pre-game only (this game's rows out), read from
        // the analysis logs (exclude switch); with no pre-game data it is this game's own team average. No extra K
        // penalty; a DP costs 0.5 runs. Weights MLB 2013 (borrowed-mlb2013).
        const ev=l=>{const h=+l.h||0,h2=+l.h2||0,h3=+l.h3||0,hr=+l.hr||0;return 0.69*(+l.bb||0)+0.89*(h-h2-h3-hr)+1.27*h2+1.62*h3+2.10*hr;};
        const baseFor=(g,rows)=>{let num=0,pa=0;
          for(const l of getAnalysisLogs()){if(!(Number(l.pa)>0)||isGuestPlayerName(l.name))continue;if(l.gameId===g.id||(l.date&&!(String(l.date)<String(g.date))))continue;num+=ev(l);pa+=+l.pa;}
          if(pa) return num/pa;
          const tp=rows.reduce((a,r)=>a+r.pa,0);return tp?rows.reduce((a,r)=>a+ev(r),0)/tp:0;};
        const games=allGames.map(g=>{
          const recorded=isGameScoreRecorded(g);
          const rows=teamInsights.gameSummary(g).rows.filter(r=>r.pa>0&&!isGuestPlayerName(r.name));
          const base=baseFor(g,rows);
          const score=r=>(ev(r)-base*(r.pa-(r.sf||0)))/1.2+0.15*(r.sf||0)-0.5*(r.dp||0);
          const tb=r=>r.h+r.h2+2*r.h3+3*r.hr;
          const best=rows.slice().sort((a,b)=>score(b)-score(a)||tb(b)-tb(a)||b.h-a.h||a.k-b.k||(a.slot||99)-(b.slot||99))[0];
          const m=teamInsights.gameMvp(g,teamInsights.gameSummary(g).rows);
          return {expected:recorded&&best&&score(best)>0?best.name:null,got:m&&m.name,score:m?Math.abs(m.score-score(best)):0,tags:m?m.tags.length:0,line:m?/打數 \d+ 安打/.test(m.line):true,
            guest:m?!isGuestPlayerName(m.name):true};
        });
        // Nobody above average: no MVP.
        const flat=teamInsights.gameMvp(allGames[0],[{name:'測試甲',slot:1,pa:3,ab:3,h:0,h2:0,h3:0,hr:0,bb:0,k:2}]);
        // Photo-less MVP still gets a card; gold card border in the bottom-right corner of the image.
        // R72: was allGames[0]. Since G49 an unkept 0:0 gets no MVP, and every preview game is one; a copy flagged as a real
        // 0:0 (scoreTracked:true, as the live scorebook writes) keeps the card check.
        const mvpGame={...allGames[0],scoreTracked:true};
        if(!teamInsights.gameMvp(mvpGame,teamInsights.gameSummary(mvpGame).rows)) throw new Error('card check needs a game with an MVP');
        // WO-42 (PO-396): the gold card is gone; the best batter is a large name with the reasons, between the innings and the box score.
        const proto=CanvasRenderingContext2D.prototype,fill=proto.fillText,marks=[];
        proto.fillText=function(t,x,y,...rest){const m=this.getTransform();marks.push({t:String(t),y:m.d*y+m.f,size:m.d*parseFloat(this.font.match(/([\d.]+)px/)[1])});return fill.call(this,t,x,y,...rest);};
        teamInsights.drawGameImage(mvpGame);proto.fillText=fill;
        const best=teamInsights.gameMvp(mvpGame,teamInsights.gameSummary(mvpGame).rows),mt=teamInsights.mvpText(best);
        const name=marks.filter(m=>m.t===best.name).sort((a,b)=>b.size-a.size)[0],header=marks.find(m=>m.t==='每個打席');
        const card={big:!!name&&!!header&&name.size>=header.size*1.6,above:!!name&&!!header&&name.y<header.y,line:teamInsights.mvpCounts(best.actual).every(([v,label])=>marks.some(m=>m.t===label)&&marks.some(m=>m.t===String(v))),rank:marks.some(m=>m.t===mt.rank),
          tags:best.tags.filter(t=>!/^連續 /.test(t)&&t!=='擊出全壘打').every(t=>marks.map(m=>m.t).join('').includes(t)),marked:marks.filter(m=>m.t==='★').length===Math.max(1,(best.tied||[]).length)};
        return {games,flat,card};
      });
      for(const g of mvp.games){
        assert.equal(g.got,g.expected,'MVP is the best game score (with the tie rules)');
        assert.ok(g.score<1e-9&&g.line&&g.guest,'MVP score, stat line, never a guest');
        if(g.got) assert.ok(g.tags>=1&&g.tags<=3,'one to three best-performance notes');
      }
      assert.equal(mvp.flat,null,'no MVP when nobody beats the team average');
      assert.deepEqual(mvp.card,{big:true,above:true,line:true,rank:true,tags:true,marked:true},'the best batter: a large name above the box score, the line, the rank, every reason, and the mark in the table');
      const summary=await page.evaluate(()=>{const s=teamInsights.gameSummary(allGames.find(g=>g.id==='game_20260920_4922'));return {pa:s.rows.reduce((a,r)=>a+r.pa,0),h:s.rows.reduce((a,r)=>a+r.h,0)};});
      // B8-3：覆盤打者表改看新版覆盤「打者」分頁（打者表現表沒有合計列：把每位打者的打席、安打加總）。
      const review=await page.evaluate(()=>{
        document.querySelector('.v2r [data-r="tab"][data-tab="batters"]').click();
        const rows=[...document.querySelectorAll('.v2r [role="region"][aria-label="打者表現"] tbody tr:not(.v2r-chips-row)')];
        return {pa:rows.reduce((a,tr)=>a+Number(tr.querySelectorAll('td')[0].textContent),0),h:rows.reduce((a,tr)=>a+Number(tr.querySelectorAll('td')[2].textContent),0)};
      });
      assert.deepEqual(summary,review,'image totals match the review box score');
      // 「下載圖片＋影片」：圖片先下載，接著在這台裝置上製作賽後影片，製作中的進度框（z-90）蓋住整頁。
      // WO-05B8 CI：慢的機器上影片做得比較久，要等影片也下載、進度框收起，才去點下面的頁面。
      const videoDownload=page.waitForEvent('download',{predicate:d=>/_賽後影片\.(mp4|webm)$/.test(d.suggestedFilename()),timeout:240000});
      const [download]=await Promise.all([page.waitForEvent('download',{predicate:d=>/\.png$/.test(d.suggestedFilename())}),page.click('[data-insight="download"]')]);
      assert.match(download.suggestedFilename(),/^淡江航太系壘_2026-09-20_vs_.+\.png$/);
      assert.match((await videoDownload).suggestedFilename(),/^淡江航太系壘_2026-09-20_vs_.+_賽後影片\.(mp4|webm)$/,'the game video comes with the image');
      await page.waitForFunction(()=>!document.querySelector('.gv-bar'),null,{timeout:30000});
      await page.screenshot({path:path.join(output,`${width}-PostGameImage.png`)});
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#insightImageModal').count(),0);
      // B8-3：新版覆盤編輯 sheet 開著時不能出圖：賽後圖鍵被 sheet 蓋住，點那個位置不會開圖；sheet 裡也沒有出圖鍵。
      await page.evaluate(()=>Promise.all([window.reviewV2.need('reviewV2Detail','review-v2/review-detail.js'),window.reviewV2.need('reviewV2Edit','review-v2/review-edit.js')]));
      await page.evaluate(()=>document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click());
      await page.locator('.v2r [data-r="pa"], .v2r [data-r="def"]').first().click();
      await page.waitForSelector('.v2r-sheet [data-r="edit"]',{state:'visible'});
      await page.locator('.v2r-sheet [data-r="edit"]').click();
      await page.waitForSelector('.v2r-sheet [data-r="save"]',{state:'visible'});
      const imageKey=await page.evaluate(()=>{const b=document.querySelector('.v2r [data-r="image"]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,covered:!b.contains(document.elementFromPoint(x,y)),inSheet:document.querySelectorAll('.v2r-sheet [data-r="image"], .v2r-sheet [data-insight-image]').length};});
      await page.mouse.click(imageKey.x,imageKey.y);
      await page.waitForTimeout(300);
      assert.deepEqual({covered:imageKey.covered,inSheet:imageKey.inSheet,modal:await page.locator('#insightImageModal').count()},{covered:true,inSheet:0,modal:0},'no image button while editing');
      await page.evaluate(()=>{window.reviewV2.sheet.close();return window.reviewV2Edit.idle();});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'page must not overflow');
      assert.deepEqual(errors,[]);
      assert.deepEqual(await page.evaluate(()=>window.__previewWrites),[]);
      // A saved manual log shows immediately (the write lands in preview memory only).
      // R72 (WO-25 G2a item 16, B05): the same id is counted once now; the second viewport re-used the first one's id, so each run gets its own id.
      const added=await page.evaluate(async()=>{
        const before=getFilteredLogs().length;
        const ok=await commitLogsToGitHub([...allLogs,{id:'log_qa_live_binding_'+Date.now(),date:'2026-10-10',tag:'QA',name:'簡承均',jersey:4,pa:1,ab:1,h:1,h1:1,h2:0,h3:0,hr:0,bb:0,sf:0,k:0}],'qa: live binding');
        return {ok,delta:getFilteredLogs().length-before,status:document.getElementById('syncStatusBadge').textContent};
      });
      assert.deepEqual({ok:added.ok,delta:added.delta},{ok:true,delta:1},`manual log appears without reload (${added.status})`);
      report[width]={players:players.length,passed:true};
      await page.close();
    }
    fs.writeFileSync(path.join(output,'insights-report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({passed:true,viewports:Object.keys(report).length,output}));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
