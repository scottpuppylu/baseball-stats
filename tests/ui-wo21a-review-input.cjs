// WO-21a：覆盤補紀錄改用場記同一套輸入（scorebook-input.js）。只在隔離預覽跑，GitHub 用預覽的假 API，不寫 data/*.json。
//
// 用法：node tests/ui-wo21a-review-input.cjs                （自己起隔離預覽，port 54533）
//       WO21A_SHOTS=D:\baseball-analytics-out\WO-21a\shots node tests/ui-wo21a-review-input.cjs   （另外存 4 尺寸截圖）
//
// - RG-04／RG-07 修改：任一筆「編輯」開場記同一套結果鍵盤；改結果時出局數、型態、句子跟著改；點球場存 location＋x＋y；存回原位置。
// - RG-05 插入／新增：「在這筆之前插入」插在該筆之前；打者預設＝前一筆的下一棒；結果預設「未選」，沒選「新增」按不下去。
// - RG-02 出局防呆：會讓半局超過 3 出局的結果鍵停用並寫原因；就算硬按，存檔前也會擋下、資料不動、不上傳。
// - RG-01：舊紀錄 outsAdded 和結果不一致時，打開直接儲存就對齊（G3 修資料用的就是這一條）。
// - RG-22：比分兩格都清空＝未記錄（scoreTracked=false，scoreCheck → flagged-untracked）；只清一格不存；0:0 是真比分。
// - WO-21b：換投／換人從某一筆起一起改、防守插在中間、補半局與刪空半局、先攻後攻對調、終場要不要一起改（只問）、
//   改打線與守位、修改紀錄看得到改了什麼也改得回去、刪掉的比賽找得回來。每一項：沒選到的紀錄不變、按復原和原本完全相同。
// - 記分中的比賽不能插入；4 尺寸 sheet 不溢出、按鈕 ≥44 px、儲存鈕不用捲。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));
const SHOTS = process.env.WO21A_SHOTS || '';
const SIZES = [[390, 844], [820, 1180], [1180, 820], [1440, 900]];
const ID = 'game_wo21a_review';
const LINEUP = ['劉憬翰', '陳泓銘', '簡承均', '楊智翔', '林楊大禎', '洪銘駿', '孫煜哲', '吳侑宸', '廖仲毅'];
const pa = (playId, slot, result, outsAdded, extra = {}) => ({playId, batterName: LINEUP[slot - 1], slot, result, trajectory: result === 'K' || result === 'BB' ? 'none' : 'grounder', location: result === 'K' || result === 'BB' ? 'C' : 'SS', x: 0.4, y: 0.55, runsScored: 0, outsAdded, outsAtEnd: 0, desc: `${LINEUP[slot - 1]} ${result}`, ...extra});
// 先攻：1 上 3 出局滿；1 下 2 個防守；2 上：保送、沒有落點的一壘安打、outsAdded 漏記的滾地（RG-01 的樣子）。
const GAME = {id: ID, date: '2026-12-01', opponent: 'WO21a 測試隊', tag: '友誼賽', ourRole: '先攻', status: 'finished', hasDh: false,
  lineup: LINEUP, pitcherName: '劉憬翰', finalScore: {us: 0, opp: 1},
  innings: [
    {inningNum: 1, topBottom: 'top', runs: 0, hits: 1, plateAppearances: [
      pa('p1', 1, 'GO', 1, {outsAtEnd: 1}), pa('p2', 2, '1H', 0, {outsAtEnd: 1, trajectory: 'line', location: 'LF', x: 0.2, y: 0.3}), pa('p3', 3, 'K', 1, {outsAtEnd: 2}), pa('p4', 4, 'FO', 1, {outsAtEnd: 3, trajectory: 'fly', location: 'RC', x: 0.62, y: 0.2})]},
    {inningNum: 1, topBottom: 'bottom', runs: 1, hits: 0, defensiveEvents: [
      {id: 'd1', pitcher: '劉憬翰', type: 'K', runs: 0, outsAdded: 1, outsAtEnd: 1, desc: '三振'},
      {id: 'd2', pitcher: '劉憬翰', type: 'GO', runs: 1, outsAdded: 1, outsAtEnd: 2, desc: '內野滾地刺殺'}]},
    {inningNum: 2, topBottom: 'top', runs: 0, hits: 1, plateAppearances: [
      pa('p5', 5, 'BB', 0), pa('p6', 6, '1H', 0, {trajectory: 'line', location: null, x: null, y: null, desc: '洪銘駿 擊出一壘安打'}), pa('p7', 7, 'GO', 0, {desc: '孫煜哲 GO'})]}
  ]};

// WO-21b：打線走完一輪、對手半局換過投手的比賽。
const def = (id, pitcher, type, runs, outsAdded, outsAtEnd) => ({id, pitcher, type, runs, outsAdded, outsAtEnd, desc: ''});
const FIX = {id: 'game_wo21b_fix', date: '2026-12-02', opponent: 'WO21b 測試隊', tag: '友誼賽', ourRole: '先攻', status: 'finished', scoreTracked: true, hasDh: false, dhSlot: null,
  lineup: [...LINEUP], startingLineup: [...LINEUP], lineupPositions: ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RF'], startingPositions: ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RF'],
  positionChanges: [], substitutions: [], pitcherName: LINEUP[0], finalScore: {us: 0, opp: 1},
  innings: [
    {inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [pa('f1', 1, 'GO', 1, {outsAtEnd: 1}), pa('f2', 2, 'K', 1, {outsAtEnd: 2}), pa('f3', 3, 'K', 1, {outsAtEnd: 3})], defensiveEvents: []},
    {inningNum: 1, topBottom: 'bottom', runs: 0, hits: 0, plateAppearances: [], defensiveEvents: [def('e1', LINEUP[0], 'K', 0, 1, 1), def('e2', LINEUP[0], 'GO', 0, 1, 2)]},
    {inningNum: 2, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [pa('f4', 4, 'BB', 0), pa('f5', 5, 'BB', 0), pa('f6', 6, 'BB', 0), pa('f7', 7, 'K', 1, {outsAtEnd: 1}), pa('f8', 8, 'K', 1, {outsAtEnd: 2}), pa('f9', 9, 'K', 1, {outsAtEnd: 3})], defensiveEvents: []},
    {inningNum: 2, topBottom: 'bottom', runs: 1, hits: 1, plateAppearances: [], defensiveEvents: [def('e3', LINEUP[0], 'HIT', 1, 0, 0), def('e4', LINEUP[0], 'K', 0, 1, 1), def('e5', LINEUP[3], 'K', 0, 1, 2)]},
    {inningNum: 3, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [pa('f10', 1, 'K', 1, {outsAtEnd: 1}), pa('f11', 2, 'K', 1, {outsAtEnd: 2})], defensiveEvents: []}
  ]};

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}
async function settle(page) {
  let last = -1;
  for (let i = 0; i < 60; i++) {
    const n = await page.evaluate(() => (typeof gamesWritesInFlight !== 'undefined' && gamesWritesInFlight > 0 ? -2 : window.__previewWrites.length));
    if (n >= 0 && n === last) return page.evaluate(() => window.__previewWrites.slice());
    last = n;
    await page.waitForTimeout(400);
  }
  throw new Error('writes did not settle');
}
const gameOf = page => page.evaluate(id => JSON.parse(JSON.stringify(allGames.find(g => g.id === id))), ID);

(async () => {
  const diskBefore = hashes();
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { preview = await startPreview(54533); url = 'http://127.0.0.1:54533'; }
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  const passed = [];
  const open = async (width = 390, height = 844) => {
    const context = await browser.newContext({viewport: {width, height}, isMobile: width < 768, hasTouch: width < 1024});
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => route.abort());
    const page = await context.newPage();
    page.on('dialog', dialog => dialog.accept()); await page.addInitScript(require('./auto-confirm.cjs'));
    page.on('pageerror', error => errors.push(`${width}: ${error.message}`));
    if (process.env.WO21A_DEBUG) page.on('console', m => console.log('page:', m.text()));
    await page.goto(url + '/');
    await page.waitForFunction(() => window.teamRecords && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    await page.evaluate(game => {
      const i = allGames.findIndex(x => x.id === game.id); const copy = JSON.parse(JSON.stringify(game));
      if (i >= 0) allGames[i] = copy; else allGames.push(copy);
      renderAll();
      window.__previewWrites.length = 0;
    }, GAME);
    await page.waitForFunction(() => window.uiV2 && window.reviewV2 && window.scoreInput);
    await page.evaluate(() => switchMainTab('tabGames'));
    await page.waitForFunction(() => document.querySelector('.v2r[data-v2r]'));
    await page.evaluate(() => Promise.all([window.reviewV2.need('reviewV2Detail', 'review-v2/review-detail.js'), window.reviewV2.need('reviewV2Edit', 'review-v2/review-edit.js')]));
    await page.evaluate(id => { window.reviewV2.ui.id = id; window.reviewV2.redraw(); }, ID);
    await page.evaluate(() => document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click());
    return {context, page};
  };
  const tap = (page, selector) => page.locator(selector).first().click();
  const still = page => page.waitForFunction(() => (document.querySelector('.v2r-layer')?.getAnimations({subtree: true}) || []).every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  const done = async page => { await page.evaluate(() => window.reviewV2Edit && window.reviewV2Edit.idle()); return settle(page); };
  const openDetail = async (page, inn, i) => { await tap(page, `.v2r [data-r="pa"][data-inn="${inn}"][data-i="${i}"]`); await page.waitForSelector('.v2r-sheet [data-r]', {state: 'visible'}); };
  const sheetOpen = async page => { await page.waitForSelector('.v2r-sheet [data-r="save"]', {state: 'visible'}); await still(page); };
  // 真的用滑鼠點球場（400 座標 → 螢幕座標），走 pickFromPoint 反算。
  const clickField = async (page, x, y) => {
    await page.evaluate(() => document.querySelector('.v2r-sheet [data-v2-field]').scrollIntoView({block: 'center', behavior: 'instant'}));
    await still(page);
    await page.waitForTimeout(150);
    const p = await page.evaluate(([x, y]) => {
      const svg = document.querySelector('.v2r-sheet [data-v2-field]');
      const q = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
      return {x: q.x, y: q.y};
    }, [x, y]);
    await page.mouse.click(p.x, p.y);
  };
  const keyState = (page, v) => page.evaluate(v => { const b = document.querySelector(`.v2r-sheet [data-r="set"][data-k="result"][data-v="${v}"]`); return b ? {disabled: b.disabled, label: b.getAttribute('aria-label') || '', pressed: b.getAttribute('aria-pressed')} : null; }, v);
  const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, {recursive: true}); await page.screenshot({path: path.join(SHOTS, name)}); } };
  // 溢出與觸控大小：sheet 內每個可見按鈕 ≥44 px（球場與選單除外），水平不溢出。
  const layout = page => page.evaluate(() => {
    const sheet = document.querySelector('.v2r-sheet');
    const vw = document.documentElement.clientWidth;
    const small = [...sheet.querySelectorAll('button')].filter(b => b.offsetParent && !b.closest('svg')).map(b => b.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length;
    const over = [...sheet.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > vw + 0.5 || r.left < -0.5); }).length;
    const save = sheet.querySelector('[data-r="save"]').getBoundingClientRect();
    return {small, over, saveVisible: save.top >= 0 && save.bottom <= innerHeight, docOver: document.documentElement.scrollWidth > vw};
  });
  try {
    {
      const {context, page} = await open();
      const before = await gameOf(page);

      // ---------- RG-04／RG-07：修改 2 上第 2 筆（沒有落點的一壘安打）→ 點左外野 → 二壘安打 → 存回原位置 ----------
      await openDetail(page, 2, 1);
      await tap(page, '.v2r-sheet [data-r="edit"]');
      await sheetOpen(page);
      assert.equal((await keyState(page, '1H')).pressed, 'true', 'edit: the current result is selected');
      assert.ok(await page.locator('.v2r-sheet [data-v2-field]').count(), 'edit: the field is there for a batted ball');
      await tap(page, '.v2r-sheet [data-r="set"][data-k="result"][data-v="2H"]');
      await clickField(page, 80, 150);
      assert.match(await page.locator('.v2r-sheet [data-v2r-loc]').innerText(), /LF/, 'the picked spot is shown');
      await shot(page, 'review-edit-390.png');
      await tap(page, '.v2r-sheet [data-r="save"]');
      let writes = await done(page);
      assert.deepEqual(writes, ['data/games.json', 'data/logs.json'], 'edit writes games then logs');
      let g = await gameOf(page);
      let r = g.innings[2].plateAppearances[1];
      assert.equal(g.innings[2].plateAppearances.length, 3, 'edit keeps the count');
      assert.equal(r.playId, 'p6', 'edit saves back to the same position');
      assert.equal(r.result, '2H');
      assert.equal(r.location, 'LF');
      assert.ok(Math.abs(r.x * 400 - 80) < 2 && Math.abs(r.y * 400 - 150) < 2, `x/y saved where tapped (${r.x}, ${r.y})`);
      assert.equal(r.outsAdded, 0);
      assert.match(r.desc, /二壘安打/, 'the sentence follows the result');
      assert.equal(g.innings[2].hits, 1, 'half hits recounted');
      passed.push('RG-04／RG-07 修改：同一套結果鍵盤、點球場存 location＋x＋y、句子跟著改、存回原位置');

      // ---------- RG-01：舊紀錄 outsAdded 漏記（滾地 0 出局），打開直接儲存就對齊 ----------
      await openDetail(page, 2, 2);
      await tap(page, '.v2r-sheet [data-r="edit"]');
      await sheetOpen(page);
      await tap(page, '.v2r-sheet [data-r="save"]');
      await done(page);
      g = await gameOf(page);
      r = g.innings[2].plateAppearances[2];
      assert.deepEqual([r.result, r.outsAdded, r.outsAtEnd, r.desc], ['GO', 1, 1, '孫煜哲 GO'], 'RG-01: outsAdded follows the result, the sentence is untouched');
      passed.push('RG-01 打開直接儲存：outsAdded 和結果對齊、outsAtEnd 重算、說明句不動');

      // ---------- 總監 G2 裁示 E1(b)：修改既有紀錄時換打者，棒次跟著改（和新增、插入一致），換回來也回原棒次 ----------
      for (const [name, slot] of [[LINEUP[8], 9], [LINEUP[4], 5]]) {
        await openDetail(page, 2, 0);
        await tap(page, '.v2r-sheet [data-r="edit"]');
        await sheetOpen(page);
        await page.selectOption('.v2r-sheet [data-f="batterName"]', name);
        await tap(page, '.v2r-sheet [data-r="save"]');
        await done(page);
        g = await gameOf(page);
        r = g.innings[2].plateAppearances[0];
        assert.deepEqual([r.playId, r.batterName, r.slot, r.result, r.outsAdded], ['p5', name, slot, 'BB', 0], `edit: batter → ${name} moves the slot to ${slot}`);
        // 總監裁示：說明句跟著換成新打者的名字，舊名字不能留著。
        const old = name === LINEUP[8] ? LINEUP[4] : LINEUP[8];
        assert.ok(r.desc.includes(name) && !r.desc.includes(old), `edit: the sentence names the new batter (${r.desc})`);
      }
      passed.push('修改換打者：棒次和說明句都跟著改（換成第 9 棒→9，換回→5），結果和出局數不動');

      // ---------- RG-05：在 1 上第 3 筆（三振）之前插入 ----------
      await openDetail(page, 0, 2);
      assert.equal(await page.locator('.v2r-sheet [data-r="ins-pa"]').isDisabled(), false, 'insert is offered on a finished game');
      await tap(page, '.v2r-sheet [data-r="ins-pa"]');
      await sheetOpen(page);
      const ins = await page.evaluate(() => ({batter: document.querySelector('.v2r-sheet [data-f="batterName"]').value, title: document.querySelector('.v2r-sheet').innerText, save: document.querySelector('.v2r-sheet [data-r="save"]').disabled, pressed: document.querySelectorAll('.v2r-sheet [data-k="result"][aria-pressed="true"]').length}));
      assert.equal(ins.batter, LINEUP[2], 'insert: the batter defaults to the next slot after the previous record');
      assert.match(ins.title, /在第 3 筆之前插入/);
      assert.match(ins.title, /結果（未選）/, 'insert: the result starts unselected');
      assert.equal(ins.pressed, 0, 'insert: no result key is pressed');
      assert.equal(ins.save, true, 'insert: 新增 is disabled until a result is picked');
      // 上一筆存檔的「復原」條還在（6 秒內）時，不能蓋住 sheet 的「新增」。
      const onTop = await page.evaluate(() => { const b = document.querySelector('.v2r-sheet [data-r="save"]'); const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return {snack: !!document.querySelector('.v2r-snackbox:not([hidden])'), top: !!hit && b.contains(hit)}; });
      assert.ok(onTop.top, `新增 is not covered by the undo bar ${JSON.stringify(onTop)}`);
      // RG-02：這半局已 3 出局，會加出局的鍵停用、寫原因；安打可以按。
      const go = await keyState(page, 'GO');
      assert.equal(go.disabled, true, 'GO is blocked in a half that already has 3 outs');
      assert.match(go.label, /超過 3 出局/);
      assert.match(await page.locator('.v2r-sheet .v2r-why').first().innerText(), /超過 3 出局/, 'the reason is written under the keys');
      assert.equal((await keyState(page, '1H')).disabled, false);
      await shot(page, 'review-insert-390.png');
      // 硬按被停用的鍵（拿掉 disabled 再點）：存檔前的防呆一樣擋下，資料不動、不上傳。
      const beforeForce = await gameOf(page);
      await page.evaluate(() => { window.__previewWrites.length = 0; });
      await page.evaluate(() => { const b = document.querySelector('.v2r-sheet [data-k="result"][data-v="GO"]'); b.disabled = false; b.click(); });
      await page.evaluate(() => document.querySelector('.v2r-sheet [data-r="save"]').click());
      await page.waitForSelector('.v2r-sheet [role="alert"].v2r-why', {state: 'visible'});
      assert.match(await page.locator('.v2r-sheet [role="alert"].v2r-why').innerText(), /^不能存：.*超過 3 出局/);
      assert.deepEqual(await settle(page), [], 'blocked save writes nothing');
      assert.deepEqual(await gameOf(page), beforeForce, 'blocked save leaves the game unchanged');
      passed.push('RG-02 出局防呆：鍵停用並寫原因；硬按也在存檔前擋下，資料不動、不上傳');
      await tap(page, '.v2r-sheet [data-r="set"][data-k="result"][data-v="1H"]');
      assert.equal(await page.locator('.v2r-sheet [data-r="save"]').isDisabled(), false, 'picking a result enables 新增');
      await tap(page, '.v2r-sheet [data-r="save"]');
      await done(page);
      g = await gameOf(page);
      const top1 = g.innings[0].plateAppearances;
      assert.deepEqual(top1.map(x => x.playId.startsWith('play_') ? 'new' : x.playId), ['p1', 'p2', 'new', 'p3', 'p4'], 'inserted before the chosen record');
      assert.deepEqual([top1[2].batterName, top1[2].slot, top1[2].result, top1[2].outsAdded], [LINEUP[2], 3, '1H', 0]);
      assert.deepEqual(top1.map(x => x.outsAtEnd), [1, 1, 1, 2, 3], 'outsAtEnd recounted after the insert');
      assert.equal(g.innings[0].hits, 2);
      passed.push('RG-05 插入：插在該筆之前、打者預設下一棒、結果未選時不能新增、出局數重算');

      // 復原：6 秒內按「復原」回到插入前。
      await page.waitForSelector('.v2r-snackbox [data-r="undo"]', {state: 'visible'});
      await page.locator('.v2r-snackbox [data-r="undo"]').click();
      await done(page);
      assert.deepEqual((await gameOf(page)).innings[0], beforeForce.innings[0], 'undo removes the inserted record');
      passed.push('插入後 6 秒內可復原');

      // ---------- RG-05：2 上「＋新增」：打者預設＝最後一筆的下一棒（第 8 棒）；跑者出局 ----------
      await tap(page, '.v2r [data-r="add-pa"][data-inn="2"]');
      await sheetOpen(page);
      assert.equal(await page.evaluate(() => document.querySelector('.v2r-sheet [data-f="batterName"]').value), LINEUP[7], 'append: next batter after the last record');
      await tap(page, '.v2r-sheet [data-r="set"][data-k="result"][data-v="OUT"]');
      assert.equal(await page.locator('.v2r-sheet [data-v2-field]').count(), 0, 'runner out needs no spot');
      await tap(page, '.v2r-sheet [data-r="save"]');
      await done(page);
      g = await gameOf(page);
      r = g.innings[2].plateAppearances.slice(-1)[0];
      assert.deepEqual([r.result, r.isRunnerOut, r.location, r.outsAdded, r.outsAtEnd, r.batterName], ['OUT', true, 'Bases', 1, 2, LINEUP[7]]);
      assert.match(r.playId, /^play_runner_/, 'runner out keeps the play_runner_ id like the scorer');
      assert.equal('battingSide' in r, false, 'PO-31: new record has no battingSide');
      passed.push('RG-05 ＋新增：打者預設下一棒；跑者出局和場記同一種寫法');

      // ---------- RG-22：比分 ----------
      const info = async (us, opp) => {
        await page.evaluate(() => document.querySelector('.v2r [data-r="menu"]').click());
        await page.waitForSelector('.v2r-sheet [data-r="info"]', {state: 'visible'});
        await page.locator('.v2r-sheet [data-r="info"]').click();
        await page.waitForSelector('.v2r-sheet [data-f="us"]', {state: 'visible'});
        await page.fill('.v2r-sheet [data-f="us"]', us);
        await page.fill('.v2r-sheet [data-f="opp"]', opp);
        await page.locator('.v2r-sheet [data-r="save"]').click();
      };
      const beforeScore = await gameOf(page);
      await page.evaluate(() => { window.__previewWrites.length = 0; });
      await info('', '1');
      await page.waitForSelector('.v2r-sheet [role="alert"].v2r-why', {state: 'visible'});
      assert.match(await page.locator('.v2r-sheet [role="alert"].v2r-why').innerText(), /兩隊都填，或兩格都清空/);
      assert.deepEqual(await settle(page), [], 'one empty box: nothing is written');
      assert.deepEqual(await gameOf(page), beforeScore, 'one empty box: game unchanged');
      await page.evaluate(() => { const x = document.querySelector('.v2r-sheet [data-r="close"]') || document.querySelector('.v2r-layer [data-r="close"]'); if (x) x.click(); });
      await page.waitForTimeout(300);
      await info('', '');
      await done(page);
      g = await gameOf(page);
      const sc = await page.evaluate(id => { const g = allGames.find(x => x.id === id); return {recorded: isGameScoreRecorded(g)}; }, ID);
      assert.equal(g.scoreTracked, false, 'both empty → scoreTracked false');
      assert.deepEqual(g.finalScore, beforeScore.finalScore, 'finalScore object kept (old screens read it to tell finished games)');
      assert.equal(sc.recorded, false, 'both empty → score not recorded (flagged-untracked)');
      await page.waitForTimeout(6500); // 等復原鍵消失再開下一個
      await info('0', '0');
      await done(page);
      g = await gameOf(page);
      assert.deepEqual([g.finalScore, g.scoreTracked], [{us: 0, opp: 0}, true], '0:0 typed in is a real score');
      assert.equal(await page.evaluate(id => isGameScoreRecorded(allGames.find(x => x.id === id)), ID), true);
      passed.push('RG-22 比分：只清一格不存；兩格清空＝未記錄（flagged-untracked）；0:0 是真比分');

      // ---------- 記分中的比賽不能插入 ----------
      const live = await page.evaluate(async id => {
        const g = allGames.find(x => x.id === id);
        window.activeGame = g; g.status = 'in_progress';
        window.reviewV2.cache.drop(g); window.reviewV2.redraw();
        document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click();
        document.querySelector('.v2r [data-r="pa"][data-inn="0"][data-i="0"]').click();
        await new Promise(r => setTimeout(r, 400));
        const ins = document.querySelector('.v2r-sheet [data-r="ins-pa"]');
        const before = window.__previewWrites.length;
        window.reviewV2Edit.openPa(id, 0, 0, 'insert');
        const opened = !!document.querySelector('.v2r-sheet [data-r="save"]');
        g.status = 'finished'; window.activeGame = null; window.reviewV2.cache.drop(g); window.reviewV2.redraw();
        return {disabled: !!ins && ins.disabled, opened, writes: window.__previewWrites.length - before};
      }, ID);
      assert.deepEqual(live, {disabled: true, opened: false, writes: 0}, 'live game: insert disabled and refused');
      passed.push('記分中的比賽：插入鈕停用、直接呼叫也不開');
      void before;
      await context.close();
    }

    // ---------- 4 尺寸：修改、插入、點落點的 sheet 不溢出、按鈕 ≥44 px、儲存鈕不用捲 ----------
    for (const [w, h] of SIZES) {
      const {context, page} = await open(w, h);
      for (const kind of ['edit', 'insert']) {
        await openDetail(page, 2, 1);
        await tap(page, `.v2r-sheet [data-r="${kind === 'edit' ? 'edit' : 'ins-pa'}"]`);
        await sheetOpen(page);
        await tap(page, '.v2r-sheet [data-r="set"][data-k="result"][data-v="2H"]');
        await clickField(page, 300, 150);
        await page.evaluate(() => document.querySelector('.v2r-sheet').scrollTo(0, 0));
        await still(page);
        const lay = await layout(page);
        assert.deepEqual([lay.small, lay.over, lay.docOver], [0, 0, false], `${w}x${h} ${kind}: no small buttons or overflow ${JSON.stringify(lay)}`);
        assert.ok(lay.saveVisible, `${w}x${h} ${kind}: save visible without scrolling`);
        await shot(page, `review-${kind}-${w}x${h}.png`);
        await page.evaluate(() => { const x = document.querySelector('.v2r-layer [data-r="close"]'); if (x) x.click(); });
        await page.waitForFunction(() => !document.querySelector('.v2r-sheet [data-r="save"]') || !document.querySelector('.v2r-sheet [data-r="save"]').offsetParent);
      }
      assert.deepEqual(await settle(page), [], `${w}x${h}: looking writes nothing`);
      passed.push(`${w}x${h} 修改／插入／點落點：溢出 0、觸控 ≥44 px、儲存鈕不用捲`);
      await context.close();
    }

    // ---------- WO-21b：一次改一串、補半局、對調、打線、修改紀錄、找回比賽 ----------
    {
      const {context, page} = await open();
      const get = () => page.evaluate(id => { const g = allGames.find(x => x.id === id); return g ? JSON.parse(JSON.stringify(g)) : null; }, FIX.id);
      await page.evaluate(game => { allGames.push(JSON.parse(JSON.stringify(game))); renderAll(); window.reviewV2.ui.id = game.id; window.reviewV2.redraw(); }, FIX);
      const records = g => Object.fromEntries(g.innings.flatMap(inn => [...(inn.plateAppearances || []), ...(inn.defensiveEvents || [])]).map(x => [x.playId || x.id, x]));
      const changed = (a, b) => { const x = records(a), y = records(b); return Object.keys({...x, ...y}).filter(k => JSON.stringify(x[k]) !== JSON.stringify(y[k])); };
      const pick = async (field, value) => { await page.locator(`.v2r-sheet ${field}`).first().selectOption(value); };
      const undo = async what => { await tap(page, '.v2r-snackbox [data-r="undo"]'); await done(page); assert.deepEqual(await get(), what.before, `${what.name}: undo restores the whole game`); };
      const openRow = async (kind, inn, i, act = 'edit') => { await tap(page, `.v2r [data-r="${kind}"][data-inn="${inn}"][data-i="${i}"]`); await tap(page, `.v2r-sheet [data-r="${act}"]`); await sheetOpen(page); };
      const menu = async act => { await page.evaluate(() => document.querySelector('.v2r [data-r="menu"]').click()); await tap(page, `.v2r-sheet [data-r="${act}"]`); };
      const fits = async name => { await still(page); const l = await page.evaluate(() => { const s = document.querySelector('.v2r-sheet'), vw = document.documentElement.clientWidth; return [[...s.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && !e.closest('.v2r-table') && (r.right > vw + 0.5 || r.left < -0.5); }).length, [...s.querySelectorAll('button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).length]; }); assert.deepEqual(l, [0, 0], `${name}: no overflow, buttons at least 44 px`); await shot(page, `wo21b-${name}.png`); };
      let before = await get();

      // RG-09 換投：從 1 下第 2 筆起，到下一次換投（e5）為止
      await openRow('def', 1, 1);
      assert.equal(await page.locator('.v2r-scope').count(), 0, 'nothing is asked until the pitcher changes');
      await pick('[data-f="pitcher"]', LINEUP[5]);
      assert.match(await page.locator('.v2r-scope').innerText(), /後面 2 筆一起改/);
      await tap(page, '.v2r-scope [data-v="many"]');
      await fits('pitcher');
      await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      let after = await get();
      assert.deepEqual(changed(before, after), ['e2', 'e3', 'e4'], 'pitcher: only the run up to the next change');
      assert.ok(['e2', 'e3', 'e4'].every(k => records(after)[k].pitcher === LINEUP[5]));
      await undo({name: 'pitcher', before});
      await openRow('def', 1, 1); await pick('[data-f="pitcher"]', LINEUP[5]); await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      assert.deepEqual(changed(before, await get()), ['e2'], 'pitcher: one record only is the default');
      await undo({name: 'pitcher-one', before});

      // RG-13 防守插在中間：預設投手＝前一筆的投手，出局數重算
      await openRow('def', 3, 1, 'ins-def');
      await tap(page, '.v2r-sheet [data-k="type"][data-v="FO"]'); await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      after = await get();
      const half = after.innings[3].defensiveEvents;
      assert.deepEqual([half.map(e => e.type).join(), half.map(e => e.outsAtEnd).join(), half[1].pitcher], ['HIT,FO,K,K', '0,1,2,3', LINEUP[0]], 'insert: position, outs and pitcher');
      await undo({name: 'insert-def', before});

      // RG-03 得分改了和終場不同：只問；按了才改終場
      await openRow('def', 3, 0); await tap(page, '.v2r-sheet [data-r="inc"][data-k="runs"][data-d="1"]'); await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      assert.equal((await get()).finalScore.opp, 1, 'the final score is never changed without asking');
      await shot(page, 'wo21b-final.png');
      await tap(page, '.v2r-snackbox [data-r="snack-more"]'); await done(page);
      after = await get();
      assert.deepEqual([after.finalScore, after.innings[3].runs], [{us: 0, opp: 2}, 2]);
      await page.evaluate(([id, text]) => { allGames[allGames.findIndex(g => g.id === id)] = JSON.parse(text); window.reviewV2.redraw(); }, [FIX.id, JSON.stringify(before)]);

      // RG-08 換人：第 2 棒從 3 上起換成名單外的人；只動那一棒之後的打席
      await openRow('pa', 0, 1);
      const sub = await page.evaluate(line => [...document.querySelectorAll('.v2r-sheet [data-f="batterName"] option')].map(o => o.value).find(n => !line.includes(n)), LINEUP);
      await pick('[data-f="batterName"]', LINEUP[4]);
      assert.equal(await page.locator('.v2r-scope').count(), 0, 'a batter of another slot is a wrong name, not a substitution');
      await pick('[data-f="batterName"]', sub);
      assert.match(await page.locator('.v2r-scope').innerText(), /後面 1 個打席一起改/);
      await tap(page, '.v2r-scope [data-v="many"]');
      await fits('sub');
      await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      after = await get();
      assert.deepEqual(changed(before, after), ['f2', 'f11']);
      assert.deepEqual([after.lineup[1], after.startingLineup[1], after.substitutions.length, after.substitutions[0].outPlayer, after.substitutions[0].inPlayer, after.substitutions[0].inning, after.substitutions[0].half], [sub, LINEUP[1], 1, LINEUP[1], sub, 1, 'top']);
      await undo({name: 'sub', before});

      // 改打線：第 1、3 棒對調，打席的名字跟著棒次改；守位對調
      await menu('lineup'); await sheetOpen(page);
      await pick('[data-f="n"][data-i="0"]', LINEUP[2]);
      await pick('[data-f="p"][data-i="1"]', 'SS');
      await fits('lineup');
      await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      after = await get();
      assert.deepEqual([after.lineup[0], after.lineup[2], after.startingLineup[0], after.lineupPositions[1], after.lineupPositions[5]], [LINEUP[2], LINEUP[0], LINEUP[2], 'SS', 'C']);
      assert.deepEqual(changed(before, after), ['f1', 'f3', 'f10']);
      await undo({name: 'lineup', before});

      // RG-10 補半局、刪空半局
      assert.equal(await page.locator('.v2r-addhalf').innerText(), '＋補 3 局下');
      await tap(page, '.v2r-addhalf'); await done(page);
      after = await get();
      assert.deepEqual(after.innings.map(x => `${x.inningNum}${x.topBottom[0]}`).join(), '1t,1b,2t,2b,3t,3b');
      await shot(page, 'wo21b-half.png');
      await tap(page, '.v2r-delhalf'); await done(page);
      assert.deepEqual(await get(), before, 'an empty half can be removed again');

      // RG-12 先攻後攻對調：每個半局上下對調，紀錄和比分不變；再對調一次就回到原本
      const swap = async role => { await menu('info'); await sheetOpen(page); await tap(page, `.v2r-sheet [data-k="role"][data-v="${role}"]`); if (role === '後攻') await fits('swap'); await tap(page, '.v2r-sheet [data-r="save"]'); await done(page); };
      await swap('後攻');
      after = await get();
      assert.deepEqual([after.ourRole, changed(before, after), after.finalScore, after.innings.map(x => `${x.inningNum}${x.topBottom[0]}${(x.plateAppearances || []).length}`).join()], ['後攻', [], before.finalScore, '1t0,1b3,2t0,2b6,3b2']);
      await swap('先攻');
      assert.deepEqual(await get(), before, 'swapping twice is the original game');

      // RG-16 修改紀錄：看得到這次改了什麼，改得回去
      await openRow('pa', 4, 0); await tap(page, '.v2r-sheet [data-k="result"][data-v="BB"]'); await tap(page, '.v2r-sheet [data-r="save"]'); await done(page);
      assert.equal(records(await get()).f10.result, 'BB');
      await menu('history');
      await page.waitForFunction(() => /三振 → .*保送/.test(document.querySelector('.v2r-hist button small')?.textContent || '')); await fits('history');
      await tap(page, '.v2r-hist button');
      await page.waitForSelector('.v2r-diff li'); await fits('version');
      assert.match(await page.locator('.v2r-diff').innerText(), /三振 → .*保送/);
      await tap(page, '.v2r-sheet [data-r="restore"]'); await done(page);
      // 雲端存的是重新排過鍵的同一份內容，所以比對內容
      assert.deepEqual(await get(), before, 'restore: the version before that edit');

      // RG-17 刪除：馬上可以復原；之後在「選擇比賽」最下面找回
      const remove = async () => { await menu('delete'); await page.waitForFunction(id => !allGames.some(g => g.id === id), FIX.id); await page.waitForSelector('.v2r-snackbox [data-r="undo"]'); await shot(page, 'wo21b-removed.png'); };
      await remove(); await tap(page, '.v2r-snackbox [data-r="undo"]'); await done(page);
      assert.deepEqual(await get(), before, 'delete: undo');
      await remove(); await settle(page);
      await page.evaluate(() => document.querySelector('.v2r [data-r="picker"]').click());
      await tap(page, '.v2r-sheet [data-r="deleted"]');
      await page.waitForSelector('.v2r-hist button'); await fits('deleted');
      await tap(page, '.v2r-hist button'); await done(page);
      assert.deepEqual(await get(), before, 'a deleted game comes back whole');
      passed.push('WO-21b 換投、插入防守、終場詢問、換人、打線、補半局、對調、修改紀錄、找回比賽：沒選到的不變、都能復原');
      await context.close();
    }

    assert.deepEqual(errors, [], 'no page errors');
    assert.deepEqual(hashes(), diskBefore, 'data/*.json unchanged');
    for (const line of passed) console.log(`✓ ${line}`);
    console.log(`ui-wo21a-review-input: ${passed.length} checks passed`);
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
