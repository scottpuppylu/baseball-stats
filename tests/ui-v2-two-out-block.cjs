// WO-05 B8-5（PO-55c）：已 2 出局不能記雙殺、犧飛；改一筆不能讓半局超過 3 出局。按鍵 disabled，旁邊一行頁內說明。
// 只看出局數，不看壘包（場記不追蹤跑者）。outsFor／DEF_OUTS 的算法不變。
//   O1 進攻：0 出局、1 出局記雙殺照常（邊界）；1 出局記犧飛照常。
//   O2 進攻：2 出局時雙殺、犧飛鍵 disabled、有說明；硬按不送出、出局數不變；其他出局鍵照常可按。
//   F1 防守：1 出局記雙殺照常；2 出局時雙殺鍵 disabled、有說明，硬按不送出。
//   R1 改一筆（進攻）：那一筆之前 2 出局 → 雙殺、犧飛不能選，寫明原因；改了會超過 3 出局 → 不能選；
//      之前 0、1 出局且不超過 3 → 可以改。繞過畫面直接存也會被擋（資料不變）。
//   R2 改一筆（防守）：那一筆之前 2 出局 → 雙殺不能選。
//   S1 版面與截圖（4 尺寸 × 一般／高對比）：說明句不撞、不溢出、不被蓋（原 ui-v2-two-out-look.cjs，PO-322 合併）。
// 用法：node tests/ui-v2-two-out-block.cjs（自己起隔離預覽，port 54524）。不寫 data/*.json。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}

const OFF_NOTE = '已 2 出局，不能記雙殺、高飛犧牲打'; // WO-19 D-02: 犧飛 → 高飛犧牲打
const DEF_NOTE = '已 2 出局，不能記雙殺';
const OVER_NOTE = '這樣改會讓這半局超過 3 出局';

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const diskBefore = hashes();
  const passed = [];
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { preview = await startPreview(54524); url = 'http://127.0.0.1:54524'; }
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  let dialogs = 0;
  let externalGitHub = 0;
  const context = async (w, h) => {
    const c = await browser.newContext({viewport: {width: w, height: h}, isMobile: w < 768, hasTouch: w < 1200});
    await c.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
    const page = await c.newPage();
    page.on('dialog', dialog => { dialogs++; dialog.dismiss(); });
    page.on('pageerror', error => errors.push(`${w}x${h}: ${error.message}`));
    await page.goto(url + '/');
    await page.waitForFunction(() => window.teamRecords && window.uiV2 && window.uiV2.live && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    return {c, page};
  };
  const tap = (page, sel) => page.evaluate(sel => { window.uiV2.live.state.busyUntil = 0; const b = document.querySelector(sel); if (!b) throw new Error('missing ' + sel); b.click(); }, sel);
  const has = (page, sel) => page.evaluate(sel => !!document.querySelector(sel), sel);
  // v2-drain is the undo notice's six-second countdown bar, not a movement of the page: waiting for it cost most of this test.
  const settle = page => page.waitForFunction(() => !document.querySelector('.v2-live').getAnimations({subtree: true}).some(a => a.playState === 'running' && a.animationName !== 'v2-drain' && !(a.effect && a.effect.getTiming().iterations === Infinity)));
  const weBat = page => page.evaluate(() => document.querySelector('.v2-live').classList.contains('v2l-bat'));
  const startGame = async page => {
    await page.evaluate(() => switchMainTab('tabScorebook'));
    await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup .v2u-start'));
    await page.evaluate(() => {
      const s = window.uiV2.live.state.setup;
      s.dh = false;
      s.lineup = getAllAvailablePlayerNames().teamNames.slice(0, 10);
      s.pos = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'];
      s.touched = true;
      window.uiV2.live.render();
      const el = document.querySelector('.v2l-setup [data-su="opponent"]'); el.value = '二出局測試'; el.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await tap(page, '.v2l-setup [data-act="su-start"]');
    await page.waitForFunction(() => document.body.classList.contains('v2-live-on') && !document.querySelector('.v2-live').getAnimations().length);
    await settle(page);
  };
  // 換到下一個「我方進攻（bat=true）／防守（bat=false）」且 0 出局的半局。
  const goHalf = async (page, bat) => {
    for (let i = 0; i < 4; i++) {
      if (await page.evaluate(() => (activeGame.currentOuts || 0) === 0 && !(activeGame.innings.find(x => x.inningNum === activeGame.currentInning && x.topBottom === activeGame.currentHalf)?.[document.querySelector('.v2-live').classList.contains('v2l-bat') ? 'plateAppearances' : 'defensiveEvents'] || []).length)
        && await weBat(page) === bat) break;
      await page.evaluate(() => { switchInningNext(); window.uiV2.live.render(); });
      await settle(page);
    }
    assert.equal(await weBat(page), bat, `half: ${bat ? 'batting' : 'fielding'}`);
    assert.equal(await page.evaluate(() => activeGame.currentOuts || 0), 0, 'new half starts at 0 outs');
  };
  const state = page => page.evaluate(() => {
    const inn = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
    const bat = document.querySelector('.v2-live').classList.contains('v2l-bat');
    const list = inn ? ((bat ? inn.plateAppearances : inn.defensiveEvents) || []) : [];
    return {n: list.length, outs: activeGame.currentOuts || 0, codes: list.map(p => bat ? p.result : p.type)};
  });
  const offKey = code => `.v2-live .v2l-padwrap [data-act="off"][data-code="${code}"]`;
  const defKey = code => `.v2-live .v2l-padwrap [data-act="def"][data-code="${code}"]`;
  const quick = async (page, sel) => { await tap(page, sel); await settle(page); };
  // 需要落點／型態的結果：打開 sheet 直接送出（落點可略過）。
  const viaSheet = async (page, code) => {
    await tap(page, offKey(code));
    await page.waitForSelector('.v2l-sheet [data-act="pa-submit"]', {state: 'visible'});
    await tap(page, '.v2l-sheet [data-act="pa-submit"]');
    await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-act="pa-submit"]'));
    await settle(page);
  };
  const padLook = page => page.evaluate(() => {
    const note = document.querySelector('.v2-live [data-v2-padnote]');
    const keys = Object.fromEntries([...document.querySelectorAll('.v2-live .v2l-padwrap .v2l-key[data-code]')].map(k => [k.dataset.code, k.disabled]));
    return {note: note ? note.textContent : null, keys};
  });
  // 硬按 disabled 鍵：滑鼠點在鍵上（Playwright force，不等可按）。
  const forceClick = (page, sel) => page.locator(sel).click({force: true, timeout: 5000});

  try {
    // ---------- O1、O2：進攻 ----------
    {
      const {c, page} = await context(390, 844);
      await startGame(page);
      await goHalf(page, true);
      // O1 0 出局雙殺照常。
      let look = await padLook(page);
      assert.equal(look.note, null, 'O1: 0 outs: no note');
      assert.equal(look.keys.DP || look.keys.SF, false, 'O1: 0 outs: DP and SF enabled');
      await viaSheet(page, 'DP');
      let s = await state(page);
      assert.deepEqual([s.codes, s.outs], [['DP'], 2], 'O1: 0 outs: DP recorded, 2 outs');
      // O1 1 出局（邊界）雙殺、犧飛照常。
      await goHalf(page, true);
      await quick(page, offKey('K'));
      look = await padLook(page);
      assert.equal(look.note, null, 'O1: 1 out: no note');
      assert.equal(look.keys.DP || look.keys.SF, false, 'O1: 1 out: DP and SF enabled');
      await viaSheet(page, 'DP');
      s = await state(page);
      assert.deepEqual([s.codes, s.outs], [['K', 'DP'], 3], 'O1: 1 out: DP recorded, 3 outs');
      await goHalf(page, true);
      await quick(page, offKey('K'));
      await viaSheet(page, 'SF');
      s = await state(page);
      assert.deepEqual([s.codes, s.outs], [['K', 'SF'], 2], 'O1: 1 out: SF recorded, 2 outs');
      passed.push('O1 進攻 0、1 出局雙殺／犧飛照常');

      // O2 2 出局：雙殺、犧飛 disabled，說明一行，硬按不送出。
      look = await padLook(page);
      assert.equal(look.note, OFF_NOTE, 'O2: note next to the pad');
      assert.deepEqual([look.keys.DP, look.keys.SF], [true, true], 'O2: DP and SF disabled');
      assert.ok(['GO', 'FO', 'LO', 'K', 'FC', '界外K', 'RO', '1H', 'BB'].every(k => look.keys[k] === false), 'O2: the other keys stay enabled');
      assert.match(await page.locator(offKey('DP')).getAttribute('aria-label'), /已 2 出局，不能記雙殺/, 'O2: DP key says why');
      const before = await state(page);
      for (const code of ['DP', 'SF']) {
        await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; });
        await forceClick(page, offKey(code));
        await page.waitForTimeout(300);
        assert.equal(await has(page, '.v2l-sheet [data-act="pa-submit"]'), false, `O2: ${code}: no sheet opens`);
        assert.deepEqual(await state(page), before, `O2: ${code}: nothing recorded, outs unchanged`);
      }
      // 畫面以外的路徑（例如鍵在 disabled 前就被按下）：handler 也擋，說明同一句。
      await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; const b = document.querySelector('.v2-live .v2l-padwrap [data-act="off"][data-code="DP"]'); b.disabled = false; b.click(); });
      await page.waitForTimeout(300);
      assert.deepEqual(await state(page), before, 'O2: handler blocks DP too');
      assert.match(await page.evaluate(() => document.querySelector('.v2l-snack')?.textContent || ''), /已 2 出局，不能記雙殺/, 'O2: handler explains');
      passed.push('O2 進攻 2 出局雙殺／犧飛擋下，出局數不變');
      assert.equal(dialogs, 0, 'no confirm()/alert() dialogs');
      await c.close();
    }

    // ---------- F1：防守 ----------
    {
      const {c, page} = await context(390, 844);
      await startGame(page);
      await goHalf(page, false);
      assert.ok(await page.evaluate(() => !!activeGame.pitcherName), 'F1: a pitcher is set');
      await quick(page, defKey('K'));
      let look = await padLook(page);
      assert.equal(look.note, null, 'F1: 1 out: no note');
      assert.equal(look.keys.DP, false, 'F1: 1 out: DP enabled');
      await quick(page, defKey('DP'));
      let s = await state(page);
      assert.deepEqual([s.codes, s.outs], [['K', 'DP'], 3], 'F1: 1 out: DP recorded, 3 outs');
      await goHalf(page, false);
      await quick(page, defKey('K'));
      await quick(page, defKey('GO'));
      look = await padLook(page);
      assert.equal(look.note, DEF_NOTE, 'F1: 2 outs: note');
      assert.equal(look.keys.DP, true, 'F1: 2 outs: DP disabled');
      assert.ok(['K', 'GO', 'FO', '界外K', 'RO', 'BB', 'HIT', 'R1'].every(k => look.keys[k] === false), 'F1: other keys enabled');
      const before = await state(page);
      await forceClick(page, defKey('DP'));
      await page.waitForTimeout(300);
      assert.deepEqual(await state(page), before, 'F1: 2 outs: DP not recorded, outs unchanged');
      passed.push('F1 防守 1 出局雙殺照常、2 出局擋下');
      await c.close();
    }

    // ---------- R1、R2：改一筆 ----------
    {
      const {c, page} = await context(390, 844);
      await startGame(page);
      const openRec = async ri => {
        await page.evaluate(ri => {
          window.uiV2.live.state.busyUntil = 0;
          const ii = activeGame.innings.findIndex(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
          const b = document.querySelector(`.v2-live [data-act="rec"][data-ii="${ii}"][data-ri="${ri}"]`);
          if (!b) throw new Error('missing rec ' + ri); b.click();
        }, ri);
        await page.waitForSelector('.v2l-sheet [data-act="rec-pick"]', {state: 'visible'});
        await settle(page);
      };
      const recLook = () => page.evaluate(() => ({
        off: [...document.querySelectorAll('.v2l-sheet [data-act="rec-pick"]:disabled')].map(b => b.dataset.code),
        why: [...document.querySelectorAll('.v2l-sheet [data-v2-recwhy]')].map(p => p.textContent)
      }));
      const closeRec = async () => {
        if (await has(page, '.v2l-sheet [data-act="rec-pick"]')) await tap(page, '.v2l-sheet [data-act="close"]');
        await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-act="rec-pick"]'));
        await settle(page);
      };
      const pickSave = async code => {
        await tap(page, `.v2l-sheet [data-act="rec-pick"][data-code="${code}"]`);
        await tap(page, '.v2l-sheet [data-act="rec-save"]');
        await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-act="rec-pick"]'));
        await settle(page);
      };

      // R1：K、K、GO（3 出局）。
      await goHalf(page, true);
      await quick(page, offKey('K'));
      await quick(page, offKey('K'));
      await viaSheet(page, 'GO');
      assert.deepEqual((await state(page)).codes, ['K', 'K', 'GO'], 'R1: K K GO');
      // 第三筆：之前 2 出局 → 雙殺、犧飛不能選（寫明是那一筆之前）；其他出局（滾地→飛球）可以。
      await openRec(2);
      let look = await recLook();
      assert.ok(look.off.includes('DP') && look.off.includes('SF'), `R1: record 3: DP and SF disabled ${JSON.stringify(look)}`);
      assert.ok(look.why.includes('這一筆之前已 2 出局，不能記雙殺') && look.why.includes('這一筆之前已 2 出局，不能記高飛犧牲打'), `R1: record 3: reasons ${JSON.stringify(look.why)}`);
      assert.ok(!look.off.includes('FO') && !look.off.includes('1H'), 'R1: record 3: same-out or no-out choices stay enabled');
      // 繞過畫面：直接把選項設成雙殺再存，handler 也擋，資料不變。
      const before = await state(page);
      await page.evaluate(() => { window.uiV2.live.state.rec.pick = 'DP'; window.uiV2.live.state.busyUntil = 0; const b = document.querySelector('.v2l-sheet [data-act="rec-save"]'); b.disabled = false; b.click(); });
      await page.waitForTimeout(300);
      assert.deepEqual(await state(page), before, 'R1: forced save is blocked, data unchanged');
      await closeRec();
      // 第一筆：之前 0 出局，但改雙殺會變 4 出局 → 不能選，原因是超過 3 出局；犧飛（1 出局）可以。
      await openRec(0);
      look = await recLook();
      assert.ok(look.off.includes('DP'), 'R1: record 1: DP disabled (would make 4 outs)');
      assert.ok(look.why.includes(OVER_NOTE), `R1: record 1: over-3 reason ${JSON.stringify(look.why)}`);
      assert.ok(!look.off.includes('SF'), 'R1: record 1: SF (1 out, total 3) enabled');
      await pickSave('SF');
      assert.deepEqual((await state(page)).codes, ['SF', 'K', 'GO'], 'R1: record 1 changed to SF');
      passed.push('R1 改一筆：之前 2 出局擋雙殺／犧飛、超過 3 出局擋下');

      // 邊界：K、GO（2 出局）。第二筆之前 1 出局，改雙殺共 3 出局 → 可以。
      await goHalf(page, true);
      await quick(page, offKey('K'));
      await viaSheet(page, 'GO');
      await openRec(1);
      look = await recLook();
      assert.ok(!look.off.includes('DP') && !look.off.includes('SF'), `R1: 1 out before, total 3: DP and SF enabled ${JSON.stringify(look)}`);
      assert.deepEqual(look.why, [], 'R1: no reason shown');
      await pickSave('DP');
      const s = await state(page);
      assert.deepEqual([s.codes, s.outs], [['K', 'DP'], 3], 'R1: changed to DP, 3 outs');
      passed.push('R1 改一筆：之前 1 出局、總數 3 可以改雙殺');

      // R2 防守：K、K、GO → 第三筆之前 2 出局，雙殺不能選。
      await goHalf(page, false);
      await quick(page, defKey('K'));
      await quick(page, defKey('K'));
      await quick(page, defKey('GO'));
      await openRec(2);
      look = await recLook();
      assert.ok(look.off.includes('DP'), 'R2: defensive record 3: DP disabled');
      assert.ok(look.why.includes('這一筆之前已 2 出局，不能記雙殺'), `R2: reason ${JSON.stringify(look.why)}`);
      await closeRec();
      passed.push('R2 改一筆（防守）：之前 2 出局擋雙殺');
      await c.close();
    }

    // ---------- S1：版面，4 尺寸 × 一般／高對比（原 ui-v2-two-out-look，PO-322 合併：每個尺寸的半局只打一次，兩種對比看同一個局面） ----------
    for (const [w, h, tag] of [[390, 844, 'phone'], [768, 1024, 'tablet-portrait'], [1024, 768, 'tablet-landscape'], [1440, 900, 'desktop']]) {
      const {c, page} = await context(w, h);
      await startGame(page);
      const isHc = () => page.evaluate(() => document.querySelector('.v2-live').classList.contains('hc'));
      const setHc = async hc => {
        if (hc !== await isHc()) {
          await tap(page, '.v2-live [data-act="menu"]');
          await page.waitForSelector('.v2l-sheet [data-act="hc"]', {state: 'visible'});
          await tap(page, '.v2l-sheet [data-act="hc"]');
          await tap(page, '.v2l-sheet [data-act="close"]');
          await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-act="hc"]'));
          await settle(page);
        }
        assert.equal(await isHc(), hc, `${tag}: hc ${hc}`);
      };
      const lookPad = async (bat, hc, keysBefore) => {
        await setHc(hc);
        await page.waitForTimeout(150);
        const look = await page.evaluate(() => {
          const note = document.querySelector('.v2-live [data-v2-padnote]');
          const rows = el => { const node = el.firstChild; const tops = []; for (let i = 0; i < node.length; i++) { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); const b = r.getBoundingClientRect(); if (b.width) tops.push(Math.round(b.top)); } const set = [...new Set(tops)]; return {rows: set.length, last: tops.filter(t => t === set.at(-1)).length}; };
          const oneLine = el => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size <= 1; };
          const keys = [...document.querySelectorAll('.v2-live .v2l-padwrap .v2l-key')];
          const off = keys.filter(k => k.disabled);
          const pr = document.querySelector('.v2-live .v2l-padwrap').getBoundingClientRect();
          return {note: note && note.textContent, noteRows: note && rows(note), noteOver: note && note.scrollWidth > note.clientWidth + 1,
            off: off.length, offLabels: off.every(k => [...k.querySelectorAll('b, small')].every(oneLine)), keysInside: keys.every(k => { const r = k.getBoundingClientRect(); return r.left >= pr.left - 1 && r.right <= pr.right + 1; }),
            keysBottom: Math.max(...keys.map(k => k.getBoundingClientRect().bottom)), vh: window.innerHeight,
            pageOver: document.documentElement.scrollWidth > window.innerWidth, offStyle: getComputedStyle(off[0]).borderStyle, offEdge: (c => (c.match(/[\d.]+/g) || []).map(Number))(getComputedStyle(off[0]).borderTopColor)};
        });
        const name = `b85-pad-${bat ? 'off' : 'def'}-${tag}${hc ? '-hc' : ''}-${w}x${h}.png`;
        await page.screenshot({path: path.join(output, name)});
        console.log('LOOK', name, JSON.stringify({...look, keysBefore: keysBefore[hc]}));
        assert.equal(look.note, bat ? OFF_NOTE : DEF_NOTE, `${name}: note`);
        assert.equal(look.off, bat ? 2 : 1, `${name}: disabled keys`);
        assert.equal(look.noteOver, false, `${name}: note does not overflow`);
        assert.ok(look.noteRows.rows === 1 || look.noteRows.last >= 3, `${name}: no 1–2 character last line ${JSON.stringify(look.noteRows)}`);
        assert.equal(look.offLabels, true, `${name}: disabled key labels on one line`);
        assert.equal(look.keysInside, true, `${name}: keys inside the pad`);
        assert.equal(look.offStyle, 'dashed', `${name}: disabled keys have a dashed border`);
        assert.ok(look.offEdge.length >= 3 && (look.offEdge[3] ?? 1) >= .5 && Math.min(...look.offEdge.slice(0, 3)) >= 200, `${name}: the dashed border is visible (light, alpha >= .5): ${look.offEdge}`);
        assert.equal(look.pageOver, false, `${name}: no page overflow`);
        if (keysBefore[hc] <= look.vh + 1) assert.ok(look.keysBottom <= look.vh + 1, `${name}: the note does not push keys off screen (${look.keysBottom} > ${look.vh})`);
      };
      const lookRec = async hc => {
        await setHc(hc);
        await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; const ii = activeGame.innings.findIndex(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf); document.querySelector(`.v2-live [data-act="rec"][data-ii="${ii}"][data-ri="2"]`).click(); });
        await page.waitForSelector('.v2l-sheet [data-act="rec-pick"]', {state: 'visible'});
        await settle(page);
        await page.waitForTimeout(150);
        const rec = await page.evaluate(() => {
          const sheet = document.querySelector('.v2l-sheet'); const sr = sheet.getBoundingClientRect();
          const notes = [...sheet.querySelectorAll('[data-v2-recwhy]')];
          const rows = el => { const node = el.firstChild; const tops = []; for (let i = 0; i < node.length; i++) { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); const b = r.getBoundingClientRect(); if (b.width) tops.push(Math.round(b.top)); } const set = [...new Set(tops)]; return {rows: set.length, last: tops.filter(t => t === set.at(-1)).length}; };
          const chips = [...sheet.querySelectorAll('[data-act="rec-pick"]')];
          return {why: notes.map(n => n.textContent), rows: notes.map(rows), over: notes.some(n => n.scrollWidth > n.clientWidth + 1),
            inside: [...notes, ...chips].every(el => { const r = el.getBoundingClientRect(); return r.left >= sr.left - 1 && r.right <= sr.right + 1; }),
            chipOver: chips.some(ch => ch.scrollWidth > ch.clientWidth + 1), off: chips.filter(ch => ch.disabled).length, pageOver: document.documentElement.scrollWidth > window.innerWidth};
        });
        const rname = `b85-rec-${tag}${hc ? '-hc' : ''}-${w}x${h}.png`;
        await page.screenshot({path: path.join(output, rname)});
        console.log('LOOK', rname, JSON.stringify(rec));
        assert.ok(rec.off >= 2 && rec.why.length >= 2, `${rname}: disabled choices with reasons`);
        assert.equal(rec.over || rec.chipOver, false, `${rname}: no overflow`);
        assert.ok(rec.rows.every(r => r.rows === 1 || r.last >= 3), `${rname}: no 1–2 character last line ${JSON.stringify(rec.rows)}`);
        assert.equal(rec.inside, true, `${rname}: inside the sheet`);
        assert.equal(rec.pageOver, false, `${rname}: no page overflow`);
        await tap(page, '.v2l-sheet [data-act="close"]');
        await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-act="rec-pick"]'));
        await settle(page);
      };
      const padBottom = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('.v2-live .v2l-padwrap .v2l-key')].map(k => k.getBoundingClientRect().bottom)));
      for (const bat of [true, false]) {
        await goHalf(page, bat);
        const key = bat ? offKey : defKey, keysBefore = {};
        await quick(page, key('K'));
        const first = await isHc();
        for (const hc of [first, !first]) { await setHc(hc); keysBefore[hc] = await padBottom(); }
        await quick(page, key('K'));
        for (const hc of [!first, first]) await lookPad(bat, hc, keysBefore);
        if (bat) {
          await viaSheet(page, 'GO');
          for (const hc of [first, !first]) await lookRec(hc);
        }
      }
      await c.close();
    }
    passed.push('S1 4 尺寸 × 一般／高對比：說明不溢出、不落單斷行，鍵盤仍在畫面內');

    assert.deepEqual(errors, [], 'no page errors');
    assert.equal(externalGitHub, 0, 'no external GitHub traffic');
    assert.deepEqual(hashes(), diskBefore, 'data/*.json unchanged');
    for (const p of passed) console.log('PASS', p);
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
