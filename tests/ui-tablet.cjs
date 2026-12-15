const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');
const output=process.env.UI_QA_OUTPUT || path.join(os.tmpdir(),'baseball-ui-qa');
fs.mkdirSync(output,{recursive:true});
(async()=>{
  const browser=await chromium.connectOverCDP(process.env.UI_CDP_URL || 'http://127.0.0.1:7293');
  const results=[];
  try {
    for(const [width,height,touch] of [[768,1024,true],[1024,768,true],[1280,800,true],[1366,1024,true],[1440,900,true],[1440,900,false]]) {
      const context=await browser.newContext({viewport:{width,height},hasTouch:touch});
      try {
        await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//,route=>route.abort());
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321');
        // The page shows once the app shell has arranged it (boot.js); before that every control is still hidden behind the splash.
        await page.waitForFunction(()=>document.getElementById('uiDrawerToggle') && Array.isArray(window.__previewWrites) && !document.documentElement.classList.contains('fl-booting'));
        const drawer=page.locator('#uiDrawerToggle');
        if(touch) {
          assert.ok(await drawer.isVisible());
          assert.equal(await page.locator('#mainNavigation').isVisible(),false,'drawer starts collapsed');
          // App shell (2026/10/26): one slim top bar — pages in the drawer (☰), every tool in one panel.
          const statusSelector='#flTopbar .fl-status-light';
          // The app opens on Home, where the date chip is hidden (Home is not filtered by page); data pages show it.
          await page.evaluate(()=>switchMainTab('tabOverview'));
          const barItems=['#uiDrawerToggle','#flTopbar .fl-top-logo','#flToolsButton'];
          // WO-20 G2 (G-05): the range chip sits beside the page title (in the top bar on desktop, where the title is).
          assert.ok(await page.locator('#uiDatePill').isVisible(),'range chip beside the title');
          // WO-19 N17 (D-07): the cloud light shows only when syncing needs attention; it is labelled for screen readers.
          // KNOWN_ISSUES WO16-N17 regression check: test_ki_wo16_n17_header_button_aria_label
          assert.equal(await page.locator(statusSelector).isVisible(),false,'cloud light hidden while sync is fine');
          assert.match(await page.locator(statusSelector).getAttribute('aria-label'),/^雲端同步狀態：/,'test_ki_wo16_n17_header_button_aria_label: N17: the header cloud light has an aria-label');
          for(const selector of barItems) assert.ok(await page.locator(selector).isVisible(),selector);
          const boxes=await Promise.all(barItems.map(selector=>page.locator(selector).boundingBox()));
          const centers=boxes.map(box=>box.y+box.height/2);
          assert.ok(Math.max(...centers)-Math.min(...centers)<3,'the top bar is one row');
          for(const box of boxes) assert.ok(box.x>=0 && box.x+box.width<=width,'each bar item fits inside viewport');
          const header=await page.locator('#appHeader').boundingBox();
          const workspace=await page.locator('#appWorkspace').boundingBox();
          assert.ok(header.height<=80,`slim top bar (${header.height})`);
          assert.ok(workspace.x<40,'collapsed drawer must release content width');
          await drawer.click();
          for(const name of ['Home','Overview','Analytics','Pitching','Records','Profile','Leaderboard','Compare','Health','Lineup','Scorebook','Games','Glossary','Changelog']) assert.ok(await page.locator(`#btnTab${name}`).isVisible(),name);
          // Drawer title: small badge beside 所有功能, never the desktop sidebar's large centred badge (it was clipped).
          const title=await page.evaluate(()=>{const s=getComputedStyle(document.getElementById('mainNavigation'),'::before');return {content:s.content,bg:s.backgroundImage,size:s.backgroundSize,height:parseFloat(s.height)};});
          // WO-20 G2 (UX L-05): one name for this navigation everywhere, 「更多」 (phone button, tablet button, drawer title).
          assert.equal(title.content,'"更多"');
          assert.match(title.bg,/logo-128\.webp/);
          assert.equal(title.size,'40px 40px');
          assert.ok(title.height>=40,`drawer title fits the badge (${title.height})`);
          await page.keyboard.press('Tab');
          assert.ok(await page.evaluate(()=>Boolean(document.activeElement.closest('#mainNavigation')) || document.activeElement.id==='uiDrawerToggle'));
          await page.keyboard.press('Escape');
          assert.equal(await drawer.getAttribute('aria-expanded'),'false');
          assert.equal(await page.locator('#mainNavigation').isVisible(),false);
          await drawer.click();
          await page.locator('#btnTabLeaderboard').click();
          assert.equal(await page.locator('#mainNavigation').isVisible(),false,'selecting a page collapses drawer');
          assert.ok(await page.locator('#panelLeaderboard').isVisible());
          assert.ok(await page.locator('.fl-subnav [data-sub="Leaderboard"][aria-current="page"]').isVisible(),'segmented control shows the group');
          await page.locator('#flToolsButton').click();
          // WO-20 G2: ⚙ opens 工具 (the date range has its own chip; 守位設定 is a link to the lineup page).
          for(const selector of ['button[onclick="manualRefresh()"]','#flToolsDefenseLink','#btnToggleChien','#exportCsvBtn','#syncStatusBadge']) assert.ok(await page.locator(selector).isVisible(),selector);
          assert.equal(await page.locator('#filterStartDate').isVisible(),false,'the date range is not in 工具');
          for(const text of ['系統建構：盧宣嘉',/^v\d{6}\.\d{4}$/]) assert.ok(await page.locator('#flTools').getByText(text,{exact:true}).isVisible(),String(text));
          await page.keyboard.press('Escape');
          assert.equal(await page.locator('#flTools').isVisible(),false,'Escape closes the tools panel');
          await page.evaluate(()=>window.setStatusBadge('雲端資料庫：測試警告','warning'));
          assert.ok(await page.locator(statusSelector).isVisible(),'cloud light shows on a warning');
          await page.locator(statusSelector).click();
          assert.ok(await page.locator('#globalToastContainer').isVisible());
          await page.screenshot({path:path.join(output,`${width}-TabletCompact.png`)});
        } else {
          assert.equal(await drawer.isVisible(),false,'desktop retains full sidebar');
          assert.ok(await page.locator('#mainNavigation').isVisible());
          const brand=page.locator('#mainNavigation > .fl-side-brand');
          assert.ok(await brand.isVisible(),'desktop sidebar shows the team badge');
          assert.deepEqual(await brand.locator('img').evaluate(img=>[img.offsetWidth,img.offsetHeight,img.complete&&img.naturalWidth>0]),[68,68,true]);
          assert.match(await brand.textContent(),/淡江航太系壘/);
          await page.locator('#flToolsButton').click();
          assert.ok(await page.locator('#flTools #syncStatusBadge').isVisible(),'cloud status lives in the tools panel');
          assert.ok(await page.locator('#flTools').getByText(/^v\d{6}\.\d{4}$/).isVisible(),'version shown in the tools panel');
          await page.keyboard.press('Escape');
          const bar=await page.locator('#appHeader').boundingBox();
          assert.ok(bar.height<=80,`desktop top bar stays on one line (${bar.height})`);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'page must not overflow');
        assert.deepEqual(errors,[]);
        assert.deepEqual(await page.evaluate(()=>window.__previewWrites),[]);
        results.push({width,height,touch,passed:true});
      } finally {await context.close();}
    }
    fs.writeFileSync(path.join(output,'tablet-report.json'),JSON.stringify(results,null,2));
    console.log(JSON.stringify({passed:results.length,output}));
  } finally {await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
