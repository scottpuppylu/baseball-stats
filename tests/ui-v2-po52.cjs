// WO-05 B8-2（PO-52）主畫面「本半局」可以直接改一筆：
//   P1 手機（<768）橫向膠囊：新的在最左、重畫後捲回最新；「本半局」一行標籤；每顆 ≥48 px；球場 ≥272 px。
//      平板（≥768）直排列在打者卡旁邊；球場不因筆數變小。
//   P2 結果鍵、出局燈、打序在「本半局 0 筆／3 筆／10 筆＋最長姓名」時位置完全一樣（0 px）。
//   P3 點一筆 1 下就開「改一筆」；存檔或刪除後回主畫面，比分、出局、打序照資料重算。
//   P4 JSON 一致：主畫面改／刪的結果，和走「⋯ → 全部紀錄 → 同一筆」改／刪出來的比賽資料完全相同（攻、守兩種半局）。
// 用法：node tests/ui-v2-po52.cjs（自己起隔離預覽，port 54519）；GitHub 用預覽的假 API，不寫 data/*.json。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}
const SIZES = [['phone-390', 390, 844], ['tablet-portrait', 820, 1180], ['tablet-landscape', 1180, 820], ['desktop-1440', 1440, 900]];
const LONG_NAME = '司馬歐陽長名字測試員';

(async () => {
  const diskBefore = hashes();
  const passed = [];
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { preview = await startPreview(54519); url = 'http://127.0.0.1:54519'; }
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  let externalGitHub = 0;
  const open = async (w, h) => {
    const context = await browser.newContext({viewport: {width: w, height: h}, isMobile: w < 768, hasTouch: w < 1200});
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
    const page = await context.newPage();
    page.on('dialog', dialog => dialog.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
    page.on('pageerror', error => errors.push(`${w}x${h}: ${error.message}`));
    await page.goto(url + '/');
    await page.waitForFunction(() => window.teamRecords && window.uiV2 && window.uiV2.live && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    await page.evaluate(() => switchMainTab('tabScorebook'));
    await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup .v2u-start'));
    await page.evaluate(() => {
      // B8-3：舊開賽表單（renderSetupLineupGrid）已刪；照舊版進場記頁的做法（initNewGameSetup → 自訂打線 → 補滿名單與守位）準備，當這支測試的前置資料。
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
      s.lineup = setupLineupList.slice(0, n); s.pos = setupLineupPositions.slice(0, n); s.touched = true;
      window.uiV2.live.render();
      const el = document.querySelector('.v2l-setup [data-su="opponent"]'); el.value = 'PO52 測試'; el.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await tap(page, '.v2l-setup [data-act="su-start"]');
    await page.waitForFunction(() => document.body.classList.contains('v2-live-on') && !document.querySelector('.v2-live').getAnimations().length);
    return {context, page};
  };
  const tap = (page, sel) => page.evaluate(sel => { window.uiV2.live.state.busyUntil = 0; const b = document.querySelector(sel); if (!b) throw new Error('missing ' + sel); b.click(); }, sel);
  const has = (page, sel) => page.evaluate(sel => !!document.querySelector(sel), sel);
  const settle = page => page.waitForFunction(() => !document.querySelector('.v2-live').getAnimations({subtree: true}).some(a => a.playState === 'running' && !(a.effect && a.effect.getTiming().iterations === Infinity)));
  const weBat = page => page.evaluate(() => document.querySelector('.v2-live').classList.contains('v2l-bat'));
  const toHalf = async (page, bat) => { if (await weBat(page) !== bat) await page.evaluate(() => { switchInningNext(); window.uiV2.live.render(); }); assert.equal(await weBat(page), bat); };
  const recordPa = async (page, code) => {
    await tap(page, `.v2-live [data-act="off"][data-code="${code}"]`);
    if (await has(page, '.v2l-sheet [data-v2-field]')) await page.evaluate(() => { const svg = document.querySelector('.v2l-sheet [data-v2-field]'); const r = svg.getBoundingClientRect(); svg.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: r.left + r.width * .62, clientY: r.top + r.height * .35})); });
    if (await has(page, '.v2l-sheet [data-act="pa-submit"]')) await tap(page, '.v2l-sheet [data-act="pa-submit"]');
    assert.equal(await has(page, '.v2l-sheet [data-act="pa-submit"]'), false, `PA ${code} recorded`);
  };
  const defCount = page => page.evaluate(() => { const i = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf); return i ? (i.defensiveEvents || []).length : 0; });
  const recordDef = async (page, code) => {
    const n = await defCount(page);
    await tap(page, `.v2-live [data-act="def"][data-code="${code}"]`);
    if (await has(page, '.v2l-sheet [data-act="pick-pitcher"]')) {
      await tap(page, '.v2l-sheet [data-act="pick-pitcher"]');
      if (await has(page, '.v2l-sheet [data-act="pitcher-yes"]')) await tap(page, '.v2l-sheet [data-act="pitcher-yes"]');
      if (await defCount(page) === n) await tap(page, `.v2-live [data-act="def"][data-code="${code}"]`);
    }
    assert.equal(await defCount(page), n + 1, `defense ${code} recorded`);
  };
  const sheetOpen = page => page.evaluate(() => window.uiV2.live.state.sheet);
  // 比賽資料（去掉只代表「何時存檔」的時間欄位）
  const gameJson = page => page.evaluate(() => JSON.stringify(activeGame, (k, v) => (/^(updatedAt|lastSaved|savedAt|lastModified|modifiedAt)$/.test(k) ? undefined : v)));
  const snapshot = page => page.evaluate(() => { window.__po52 = JSON.stringify(activeGame); });
  const restore = page => page.evaluate(() => {
    const s = JSON.parse(window.__po52);
    for (const k of Object.keys(activeGame)) delete activeGame[k];
    Object.assign(activeGame, s);
    window.uiV2.live.state.sheet = null; window.uiV2.live.state.rec = null;
    window.uiV2.live.render();
  });
  const mainView = page => page.evaluate(() => ({
    us: document.querySelector('.v2-live .v2l-board [data-v2-us]').textContent, opp: document.querySelector('.v2-live .v2l-board [data-v2-opp]').textContent,
    lights: document.querySelectorAll('.v2-live .v2l-board .v2l-out.on').length, cur: [...document.querySelectorAll('.v2-live .v2l-order .v2l-ord')].findIndex(b => b.classList.contains('on')),
    recent: [...document.querySelectorAll('.v2-live .v2l-recent .v2l-rec')].map(b => b.querySelector('.v2l-tag').textContent),
    data: {us: String(activeGame.finalScore.us), opp: String(activeGame.finalScore.opp), outs: Math.min(3, activeGame.currentOuts || 0), cur: (activeGame.currentBatterIdx || 0) % activeGame.lineup.length}
  }));
  // 主畫面一筆：本半局第 ri 筆（舊→新的索引）。全部紀錄同一筆：同 ii、同 ri。
  const viaMain = async (page, ri, code) => {
    const sel = `.v2-live .v2l-recent [data-act="rec"][data-ri="${ri}"]`;
    await tap(page, sel);
    assert.equal(await sheetOpen(page), 'rec', 'one tap on a 本半局 row opens 改一筆');
    assert.match(await page.evaluate(() => document.querySelector('.v2l-sheet').textContent), /回主畫面/, '改一筆 from the main screen offers 回主畫面');
    if (code) { await tap(page, `.v2l-sheet [data-act="rec-pick"][data-code="${code}"]`); await tap(page, '.v2l-sheet [data-act="rec-save"]'); }
    else await tap(page, '.v2l-sheet [data-act="rec-del"]');
    assert.equal(await sheetOpen(page), null, 'save / delete from the main screen returns to the main screen');
    const v = await mainView(page);
    assert.deepEqual([v.us, v.opp, v.lights, v.cur], [v.data.us, v.data.opp, v.data.outs, v.data.cur], 'score, outs and batting order are redrawn from the data');
    return v;
  };
  const viaAll = async (page, ri, code) => {
    const ii = await page.evaluate(() => activeGame.innings.findIndex(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf));
    await tap(page, '.v2-live [data-act="menu"]');
    await tap(page, '.v2l-sheet [data-act="all"]');
    await tap(page, `.v2l-sheet [data-act="rec"][data-ii="${ii}"][data-ri="${ri}"]`);
    if (code) { await tap(page, `.v2l-sheet [data-act="rec-pick"][data-code="${code}"]`); await tap(page, '.v2l-sheet [data-act="rec-save"]'); }
    else await tap(page, '.v2l-sheet [data-act="rec-del"]');
    await page.evaluate(() => { window.uiV2.live.state.sheet = null; window.uiV2.live.render(); });
  };
  const same = async (page, ri, code, what) => {
    await snapshot(page);
    const before = await page.evaluate(() => [...document.querySelectorAll('.v2-live .v2l-recent .v2l-rec')].length);
    await viaMain(page, ri, code);
    const a = await gameJson(page);
    await restore(page);
    await viaAll(page, ri, code);
    const b = await gameJson(page);
    assert.notEqual(a, await page.evaluate(() => window.__po52), `${what} changed the data`);
    assert.equal(a, b, `${what}: main-screen edit equals the 全部紀錄 edit (JSON)`);
    await restore(page);
    return before;
  };

  try {
    // ---------- P4／P3 JSON 一致（手機；攻、守；改、刪） ----------
    {
      const {context, page} = await open(390, 844);
      await toHalf(page, true);
      for (const c of ['BB', '1H', 'K']) await recordPa(page, c);
      assert.deepEqual((await mainView(page)).recent, ['三振', '一安', '保送'].map(s => s), 'newest first');
      await same(page, 2, 'GO', '進攻 改一筆 K→GO');
      await same(page, 1, '2H', '進攻 改一筆 1H→2H');
      await same(page, 2, null, '進攻 刪除 K');
      await same(page, 1, null, '進攻 刪除 1H（壘上、打序重算）');
      await page.evaluate(() => { activeGame.currentOuts = 0; window.uiV2.live.render(); });
      await toHalf(page, false);
      for (const c of ['K', 'HIT', 'R1']) await recordDef(page, c);
      const defN = await page.evaluate(() => document.querySelectorAll('.v2-live .v2l-recent .v2l-rec').length);
      assert.equal(defN, 3, 'defense half shows 3 rows');
      await same(page, 0, 'GO', '防守 改一筆 K→GO');
      await same(page, 1, 'BB', '防守 改一筆 HIT→BB');
      await same(page, 2, null, '防守 刪除 失 1 分（對手比分重算）');
      await context.close();
      passed.push('P3／P4 主畫面點一筆 1 下開「改一筆」，存檔、刪除後回主畫面且比分／出局／打序照資料重算；攻守兩種半局、改與刪，JSON 都和全部紀錄改出來的相同');
    }
    // ---------- P1／P2 版面（4 尺寸） ----------
    const layout = {};
    for (const [name, w, h] of SIZES) {
      const {context, page} = await open(w, h);
      await toHalf(page, true);
      const rects = () => page.evaluate(() => [...document.querySelectorAll('.v2-live .v2l-padwrap button, .v2-live .v2l-board .v2l-sit, .v2-live .v2l-order .v2l-ord')]
        .map(b => { const r = b.getBoundingClientRect(); return [b.dataset.code || b.dataset.act || b.className, Math.round(r.left * 100) / 100, Math.round(r.top * 100) / 100, Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100]; }));
      await settle(page);
      const r0 = await rects();
      for (const c of ['BB', '1H', 'K']) await recordPa(page, c);
      await settle(page);
      const r3 = await rects();
      // 10 筆＋最長姓名（直接加在資料上，只看版面）
      await page.evaluate(long => {
        const inn = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
        const p = inn.plateAppearances[0];
        for (let i = 0; i < 7; i++) inn.plateAppearances.push({...p, id: 'po52-' + i, batterName: long});
        activeGame.currentOuts = 0; window.uiV2.live.render();
      }, LONG_NAME);
      await settle(page);
      const r10 = await rects();
      assert.deepEqual(r3, r0, `${name}: keys / outs / order do not move with 3 rows`);
      assert.deepEqual(r10, r0, `${name}: keys / outs / order do not move with 10 rows + longest name`);
      const m = await page.evaluate(() => {
        const box = e => { const r = e.getBoundingClientRect(); return {l: r.left, t: r.top, w: r.width, h: r.height, b: r.bottom, r: r.right}; };
        const rec = document.querySelector('.v2-live .v2l-recent');
        const caps = [...rec.querySelectorAll('.v2l-rec')];
        const label = getComputedStyle(rec, '::before');
        return {recent: box(rec), field: box(document.querySelector('.v2-live .v2l-field')), card: box(document.querySelector('.v2-live .v2l-card')),
          caps: caps.map(box), first: caps[0].getAttribute('aria-label'), dir: getComputedStyle(rec).flexDirection,
          label: label.display === 'none' ? 'hidden' : label.content, labelWhite: label.whiteSpace, n: rec.dataset.n, frame: (c => [c.borderTopWidth, c.paddingTop, c.borderBottomWidth, c.paddingBottom, c.rowGap, label.height])(getComputedStyle(rec)),
          // 平板：每一列不是整列在可見框（內距框）裡，就是整列在外面——底邊不露出半列；打者卡姓名沒被截。
          partial: (() => { const cs = getComputedStyle(rec), rb = rec.getBoundingClientRect(); const top = rb.top + parseFloat(cs.borderTopWidth), bot = rb.bottom - parseFloat(cs.borderBottomWidth); return caps.map(c => c.getBoundingClientRect()).filter(c => c.bottom > top + 0.5 && c.top < bot - 0.5 && (c.top < top - 0.5 || c.bottom > bot + 0.5)).length; })(),
          nameCut: (() => { const n = document.querySelector('.v2-live .v2l-card-name'); return n ? n.scrollWidth > n.clientWidth + 1 : false; })(), scrollL: rec.scrollLeft, scrollT: rec.scrollTop, overX: rec.scrollWidth > rec.clientWidth};
      });
      if (w < 768) assert.equal(m.label, '"本半局"', `${name}: 本半局 label`);
      else {
        assert.ok(m.label === `"本半局${m.n}"` && m.n === ` · ${m.caps.length} 筆`, `${name}: 本半局 label shows the row count (${m.label} / ${m.n})`);
        assert.equal(m.partial, 0, `${name}: no half-visible row at the bottom edge ${JSON.stringify([m.recent, m.caps.map(c => [c.t, c.h]), m.frame])}`);
      }
      assert.equal(m.nameCut, false, `${name}: the batter name is not cut`);
      assert.ok(m.caps.every(c => c.h >= 48), `${name}: every row / capsule ≥48 px (${m.caps.map(c => Math.round(c.h))})`);
      assert.ok(m.first.includes(LONG_NAME), `${name}: newest first (the last row added is the first capsule / row)`);
      if (w < 768) {
        assert.equal(m.dir, 'row', 'phone: horizontal capsules');
        assert.ok(m.caps.every(c => Math.abs(c.t - m.caps[0].t) < 1), 'phone: capsules on one line');
        assert.ok(m.overX, 'phone: 10 rows scroll sideways');
        assert.equal(m.scrollL, 0, 'phone: scrolled to the newest (left)');
        assert.ok(m.field.h >= 272, `phone: field ≥272 px (${m.field.h})`);
        // 捲走再記一筆 → 捲回最新
        await page.evaluate(() => { document.querySelector('.v2-live .v2l-recent').scrollLeft = 300; });
        await recordPa(page, 'BB');
        assert.equal(await page.evaluate(() => document.querySelector('.v2-live .v2l-recent').scrollLeft), 0, 'phone: a new record scrolls back to the newest');
      } else {
        assert.equal(m.dir, 'column', `${name}: vertical rows`);
        assert.ok(m.recent.t < m.card.b && m.recent.b > m.card.t && (m.recent.l >= m.card.r - 1 || m.recent.r <= m.card.l + 1), `${name}: rows sit beside the batter card`);
        assert.equal(m.scrollT, 0, `${name}: scrolled to the newest (top)`);
      }
      layout[name] = {field: Math.round(m.field.h), recent: Math.round(m.recent.h), caps: m.caps.length};
      await context.close();
    }
    // PROPOSAL §9：守位字不壓線（字框到界外線、菱形邊 ≥4 viewBox 單位）；設定頁輸入框本身 ≥36 px。
    {
      const {context, page} = await open(390, 844);
      const gap = await page.evaluate(() => {
        const svg = document.querySelector('.v2-live .v2l-field svg');
        const segs = [...svg.querySelectorAll('.v2f-line')].map(l => [+l.getAttribute('x1'), +l.getAttribute('y1'), +l.getAttribute('x2'), +l.getAttribute('y2')]);
        const pts = svg.querySelector('.v2f-diamond').getAttribute('points').trim().split(/\s+/).map(p => p.split(',').map(Number));
        pts.forEach((p, i) => segs.push([...p, ...pts[(i + 1) % pts.length]]));
        const dist = (px, py, [x1, y1, x2, y2]) => { const dx = x2 - x1, dy = y2 - y1; const k = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - x1 - k * dx, py - y1 - k * dy); };
        return [...svg.querySelectorAll('.v2f-label')].map(t => {
          const b = t.getBBox(); const corners = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) corners.push([b.x + b.width * i / 4, b.y + b.height * j / 4]);
          return [t.textContent, Math.round(Math.min(...segs.map(sg => Math.min(...corners.map(([x, y]) => dist(x, y, sg))))) * 10) / 10];
        });
      });
      // 投手和捕手字本來就在菱形裡／本壘下方，只比界外線；其他守位字和線、菱形都要留空。
      for (const [k, d] of gap) assert.ok(d >= 4, `守位字 ${k} 不壓線（最近 ${d}）`);
      // 外野方向字不壓全壘打牆弧線（圓心 200,262.7、半徑 215）。
      const arc = await page.evaluate(() => [...document.querySelectorAll('.v2-live .v2l-field svg .v2f-dir')].map(t => {
        const b = t.getBBox(); let d = Infinity;
        for (let i = 0; i <= 8; i++) for (let j = 0; j <= 4; j++) d = Math.min(d, Math.abs(Math.hypot(b.x + b.width * i / 8 - 200, b.y + b.height * j / 4 - 262.7) - 215));
        return [t.textContent, Math.round(d * 10) / 10];
      }));
      for (const [k, d] of arc) assert.ok(d >= 4, `外野方向字 ${k} 不壓弧線（最近 ${d}）`);
      gap.push(...arc);
      await context.close();
      layout.labelGap = Object.fromEntries(gap);
      // 設定頁日期／對手／賽事（總監）：輸入框外觀 ≥36 px；可點區域（整個 label 外框）≥44 px，點 label 的標題字也會進到輸入框。
      const c2 = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
      await c2.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
      const p2 = await c2.newPage();
      p2.on('pageerror', error => errors.push(`setup: ${error.message}`));
      await p2.goto(url + '/');
      await p2.waitForFunction(() => window.teamRecords && window.uiV2 && window.uiV2.live && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
      await p2.evaluate(() => switchMainTab('tabScorebook'));
      await p2.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup .v2u-start'));
      // 設定頁進場動畫跑完才量點擊座標（WSL 2× 時動畫還在跑，量到的位置比最後高約 10 px，點不到標題字）。
      await p2.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)));
      const fields = await p2.evaluate(() => [...document.querySelectorAll('.v2l-setup .v2u-f')].map(f => { const r = f.getBoundingClientRect(), cap = f.querySelector('span').getBoundingClientRect(); return [f.querySelector('input').dataset.su, f.tagName, Math.round(f.querySelector('input').getBoundingClientRect().height), Math.round(r.width), Math.round(r.height), cap.left + cap.width / 2, cap.top + cap.height / 2]; }));
      assert.equal(fields.length, 3, 'setup: 3 text fields');
      for (const [k, tag, ih, fw, fh, cx, cy] of fields) {
        assert.ok(tag === 'LABEL' && ih >= 36 && fw >= 44 && fh >= 44, `setup ${k}: input ${ih} px ≥36; clickable label ${fw}×${fh} ≥44`);
        await p2.touchscreen.tap(cx, cy);
        assert.equal(await p2.evaluate(() => document.activeElement && document.activeElement.dataset.su), k, `setup ${k}: tapping the label caption focuses the input`);
        await p2.evaluate(() => document.activeElement.blur());
      }
      await c2.close();
      layout.setupFields = fields.map(f => f.slice(0, 5));
    }
    passed.push(`P1 手機橫向膠囊（新的在最左、捲回最新、一行標籤、≥48 px、球場 ≥272）；平板直排在打者卡旁 ${JSON.stringify(layout)}`);
    passed.push('P2 本半局 0／3／10 筆＋最長姓名時，結果鍵、出局燈、打序 0 px 位移（4 尺寸）');
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
  assert.deepEqual(errors, [], 'no page errors');
  assert.equal(externalGitHub, 0, 'no real GitHub requests');
  assert.deepEqual(hashes(), diskBefore, 'data/*.json untouched');
  for (const p of passed) console.log('PASS', p);
  console.log(`ui-v2-po52: ${passed.length} checks passed`);
})().catch(error => { console.error(error); process.exit(1); });
