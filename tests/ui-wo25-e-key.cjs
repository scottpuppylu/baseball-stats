// WO-25 PO-120: the one-tap 我方失誤 (E) key on the v2 defence pad.
//   E1 one tap writes exactly one defensive event (type E, 0 outs), opens no sheet and asks for no fielder.
//   E2 the half's hits counter (inn.hits) does not move; the score does not move.
//   E3 復原上一筆 removes the E event again.
//   E4 the pad is the same as before WO-25 except the new key: the old scorebook-v2.js / ui-v2.css (git HEAD~ before
//      the E key, served through page.route) give the same keys minus E; screenshots of both are saved for review.
//   E5 a game saved before the E key (no E events) still loads and the stats pages render with no page error.
// The legacy index.html scorer has no defence keypad, so it is not used here.
// Usage: node tests/ui-wo25-e-key.cjs (own isolated preview, port 54531). Never writes data/*.json.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn, execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));

// The pad before PO-120: the last commit whose scorebook-v2.js has no E key.
function oldSource(file) {
  try {
    const rev = execFileSync('git', ['log', '-1', '--format=%H', '-S', '我方失誤上壘', '--', 'scorebook-v2.js'], {cwd: root, encoding: 'utf8'}).trim();
    const base = rev ? `${rev}~1` : 'HEAD';
    const text = execFileSync('git', ['show', `${base}:${file}`], {cwd: root, encoding: 'utf8'});
    return text.includes('我方失誤上壘') ? null : text;
  } catch { return null; }
}

function startPreview(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'ui-preview-server.cjs')], {cwd: root, env: {...process.env, UI_PREVIEW_PORT: String(port)}, stdio: ['ignore', 'ignore', 'pipe', 'ipc']});
    const timer = setTimeout(() => reject(new Error('preview startup timed out')), 15000);
    child.once('message', m => { if (m.type === 'ready') { clearTimeout(timer); resolve(child); } });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`preview exited ${code}`)); });
  });
}

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const diskBefore = hashes();
  const passed = [];
  let preview = null;
  let url = process.env.UI_PREVIEW_URL;
  if (!url) { preview = await startPreview(54531); url = 'http://127.0.0.1:54531'; }
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  let externalGitHub = 0;
  const context = async (w, h, old = null) => {
    const c = await browser.newContext({viewport: {width: w, height: h}, isMobile: w < 768, hasTouch: w < 1200});
    await c.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => { externalGitHub++; return route.abort(); });
    if (old) {
      await c.route(/\/scorebook-v2\.js(\?|$)/, route => route.fulfill({status: 200, contentType: 'application/javascript; charset=utf-8', body: old.js}));
      await c.route(/\/ui-v2\.css(\?|$)/, route => route.fulfill({status: 200, contentType: 'text/css; charset=utf-8', body: old.css}));
    }
    const page = await c.newPage();
    page.on('dialog', dialog => dialog.dismiss());
    page.on('pageerror', error => errors.push(`${w}x${h}: ${error.message}`));
    await page.goto(url + '/');
    await page.waitForFunction(() => window.teamRecords && window.uiV2 && window.uiV2.live && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
    return {c, page};
  };
  const tap = (page, sel) => page.evaluate(sel => { window.uiV2.live.state.busyUntil = 0; const b = document.querySelector(sel); if (!b) throw new Error('missing ' + sel); b.click(); }, sel);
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
      const el = document.querySelector('.v2l-setup [data-su="opponent"]'); el.value = '失誤鍵測試'; el.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await tap(page, '.v2l-setup [data-act="su-start"]');
    await page.waitForFunction(() => document.body.classList.contains('v2-live-on') && !document.querySelector('.v2-live').getAnimations().length);
    await settle(page);
  };
  const toFielding = async page => {
    for (let i = 0; i < 3 && await weBat(page); i++) {
      await page.evaluate(() => { switchInningNext(); window.uiV2.live.render(); });
      await settle(page);
    }
    assert.equal(await weBat(page), false, 'fielding half');
  };
  const half = page => page.evaluate(() => {
    const inn = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf) || {};
    return {events: (inn.defensiveEvents || []).map(e => ({type: e.type, outsAdded: e.outsAdded, runs: e.runs, pitcher: !!e.pitcher})),
      hits: inn.hits || 0, runs: inn.runs || 0, outs: activeGame.currentOuts || 0, opp: activeGame.finalScore.opp || 0};
  });
  const padKeys = page => page.evaluate(() => [...document.querySelectorAll('.v2-live .v2l-padwrap [data-act="def"][data-code]')].map(k => k.dataset.code));
  const padShot = async (page, name) => {
    const pad = page.locator('.v2-live .v2l-padwrap').first();
    const file = path.join(output, name);
    // Wait for the 換局 strip to go, so the pad itself is visible; the pitcher's name on 換投 is masked (codes only in outputs).
    await page.waitForFunction(() => { const s = document.querySelector('.v2-live .v2l-snack'); return !s || s.hidden; }, null, {timeout: 15000});
    await page.evaluate(() => { const t = document.getElementById('globalToastContainer'); if (t) t.style.display = 'none'; });
    await pad.screenshot({path: file, animations: 'disabled', mask: [page.locator('.v2-live [data-act="pitcher"] small')]});
    return file;
  };

  try {
    // ---------- E1–E3 ----------
    {
      const {c, page} = await context(390, 844);
      await startGame(page);
      await toFielding(page);
      const keys = await padKeys(page);
      assert.ok(keys.includes('E'), `E1: the defence pad has the E key ${JSON.stringify(keys)}`);
      const label = await page.evaluate(() => document.querySelector('.v2-live [data-act="def"][data-code="E"]').textContent.replace(/\s+/g, ''));
      assert.match(label, /失誤/, 'E1: the key reads 失誤');
      const before = await half(page);
      await tap(page, '.v2-live .v2l-padwrap [data-act="def"][data-code="E"]');
      // No settle here: the 6-second undo strip would drain away while waiting for its animation.
      await page.waitForSelector('[data-act="snack-undo"]', {state: 'attached'});
      const after = await half(page);
      assert.equal(after.events.length, before.events.length + 1, 'E1: one tap writes one event');
      assert.deepEqual(after.events[after.events.length - 1], {type: 'E', outsAdded: 0, runs: 0, pitcher: true}, 'E1: an E event with 0 outs, charged to the pitcher');
      assert.equal(await page.evaluate(() => !!document.querySelector('.v2l-sheet [data-act="pa-submit"], .v2l-sheet [data-act="def-submit"]')), false, 'E1: no sheet, no extra step');
      assert.equal(after.outs, before.outs, 'E1: outs unchanged');
      passed.push('E1 一鍵寫一筆 E、0 出局、無追加步驟');
      assert.equal(after.hits, before.hits, 'E2: inn.hits unchanged');
      assert.equal(after.opp, before.opp, 'E2: score unchanged');
      passed.push('E2 inn.hits 與比分不變');
      // The main undo path: 復原 on the result strip (snack-undo), as tests/ui-v2-parity.cjs undoLast.
      await page.evaluate(() => { window.uiV2.live.state.busyUntil = 0; document.querySelector('[data-act="snack-undo"]').click(); });
      await settle(page);
      const undone = await half(page);
      assert.deepEqual(undone.events, before.events, 'E3: 復原上一筆 removes the E event');
      assert.equal(undone.hits, before.hits, 'E3: hits still unchanged');
      passed.push('E3 復原移除 E');
      fs.writeFileSync(path.join(output, 'wo25-e-key-keys.json'), JSON.stringify({after: keys}, null, 2));
      await c.close();
    }

    // ---------- E4 the pad before / after ----------
    {
      const js = oldSource('scorebook-v2.js'), css = oldSource('ui-v2.css');
      if (!js || !css) {
        console.log('SKIP E4: no committed version of the pad without the E key in this checkout');
      } else {
        for (const [w, h] of [[390, 844], [820, 1180]]) {
          const shots = {};
          let oldKeys = null, newKeys = null;
          for (const which of ['before', 'after']) {
            const {c, page} = await context(w, h, which === 'before' ? {js, css} : null);
            await startGame(page);
            await toFielding(page);
            if (which === 'before') oldKeys = await padKeys(page); else newKeys = await padKeys(page);
            shots[which] = await padShot(page, `wo25-e-key-${which}-${w}.png`);
            await c.close();
          }
          assert.ok(!oldKeys.includes('E'), 'E4: the old pad has no E key');
          assert.deepEqual(newKeys.filter(k => k !== 'E'), oldKeys, `E4 ${w}: the only new key is E (${JSON.stringify(oldKeys)} -> ${JSON.stringify(newKeys)})`);
          passed.push(`E4 ${w}px 版面：只多了 E 鍵（截圖 ${path.basename(shots.before)}／${path.basename(shots.after)}）`);
        }
      }
    }

    // ---------- E5 a game saved before the E key ----------
    {
      const {c, page} = await context(1280, 900);
      const res = await page.evaluate(() => {
        const games = (window.allGames || []);
        const anyE = games.some(g => (g.innings || []).some(i => (i.defensiveEvents || []).some(e => e.type === 'E')));
        const p = typeof getAggregatedPitcherStats === 'function' ? getAggregatedPitcherStats() : null;
        return {games: games.length, anyE, pitchers: p ? Object.keys(p).length : -1};
      });
      assert.equal(res.anyE, false, 'E5: the preview data has no E events (old games)');
      await page.evaluate(() => switchMainTab('tabPitching'));
      await page.waitForTimeout(300);
      passed.push(`E5 舊比賽（${res.games} 場、無 E）照常載入與彙總`);
      await c.close();
    }

    assert.deepEqual(errors, [], 'no page errors');
    assert.equal(externalGitHub, 0, 'no external GitHub traffic');
    assert.deepEqual(hashes(), diskBefore, 'data/*.json unchanged');
    for (const p of passed) console.log('PASS', p);
  } finally {
    await browser.close();
    if (preview) preview.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
