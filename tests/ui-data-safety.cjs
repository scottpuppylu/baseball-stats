// Data-safety fixes (2026/10/11), in the isolated preview only:
// 1. two devices saving: uploads merge with what another device saved instead of overwriting it;
// 2. live scorer: no preset batting result, and nothing new is recorded after three outs;
// 3. pitching: half-innings without fielding events are "資料不足", never invented numbers; no hard-coded pitcher;
// 4. review editor: changing a fielding event's type resets its outs to that type's default.
// B8-3：2 改在新版場記（scorebook-v2）上測，4 改用新版覆盤「改一筆」；1、3、5 不變。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const hashes = () => Object.fromEntries(fs.readdirSync(path.join(root, 'data')).map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'data', f))).digest('hex')]));
const diskBefore = hashes();
const ready = page => page.waitForFunction(() => window.teamRecords && !document.getElementById('syncStatusBadge').textContent.includes('連線同步中'));
const toasts = page => page.evaluate(() => document.getElementById('globalToastContainer')?.textContent || '');
// What the (simulated) cloud holds right now, read straight from the preview's memory store.
const cloud = (page, file) => page.evaluate(async file => {
  const res = await fetch(`/__mock-api/${file}`);
  return res.ok ? JSON.parse(base64ToUtf8((await res.json()).content)) : null;
}, file);

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  let externalGitHub = 0;
  const device = async (width = 1440) => {
    const context = await browser.newContext({viewport: {width, height: 900}});
    await context.addInitScript(() => { window.confirm = () => true; window.alert = () => {}; });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => { externalGitHub++; return r.abort(); });
    await page.goto(url);
    await ready(page);
    return {context, page};
  };
  const checks = [];
  // UI_SAFETY_CASES=1,2,3 runs only those sections (3 also covers 4).
  const want = id => !process.env.UI_SAFETY_CASES || process.env.UI_SAFETY_CASES.split(',').includes(id);
  try {
    // Independent games must never alias the same merge key, even with a frozen clock / ten-second wraparound.
    if (want('5')) {
      const A = await device(), B = await device();
      const create = (page, opponent, offset) => page.evaluate(({opponent, offset}) => {
        Date.now = () => 1792098000000 + offset;
        document.getElementById('setup_game_date').value = '2026-10-16';
        document.getElementById('setup_game_opponent').value = opponent;
        switchMainTab('tabScorebook');
        // B8-3：舊開賽表單已刪；照舊版進場記頁時 initNewGameSetup 的做法準備開賽名單，再呼叫保留的 startNewGameFromSetup。
        { const {teamNames, guestNames} = getAllAvailablePlayerNames(); const all = [...teamNames, ...guestNames]; const n = isDhEnabled ? 11 : 10;
          if (setupLineupList.length !== n) loadLineupIntoGameSetup('custom');
          while (setupLineupList.length < n) setupLineupList.push(all.find(x => !setupLineupList.includes(x)) || all[0] || '選手');
          if (setupLineupList.length > n) setupLineupList = setupLineupList.slice(0, n);
          if (setupLineupPositions.length !== n) {
            if (!setupLineupPositions.length) suggestSetupPositions();
            setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled);
            const missing = POSITIONS.map(p => p.key).concat(isDhEnabled ? ['DH'] : []).filter(p => !setupLineupPositions.includes(p));
            setupLineupPositions = setupLineupPositions.map(p => p || missing.shift() || '');
          }
          setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled); }
        startNewGameFromSetup();
        return activeGame.id;
      }, {opponent, offset});
      const a = await create(A.page, 'Clock QA A', 0), b = await create(B.page, 'Clock QA B', 10000);
      assert.notEqual(a, b, 'two devices starting independent games have distinct IDs');
      assert.equal(await A.page.evaluate(() => commitGamesToGitHub([...allGames, activeGame], 'clock QA A')), true);
      assert.equal(await B.page.evaluate(() => commitGamesToGitHub([...allGames, activeGame], 'clock QA B')), true);
      const saved = await cloud(B.page, 'data/games.json');
      assert.equal(saved.find(g => g.id === a)?.opponent, 'Clock QA A');
      assert.equal(saved.find(g => g.id === b)?.opponent, 'Clock QA B');
      await A.context.close(); await B.context.close();
      checks.push('5-distinct-games-two-devices');
    }
    // ---------- 6. Practice game (WO-21, PO-89): nothing of it is kept, and a real game in progress is not touched ----------
    if (want('6')) {
      const P = await device(390), page = P.page, sent = [];
      page.on('request', r => { if (!/^(GET|HEAD)$/.test(r.method())) sent.push(r.url()); });
      await page.evaluate(() => { localStorage.setItem('rebas_pending_sync', '{"qa":1}'); switchMainTab('tabScorebook'); });
      await page.waitForSelector('.v2l-setup [data-act="how"]');
      const store = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
      const before = await store(); sent.length = 0;
      const click = sel => page.evaluate(sel => { if (window.uiV2) window.uiV2.live.state.busyUntil = 0; const b = document.querySelector(sel); if (!b) throw new Error('missing ' + sel); b.click(); }, sel);
      await click('.v2l-setup [data-act="how"]');
      await Promise.all([page.waitForURL(/practice=1/), click('.v2l-sheet [data-act="practice"]')]);
      await page.waitForFunction(() => window.flPractice && document.querySelector('.v2l-setup [data-act="su-start"]'));
      assert.deepEqual(await page.evaluate(() => [localStorage.getItem('rebas_pending_sync'), String(window.indexedDB), document.getElementById('flPracticeBar').textContent]), [null, 'undefined', '練習中，不會存檔。壘包圖要自己點，不點也行。結束練習']);
      await click('.v2l-setup [data-act="su-start"]');
      await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
      await click('.v2-live [data-act="off"][data-code="BB"]');
      assert.equal(await page.evaluate(() => activeGame.innings[0].plateAppearances.length), 1, 'the practice records like the real one');
      await click('.v2-live [data-act="menu"]');
      assert.equal(await page.evaluate(() => !!document.querySelector('.v2l-sheet [data-act="upload"]')), false, 'no upload in practice');
      assert.equal(await page.evaluate(() => fetch('/__mock-api/data/games.json', {method: 'PUT', body: '{}'}).then(() => 'sent', () => 'refused')), 'refused');
      await click('.v2l-sheet [data-act="end"]');
      await Promise.all([page.waitForURL(u => !/practice/.test(String(u))), click('.v2l-sheet [data-act="end-yes"]')]);
      await ready(page);
      assert.equal(await page.evaluate(() => !!window.flPractice || !!activeGame), false, 'back on the normal page, no game left');
      assert.equal(await store(), before, 'this device holds exactly what it held before');
      assert.deepEqual(sent, [], 'nothing was sent');
      await P.context.close();
      checks.push('6-practice-leaves-nothing');
    }
    // ---------- 2. Live scorer ----------
    // B8-3：舊版實況場記已刪，改在新版場記（scorebook-v2）上測同一串規則；資料仍經同一批寫入函式。
    if (want('2')) {
    const L = await device(390);
    const tap = (page, sel) => page.evaluate(sel => { window.uiV2.live.state.busyUntil = 0; const b = document.querySelector(sel); if (!b) throw new Error('missing ' + sel); b.click(); }, sel);
    const has = (page, sel) => page.evaluate(sel => !!document.querySelector(sel), sel);
    const paCount = page => page.evaluate(() => activeGame.innings[0].plateAppearances.length);
    // 開賽頁：照舊版進場記頁時 initNewGameSetup 的做法準備先發名單，帶進 v2 開賽頁後按「開始比賽」。
    const v2Start = async (page, pickP) => {
      await page.evaluate(() => switchMainTab('tabScorebook'));
      await page.waitForFunction(() => document.body.classList.contains('v2-setup-on') && document.querySelector('.v2l-setup [data-act="su-start"]'));
      const expected = await page.evaluate(pickP => {
        { const {teamNames, guestNames} = getAllAvailablePlayerNames(); const all = [...teamNames, ...guestNames]; const n = isDhEnabled ? 11 : 10;
          if (setupLineupList.length !== n) loadLineupIntoGameSetup('custom');
          while (setupLineupList.length < n) setupLineupList.push(all.find(x => !setupLineupList.includes(x)) || all[0] || '選手');
          if (setupLineupList.length > n) setupLineupList = setupLineupList.slice(0, n);
          if (setupLineupPositions.length !== n) {
            if (!setupLineupPositions.length) suggestSetupPositions();
            setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled);
            const missing = POSITIONS.map(p => p.key).concat(isDhEnabled ? ['DH'] : []).filter(p => !setupLineupPositions.includes(p));
            setupLineupPositions = setupLineupPositions.map(p => p || missing.shift() || '');
          }
          setupLineupPositions = normalizeLineupPositions(setupLineupList, setupLineupPositions, isDhEnabled); }
        const s = window.uiV2.live.state.setup; s.dh = !!isDhEnabled; const n = s.dh ? 11 : 10;
        s.lineup = setupLineupList.slice(0, n); s.pos = setupLineupPositions.slice(0, n); s.touched = true;
        window.uiV2.live.render();
        if (!pickP) return null;
        // 任何一個守位的球員都能當 P（就算不在投手排行裡）：挑一個不在排行裡、目前不是 P 的人。
        const ranked = new Set(defenseRankings.P || []);
        const idx = s.lineup.findIndex((name, i) => !ranked.has(name) && s.pos[i] !== 'P' && s.pos[i] !== 'DH');
        return {idx, name: s.lineup[idx]};
      }, !!pickP);
      if (expected) {
        // 用開賽頁的守位選單把那一棒改成 P（和舊版 changeSetupLineupPosition 同一個對調規則）。
        await tap(page, `.v2l-setup [data-act="su-pos"][data-i="${expected.idx}"]`);
        await tap(page, '.v2l-sheet [data-act="su-setpos"][data-pos="P"]');
      }
      await tap(page, '.v2l-setup [data-act="su-start"]');
      await page.waitForFunction(() => document.body.classList.contains('v2-live-on'));
      return expected;
    };
    await v2Start(L.page);
    const startState = await L.page.evaluate(() => ({result: currentPlayInput.result, pa: window.uiV2.live.state.pa, sheet: window.uiV2.live.state.sheet,
      pitcher: activeGame.pitcherName, lineup: activeGame.lineup, positions: activeGame.lineupPositions, weBat: document.querySelector('.v2-live').classList.contains('v2l-bat')}));
    assert.equal(startState.weBat, true, 'first half: we bat (default 先攻)');
    assert.equal(startState.result, null, 'no preset result');
    assert.equal(startState.pa, null, 'no preset result (v2: nothing selected)');
    assert.equal(startState.sheet, null, 'no result sheet open at start');
    assert.equal(startState.pitcher, startState.lineup[startState.positions.indexOf('P')], 'starting pitcher = explicitly confirmed P in setup');
    // 舊：沒選結果就按送出 → 不記＋toast。新：選結果前根本沒有送出鍵（§8）。
    assert.equal(await has(L.page, '[data-act="pa-submit"]'), false, 'no submit key before a result is chosen');
    assert.equal(await paCount(L.page), 0, 'nothing recorded without a result');
    await tap(L.page, '.v2-live [data-act="off"][data-code="GO"]');
    assert.equal(await has(L.page, '.v2l-sheet [data-act="pa-submit"]'), true, 'choosing a result opens its submit');
    await tap(L.page, '.v2l-sheet [data-act="pa-submit"]');
    const afterPlay = await L.page.evaluate(() => ({plays: activeGame.innings[0].plateAppearances.map(p => p.result), result: currentPlayInput.result,
      ringed: window.uiV2.live.state.pa === null && !document.querySelector('[data-act="pa-submit"]') ? 0 : 1}));
    assert.deepEqual(afterPlay, {plays: ['GO'], result: null, ringed: 0}, 'recorded, then the result is cleared again');
    // The batted-ball type is cleared too, the result rules lock impossible types, and 內野飛球 / located 界外K are gone.
    const sheetTraj = async code => {
      await tap(L.page, `.v2-live [data-act="off"][data-code="${code}"]`);
      return L.page.evaluate(() => ({type: window.uiV2.live.state.pa.traj, locked: ['grounder', 'line', 'fly'].filter(t => document.querySelector(`.v2l-sheet [data-act="traj"][data-traj="${t}"]`).disabled),
        popup: !!document.querySelector('.v2l-sheet [data-traj="popup"]')}));
    };
    const closeSheet = () => tap(L.page, '.v2l-sheet [data-act="close"]');
    const guard = {afterRecord: await L.page.evaluate(() => currentPlayInput.trajectory), recordedType: await L.page.evaluate(() => activeGame.innings[0].plateAppearances[0].trajectory)};
    const fo = await sheetTraj('FO'); guard.popup = fo.popup; guard.fo = {type: fo.type, locked: fo.locked};
    await tap(L.page, '.v2l-sheet [data-act="traj"][data-traj="grounder"]'); guard.foGrounder = await L.page.evaluate(() => window.uiV2.live.state.pa.traj);
    await closeSheet();
    const lo = await sheetTraj('LO');
    await tap(L.page, '.v2l-sheet [data-act="traj"][data-traj="fly"]'); guard.lo = await L.page.evaluate(() => window.uiV2.live.state.pa.traj);
    guard.loLocked = lo.locked; await closeSheet();
    const go = await sheetTraj('GO'); guard.go = {type: go.type, locked: go.locked}; await closeSheet();
    const hit = await sheetTraj('1H'); guard.hit = hit.locked; await closeSheet();
    assert.deepEqual(guard, {afterRecord: null, popup: false, recordedType: 'grounder',
      fo: {type: 'fly', locked: ['grounder']}, foGrounder: 'fly', lo: 'fly', loLocked: ['grounder'], go: {type: 'grounder', locked: ['line', 'fly']}, hit: []});
    // A located result needs a batted-ball type. 舊：沒選型態送出 → 不記＋toast；新：落點 sheet 一打開就有一個型態選好，沒有「沒型態」的送出。
    await tap(L.page, '.v2-live [data-act="off"][data-code="1H"]');
    const typed = await L.page.evaluate(() => document.querySelectorAll('.v2l-sheet [data-act="traj"][aria-checked="true"]').length);
    assert.equal(typed, 1, 'a located result always carries exactly one batted-ball type');
    await closeSheet();
    assert.equal(await paCount(L.page), 1, 'no type, nothing recorded');
    await tap(L.page, '.v2-live [data-act="off"][data-code="K"]');
    assert.equal(await has(L.page, '.v2l-sheet [data-act="pa-submit"]'), false, 'K records without a located sheet');
    await tap(L.page, '.v2-live [data-act="off"][data-code="界外K"]');
    // 舊：沒有「有落點的界外K」鍵（res_界外K 不在）。新：界外K 按下就記，不開落點 sheet。
    assert.equal(await has(L.page, '.v2l-sheet [data-act="pa-submit"]'), false, 'foulK: no located 界外K');
    assert.equal(await L.page.evaluate(() => activeGame.currentOuts), 3);
    const before3 = await L.page.evaluate(() => JSON.stringify(activeGame));
    // 舊：3 出局後再按 K／保送／跑者出局／1H 都不記＋toast「已 3 出局」。新：三出局卡取代結果鍵（按不到），資料沒有多記（§8）。
    const three = await L.page.evaluate(() => ({card: !!document.querySelector('.v2-live .v2l-three'), keys: document.querySelectorAll('.v2-live [data-act="off"]').length}));
    assert.deepEqual(three, {card: true, keys: 0}, 'three-out card replaces the result keys');
    for (const code of ['K', 'BB', 'RO', '1H']) assert.equal(await has(L.page, `.v2-live [data-act="off"][data-code="${code}"]`), false, `no ${code} key after three outs`);
    assert.equal(await L.page.evaluate(() => JSON.stringify(activeGame)), before3, 'nothing recorded after three outs');
    // Undoing a play reopens the half-inning.（新：三出局卡上的「復原上一筆」）
    await tap(L.page, '.v2-live .v2l-three [data-act="undo-last"]');
    assert.equal(await L.page.evaluate(() => activeGame.currentOuts), 2);
    await tap(L.page, '.v2-live [data-act="menu"]');
    await tap(L.page, '.v2l-sheet [data-act="inning-direct"]');
    await L.page.evaluate(() => { if (!activeGame.pitcherName) changeDefensePitcher(activeGame.lineup[0]); window.uiV2.live.render(); });
    assert.equal(await L.page.evaluate(() => document.querySelector('.v2-live').classList.contains('v2l-bat')), false, 'now fielding');
    // Defence: three outs block new batters and outs, but a run can still be entered.
    for (const t of ['GO', 'FO', 'K']) await tap(L.page, `.v2-live [data-act="def"][data-code="${t}"]`);
    const d3 = await L.page.evaluate(() => JSON.stringify(activeGame.innings.at(-1).defensiveEvents.length));
    assert.equal(await has(L.page, '.v2-live [data-act="def"][data-code="BB"]'), false, 'no BB key after three outs');
    assert.equal(await has(L.page, '.v2-live [data-act="def"][data-code="DP"]'), false, 'no DP key after three outs');
    assert.equal(await L.page.evaluate(() => JSON.stringify(activeGame.innings.at(-1).defensiveEvents.length)), d3, 'no new batter or out after three outs');
    await tap(L.page, '.v2-live [data-act="def"][data-code="R1"]');
    assert.equal(await L.page.evaluate(() => activeGame.finalScore.opp), 1, 'a run can still be recorded');
    // No pitcher chosen: defensive events are refused instead of credited to someone.（新：同 ui-v2-legacy-gaps G1 的回饋）
    await L.page.evaluate(() => { activeGame.pitcherName = null; localStorage.setItem('rebas_active_game', JSON.stringify(activeGame)); window.uiV2.live.render(); });
    const npBefore = await L.page.evaluate(() => ({count: activeGame.innings.at(-1).defensiveEvents.length, opp: activeGame.finalScore.opp}));
    await tap(L.page, '.v2-live [data-act="def"][data-code="R1"]');
    const noPitcher = await L.page.evaluate(() => ({after: activeGame.innings.at(-1).defensiveEvents.length, opp: activeGame.finalScore.opp, pitcher: activeGame.pitcherName,
      snack: document.querySelector('.v2l-snack')?.textContent || '', err: !!document.querySelector('.v2-live [data-act="def"][data-code="R1"].v2-err')}));
    assert.equal(noPitcher.after, npBefore.count);
    assert.equal(noPitcher.opp, npBefore.opp, 'no run credited without a pitcher');
    assert.equal(noPitcher.pitcher, null, 'no pitcher filled in automatically');
    assert.match(noPitcher.snack, /先選登板投手/, '舊：登板投手：尚未選擇 → 新：提示先選登板投手');
    assert.equal(noPitcher.err, true, 'the key shows the error');
    // The confirmed P can be any selected fielder, even outside the pitching rankings.
    await L.page.evaluate(() => discardActiveGame());
    const selectedPitcher = await v2Start(L.page, true);
    assert.ok(selectedPitcher.idx >= 0, 'found a fielder outside the pitching rankings');
    assert.equal(await L.page.evaluate(() => activeGame.pitcherName), selectedPitcher.name);
    await L.page.screenshot({path: path.join(output, '390-LiveNoPitcher.png')});
    checks.push('2-live-scorer');
    await L.context.close();
    }

    // ---------- 3 & 4. Pitching and the review editor ----------
    if (want('3')) {
    const P = await device();
    const pitching = await P.page.evaluate(() => {
      const original = allGames;
      // Team pitchers with no fielding events at all.
      allGames = window.allGames = original.map((g, i) => ({...JSON.parse(JSON.stringify(g)), pitcherName: i % 2 ? '田耕宇' : '盧宣嘉'}));
      switchMainTab('tabPitching');
      // R72 (WO-24 G2): sFIP was removed (item 9); the pitcher row now carries onBase (H+BB)/BF, null with no batters faced.
      const empty = {list: getAggregatedPitcherStats().map(p => ({name: p.name, tracked: p.tracked, zcr: p.zcr, onBase: p.onBase, outs: p.outs, games: p.games})),
        noData: !!document.querySelector('#pitchingHeroCards [data-pitching-no-data]'), praise: document.getElementById('panelPitching').textContent.includes('極限好球帶控制'),
        option: pitchingPlayerSelect.options[0].textContent.trim(), ipCell: pitchingTableBody.rows[0].cells[2].textContent.trim(),
        advisory: !!document.querySelector('#pitchingTacticalAdvisoryCard [data-pitching-no-data]'), radar: !!Object.values(Chart.instances).find(c => c.canvas.id === 'pitcherRadarChart')};
      // One pitcher with events in the first game only: metrics from those events, plus a note about the rest.
      allGames = window.allGames = allGames.map((g, i) => {
        const c = JSON.parse(JSON.stringify(g));
        if (i === 0) c.innings.forEach(inn => { if (!isInningOurBat(c.ourRole, inn.topBottom)) inn.defensiveEvents = [{pitcher: c.pitcherName, type: 'GO', outsAdded: 1}, {pitcher: c.pitcherName, type: 'BB', outsAdded: 0}, {pitcher: c.pitcherName, type: 'K', outsAdded: 1}, {pitcher: c.pitcherName, type: '界外K', outsAdded: 1}]; });
        return c;
      });
      const defenceHalves = g => g.innings.filter(inn => !isInningOurBat(g.ourRole, inn.topBottom)).length;
      const halves = defenceHalves(allGames[0]);
      const otherHalves = allGames.slice(1).filter(g => g.pitcherName === allGames[0].pitcherName).reduce((n, g) => n + defenceHalves(g), 0);
      selectedPitcherName = allGames[0].pitcherName; renderPitchingStudio();
      const p = getAggregatedPitcherStats().find(x => x.name === allGames[0].pitcherName);
      const mixed = {tracked: p.tracked, outs: p.outs, tbf: p.tbf, zcr: p.zcr, untracked: p.untrackedHalves, halves, otherHalves,
        note: !!pitchingHeroCards.querySelector('template[data-pitcher-detail]')?.content.querySelector('[data-pitching-untracked]') /* 12/24: it opens in 細項 */, heroText: pitchingHeroCards.textContent.replace(/\s+/g, ' '),
        detailText: (pitchingHeroCards.querySelector('template[data-pitcher-detail]')?.innerHTML || '').replace(/\s+/g, ' ')};
      // A game with no recorded pitcher: its events are not credited to anyone.
      allGames = window.allGames = original.map(g => { const c = JSON.parse(JSON.stringify(g)); c.pitcherName = ''; c.innings.forEach(inn => { if (!isInningOurBat(c.ourRole, inn.topBottom)) inn.defensiveEvents = [{type: 'GO', outsAdded: 1}]; }); return c; });
      // R72 (WO-25 G2a item 29, G83): such events go to the one 未知投手 row (unknown: true, never ranked), no named pitcher.
      const unattributedList = getAggregatedPitcherStats();
      const unattributed = unattributedList.filter(p => !p.unknown).length;
      const unknownRow = unattributedList.filter(p => p.unknown).map(p => ({name: p.name, eligible: p.rankInputs ? p.rankInputs.eligible : null, tbf: p.tbf}));
      allGames = window.allGames = original; renderPitchingStudio();
      return {empty, mixed, unattributed, unknownRow};
    });
    assert.ok(pitching.empty.list.length === 2 && pitching.empty.list.every(p => !p.tracked && p.zcr === null && p.onBase === null && p.outs === 0 && p.games === 2), 'no invented numbers');
    assert.ok(pitching.empty.noData && pitching.empty.advisory && !pitching.empty.praise && !pitching.empty.radar);
    assert.match(pitching.empty.option, /沒有逐筆紀錄/); // PO-367: says what is missing
    assert.equal(pitching.empty.ipCell, '沒有逐筆紀錄');
    assert.equal(pitching.mixed.tracked, true);
    assert.equal(pitching.mixed.outs, 3 * pitching.mixed.halves);
    assert.equal(pitching.mixed.tbf, 4 * pitching.mixed.halves);
    assert.equal(pitching.mixed.zcr, 0.75);
    assert.ok(pitching.mixed.otherHalves > 0); assert.equal(pitching.mixed.untracked, pitching.mixed.otherHalves, 'the second game of the same pitcher is untracked');
    // R72 (WO-28 G2 B40／PO-115／PO-124): the overview tile shows one number; the old 控球 75.0% (ZCR) is now 保送率 25.0%
    // in the tap-open detail layer (same tracked events, 1 walk in 4 batters). Old: heroText.includes('75.0%').
    assert.ok(pitching.mixed.note && pitching.mixed.detailText.includes('保送率 25.0%'));
    assert.equal(pitching.unattributed, 0, 'events without a pitcher are not credited to anyone');
    assert.equal(pitching.unknownRow.length, 1, 'they are kept on the 未知投手 row (G83)');
    assert.equal(pitching.unknownRow[0].name, '未知投手');
    await P.page.screenshot({path: path.join(output, '1440-PitchingNoData.png'), fullPage: false});

    // Review editor: changing the type resets the outs; a legacy event without outsAdded shows its type's default.
    // B8-3：舊覆盤編輯器（edit_def_*）改成新版覆盤「改一筆」守備事件 sheet（.v2r-sheet），期望值不變。
    const reviewId = await P.page.evaluate(() => {
      const game = JSON.parse(JSON.stringify(allGames[0])); game.id = 'game_review_outs'; game.pitcherName = '田耕宇'; game.ourRole = '後攻';
      game.innings = [{inningNum: 1, topBottom: 'top', runs: 0, hits: 0, plateAppearances: [], defensiveEvents: [{pitcher: '田耕宇', type: 'GO', outsAdded: 1, runs: 0}, {pitcher: '田耕宇', type: 'BB', runs: 0}]}];
      allGames = window.allGames = [game, ...allGames];
      switchMainTab('tabGames');
      return game.id;
    });
    await P.page.waitForFunction(() => window.reviewV2 && document.querySelector('.v2r[data-v2r]'));
    await P.page.evaluate(() => Promise.all([window.reviewV2.need('reviewV2Detail', 'review-v2/review-detail.js'), window.reviewV2.need('reviewV2Edit', 'review-v2/review-edit.js')]));
    const showReview = async () => {
      await P.page.evaluate(id => { window.reviewV2.ui.id = id; window.reviewV2.redraw(); }, reviewId);
      await P.page.evaluate(() => document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click());
    };
    const openDefEdit = async i => {
      await P.page.locator(`.v2r [data-r="def"][data-inn="0"][data-i="${i}"]`).first().click();
      await P.page.waitForSelector('.v2r-sheet [data-r="edit"]', {state: 'visible'});
      await P.page.locator('.v2r-sheet [data-r="edit"]').click();
      await P.page.waitForSelector('.v2r-sheet [data-r="save"]', {state: 'visible'});
    };
    const closeReviewSheet = async () => { await P.page.locator('.v2r-sheet [data-r="close"]').first().click(); await P.page.waitForFunction(() => { const l = document.querySelector('.v2r-layer'); return !l || l.hidden; }); };
    const outsShown = () => P.page.evaluate(() => String(Number(document.querySelector('.v2r-sheet [data-k="outsAdded"]')?.closest('.v2s-group')?.querySelector('.v2r-stepper b')?.textContent)));
    const pick = async v => { await P.page.locator(`.v2r-sheet [data-r="set"][data-k="type"][data-v="${v}"]`).click(); return outsShown(); };
    await showReview();
    const review = {};
    await openDefEdit(1); review.legacy = await outsShown(); await closeReviewSheet();
    await openDefEdit(0);
    review.bb = await pick('BB'); review.dp = await pick('DP'); review.hit = await pick('HIT'); review.runnerOut = await pick('RUNNER_OUT'); review.go = await pick('GO');
    await P.page.locator('.v2r-sheet [data-r="inc"][data-k="outsAdded"][data-d="1"]').click(); review.manual = await outsShown(); // still adjustable by hand
    await pick('BB');
    await P.page.locator('.v2r-sheet [data-r="save"]').click();
    await P.page.evaluate(() => window.reviewV2Edit.idle());
    Object.assign(review, await P.page.evaluate(id => {
      const p = getAggregatedPitcherStats().find(x => x.name === '田耕宇');
      const events = allGames.find(g => g.id === id).innings[0].defensiveEvents;
      // 新版只寫有改的欄位（B6）：沒改的舊事件不補 outsAdded，照該類型預設算 0。
      return {saved: events.map(e => [e.type, Number(e.outsAdded) || 0]), outs: p.outs, bbCount: p.bb, legacyUntouched: !('outsAdded' in events[1])};
    }, reviewId));
    assert.deepEqual(review, {legacy: '0', bb: '0', dp: '2', hit: '0', runnerOut: '1', go: '1', manual: '2', saved: [['BB', 0], ['BB', 0]], outs: 0, bbCount: 2, legacyUntouched: true});
    assert.equal(await P.page.evaluate(id => allGames.find(g => g.id === id).innings[0].defensiveEvents[0].outsAdded, reviewId), 0, 'edited event saved with outsAdded 0');
    await P.page.evaluate(id => { const g = allGames.find(x => x.id === id); g.pitcherName = ''; g.innings[0].defensiveEvents[0].pitcher = ''; }, reviewId);
    await showReview();
    await P.page.locator('.v2r [data-r="menu"]').first().click();
    await P.page.locator('.v2r-sheet [data-r="info"]').click();
    await P.page.waitForSelector('.v2r-sheet select[data-f="pitcherName"]', {state: 'visible'});
    const editorPitcher = await P.page.evaluate(() => { const s = document.querySelector('.v2r-sheet select[data-f="pitcherName"]'); return {game: s.value, gameLabel: s.selectedOptions[0].textContent.trim()}; });
    await closeReviewSheet();
    await openDefEdit(0);
    editorPitcher.event = await P.page.evaluate(() => document.querySelector('.v2r-sheet select[data-f="pitcher"]').value);
    await closeReviewSheet();
    // 舊編輯器的空白選項文字是「— 未記錄 —」，新版是「—」；意思相同：沒有替教練填入投手。
    assert.deepEqual(editorPitcher, {game: '', gameLabel: '—', event: ''}, 'no pitcher is filled in for the coach');
    checks.push('3-pitching-no-data', '4-review-outs');
    await P.context.close();
    }

    // ---------- 1. Two devices ----------
    if (want('1')) {
    const A = await device(), B = await device();
    // Logs: B adds a log after A loaded; A then adds its own through the form. Both must survive.
    await B.page.evaluate(() => commitLogsToGitHub([...allLogs, {id: 'log_device_b', date: '2026-10-11', tag: '裝置B補登', name: '洪銘駿', jersey: 30, pa: 2, ab: 2, h: 1, h1: 1, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0}], 'device B'));
    await A.page.evaluate(() => {
      document.getElementById('toggleAddLogBtn').click();
      new_date.value = '2026-10-11'; new_tag.value = '裝置A補登'; new_jersey.value = '44'; new_pa.value = '3'; new_h1.value = '1'; new_k.value = '1';
      document.getElementById('addLogForm').requestSubmit();
    });
    await A.page.waitForFunction(() => allLogs.some(l => l.tag === '裝置A補登'));
    let logs = await cloud(A.page, 'data/logs.json');
    assert.ok(logs.some(l => l.id === 'log_device_b'), 'device B\'s log is still in the cloud after A saved');
    assert.ok(logs.some(l => l.tag === '裝置A補登'), 'device A\'s log was saved');
    assert.ok(await A.page.evaluate(() => allLogs.some(l => l.id === 'log_device_b')), 'A now shows B\'s log too');
    assert.match(await toasts(A.page), /合併/, 'A is told that it merged');
    // Deletion on one device, addition on the other: the deleted log stays deleted, the added one stays.
    await B.page.reload(); await ready(B.page); // B deletes A's log, so B must have seen it
    await B.page.evaluate(() => commitLogsToGitHub([...allLogs.filter(l => l.tag !== '裝置A補登'), {id: 'log_device_b2', date: '2026-10-11', tag: '裝置B第二筆', name: '洪銘駿', jersey: 30, pa: 1, ab: 1, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 1}], 'device B again'));
    await A.page.evaluate(() => deleteSingleLog('log_device_b'));
    logs = await cloud(A.page, 'data/logs.json');
    assert.ok(!logs.some(l => l.id === 'log_device_b'), 'A\'s deletion applied');
    assert.ok(!logs.some(l => l.tag === '裝置A補登'), 'B\'s deletion is not undone by A');
    assert.ok(logs.some(l => l.id === 'log_device_b2'), 'B\'s newer log kept');
    // Games: B saves an extra game, A edits a different game in review. Both kept; A's team logs include B's game.
    const newGameId = await B.page.evaluate(async () => {
      const g = JSON.parse(JSON.stringify(allGames.find(x => x.innings.some(i => (i.plateAppearances || []).length)))); g.id = 'game_device_b'; g.date = '2026-10-11'; g.opponent = '裝置B對手';
      await commitGamesToGitHub([g, ...allGames], 'device B game');
      return g.id;
    });
    await A.page.evaluate(async () => {
      const g = allGames[1];
      selectedReviewGameId = g.id; switchMainTab('tabScorebook'); switchScorebookSubTab('review'); renderSelectedGameReview(g.id); toggleEditCurrentReviewGame();
      editGameOpponent.value = '裝置A改名'; await saveEditedReviewGame(g.id);
    });
    const games = await cloud(A.page, 'data/games.json');
    assert.ok(games.some(g => g.id === newGameId), 'B\'s game kept');
    assert.ok(games.some(g => g.opponent === '裝置A改名'), 'A\'s edit saved');
    assert.ok(await A.page.evaluate(id => allGames.some(g => g.id === id) && allLogs.some(l => l.gameId === id), newGameId), 'A shows B\'s game and its logs');
    // Objects: tags and defense rankings merge key by key.
    await B.page.evaluate(() => commitTagsToGitHub({...playerTags, 謝承祐: ['裝置B標籤']}, 'device B tag'));
    await A.page.evaluate(() => commitTagsToGitHub({...playerTags, 孫煜哲: ['裝置A標籤']}, 'device A tag'));
    const tags = await cloud(A.page, 'data/tags.json');
    assert.deepEqual([tags.謝承祐, tags.孫煜哲], [['裝置B標籤'], ['裝置A標籤']]);
    await B.page.evaluate(() => commitDefenseToGitHub({...defenseRankings, C: ['陳泓銘']}, 'device B C'));
    await A.page.evaluate(() => commitDefenseToGitHub({...defenseRankings, '1B': ['吳侑宸']}, 'device A 1B'));
    const defense = await cloud(A.page, 'data/defense.json');
    assert.deepEqual([defense.C, defense['1B']], [['陳泓銘'], ['吳侑宸']]);
    // A write that loses a race between its read and its write (409) reads again and still keeps both.
    let raced = false;
    await A.page.route('**/__mock-api/data/logs.json?*', async route => {
      if (route.request().method() === 'PUT' && !raced) {
        raced = true;
        await B.page.evaluate(() => commitLogsToGitHub([...allLogs, {id: 'log_race_b', date: '2026-10-11', tag: '競速', name: '洪銘駿', jersey: 30, pa: 1, ab: 1, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0}], 'race'));
      }
      return route.continue();
    });
    await A.page.evaluate(() => commitLogsToGitHub([...allLogs, {id: 'log_race_a', date: '2026-10-11', tag: '競速', name: '盧宣嘉', jersey: 44, pa: 1, ab: 1, h: 1, h1: 1, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0}], 'race A'));
    logs = await cloud(A.page, 'data/logs.json');
    assert.ok(raced && logs.some(l => l.id === 'log_race_a') && logs.some(l => l.id === 'log_race_b'), 'race: both writes kept');
    // A single device with nothing new in the cloud writes exactly its own data, with no merge notice.
    const solo = await device();
    const soloResult = await solo.page.evaluate(async () => {
      const local = [...allLogs, {id: 'log_solo', date: '2026-10-11', tag: '單機', name: '盧宣嘉', jersey: 44, pa: 1, ab: 1, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 1}];
      await commitLogsToGitHub(local, 'solo');
      return {same: allLogs === local, toast: document.getElementById('globalToastContainer')?.textContent || ''};
    });
    assert.ok(soloResult.same && !/合併/.test(soloResult.toast), 'no merge when nothing changed elsewhere');
    checks.push('1-two-devices');
    for (const d of [A, B, solo]) await d.context.close();
    }

    assert.deepEqual(errors, [], 'no pageerror');
    assert.equal(externalGitHub, 0, 'no real GitHub traffic');
    assert.deepEqual(hashes(), diskBefore, 'formal data files untouched');
    console.log(JSON.stringify({passed: true, checks, output}));
  } catch (error) {
    console.error(error);
    if (errors.length) console.error('pageerrors:', errors);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
