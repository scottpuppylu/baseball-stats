// WO-21a：場記抽出共用輸入模組（scorebook-input.js）後，比賽中的場記操作前後一致。
// 同一個預覽、同一串操作跑兩次：一次把 scorebook-v2.js 換回 5e4e6b6（WO-21a 之前）的原檔、scorebook-input.js 換成空檔，
// 一次用現在的檔案。每一步都比對比賽資料（activeGame，去掉時間產生的 id）和記分盤／sheet 的 HTML。
// 唯一允許的差異（總監 D2）：「全部紀錄 → 改一筆」改成安打、而那一筆沒有落點時，句子不再寫「null 方向」，改成和比賽中送出相同的寫法。
// 這一條另外列出（ALLOWED），其餘任何一個字不同都算失敗。
// 用法：node tests/ui-wo21a-scorer-parity.cjs（自己起隔離預覽，port 54531）。不寫 data/*.json。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn, execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const outDir = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const BASE = '5e4e6b6'; // WO-19 上線版；WO-21a 之前的場記
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));
const SIZES = process.env.WO21A_ALL_SIZES ? [[390, 844], [820, 1180], [1180, 820], [1440, 900]] : [[390, 844]];

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}
const oldSource = file => execFileSync('git', ['show', `${BASE}:${file}`], {cwd: root, encoding: 'utf8', maxBuffer: 32 << 20});

const tap = (page, selector) => page.evaluate(selector => {
  window.uiV2.live.state.busyUntil = 0;
  const el = document.querySelector(`.v2-live ${selector}`) || document.querySelector(`.v2-setup-host ${selector}`);
  if (!el) throw new Error(`missing ${selector}`);
  el.click();
}, selector);
const tapField = (page, [x, y]) => page.evaluate(([x, y]) => {
  const svg = document.querySelector('.v2l-sheet [data-v2-field]');
  document.getAnimations().forEach(a => { try { a.finish(); } catch { /* endless ones */ } }); // a sheet still sliding in moves the tap by half a pixel
  const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
  svg.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, clientX: p.x, clientY: p.y}));
}, [x, y]);

async function startGame(page) {
  await page.evaluate(() => switchMainTab('tabScorebook'));
  await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup [data-su="opponent"]'));
  await page.evaluate(() => {
    const {teamNames, guestNames} = getAllAvailablePlayerNames(); const all = [...teamNames, ...guestNames];
    const s = window.uiV2.live.state.setup;
    s.dh = false;
    s.lineup = all.slice(0, 10);
    while (s.lineup.length < 10) s.lineup.push(`選手${s.lineup.length + 1}`);
    s.pos = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'];
    s.touched = true;
    window.uiV2.live.render();
    const set = (key, value) => { const el = document.querySelector(`.v2l-setup [data-su="${key}"]`); el.value = value; el.dispatchEvent(new Event('input', {bubbles: true})); };
    set('date', '2026-12-15');
    set('opponent', 'WO21a 對照');
  });
  await tap(page, '[data-act="su-start"]');
  await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
}

// 一串操作：每種進攻結果、點落點、改型態、得分、2 出局時被擋的鍵、全部紀錄改一筆（含被擋、含 D2）、刪一筆、跑者出局、換局、防守。
const OPS = [
  ['off', 'GO', [180, 210]],
  ['off', '1H', [80, 150]],
  ['off', '2H', null],            // 沒點落點的安打（D2 的那一筆）
  ['off', 'FC', [300, 300], 'grounder'],
  ['snap'],                        // 2 出局：雙殺、高飛犧牲打不能按
  ['rec', 2, '1H'],                // 全部紀錄：2H（沒有落點）→ 1H（D2：唯一允許的差異）
  ['rec', 0, 'FC'],                // GO → FC
  ['rec', 1, 'GO'],                // 1H（有落點）→ GO：型態跟著規則
  ['recBlocked', 3, 'DP'],         // 那一筆之前已 2 出局 → 雙殺不能選
  ['recDel', 1],
  ['off', 'HR', [200, 80], null, 2],
  ['off', 'SF', [240, 110], 'line'],
  ['off', 'BB'],
  ['off', 'RO'],
  ['inning'],
  ['def', 'K'], ['def', 'GO'], ['def', 'HIT'], ['def', 'E'], ['def', 'FO'],
  ['inning'],
  ['off', '界外K'], ['off', 'E', [150, 260]], ['off', 'LO', [120, 120]], ['off', '3H', [360, 150]],
  ['rec', 3, 'K'],                 // 3H → K：落點換成捕手、型態 none
  ['rec', 0, 'BB']
];

async function runOps(page) {
  const steps = [];
  const snap = async label => steps.push(await page.evaluate(label => {
    const norm = s => String(s).replace(/\d{12,}/g, 'T');
    const g = JSON.parse(localStorage.getItem('rebas_active_game') || 'null');
    const strip = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'playId' || k === 'id' || k === 'startedAt' || k === 'updatedAt' || k === 'savedAt' ? undefined : x)));
    const pad = document.querySelector('.v2-live .v2l-padwrap');
    const sheet = document.querySelector('.v2l-sheet');
    // 畫面上看得到的是哪一頁：場記畫面有沒有顯示、目前是哪個分頁（只比 DOM 會漏掉「畫面切走了」這種差異）。
    const live = document.querySelector('.v2-live');
    // R72 WO-57: the page the router sees, not the address bar: that is written a frame later and only settles on a real tap,
    // so with these scripted clicks a busy computer left it empty in one run and filled in the other.
    const view = [live ? live.getClientRects().length > 0 : 'none', window.flRoute.now(), document.title].join('|');
    return {label, game: norm(JSON.stringify(strip(g))), pad: pad ? norm(pad.outerHTML) : '', sheet: sheet && !sheet.closest('[hidden]') ? norm(sheet.innerHTML) : '', view};
  }, label));
  const bat = () => page.evaluate(() => { const g = JSON.parse(localStorage.getItem('rebas_active_game')); return isInningOurBat(g.ourRole, g.currentHalf); });
  for (const op of OPS) {
    const [kind, a, b, c, d] = op;
    if (process.env.WO21A_DEBUG) console.log("op", op.join(" "));
    if (kind === 'off') {
      const state = await page.evaluate(code => { const el = document.querySelector(`.v2-live [data-act="off"][data-code="${code}"]`); return el ? (el.disabled ? 'disabled' : 'on') : 'gone'; }, a);
      if (state !== 'on') { await snap(`${op.join(' ')} (${state})`); continue; }
      await tap(page, `[data-act="off"][data-code="${a}"]`);
      if (!['K', '界外K', 'BB', 'RO'].includes(a)) {
        if (b) await tapField(page, b);
        if (c) await tap(page, `.v2l-sheet [data-act="traj"][data-traj="${c}"]`);
        for (let i = 0; i < (d || 0); i++) await tap(page, '.v2l-sheet [data-act="runs"][data-d="1"]');
        await snap(`${a} sheet`);
        await tap(page, '.v2l-sheet [data-act="pa-submit"]');
      }
    } else if (kind === 'def') {
      const state = await page.evaluate(code => { const el = document.querySelector(`.v2-live [data-act="def"][data-code="${code}"]`); return el ? (el.disabled ? 'disabled' : 'on') : 'gone'; }, a);
      if (state !== 'on') { await snap(`${op.join(' ')} (${state})`); continue; }
      await tap(page, `[data-act="def"][data-code="${a}"]`);
    } else if (kind === 'inning') {
      if (await page.evaluate(() => !!document.querySelector('.v2-live [data-act="inning"]'))) await tap(page, '[data-act="inning"]');
      else { await tap(page, '[data-act="menu"]'); await tap(page, '.v2l-sheet [data-act="inning-direct"]'); }
    } else if (kind === 'rec' || kind === 'recBlocked' || kind === 'recDel') {
      await tap(page, '[data-act="menu"]');
      await tap(page, '.v2l-sheet [data-act="all"]');
      const ii = await page.evaluate(() => { const g = JSON.parse(localStorage.getItem('rebas_active_game')); return g.innings.length - 1; });
      await tap(page, `.v2l-sheet [data-act="rec"][data-ii="${ii}"][data-ri="${a}"]`);
      await snap(`rec ${a} sheet`);
      if (kind === 'recDel') await tap(page, '.v2l-sheet [data-act="rec-del"]');
      else {
        const disabled = await page.evaluate(code => !!document.querySelector(`.v2l-sheet [data-act="rec-pick"][data-code="${code}"]`)?.disabled, b);
        if (kind === 'recBlocked') assert.ok(disabled, `rec ${a}: ${b} is blocked`);
        else {
          await tap(page, `.v2l-sheet [data-act="rec-pick"][data-code="${b}"]`);
          await snap(`rec ${a} → ${b} picked`);
          await tap(page, '.v2l-sheet [data-act="rec-save"]');
        }
        if (await page.evaluate(() => !!document.querySelector('.v2l-sheet [data-act="close"]'))) await tap(page, '.v2l-sheet [data-act="close"]');
      }
      if (await page.evaluate(() => { const s = document.querySelector('.v2l-sheet'); return !!s && !s.closest('[hidden]') && !!s.innerHTML.trim(); })) {
        await page.evaluate(() => { const x = document.querySelector('.v2l-sheet [data-act="close"]'); if (x) x.click(); });
      }
    }
    await snap(op.join(' '));
  }
  void bat;
  return steps;
}

(async () => {
  const diskBefore = hashes();
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { preview = await startPreview(54531); url = 'http://127.0.0.1:54531'; }
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  const passed = [];
  const oldV2 = oldSource('scorebook-v2.js');
  assert.ok(!/scoreInput/.test(oldV2), 'the base scorebook-v2.js is the self-contained one');
  const run = async (which, w, h) => {
    const context = await browser.newContext({viewport: {width: w, height: h}, isMobile: w < 768, hasTouch: w < 1200});
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => route.abort());
    if (which === 'base') {
      await context.route(/\/scorebook-v2\.js(\?|$)/, route => route.fulfill({status: 200, contentType: 'application/javascript; charset=utf-8', body: oldV2}));
      await context.route(/\/scorebook-input\.js(\?|$)/, route => route.fulfill({status: 200, contentType: 'application/javascript; charset=utf-8', body: '/* base: not used */'}));
    }
    const page = await context.newPage();
    page.on('dialog', dialog => dialog.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
    page.on('pageerror', error => errors.push(`${which} ${w}: ${error.message}`));
    await page.goto(url + '/');
    await page.waitForFunction(() => window.teamRecords && window.uiV2 && window.uiV2.live && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    const shared = await page.evaluate(() => !!window.scoreInput);
    assert.equal(shared, which === 'new', `${which}: scoreInput ${which === 'new' ? 'loaded' : 'absent'}`);
    await page.evaluate(() => localStorage.removeItem('rebas_active_game'));
    await startGame(page);
    const steps = await runOps(page);
    if (process.env.WO21A_SHOTS) {
      fs.mkdirSync(process.env.WO21A_SHOTS, {recursive: true});
      // 截圖前等轉場動畫跑完（轉場中整個場記畫面是透明的，截到的會是背後的頁面）。
      // 計分板的結果閃色是計時器控制（不是動畫），也等它結束。
      await page.waitForFunction(() => !document.body.classList.contains('v2-fx') && !document.querySelector('.v2l-board[data-flash]') && document.getAnimations().every(a => a.playState !== 'running'), null, {timeout: 10000});
      await page.waitForTimeout(300);
      await page.screenshot({path: path.join(process.env.WO21A_SHOTS, `scorer-${which}-${w}x${h}.png`)});
    }
    await context.close();
    return steps;
  };
  const report = [];
  try {
    for (const [w, h] of SIZES) {
      const base = await run('base', w, h);
      const now = await run('new', w, h);
      assert.equal(now.length, base.length, 'same number of steps');
      const diffs = [];
      for (let i = 0; i < base.length; i++) {
        // R72 WO-52: the 高飛 key reads 犧牲打 large and 高飛 small (大字小字對調); everything else on the pad stays byte-identical.
        base[i].pad = base[i].pad.replace('<b>高飛</b><small>犧牲打</small>', '<b>犧牲打</b><small>高飛</small>').replace('<b>高飛</b><small>不能記</small>', '<b>犧牲打</b><small>不能記</small>');
        for (const part of ['game', 'pad', 'sheet', 'view']) {
          if (base[i][part] === now[i][part]) continue;
          diffs.push({step: base[i].label, part, base: base[i][part], now: now[i][part]});
        }
      }
      // D2：只有「改一筆 2H（沒有落點）→ 1H」那一筆的 desc 可以不同，而且必須正好是 null 方向 → 比賽中的寫法。
      const allowed = [];
      const bad = [];
      for (const d of diffs) {
        if (d.part !== 'game') { bad.push(d); continue; }
        const a = JSON.parse(d.base), b = JSON.parse(d.now);
        const fixed = JSON.stringify(a).replace(/擊出 null 方向一壘安打/g, '擊出一壘安打').replace(/掃出 null 平飛二壘安打/g, '掃出平飛二壘安打').replace(/擊出 null 方向 /g, '擊出 ');
        if (fixed === JSON.stringify(b) && /null 方向|null 平飛/.test(d.base)) allowed.push(d.step); else bad.push(d);
      }
      report.push({size: `${w}x${h}`, steps: base.length, labels: base.map(s => s.label), allowedSteps: allowed, bad: bad.map(d => ({step: d.step, part: d.part}))});
      if (bad.length) {
        fs.mkdirSync(outDir, {recursive: true});
        fs.writeFileSync(path.join(outDir, `wo21a-scorer-parity-${w}x${h}.json`), JSON.stringify(bad, null, 1));
      }
      assert.equal(bad.length, 0, `${w}x${h}: scorer output differs from ${BASE} at ${bad.map(d => `${d.step} (${d.part})`).join(', ')}`);
      assert.ok(allowed.length > 0, 'the D2 case was exercised (old: 「null 方向」)');
      passed.push(`${w}x${h} 場記 ${base.length} 步與 ${BASE} 一致；D2 允許差異出現在 ${allowed.length} 步（從「改一筆 2H→1H」那一步起）`);
    }
    assert.deepEqual(errors, [], 'no page errors');
    assert.deepEqual(hashes(), diskBefore, 'data/*.json unchanged');
    fs.mkdirSync(outDir, {recursive: true});
    fs.writeFileSync(path.join(outDir, 'wo21a-scorer-parity.json'), JSON.stringify(report, null, 1));
    console.log(passed.join('\n'));
    console.log(`WO-21a scorer parity: ${passed.length} size(s) passed`);
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
