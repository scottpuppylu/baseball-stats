// Run by run-all again since WO-05B8 (PO-30a, 總監裁定 B): lineup-recommender.js is no longer a startup script.
// B8-3（PO-51）：只有新版；舊版打線頁（旗標關）的基準改成不經畫面、直接呼叫同一個按需載入器（window.uiV2LineupRec.load()，
//   舊版打開打線頁時呼叫的就是它，載完由算法自己畫出建議打線）。
// R72 (WO-29, 12/25)：打線頁一開就有建議棒次，不用再按「更多 → 建議打線 → 計算」（PO：不要多按）。原本每一項檢查改成新的走法，都還在：
//   AC-2 開網站不載入 lineup-recommender.js；第一次打開打線頁載入一次，自己排好，按 0 下。搜尋在背景算（Worker），畫面執行緒不跑搜尋。
//   AC-3 背景算的表格（每一棒的名字、守位、數字）和直接在頁面裡算的完全相同；「拿去自己改」帶入的棒次、指定打擊棒次也相同。
//   AC-4 新版開賽流程（場記 → 開賽設定）不載入 lineup-recommender.js，先發打線預設帶入上一場。
//   AC-5 固定、放開、先攻後攻、10／11 棒：真的按下去，結果跟著變；今天的出席和自己排的棒次重新整理還在，隔天回到預設。
//   AC-6 390、820×1180、1180×820、1440：清單沒有水平溢出、按鍵字不斷行、觸控 ≥44 px（桌機滑鼠 ≥36）；截圖寫到 UI_QA_OUTPUT/lineup-rec/。
//   AC-7 PWA：已快取後離線，打開打線頁仍然排得出來，和連線時相同；離線重開也相同。
// 用法：node tests/ui-v2-lineup-rec.cjs（自己起隔離預覽，port 54522）；GitHub 用預覽的假 API，不寫 data/*.json。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));
const output = path.join(process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa'), 'lineup-rec');

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}
const SIZES = [['phone-390', 390, 844], ['tablet-portrait-820', 820, 1180], ['tablet-landscape-1180', 1180, 820], ['desktop-1440', 1440, 900]];
const RECOMMENDER = /\/lineup-recommender\.js(\?|$)/;
const MODEL_FNS = ['simulateRecommendation', 'optimizeOrder', 'evaluateOrder', 'slotSensitivity', 'batterModel', 'teamRates', 'makeConfig'];

// 在 lineup-model.js 執行之前就攔下 window.LineupModel，把算法函式包起來計次（不改它的結果）。
function countModelCalls(names) {
  window.__modelCalls = {};
  let api;
  Object.defineProperty(window, 'LineupModel', {
    configurable: true,
    get: () => api,
    set: value => {
      api = value;
      for (const name of names) {
        if (typeof value[name] !== 'function') continue;
        const original = value[name];
        window.__modelCalls[name] = 0;
        value[name] = function () { window.__modelCalls[name] += 1; return original.apply(this, arguments); };
      }
    }
  });
}

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const diskBefore = hashes();
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { const port = Number(process.env.UI_PREVIEW_PORT) || 54522; preview = await startPreview(port); url = `http://127.0.0.1:${port}`; }
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  const passed = [];
  let externalGitHub = 0;
  const open = async (query, w = 390, h = 844, init = null) => {
    const context = await browser.newContext({viewport: {width: w, height: h}, isMobile: w < 768, hasTouch: w < 1200});
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
    await context.addInitScript(countModelCalls, MODEL_FNS);
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    const requests = [];
    page.on('request', request => { if (RECOMMENDER.test(new URL(request.url()).pathname)) requests.push(request.url()); });
    page.on('dialog', dialog => dialog.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
    page.on('pageerror', error => errors.push(`${query || '/'} ${w}x${h}: ${error.message}`));
    await page.goto(url + '/' + query);
    await page.waitForFunction(() => window.teamRecords && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    return {context, page, requests};
  };
  const toLineup = async page => {
    await page.evaluate(() => switchMainTab('tabLineup'));
    await page.waitForFunction(() => !document.getElementById('panelLineup').classList.contains('hidden') && document.querySelectorAll('#customLineupPickersContainer > *').length > 0);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  // 清單排好了（或人數不夠）：不用按任何東西。
  const ready = async page => {
    await page.waitForFunction(() => ['ready', 'short'].includes(document.getElementById('luRec').dataset.luState) && window.uiV2LineupRec?.loaded, null, {timeout: 20000});
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  const list = page => page.evaluate(() => [...document.querySelectorAll('#luBoard .lu-row')].map(r => r.querySelector('.lu-main').textContent.replace(/\s+/g, ' ').trim()));
  // 建議打線表格：每一列每一格的文字（名字、守位、數字）。
  const recTable = page => page.evaluate(async () => { const all = document.getElementById('luAll'); all.open = true; await new Promise(r => setTimeout(r, 150)); // its words are made when it is opened (WO-29)
    const rows = [...document.querySelectorAll('#recommendedLineupBody tr')].map(tr => [...tr.cells].map(td => td.textContent.replace(/\s+/g, ' ').trim())); all.open = false; return rows; });
  const recSummary = page => page.evaluate(() => {
    const el = document.getElementById('lineupModelSummary');
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
  });
  const applied = async page => {
    await page.locator('#luBoard [data-lu-go="custom"]').click();
    return page.evaluate(() => ( {lineup: customLineup.slice(), dhSlot: customDhSlot}));
  };

  try {
    // ---------- AC-2：開網站不載入；打開打線頁自己排好 ----------
    let v2Table, v2Summary, v2Applied, v2List;
    {
      const {context, page, requests} = await open('');
      await page.waitForTimeout(1500); // 閒置排程、延後載入如果有的話都該跑完了
      assert.deepEqual(requests, [], 'startup does not load lineup-recommender.js');
      const before = await page.evaluate(() => ({calls: {...window.__modelCalls}, analyze: typeof window.analyzeLineupOrder, lazy: document.querySelectorAll('script[data-on-demand]').length}));
      assert.ok(Object.keys(before.calls).length >= 5, `LineupModel functions are being counted: ${Object.keys(before.calls)}`);
      assert.deepEqual(Object.values(before.calls).filter(n => n), [], `no algorithm call before the page opens: ${JSON.stringify(before.calls)}`);
      assert.equal(before.analyze, 'undefined');
      assert.equal(before.lazy, 0);
      await toLineup(page);
      await ready(page);
      assert.equal(requests.length, 1, `lineup-recommender.js requested once: ${requests}`);
      assert.match(new URL(requests[0]).pathname, /\/lineup-recommender\.js$/, 'unversioned, served from the release by path');
      const after = await page.evaluate(() => ({calls: {...window.__modelCalls}, analyze: typeof window.analyzeLineupOrder, title: document.getElementById('recLineupTitle').getClientRects().length,
        rows: document.querySelectorAll('#luBoard .lu-row').length, say: document.querySelector('.lu-say').textContent, text: document.getElementById('panelLineup').textContent}));
      assert.equal(after.calls.simulateRecommendation, 0, `the search runs in the background, not on the page: ${JSON.stringify(after.calls)}`);
      assert.equal(after.analyze, 'function');
      assert.ok(after.title && after.rows >= 10, `the order is on the page (${after.rows} rows)`);
      assert.match(after.say, /每場[多少]約 \d+\.\d{2} 分|一樣/, 'the list opens with its answer');
      assert.doesNotMatch(after.text, /第 3 次|還分不出|只列數字/, 'no third-trip chance (WO-29), always a result (PO-383)');
      v2Table = await recTable(page);
      v2Summary = await recSummary(page);
      v2List = await list(page);
      assert.equal(v2List.length, v2Table.length, 'the list and the full table have the same slots');
      // 離開再回來：不再請求檔案，結果一樣。
      await page.evaluate(() => { switchMainTab('tabOverview'); switchMainTab('tabLineup'); });
      await ready(page);
      assert.equal(requests.length, 1, 'coming back does not load the file again');
      assert.deepEqual(await recTable(page), v2Table, 'coming back gives the same table');
      v2Applied = await applied(page);
      passed.push(`AC-2 開網站 recommender 請求 0；打開打線頁按 0 下就有 ${v2List.length} 棒，搜尋在背景算`);
      await context.close();
    }

    // ---------- AC-3：背景算的和直接在頁面裡算的相同 ----------
    {
      const {context, page, requests} = await open('', 390, 844, () => { delete window.Worker; });
      await toLineup(page);
      await ready(page);
      assert.equal(requests.length, 1);
      assert.ok(await page.evaluate(() => window.__modelCalls.simulateRecommendation) >= 1, 'baseline: without Worker the same search runs on the page');
      const v1Table = await recTable(page);
      assert.ok(v1Table.length >= 10, `the baseline shows the recommendation (${v1Table.length} rows)`);
      assert.deepEqual(v2Table, v1Table, 'the background answer has the same batting order, positions and numbers');
      assert.equal(v2Summary, await recSummary(page), 'same model summary');
      assert.deepEqual(v2List, await list(page), 'same list');
      const v1Applied = await applied(page);
      assert.deepEqual(v2Applied, v1Applied, '拿去自己改 brings in the same order and DH slot');
      passed.push(`AC-3 背景算和直接算 ${v1Table.length} 列逐格相同；帶入自訂相同（${v1Applied.lineup.length} 棒，DH ${v1Applied.dhSlot}）`);
      await context.close();
    }

    // ---------- AC-4：開賽流程不載入 recommender，先發帶入上一場 ----------
    {
      const {context, page, requests} = await open('');
      await page.evaluate(() => switchMainTab('tabScorebook'));
      await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup [data-v2-from]'));
      await page.waitForTimeout(800);
      const s = await page.evaluate(() => {
        const prev = allGames.filter(x => (x.startingLineup || x.lineup || []).length >= 10)
          .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)))[0];
        const expected = (prev.startingLineup || prev.lineup).slice(0, prev.hasDh && (prev.startingLineup || prev.lineup).length >= 11 ? 11 : 10);
        const shown = [...document.querySelectorAll('.v2l-setup .v2u-name')].map(b => b.getAttribute('aria-label').replace(/^第 \d+ 棒：/, ''));
        return {expected, shown, from: document.querySelector('.v2l-setup [data-v2-from]').textContent, calls: {...window.__modelCalls}, analyze: typeof window.analyzeLineupOrder};
      });
      assert.deepEqual(requests, [], 'the game setup does not load lineup-recommender.js');
      assert.equal(s.analyze, 'undefined');
      assert.equal(s.calls.simulateRecommendation || 0, 0, 'no recommendation search in the setup');
      assert.match(s.from, /^帶入上一場 /);
      assert.deepEqual(s.shown, s.expected, 'starting lineup defaults to the previous game');
      passed.push(`AC-4 開賽設定：recommender 請求 0、搜尋呼叫 0；先發帶入上一場（${s.expected.length} 棒）`);
      await context.close();
    }

    // ---------- AC-5：固定、放開、先攻後攻、10／11 棒、重新整理 ----------
    {
      const {context, page} = await open('');
      await toLineup(page);
      await ready(page);
      const base = await list(page);
      const names = () => page.evaluate(() => lineupRecNow().result.items.map(i => i.player.name));
      const free = await names();
      await page.locator('#luBoard .lu-row').nth(9).locator('.lu-pin').click();
      await ready(page);
      assert.equal((await names())[9], free[9], 'the pinned hitter stays 10th');
      assert.match(await page.locator('#luBoard .lu-row').nth(9).locator('.lu-pin').textContent(), /已固定/);
      assert.match(await page.locator('.lu-say').textContent(), /固定 1 人後，(和不固定一樣好|每場少約 \d+\.\d{2} 分)/, 'the cost is one sentence');
      await page.locator('#luBoard [data-lu-go="free"]').click();
      await ready(page);
      assert.deepEqual(await list(page), base, 'releasing brings the first answer back');
      await page.locator('#btnRoleLast').click();
      await ready(page);
      assert.equal(await page.evaluate(() => lineupRecNow().settings.role), '後攻');
      await page.locator('#btnRuleWithDh').click();
      await ready(page);
      assert.equal((await list(page)).length, 11);
      await page.locator('#luBoard [data-lu-go="custom"]').click();
      const eleven = await page.evaluate(() => { updateCustomLineupSlot(0, customLineup[0]); return customLineup.slice(); });
      await page.evaluate(() => setDhRule(false));
      assert.ok((await page.evaluate(() => document.body.textContent)).includes(`${eleven[10]}從自訂打線拿掉了`), 'going back to 10 slots says who dropped out');
      const today = await page.evaluate(() => { const gone = [...presentPlayersSet][0]; toggleAttendancePlayer(gone); return {gone, present: [...presentPlayersSet].sort(), custom: customLineup.slice()}; });
      const kept = async () => { await page.waitForFunction(() => window.teamRecords && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中')); await toLineup(page); await ready(page);
        return page.evaluate(() => ({present: [...presentPlayersSet].sort(), custom: customLineup.slice()})); };
      await page.reload();
      const same = await kept();
      assert.deepEqual(same, {present: today.present, custom: today.custom}, 'today\'s attendance and own order survive a reload');
      await page.evaluate(() => { const k = 'rebas_lineup_today', v = JSON.parse(localStorage.getItem(k)); v.day = '2020-1-1'; localStorage.setItem(k, JSON.stringify(v)); });
      await page.reload();
      assert.ok((await kept()).present.includes(today.gone), 'another day starts from the default attendance');
      passed.push('AC-5 固定／放開／先攻後攻／11 棒／重新整理');
      await context.close();
    }

    // ---------- AC-6：四種尺寸版面 ----------
    {
      const notes = [];
      for (const [name, w, h] of SIZES) {
        const {context, page} = await open('', w, h);
        await toLineup(page);
        await ready(page);
        const check = async (label, selectors) => {
          const r = await page.evaluate(selectors => {
            const overflow = document.documentElement.scrollWidth - innerWidth;
            const bad = [];
            for (const sel of selectors) for (const el of document.querySelectorAll(sel)) {
              if (!el.getClientRects().length) continue;
              const box = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3;
              // 按鍵字不斷行：主文字只有一行（小字說明另算）。
              const main = el.matches('.v2s-item') ? el.querySelector(':scope > span') : el;
              const range = document.createRange(); range.selectNodeContents(main);
              // 圖示和文字垂直置中時 top 會差幾 px；相差超過半行才算換到下一行。
              const tops = [...range.getClientRects()].filter(rc => rc.width > 0).map(rc => rc.top + rc.height / 2).sort((a, b) => a - b);
              const lines = tops.reduce((n, t, i) => n + (i && t - tops[i - 1] > line * 0.6 ? 1 : 0), tops.length ? 1 : 0);
              const min = innerWidth >= 1280 ? 36 : 44; // a mouse row may be 36 (docs/DESIGN.md); anything touched stays 44
              if (box.height < min || box.width < min) bad.push(`${sel} ${Math.round(box.width)}x${Math.round(box.height)} <${min}`);
              if (lines > 1) bad.push(`${sel} text wraps (${lines} lines, line ${line})`);
              if (box.left < -0.5 || box.right > innerWidth + 0.5) bad.push(`${sel} outside the screen`);
            }
            return {overflow, bad};
          }, selectors);
          assert.ok(r.overflow <= 0, `${name} ${label}: no horizontal overflow (${r.overflow})`);
          assert.deepEqual(r.bad, [], `${name} ${label}`);
          await page.screenshot({path: path.join(output, `${name}-${label}.png`)});
        };
        // 進頁的淡入動畫跑完再量、再截圖。
        await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)));
        await check('lineup', ['#luBoard .lu-pin', '#luBoard .lu-main', '#luBoard .lu-foot button', '#btnRuleNoDh', '#btnRoleLast']);
        const top = await page.evaluate(() => Math.round(document.getElementById('luBoard').getBoundingClientRect().top));
        assert.ok(top >= 0 && top < h * 0.7, `${name}: the order starts on the first screen (at ${top})`);
        await page.locator('#luBoard .lu-row').first().locator('.lu-main').click();
        await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)));
        assert.match(await page.locator('#luBoard .lu-row').first().textContent(), /一場大約打 \d\.\d 次/, `${name}: a row opens its detail`);
        await check('detail', ['#luBoard .lu-pin']);
        notes.push(name);
        await context.close();
      }
      passed.push(`AC-6 四尺寸清單和點開的細節：溢出 0、斷行 0、觸控 ≥44：${notes.join('、')}`);
    }

    // ---------- AC-7：PWA 已快取時離線打開打線頁 ----------
    {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'baseball-lineup-rec-pwa-'));
      const context = await chromium.launchPersistentContext(profile, {channel: 'chrome', headless: true, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
      try {
        await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(`pwa: ${error.message}`));
        const ready = () => page.waitForFunction(() => window.teamRecords && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'), null, {timeout: 20000});
        await page.goto(`${url}/baseball-stats/?pwa`);
        await ready();
        await page.waitForFunction(() => navigator.serviceWorker.controller || window.__pwaRegistration?.active, null, {timeout: 20000});
        await page.reload();
        await ready();
        const cached = await page.evaluate(async () => { const out = []; for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) out.push(r.url); return out; });
        assert.ok(cached.some(u => /\/lineup-recommender\.js(\?|$)/.test(new URL(u).pathname + new URL(u).search)), 'lineup-recommender.js is pre-cached');
        await context.setOffline(true);
        await page.reload();
        await page.waitForFunction(() => window.teamRecords && document.getElementById('uiOfflineBar'), null, {timeout: 20000});
        await toLineup(page);
        await page.waitForFunction(() => document.getElementById('luRec').dataset.luState === 'ready', null, {timeout: 20000}); // the search runs in a worker, offline too
        const rows = await recTable(page);
        assert.ok(rows.length >= 10, `offline, the page shows the recommendation (${rows.length} rows)`);
        assert.deepEqual(rows, v2Table, 'offline result equals the online one');
        // B8-3（§8 改成新版離線）：離線重開一頁、進打線頁，也從快取載入並畫出同一份建議打線。
        await page.goto(`${url}/baseball-stats/?pwa`);
        await page.waitForFunction(() => window.teamRecords && document.getElementById('uiOfflineBar'), null, {timeout: 20000});
        await toLineup(page);
        await page.waitForFunction(() => document.getElementById('luRec').dataset.luState === 'ready', null, {timeout: 20000});
        const reopenRows = await recTable(page);
        assert.deepEqual(reopenRows, v2Table, 'offline reopen: loading the model from the cache shows the same recommendation');
        passed.push(`AC-7 PWA 已快取、離線：打開打線頁排出 ${rows.length} 列，和連線時相同；離線重開也相同`);
      } finally {
        await context.close();
        fs.rmSync(profile, {recursive: true, force: true});
      }
    }

    assert.deepEqual(errors, [], 'no page errors');
    assert.equal(externalGitHub, 0, 'no request reached GitHub');
    assert.deepEqual(hashes(), diskBefore, 'data/*.json unchanged');
    for (const p of passed) console.log('✓ ' + p);
    console.log(`ui-v2-lineup-rec ok (${passed.length} checks)`);
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
})().catch(error => { console.error(error); process.exit(1); });
