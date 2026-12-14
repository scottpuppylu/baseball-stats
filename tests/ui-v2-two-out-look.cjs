// WO-05 B8-5（PO-55c）版面：已 2 出局時 disabled 的雙殺／犧飛鍵與鍵盤上方說明、改一筆 sheet 的 disabled 選項與原因。
//   4 個尺寸（390×844、768×1024、1024×768、1440×900）× 一般／高對比，各截進攻鍵盤、防守鍵盤、改一筆 sheet。
//   檢查：說明與原因不溢出、沒有一兩個字落單的斷行；disabled 鍵是虛線框、字一行；鍵都在鍵盤內；頁面不橫向溢出；
//   說明沒有把原本在畫面內的鍵擠出畫面。擋下的邏輯在 tests/ui-v2-two-out-block.cjs。
// 用法：node tests/ui-v2-two-out-look.cjs（自己起隔離預覽，port 54525）；截圖到 UI_QA_OUTPUT（預設系統暫存）。不寫 data/*.json。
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
  if (!url) { preview = await startPreview(54525); url = 'http://127.0.0.1:54525'; }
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
  const settle = page => page.waitForFunction(() => !document.querySelector('.v2-live').getAnimations({subtree: true}).some(a => a.playState === 'running' && !(a.effect && a.effect.getTiming().iterations === Infinity)));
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
    // ---------- S1：4 尺寸 × 一般／高對比 ----------
    for (const [w, h, tag] of [[390, 844, 'phone'], [768, 1024, 'tablet-portrait'], [1024, 768, 'tablet-landscape'], [1440, 900, 'desktop']]) {
      const {c, page} = await context(w, h);
      await startGame(page);
      for (const hc of [false, true]) {
        if (hc !== await page.evaluate(() => document.querySelector('.v2-live').classList.contains('hc'))) {
          await tap(page, '.v2-live [data-act="menu"]');
          await page.waitForSelector('.v2l-sheet [data-act="hc"]', {state: 'visible'});
          await tap(page, '.v2l-sheet [data-act="hc"]');
          await tap(page, '.v2l-sheet [data-act="close"]');
          await page.waitForFunction(() => !document.querySelector('.v2l-sheet [data-act="hc"]'));
          await settle(page);
        }
        assert.equal(await page.evaluate(() => document.querySelector('.v2-live').classList.contains('hc')), hc, `${tag}: hc ${hc}`);
        for (const bat of [true, false]) {
          await goHalf(page, bat);
          const key = bat ? offKey : defKey;
          await quick(page, key('K'));
          const keysBefore = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.v2-live .v2l-padwrap .v2l-key')].map(k => k.getBoundingClientRect().bottom)));
          await quick(page, key('K'));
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
          console.log('LOOK', name, JSON.stringify({...look, keysBefore}));
          assert.equal(look.note, bat ? OFF_NOTE : DEF_NOTE, `${name}: note`);
          assert.equal(look.off, bat ? 2 : 1, `${name}: disabled keys`);
          assert.equal(look.noteOver, false, `${name}: note does not overflow`);
          assert.ok(look.noteRows.rows === 1 || look.noteRows.last >= 3, `${name}: no 1–2 character last line ${JSON.stringify(look.noteRows)}`);
          assert.equal(look.offLabels, true, `${name}: disabled key labels on one line`);
          assert.equal(look.keysInside, true, `${name}: keys inside the pad`);
          assert.equal(look.offStyle, 'dashed', `${name}: disabled keys have a dashed border`);
          assert.ok(look.offEdge.length >= 3 && (look.offEdge[3] ?? 1) >= .5 && Math.min(...look.offEdge.slice(0, 3)) >= 200, `${name}: the dashed border is visible (light, alpha >= .5): ${look.offEdge}`);
          assert.equal(look.pageOver, false, `${name}: no page overflow`);
          if (keysBefore <= look.vh + 1) assert.ok(look.keysBottom <= look.vh + 1, `${name}: the note does not push keys off screen (${look.keysBottom} > ${look.vh})`);
          if (bat) {
            await viaSheet(page, 'GO');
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
          }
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
