// Isolated preview only: phone comfort on every page — finger-sized targets, no iOS input zoom, no text under
// 11px, no sideways overflow, section jump bar, back-to-top, a pinned name column on wide tables, and no
// re-render loop. Desktop must not show the phone-only controls.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');
const url=process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output=process.env.UI_QA_OUTPUT || path.join(os.tmpdir(),'baseball-ui-qa');
// B8-3（PO-51）：舊場記的 live／review／spray 子頁已刪；場記頁只剩新版開賽頁（tabScorebook），覆盤在賽事分析頁（tabGames 的 .v2r）。
const PAGES=[['Overview'],['Profile'],['Leaderboard'],['Analytics'],['Compare'],['Lineup'],['Scorebook'],['Games'],['Pitching'],['Records'],['Glossary']];
// Time-based animations only: a scroll-driven one (the page scene's drift) finishes only at the end of the page.
const settle=page=>page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect&&a.effect.getComputedTiming().endTime!==Infinity&&a.timeline===document.timeline).map(a=>a.finished.catch(()=>{}))));
const LONG=['Overview','Profile','Analytics','Compare','Lineup','Pitching','Records','Glossary'];
(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({headless:true,channel:'chrome',args:process.env.UI_NO_GPU?['--disable-gpu']:[]});
  const report={};
  try {
    for(const [width,height] of [[390,844],[360,740]]) {
      const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true});
      await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
      await context.addInitScript(require('./auto-confirm.cjs'));
      const page=await context.newPage();
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      await page.waitForFunction(()=>window.PlayerDiagnostics&&allLogs.some(l=>String(l.id).startsWith('log_game_')));
      const pages={}, heights={};
      for(const [tab,sub] of PAGES) {
        const name=tab+(sub?`-${sub}`:'');
        await page.evaluate(([t,s])=>{switchMainTab(`tab${t}`);if(s)switchScorebookSubTab(s);window.scrollTo(0,0);},[tab,sub]);
        if(tab==='Scorebook') await page.waitForFunction(()=>document.body.classList.contains('v2-setup-on')&&document.querySelector('.v2l-setup [data-act="su-start"]'));
        if(tab==='Games') await page.waitForFunction(()=>window.reviewV2&&document.querySelector('.v2r[data-v2r]'));
        await page.waitForTimeout(250);
        await settle(page); // page-reveal animations move and scale things; measure the settled layout
        const r=await page.evaluate(()=>{
          document.documentElement.classList.add('fl-full-layout'); // heights and text sizes need every section laid out
          const panel=document.querySelector('[id^=panel]:not(.hidden)');
          const shown=el=>{const s=getComputedStyle(el);if(s.display==='none'||s.visibility==='hidden')return false;const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&!el.closest('.hidden');};
          const targets=[...panel.querySelectorAll('button,a[href],select,input:not([type=hidden]),[onclick],[role=button],summary')].filter(shown)
            .filter(el=>el.type!=='checkbox'&&el.type!=='radio').filter(el=>{const b=el.getBoundingClientRect();return b.width<36||b.height<36;});
          const fields=[...document.querySelectorAll('#appHeader input, #appHeader select')].concat([...panel.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]),select,textarea')]).filter(shown)
            .filter(el=>parseFloat(getComputedStyle(el).fontSize)<16);
          const walker=document.createTreeWalker(panel,NodeFilter.SHOW_TEXT);const tiny=[];
          while(walker.nextNode()){const el=walker.currentNode.parentElement;if(!walker.currentNode.textContent.trim()||!shown(el))continue;if(parseFloat(getComputedStyle(el).fontSize)<11)tiny.push(walker.currentNode.textContent.trim().slice(0,12));}
          const bar=document.querySelector('.ui-section-bar');
          const setupRows=[...document.querySelectorAll('.v2l-setup .v2u-row')].filter(shown); // 新版開賽頁的打序列（舊 #setupLineupGrid 已刪）
          return {small:targets.map(el=>`${el.tagName}:${(el.textContent||'').trim().slice(0,10)}`),zoom:fields.map(el=>el.id||el.tagName),tiny:tiny.slice(0,5),
            setupRows:setupRows.map(el=>el.getBoundingClientRect().height),
            overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,
            // On a failure, name the subtree that pushes the page wider: hide one child at a time and walk into the one whose removal ends it.
            culprit:(()=>{const D=document.documentElement,out=[];if(D.scrollWidth<=D.clientWidth)return out;let scope=document.body;for(let d=0;d<14&&scope;d++){let next=null;for(const el of scope.children){const old=el.style.display;el.style.display='none';const sw=D.scrollWidth;el.style.display=old;if(sw<=D.clientWidth){next=el;break;}}if(!next)break;const q=next.getBoundingClientRect();out.push(`${next.tagName}.${String(next.className).slice(0,40)}#${next.id}:${Math.round(q.left)}-${Math.round(q.right)}w${next.scrollWidth}`);scope=next;}if(scope)out.push(...[...scope.querySelectorAll('*')].filter(e=>e.getClientRects().length).sort((x,y)=>y.getBoundingClientRect().right-x.getBoundingClientRect().right).slice(0,1).map(e=>e.closest(".ui-record-game")||e).map(e=>{const cs=getComputedStyle(e);return `${e.tagName}.${String(e.className).slice(0,30)} r${Math.round(e.getBoundingClientRect().right)} lg=${e.hasAttribute('data-lg-host')} pad=${cs.paddingLeft}/${cs.paddingRight} rad=${cs.borderTopLeftRadius} ws=${cs.whiteSpace} disp=${cs.display} w=${Math.round(e.getBoundingClientRect().width)} sw=${e.scrollWidth} first=${e.firstElementChild?.tagName}.${e.firstElementChild?.className}`;}));return out;})(),
            chips:bar.hidden?[]:[...bar.querySelectorAll('button')].map(b=>b.textContent),
            // Sections added after the density baseline (the career records; WO-23 the ability card) are not part of that
            // comparison; the ability card is bounded on its own below.
            total:document.documentElement.scrollHeight-['insightCareerSection','playerAbilityCard','pitcherAbilityCard'].reduce((a,id)=>a+(document.getElementById(id)?.offsetHeight||0),0),
            ability:Math.max(document.getElementById('playerAbilityCard')?.offsetHeight||0,document.getElementById('pitcherAbilityCard')?.offsetHeight||0),header:document.getElementById('appHeader').getBoundingClientRect().height,
            start:panel.getBoundingClientRect().top+window.scrollY-(n=>n?n.offsetHeight+16:0)(document.getElementById('previewNotice'))};
        });
        // No sideways scrolling anywhere (the jump-chip row is navigation, not content), and every folded
        // column comes back when its row is tapped — folding hides nothing for good.
        const fold=await page.evaluate(async()=>{
          const panel=document.querySelector('[id^=panel]:not(.hidden)');
          // WO-18: a table in a closed box is fitted when the box opens, so every box is opened first and read before its next frame.
          const boxes=[...panel.querySelectorAll('details:not([open])')];boxes.forEach(d=>{d.open=true;});await Promise.resolve();await Promise.resolve();
          // 2026/11/11 (WO-03 B1, 總監 DD-18): chip row moved inside #panelProfile per approved proposal; it is navigation, not content.
          // Only the chip row element itself is excused, and it may hold nothing but chip buttons (chipsOnly below).
          const sideways=[...panel.querySelectorAll('*')].filter(el=>{if(!el.getClientRects().length||el.matches('.ui-section-bar'))return false;const o=getComputedStyle(el).overflowX;return (o==='auto'||o==='scroll')&&el.scrollWidth>el.clientWidth+4;}).map(el=>el.id||el.className.toString().slice(0,30));
          const missing=[];
          for(const t of [...panel.querySelectorAll('table.ui-fold-table')].filter(t=>t.getClientRects().length)){
            const head=[...t.tHead.rows[0].cells];
            const folded=head.filter(c=>c.classList.contains('ui-col-folded')).map(c=>c.textContent.trim());
            const row=[...t.tBodies[0].rows].find(r=>!r.classList.contains('ui-group-row')&&!r.classList.contains('ui-row-detail'));row.click(); // group header rows are not data
            const shown=[...row.nextElementSibling.querySelectorAll('.ui-detail-grid > div > span')].map(s=>s.textContent);
            missing.push(...folded.filter(l=>!shown.includes(l)));
            row.click();
            if(row.nextElementSibling?.classList.contains('ui-row-detail'))missing.push('detail did not close');
          }
          // PO-309: the chosen-item lens and the glass layer are decoration too.
          // R72 (WO-20 G3 PO-288): the bar's decorative edge band (span.g3-band, aria-hidden) is not content.
          const chipsOnly=[...panel.querySelectorAll('.ui-section-bar')].flatMap(bar=>[...bar.children].filter(c=>c.tagName!=='BUTTON'&&!c.classList.contains('g3-band')&&!c.classList.contains('g3-sel-lens')&&!(c.tagName==='SPAN'&&c.getAttribute('aria-hidden')==='true')).map(c=>c.tagName+'.'+c.className.toString().slice(0,20)));
          boxes.forEach(d=>{d.open=false;});
          return {sideways,missing,chipsOnly};
        });
        assert.deepEqual(fold.sideways,[],`${width} ${name}: no sideways-scrolling content`);
        assert.deepEqual(fold.chipsOnly,[],`${width} ${name}: the chip row holds only chips (no content table or chart)`);
        assert.deepEqual(fold.missing,[],`${width} ${name}: folded columns all reachable by tapping a row`);
        assert.deepEqual(r.small,[],`${width} ${name}: every control is at least 36×36`);
        assert.deepEqual(r.zoom,[],`${width} ${name}: no field under 16px (iOS would zoom)`);
        assert.deepEqual(r.tiny,[],`${width} ${name}: no text under 11px`);
        assert.equal(r.overflow,false,`${width} ${name}: no sideways page scroll ${JSON.stringify(r.culprit)}`);
        if(LONG.includes(tab)) assert.ok(r.chips.length>=2,`${width} ${name}: section jump bar (${r.chips})`);
        assert.ok(r.chips.every(c=>c.length<=11),`${width} ${name}: short chip labels`);
        pages[name]=r.chips.length;
        heights[name]=r;
      }
      // Density: compact header, content soon after it, and every long page clearly shorter than before the
      // density pass (390 px heights measured on the same fixture, 2026/10/10).
      if(width===390) {
        // Scorebook-review is no longer a scorebook sub-page: 2026/11/02 moved it into 賽事分析 (the whole game page), so its
        // old ceiling does not apply.
        // B8-3（PO-51）：場記頁只剩新版開賽頁，沒有舊的直排打序＋球場，整頁照舊天花板量（不再扣掉打序高度）。
        // R72 (WO-20 G3 charts, PO-274): compare charts carry their key values as labels (dumbbells, range bars, sparkline
        // end values at 11 px or larger): Compare 5120 -> 5140.
        const BEFORE={Overview:2851,Profile:6757,Leaderboard:2249,Analytics:5183,Compare:5140,Lineup:7667,Scorebook:1924,Pitching:2255,Glossary:7906};
        for(const [name,before] of Object.entries(BEFORE)) {
          // 2026/10/18 explicitly replaces the compact multi-column setup with a vertical
          // lineup and a new field. Bound that new content separately; keep the old density
          // ceiling for every other page and the rest of the scorer.
          const measured=heights[name].total;
          // Since 2026/11/03 a phone reads long pages one section at a time (section tabs, measured below). Laid out in full
          // the page may hold a little more (labels set as deliberate two-line labels instead of breaking anywhere), but it
          // never grows past where it was before the density pass.
          // WO-37: large titles, one row per line and every batter's average on 總覽 make the full page taller; sections still open one at a time.
          // WO-40 (PO-367, PO-383): 總覽 lists every batter with the plate appearances under the name, no longer only those with 20 or more: up to 5 more rows of 67 px.
          assert.ok(measured<=before*1.75+(name==='Overview'?5*67:0),`${name}: ${measured}px vs ${before}px before (new lineup accounted separately)`);
        }
        // R72 (WO-23): the ability card is new content, bounded separately. It opens collapsed (only the five scored items);
        // the director's G3 bound for the collapsed card at 390 px is 400 px (302 px measured).
        assert.ok(heights.Profile.ability<=400,`Profile ability card (collapsed): ${heights.Profile.ability}px (at most 400)`);
        // The details (ranges, rank interval, "n% from ability" sentences) are one tap away and fold back again.
        const abPage=await context.newPage();
        await abPage.goto(url);
        await abPage.waitForFunction(()=>window.PlayerDiagnostics&&allLogs.some(l=>String(l.id).startsWith('log_game_'))&&!document.documentElement.classList.contains('fl-booting'));
        const abState=()=>abPage.evaluate(()=>{const c=document.querySelector('#playerAbilityCard .ability-card');const inner=c.querySelector('.ab-details-inner');
          return {rows:c.querySelectorAll('[data-ability-summary] [data-ability-row]').length,open:c.querySelector('.ab-toggle').getAttribute('aria-expanded'),
            visible:getComputedStyle(inner).visibility,height:document.getElementById('playerAbilityCard').offsetHeight};});
        await abPage.evaluate(()=>switchMainTab('tabProfile'));
        await abPage.waitForTimeout(500);
        const closed=await abState();
        assert.deepEqual([closed.rows,closed.open,closed.visible],[5,'false','hidden'],`collapsed ability card: ${JSON.stringify(closed)}`);
        // R72 (WO-29, PO-382): 「全部數字」 is listed on the page, nothing to open first.
        await abPage.click('#playerAbilityCard .ab-toggle');
        await abPage.waitForTimeout(400);
        const opened=await abState();
        assert.deepEqual([opened.open,opened.visible],['true','visible'],`expanded ability card: ${JSON.stringify(opened)}`);
        assert.ok(opened.height>closed.height+200,`the details add height: ${closed.height} -> ${opened.height}`);
        await abPage.click('#playerAbilityCard .ab-toggle');
        // the fold is a 240 ms transition; a headless (software-drawn) frame under a G3 glass card can run long, so wait for the end state, not a fixed 400 ms
        await abPage.waitForFunction(()=>getComputedStyle(document.querySelector('#playerAbilityCard .ab-details-inner')).visibility==='hidden',null,{timeout:1200}).catch(()=>{});
        assert.equal((await abState()).visible,'hidden','the details fold back');
        await abPage.close();
        // What a phone shows: one section at a time. The longest section of each page stays well under the old page.
        const tabbed=await context.newPage();
        await tabbed.goto(`${url}/?tabs`);
        await tabbed.waitForFunction(()=>window.PlayerDiagnostics&&allLogs.some(l=>String(l.id).startsWith('log_game_'))&&!document.documentElement.classList.contains('fl-booting'));
        for(const [name,before] of Object.entries(BEFORE)) {
          if(name.startsWith('Scorebook')) continue; // 場記 stays one page (the scorer sees everything); bounded above
          const longest=await tabbed.evaluate(async key=>{
            switchMainTab(`tab${key}`);
            await new Promise(r=>setTimeout(r,700));
            const chips=[...document.querySelectorAll('.ui-section-bar button')];
            if(!document.body.classList.contains('ui-tabbed')||!chips.length) return document.documentElement.scrollHeight;
            let max=0;
            for(const chip of chips){chip.click();await new Promise(r=>setTimeout(r,250));max=Math.max(max,document.documentElement.scrollHeight);}
            return max;
          },name);
          assert.ok(longest<=before*(name==='Overview'?1.1:0.9)+(name==='Overview'?5*67:0),`${name}: longest section ${longest}px vs ${before}px page before (tabbed phone layout)`);
        }
        await tabbed.close();
        // B8-3（§8）：舊直排打序列（列高 88–140、打序＋球場 ≤2000）已刪 → 新版開賽頁：10／11 列、每列手指點得到（≥48，ui-v2-po52 門檻），
        // 4 個尺寸一屏不捲（開始鍵一直在畫面內、不被底部導覽蓋住，同 ui-v2-b4 AC-5）、不溢出。
        assert.ok([10,11].includes(heights.Scorebook.setupRows.length),`setup shows 10 or 11 lineup rows (${heights.Scorebook.setupRows.length})`);
        assert.ok(heights.Scorebook.setupRows.every(h=>h>=48),`setup lineup rows are finger-sized (${heights.Scorebook.setupRows})`);
        for(const [sname,sw,sh] of [['phone-390',390,844],['tablet-portrait',820,1180],['tablet-landscape',1180,820],['desktop-1440',1440,900]]) {
          const sctx=await browser.newContext({viewport:{width:sw,height:sh},isMobile:sw<768,hasTouch:sw<1024});
          await sctx.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
          const sp=await sctx.newPage();
          sp.on('pageerror',e=>errors.push(`${sname}: ${e.message}`));
          await sp.goto(url);
          await sp.waitForFunction(()=>window.PlayerDiagnostics&&allLogs.some(l=>String(l.id).startsWith('log_game_')));
          await sp.evaluate(()=>{switchMainTab('tabScorebook');window.scrollTo(0,0);});
          await sp.waitForFunction(()=>document.body.classList.contains('v2-setup-on')&&document.querySelector('.v2l-setup [data-act="su-start"]'));
          await settle(sp);
          const fits=await sp.evaluate(()=>{
            const setup=document.querySelector('.v2l-setup');const start=setup.querySelector('[data-act="su-start"]').getBoundingClientRect();
            const nav=[...document.querySelectorAll('.ui-mobile-nav')].map(n=>n.getBoundingClientRect()).find(r=>r.height>0&&r.top>innerHeight/2); // WO-37: on desktops the words stand in the top line
            return {start:start.top>=0&&start.bottom<=(nav?nav.top:innerHeight),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,inPage:setup.closest('#panelScorebook')!==null};
          });
          assert.deepEqual(fits,{start:true,overflow:false,inPage:true},`${sname}: setup fits one screen (start button visible, no sideways scroll)`);
          await sctx.close();
        }
        // R72 (WO-20 G3): still folded to one lead line per card, but PO-285's larger card padding makes the lines narrower
        // (10 leads wrap to a third line) and 保送失控局 adds a card: 5379 px at 390 vs 5139 (0.65). Ceiling 0.65 -> 0.7.
        assert.ok(heights.Glossary.total<=BEFORE.Glossary*0.7,'glossary folds to an index');
        assert.ok(Object.values(heights).every(h=>h.header<=110),'header at most two compact rows');
        assert.ok(Object.values(heights).every(h=>h.start<=280),'content starts in the top third of the screen');
      }
      // A re-render with identical data rebuilds the rows; the phone layout must come back, not fall back to scrolling.
      for(const t of ['Leaderboard','Analytics','Lineup']) {
        await page.evaluate(t=>{switchMainTab(`tab${t}`);window.scrollTo(0,0);},t);
        await page.waitForTimeout(200);
        await page.evaluate(()=>renderAll()); // also re-renders the lineup tables
        await page.waitForTimeout(300);
        const after=await page.evaluate(async()=>{const panel=document.querySelector('[id^=panel]:not(.hidden)');panel.querySelectorAll('details:not([open])').forEach(d=>{d.open=true;});await Promise.resolve();await Promise.resolve(); // boxes are fitted as they open (WO-18)
          return {sideways:[...panel.querySelectorAll('*')].filter(el=>{if(!el.getClientRects().length)return false;const o=getComputedStyle(el).overflowX;return (o==='auto'||o==='scroll')&&el.scrollWidth>el.clientWidth+4;}).length,
            folded:[...panel.querySelectorAll('table.ui-fold-table')].filter(x=>x.getClientRects().length).every(x=>[...x.tBodies[0].rows].filter(r=>!r.classList.contains('ui-row-detail')).every(r=>r.querySelector('.ui-col-folded')))};});
        assert.deepEqual(after,{sideways:0,folded:true},`${width} ${t}: phone layout survives a re-render`);
      }
      // The comparison table keeps both players side by side; attendance bars keep their length.
      await page.evaluate(()=>{switchMainTab('tabCompare');window.scrollTo(0,0);});
      await page.waitForTimeout(250);
      const compare=await page.evaluate(()=>{const t=document.querySelector('#panelCompare table');return [...t.tHead.rows[0].cells].filter(c=>!c.classList.contains('ui-col-folded')&&c.getClientRects().length).map(c=>c.textContent.trim());});
      assert.equal(compare.filter(l=>/^#\d+\s/.test(l)).length,2,`${width}: both players visible in the comparison (${compare})`);
      assert.match(await page.locator('#insightCompareGameLogSection .fc-title').textContent(),/^同場 \d+ 場，/,`${width}: the shared games open with one answer (PO-369)`);
      await page.evaluate(()=>{document.querySelector('#insightCompareGameLogSection .fl-all').open=true;});
      assert.equal(await page.locator('[data-h2h-phone]').isVisible(),true,`${width}: two-player game list shown as phone blocks`);
      await page.evaluate(()=>{switchMainTab('tabOverview');window.scrollTo(0,0);});
      await page.waitForTimeout(250);
      const bars=await page.evaluate(()=>[...document.querySelectorAll('[data-attendance-row]')].slice(0,6).map(row=>{
        const fill=row.querySelector('[style*="width:"]');const track=fill.parentElement;
        return {pct:parseFloat(fill.style.width),ratio:fill.getBoundingClientRect().width/track.getBoundingClientRect().width,height:fill.getBoundingClientRect().height};}));
      for(const b of bars) assert.ok(Math.abs(b.ratio*100-b.pct)<=2&&b.height<=10,`${width}: attendance bar ${JSON.stringify(b)}`);
      // Folded glossary card opens on tap and shows its full explanation.
      // R72 (WO-20 G3, PO-264 zero English): the 「英文：」/「縮寫：」 lines stay hidden (ui-night.js), so they are not counted.
      await page.evaluate(()=>{switchMainTab('tabGlossary');window.scrollTo(0,0);});
      await page.waitForTimeout(250);
      const card=page.locator('#panelGlossary .grid > .ui-fold').first();
      const hiddenBefore=await card.evaluate(c=>[...c.querySelectorAll('p')].slice(1).every(p=>getComputedStyle(p).display==='none'));
      await card.click();
      const opened=await card.evaluate(c=>({open:c.classList.contains('ui-open'),formula:(d=>d.length>0&&d.every(x=>x.open))([...c.querySelectorAll('details.fl-more')]),expanded:c.getAttribute('aria-expanded'),shown:[...c.querySelectorAll('p')].filter(p=>!/^(英文|縮寫)：/.test(p.textContent.trim())).every(p=>getComputedStyle(p).display!=='none')}));
      assert.ok(hiddenBefore,'folded card hides the explanation');
      assert.deepEqual(opened,{open:true,formula:true,expanded:'true',shown:true},'one tap on 看公式 shows the formula (WO-56)');
      // WO-62: a term tapped elsewhere opens the glossary at its own card, unfolded and marked.
      const jump=await page.evaluate(async()=>{switchMainTab('tabOverview');const key=document.querySelector('#panelGlossary .ui-fold:not(.ui-open)[id^="gloss-"]').id.slice(6);
        const ok=window.openGlossaryCard(key);await new Promise(r=>setTimeout(r,120));const c=document.getElementById('gloss-'+key);
        return {ok,shown:c.getClientRects().length>0,open:c.classList.contains('ui-open'),aria:c.getAttribute('aria-expanded'),marked:c.classList.contains('fl-gloss-target'),none:window.openGlossaryCard('no-such-term')};});
      assert.deepEqual(jump,{ok:true,shown:true,open:true,aria:'true',marked:true,none:false},'a tapped term opens its own glossary card');
      // WO-62 (PO-60b): every small control answers to a 44 px finger, whatever size it is drawn at.
      const small=await page.evaluate(async()=>{const bad=new Set();
        for(const name of ['Profile','Overview','Leaderboard','Compare','Lineup','Analytics','Pitching','Records','Glossary']){uiNavigation.openPage(name);await new Promise(r=>setTimeout(r,350));
          for(const e of document.querySelectorAll('.fl-subnav > button, .ui-section-bar > button, #uiDatePill, .fl-fold-toggle, .ui-shelf-btn, .fl-more-link, .fc-row, .s3-launch, .ui-record-game, [data-record-player], .fl-step > button, #comparePlayerA, #comparePlayerB, #appWorkspace summary')){
            if(!e.checkVisibility()||e.disabled)continue;for(let k=0;k<2;k++){e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});await new Promise(requestAnimationFrame);}
            const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=dy=>{const h=document.elementFromPoint(x,y+dy);return h&&(h===e||e.contains(h));};
            if(!hit(-20)||!hit(20)){const over=dy=>{const h=document.elementFromPoint(x,y+dy);return h&&(h===e||e.contains(h))?'':' < '+(h&&(h.id||h.className||h.tagName));};bad.add(name+' '+(e.id||e.className||e.tagName)+' '+e.textContent.trim().slice(0,10)+' '+Math.round(r.height)+over(-20)+over(20));}}}
        return [...bad];});
      assert.equal(small.join(" ; "),"",`${width}: controls that react to less than 40 px: ${small.join(" ; ")}`);
      // Jump bar: sticky, lands each section just under itself and marks it; back-to-top returns to 0.
      await page.evaluate(()=>{switchMainTab('tabProfile');window.scrollTo(0,0);});
      await page.waitForTimeout(250);
      const chips=await page.locator('.ui-section-bar button').allTextContents();
      for(const label of [chips[2],chips.at(-1)]) {
        await page.locator('.ui-section-bar button',{hasText:label}).click();
        await page.waitForFunction(label=>{const bar=document.querySelector('.ui-section-bar');return bar.querySelector('[aria-current]')?.textContent===label;},label,{timeout:5000});
        await page.waitForTimeout(700);
        // 2026/11/11 (WO-03 B1, 總監 DD-20): on 球員檔案 the chips dock under the player compact bar while it shows; with no
        // compact bar this is exactly the old check (appHeader bottom).
        const at=await page.evaluate(()=>{const bar=document.querySelector('.ui-section-bar');return {bar:bar.getBoundingClientRect().top,barH:bar.offsetHeight,dock:Math.max(0,document.getElementById('appHeader').getBoundingClientRect().bottom,document.querySelector('.pf-compact.is-on')?.getBoundingClientRect().bottom||0)};});
        assert.ok(Math.abs(at.bar-at.dock)<=1.5,`${width}: jump bar docks under the top bar (${at.bar} vs ${at.dock})`);
      }
      assert.equal(await page.locator('.ui-back-top.is-visible').count(),0,'back-to-top stays out of the way while scrolling down');
      await page.mouse.wheel(0,-400);
      await page.waitForSelector('.ui-back-top.is-visible',{timeout:3000});
      await page.screenshot({path:path.join(output,`${width}-MobileJump.png`)});
      await page.locator('.ui-back-top').click();
      await page.waitForFunction(()=>window.scrollY===0,null,{timeout:5000});
      // Career records replace their sections; jump targets must be the new DOM nodes after each redraw.
      await page.evaluate(()=>{switchMainTab('tabRecords');window.scrollTo(0,0);});
      await page.waitForTimeout(250);
      await page.evaluate(()=>teamRecords.renderRecordsPage());
      await page.waitForTimeout(250);
      await page.locator('.ui-section-bar button',{hasText:'趣味紀錄'}).click();
      await page.waitForFunction(()=>{
        const target=document.getElementById('recordsFun'),bar=document.querySelector('.ui-section-bar');
        return window.scrollY>0&&Math.abs(target.getBoundingClientRect().top-bar.getBoundingClientRect().bottom-12)<4;
      },null,{timeout:5000});
      assert.ok(await page.evaluate(()=>window.scrollY>100),'records jump reaches the section, not the top');
      // Wide summary table: the name column stays put while the rest scrolls sideways.
      await page.evaluate(()=>switchMainTab('tabOverview'));
      await page.selectOption('#uiSummaryColumns','all');
      await page.waitForTimeout(300);
      const pinned=await page.evaluate(()=>{
        const table=document.querySelector('#viewSummary table');const area=table.closest('.ui-table-scroll');
        const before=table.tBodies[0].rows[0].cells[0].getBoundingClientRect().left;area.scrollLeft=500;
        return new Promise(res=>requestAnimationFrame(()=>res({sticky:table.classList.contains('ui-sticky-cols'),moved:Math.abs(table.tBodies[0].rows[0].cells[0].getBoundingClientRect().left-before),scrolled:area.scrollLeft})));
      });
      assert.ok(pinned.sticky&&pinned.scrolled>0&&pinned.moved<=1,`${width}: name column pinned while scrolling (${JSON.stringify(pinned)})`);
      // Pinned columns never take more than about half of a table.
      const wide=await page.evaluate(()=>[...document.querySelectorAll('.ui-sticky-cols')].map(t=>{const area=t.closest('.ui-table-scroll');const row=t.rows[0];const w=row.cells[0].getBoundingClientRect().width+(t.classList.contains('ui-sticky-two')?row.cells[1].getBoundingClientRect().width:0);return w/area.clientWidth;}));
      assert.ok(wide.every(x=>x<=0.53),`${width}: pinned share ${wide}`);
      // Live scoring during a game: the most-tapped controls are finger-sized.
      await page.evaluate(()=>switchMainTab('tabLineup'));
      await page.click('button[onclick="selectAllAttendance()"]');
      await page.click('#btnRuleNoDh');
      // R72 (WO-29): the page works the order out by itself; no 更多 → 計算 any more.
      await page.waitForFunction(() => document.getElementById('luRec')?.dataset.luState === 'ready' && window.uiV2LineupRec?.loaded, null, {timeout: 20000});
      await page.click('#luBoard [data-lu-go="custom"]');
      // B8-3（PO-51）：舊開賽表單已刪 → 新版開賽頁。對手欄照舊填；「載入自訂打線」照同一個函式準備名單與守位
      // （tests/ui-v2-ready 的 initNewGameSetup 前置），再放進新版開賽頁，按新版開始鍵。
      await page.evaluate(()=>switchMainTab('tabScorebook'));
      await page.waitForFunction(()=>document.body.classList.contains('v2-setup-on')&&document.querySelector('.v2l-setup [data-act="su-start"]'));
      await page.fill('.v2l-setup [data-su="opponent"]',`手機測試-${width}`);
      await page.evaluate(()=>{
        loadLineupIntoGameSetup('custom');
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
        const s=window.uiV2.live.state.setup;s.dh=!!isDhEnabled;const n=s.dh?11:10;
        s.lineup=setupLineupList.slice(0,n);s.pos=setupLineupPositions.slice(0,n);s.touched=true;s.error='';
        window.uiV2.live.render();window.uiV2.live.state.busyUntil=0;
      });
      await page.click('.v2l-setup [data-act="su-start"]');
      await page.waitForFunction(w=>document.body.classList.contains('v2-live-on')&&activeGame&&activeGame.status==='in_progress'&&activeGame.opponent===`手機測試-${w}`,width);
      // 記一筆，讓「本半局」有一顆可量。
      await page.evaluate(()=>{window.uiV2.live.state.busyUntil=0;});
      await page.click('.v2-live [data-act="off"][data-code="BB"]');
      await page.waitForFunction(()=>document.querySelectorAll('.v2-live .v2l-recent .v2l-rec').length>=1);
      await settle(page);
      const live=await page.evaluate(()=>{
        const panel=document.querySelector('.v2-live');
        const shown=el=>{const s=getComputedStyle(el);const b=el.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&b.width>0&&b.height>0&&!el.closest('.hidden');};
        const small=[...panel.querySelectorAll('button,select,input:not([type=hidden]),[onclick]')].filter(shown).filter(el=>el.type!=='checkbox'&&el.type!=='radio')
          .filter(el=>{const b=el.getBoundingClientRect();return b.width<36||b.height<36;}).map(el=>el.dataset.act||el.id||el.textContent.trim().slice(0,6));
        // B8-3（§8）：舊「得分」鍵 runs_1 ≥44 → 新版結果鍵 ≥60（ui-v2-art A5）、本半局每顆 ≥48（ui-v2-po52 P1）。
        const keys=[...panel.querySelectorAll('.v2l-pad [data-act="off"]')].filter(shown).map(k=>Math.round(k.getBoundingClientRect().height));
        const recent=[...panel.querySelectorAll('.v2l-recent .v2l-rec')].filter(shown).map(c=>Math.round(c.getBoundingClientRect().height));
        return {small,keys,recent,
          overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};
      });
      assert.deepEqual(live.small,[],`${width} live scoring: every control at least 36×36`);
      assert.ok(live.keys.length>=15&&live.keys.every(h=>h>=60)&&live.recent.length>=1&&live.recent.every(h=>h>=48),`${width} live scoring: result keys ≥60 ${live.keys}, 本半局 ≥48 ${live.recent}`);
      assert.equal(live.overflow,false,`${width} live scoring: no sideways scroll`);
      await page.screenshot({path:path.join(output,`${width}-MobileLive.png`),fullPage:true});
      await page.evaluate(()=>{activeGame=window.activeGame=null;localStorage.removeItem('rebas_active_game');});

      // Nothing keeps re-rendering while the page is idle.
      const idle=await page.evaluate(()=>new Promise(res=>{let n=0;const o=new MutationObserver(r=>{n+=r.length;});o.observe(document.getElementById('appWorkspace'),{subtree:true,attributes:true,childList:true});setTimeout(()=>{o.disconnect();res(n);},1200);}));
      assert.equal(idle,0,`${width}: no idle re-render loop`);
      assert.deepEqual(errors,[],`${width} runtime errors`);
      report[width]=pages;
      await context.close();
    }
    // Desktop keeps its layout: no phone controls, fields keep their size.
    const desk=await browser.newPage({viewport:{width:1440,height:900}});
    await desk.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
    await desk.goto(url);
    await desk.waitForFunction(()=>window.PlayerDiagnostics&&allLogs.length>0);
    await desk.evaluate(()=>{switchMainTab('tabProfile');window.scrollTo(0,3000);});
    await desk.waitForTimeout(300);
    assert.equal(await desk.locator('.ui-section-bar').isVisible(),false,'no jump bar on desktop');
    assert.equal(await desk.locator('.ui-back-top').isVisible(),false,'no back-to-top on desktop');
    assert.equal(await desk.evaluate(()=>document.querySelectorAll('.ui-sticky-cols').length),0,'no pinned columns on desktop');
    assert.equal(await desk.evaluate(()=>document.querySelectorAll('.ui-fold-table, .ui-card-table, .ui-wrap-table, .ui-col-folded').length),0,'desktop tables are never folded');
    assert.equal(await desk.evaluate(()=>{switchMainTab('tabCompare');return document.querySelector('[data-h2h-phone]').getClientRects().length;}),0,'desktop keeps the full two-player table');
    await desk.close();
    fs.writeFileSync(path.join(output,'mobile-comfort-report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({passed:true,chips:report[390],output}));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
