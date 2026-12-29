// Third review round (2026/10/11), isolated preview only: qualifying PA, one percentile rank, consistent thresholds and
// per-3-out rates, safe names, hooks registry, dead code, shared spray drawing, Esc and in-page dialogs, refreshed lists,
// readable chart labels, CSV and backup, and the move of the data to the `data` branch (old pages writing to main).
const assert = require('node:assert/strict');
const {openTool} = require('./helpers/menu.cjs');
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
const lastToast = page => page.evaluate(() => [...document.querySelectorAll('#globalToastContainer span')].at(-1)?.textContent || '');
// Read or write a file in the simulated cloud directly (branch `data` or `main`).
const cloudRead = (page, file, ref = 'data') => page.evaluate(async ([file, ref]) => {
  const res = await fetch(`/__mock-api/${file}?ref=${ref}`);
  if (!res.ok) return null;
  const body = await res.json();
  return {sha: body.sha, data: JSON.parse(base64ToUtf8(body.content))};
}, [file, ref]);
const cloudWrite = (page, file, data, ref) => page.evaluate(async ([file, data, ref]) => {
  const current = await fetch(`/__mock-api/${file}?ref=${ref}`).then(r => r.ok ? r.json() : null);
  const res = await fetch(`/__mock-api/${file}?ref=${ref}`, {method: 'PUT', body: JSON.stringify({branch: ref, sha: current && current.sha, content: utf8ToBase64(JSON.stringify(data, null, 2))})});
  return res.status;
}, [file, data, ref]);

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  const errors = [];
  let externalGitHub = 0;
  const open = async (width = 1440, height = 900) => {
    const context = await browser.newContext({viewport: {width, height}, acceptDownloads: true, isMobile: width < 768, hasTouch: width < 768});
    await context.addInitScript(require('./auto-confirm.cjs'));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => { errors.push(`unexpected browser dialog: ${d.message()}`); d.dismiss(); });
    await page.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => { externalGitHub++; return r.abort(); });
    await page.goto(url);
    await ready(page);
    // fl-booting hides the page until the next frame, so innerText is empty until it is gone (WO-05B7R4).
    await page.waitForFunction(() => !document.documentElement.classList.contains('fl-booting'), null, {timeout: 20000});
    return {context, page};
  };
  const checks = [];
  try {
    const {context, page} = await open();

    // ---------- 8. Qualifying plate appearances ----------
    const q = await page.evaluate(() => {
      const agg = getAnalysisAgg();
      const minPa = rateQualifyingPa(agg.players);
      const expectedKing = agg.players.filter(p => p.pa >= minPa).sort((a, b) => b.avg - a.avg)[0];
      switchMainTab('tabOverview'); // the summary cards are drawn when the page is shown
      // G3 round 2 (AUDIT 14, PO-124): the leader tile shows number and name; 「滿 N 打席才列入」 is in its tap layer, read here too
      const cards = [...teamSummaryCards.children].map(c => (c.innerText + ' ' + (c.querySelector('[data-touch-detail]')?.dataset.touchDetail || '')).replace(/\s+/g, ' '));
      switchMainTab('tabLeaderboard');
      const metric = leaderboardMetricSelect;
      const pick = value => { metric.value = value; metric.dispatchEvent(new Event('change')); return {min: Number(leaderboardMinPa.value), rows: leaderboardTableBody.rows.length}; };
      const rate = pick('avg'), counting = pick('hr');
      leaderboardMinPa.value = '3'; leaderboardMinPa.dispatchEvent(new Event('input'));
      const edited = pick('obp');
      return {minPa, maxPa: Math.max(...agg.players.map(p => p.pa)), king: expectedKing.name, card: cards.find(c => c.includes('區間打擊王')), rate, counting, edited, players: agg.players.length,
        valued: agg.players.filter(p => p.pa > 0 && p.avg !== null && Number.isFinite(Number(p.avg))).length};
    });
    // R72 (WO-23 item 6): the rate qualifier is no longer half the top player's PA; it is the one rank threshold
    // STATS_THRESHOLDS.batter.rankPa (40), the same bar as the leaderboard rank, PR pool and ability score.
    // R72 (WO-25 G2a, PO-123): rankPa is 20 since PO-123 (20-39 PA ranked with smallSample); same single source.
    assert.equal(q.minPa, 20);
    // R72 (WO-28 G3 fix1, LAYMAN_R1 §1-4): the tile writes 「滿 20 打席才列入」 instead of the symbol ≥.
    assert.ok(q.card.includes(`滿 ${q.minPa} 打席才列入`) && q.card.includes(q.king), `打擊王 needs ${q.minPa} PA: ${q.card}`);
    assert.equal(q.rate.min, q.minPa, 'rate metrics default to the qualifying PA');
    // R72 (WO-38, PO-367): every player with a value is listed; the threshold only decides who gets a place.
    assert.equal(q.rate.rows, q.valued);
    assert.equal(q.counting.min, 0, 'counting metrics have no minimum');
    assert.equal(q.edited.min, 3, 'a coach-entered minimum is kept');
    checks.push('8-qualifying-pa');

    // ---------- 9. One percentile rank ----------
    // R72 (WO-22 G112 A3): PR is now the Hazen mid-rank 100 × (worse + 0.5 × same) ÷ n over the 40-PA pool, the player
    // must be in that pool (inPool), and a pool under 6 gives no PR. The old 20-PA list of 5 gave 100/0/50/100 by the
    // old "share beaten" rule; under A3 it is too small, so the list is now 6 qualified players (40 PA) plus a 2-PA one.
    const pr = await page.evaluate(() => {
      const list = [1, 2, 3, 4, 5, 6].map(v => ({pa: 40, v})).concat([{pa: 2, v: 99}]);
      const r = x => (x === null ? null : Math.round(x * 100) / 100);
      const P = (v, inv = false, inPool = true, l = list) => r(getPercentile(v, 'v', l, inv, {inPool}));
      const wl = [10, 20, 30, 40, 50, 60].map(w => ({pa: 40, wrc_plus: w}));
      return {
        top: P(6), bottom: P(1), middle: P(3), invert: P(1, true),
        outOfPool: P(99, false, false), smallPool: P(5, false, true, list.slice(0, 5)),
        twoPitchers: [P(1, false, true, [{v: 1}, {v: 2}]), P(2, false, true, [{v: 1}, {v: 2}])],
        sameAsDiagnostics: wl.every(p => getPercentile(p.wrc_plus, 'wrc_plus', wl, false, {inPool: true}) === PlayerDiagnostics.percentile(p.wrc_plus, wl, 'wrc_plus', false, true))
      };
    });
    assert.deepEqual([pr.top, pr.bottom, pr.middle, pr.invert], [91.67, 8.33, 41.67, 91.67], 'Hazen mid-rank over the qualified pool');
    assert.equal(pr.outOfPool, null, 'a 2-PA player is outside the pool: no PR (未排名)');
    assert.equal(pr.smallPool, null, 'a pool of 5 gives no PR');
    assert.deepEqual(pr.twoPitchers, [null, null], 'two pitchers: too small a pool, no PR');
    assert.ok(pr.sameAsDiagnostics, 'radar PR equals the diagnostics PR');
    // R72 (WO-25 G3, director ruling radar = bars): the source is now one function. The drawn profile radar and the
    // compare radar carry exactly the diagnosis-bar PR (shrunk values) for every ranked player in the view.
    const same = await page.evaluate(() => {
      const agg = getFullAgg(); const {results} = PlayerDiagnostics.analyze(agg, null);
      const keys = StatsCore.RADAR_AXES.map(a => a.key); const out = [];
      const rp = results.find(r => (agg.players.find(p => p.name === r.name) || {}).pa >= STATS_THRESHOLDS.batter.rankPa);
      selectedPlayerName = rp.name; switchMainTab('tabProfile'); renderPlayerProfile(agg);
      const drawn = Chart.getChart('radarChart').data.datasets[0].data; // R72 (WO-20 批 2): actual values on the team-average scale
      for (const r of results) { const p = agg.players.find(x => x.name === r.name); out.push(JSON.stringify(PlayerDiagnostics.radarPrs(p, agg.players)) === JSON.stringify(keys.map(k => r.scores[k]))); }
      const p = agg.players.find(x => x.name === rp.name);
      return {all: out.every(Boolean), n: out.length, drawn: JSON.stringify(drawn) === JSON.stringify(batterRadarModel(agg.players).radii(p))};
    });
    assert.ok(same.all && same.n > 0, 'radar PR == diagnosis-bar PR for every player');
    assert.ok(same.drawn, 'the drawn profile radar shows the actual values on the team-average scale (R72 WO-20 批 2)');
    checks.push('9-percentile');

    // ---------- 10. Thresholds, per-3-out rates, data-based wording ----------
    // R72 (WO-22 G112 A1a): RC/3 divides by rc_outs (scorebook confirmed outs + paper AB - H + SF), not p.outs, which is now
    // the scorebook confirmed outs only; 0 PA gives null (無資料). Old: rc_3 === rc*3/outs for every player.
    const wording = await page.evaluate(() => {
      const text = () => document.body.innerText;
      const pages = {};
      document.documentElement.classList.add('fl-full-layout'); // innerText needs every section laid out
      for (const t of ['Overview', 'Profile', 'Leaderboard', 'Analytics', 'Compare', 'Pitching', 'Glossary']) { switchMainTab('tab' + t); pages[t] = text(); }
      const agg = getAnalysisAgg();
      const tracked = agg.players.filter(p => p.tracked);
      // R72 (WO-22 A12): archived (estimated) spray points no longer count toward pull/centre/oppo, and every spray point in
      // the preview fixture is archived, so no player has a direction sample and the card says 打擊側或方向樣本待補.
      // Old: tracked[0] always expected a spray-type label. New: a player with direction data if any, and the label the card's rule gives.
      // R72 (WO-28 B20 + item 4): descriptive names, and no label below the rateBip threshold.
      // R72 (WO-28 G3 fix1, LAYMAN_R1 §3-9): 打擊側或方向樣本待補 → 打擊側或方向還沒記，先不判斷 (same state, plain words).
      // R72 (WO-38): 打擊側或方向還沒記，先不判斷 → 還沒設定左右打 (same state, the words the other pages use).
      const expected = p => !p.directionTracked ? '還沒設定左右打' : p.rateEligible === false ? directionFact(p) : sprayTypeText(p);
      const spray = document.querySelector('#gloss-spray');
      if (!/最多的那個方向/.test(spray.textContent)) throw new Error('glossary still describes the old direction words'); // WO-56: PO-108
      const words = [[.53, .4, .07], [.29, .71, 0], [.3, .4, .3], [.59, .41, 0], [.2, .4, .4], [.52, .09, .39], [.4, .4, .2], [.4, .2, .4], [.27, .33, .4], [1 / 3, 1 / 3, 1 / 3]].map(([a, b, c]) => sprayTypeText({pull_pct: a, cent_pct: b, oppo_pct: c})).join('|'); // WO-54: 53/40/7 is not 分布平均
      const shown = tracked.find(p => p.directionTracked) || tracked[0];
      selectedPlayerName = shown.name; switchMainTab('tabProfile');
      const profileType = playerProfileCard.innerText.includes(expected(shown));
      return {
        rc27: Object.values(pages).some(t => /RC\/27|27出局|9局單兵/.test(t)), per7: Object.values(pages).some(t => /每7局|BB\/7|R\/7|7 局 \(21/.test(t)),
        // R72 (WO-28 RENAME_TABLE): old 每局創造得分 / RC/3出局; A05: 每局失分 (R/3出局) -> 登板期間每三出局失分.
        // WO-20 G3 (PO-264): the glossary card shows the Chinese name only, no RC/3 on screen.
        rcPer3: pages.Leaderboard.includes('每 3 出局估計得分') && pages.Glossary.includes('每 3 出局估計得分') && !pages.Glossary.includes('RC/3'),
        // 12/24 (REVIEW fix): with no pitcher in the fixture the full table is hidden, so its head is read from the page itself.
        pitchingHeader: /每局保送/.test(document.getElementById('panelPitching').textContent) && /登板期間\s*每三出局失分/.test(document.getElementById('panelPitching').textContent), // R72 (WO-28 G3 fix2 B-06): the column head is split on two lines (登板期間 / 每三出局失分)
        claim: Object.values(pages).some(t => /統計證實|\+0\.42|\.700\+|\(\.680\)/.test(t)),
        ownRates: pages.Analytics.includes('依本隊場記實際結果') && playerProfileCard.innerText.includes('本隊安打率'),
        rc3: agg.players.every(p => p.pa > 0 && p.rc_outs > 0 ? Math.abs(p.rc_3 - p.rc * 3 / p.rc_outs) < 1e-9 : p.rc_3 === null || p.rc_outs === 0), words, profileType
      };
    });
    assert.deepEqual(wording, {rc27: false, per7: false, rcPer3: true, pitchingHeader: true, claim: false, ownRates: false, rc3: true, words: '本期拉打較多|本期中間較多|拉、中、推分布平均|本期拉打較多|本期中間和推打較多|本期拉打較多|本期拉打和中間較多|本期拉打和推打較多|本期推打較多|拉、中、推分布平均', profileType: true}); // R72 (WO-24 G2): item 7 removes the trajectory hit-rate notes (R51 #35), so 依本隊場記實際結果 / 本隊安打率 are no longer shown
    checks.push('10-wording');

    // ---------- 12. Names cannot break the page ----------
    await page.evaluate(() => { addGuestPlayer('外援"<b>X</b>', 5); });
    assert.match(await lastToast(page), /不能包含/);
    assert.equal(await page.evaluate(() => guestPlayers.some(g => g.name.includes('<'))), false);
    // Old data with such characters (written before the check) is cleaned when loaded.
    const logs = (await cloudRead(page, 'data/logs.json')).data;
    logs.push({id: 'log_unsafe', date: '2026-10-11', tag: '舊資料"<i>', name: '洪銘駿', jersey: 30, pa: 1, ab: 1, h: 1, h1: 1, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0});
    const tags = (await cloudRead(page, 'data/tags.json')).data;
    tags['洪銘駿'] = ['"><img src=x>'];
    assert.equal(await cloudWrite(page, 'data/logs.json', logs, 'data'), 200);
    assert.equal(await cloudWrite(page, 'data/tags.json', tags, 'data'), 200);
    await page.reload(); await ready(page);
    const safe = await page.evaluate(() => {
      selectedPlayerName = '洪銘駿'; switchMainTab('tabProfile'); tabLogsBtn.click(); switchMainTab('tabOverview');
      return {injected: document.querySelectorAll('main img[src="x"], main i:not(.ua-bar > i, .fc-host i, .ins-att-bar > i, .fl-ksplit > i), #logsTableBody b').length, tag: allLogs.find(l => l.id === 'log_unsafe')?.tag, nick: playerTags['洪銘駿']};
    });
    assert.deepEqual(safe, {injected: 0, tag: '舊資料i', nick: ['img src=x']});
    checks.push('12-safe-names');

    // ---------- 13 & 15. Hooks registry, dead code ----------
    // WO-05B8 (PO-30a, option B): lineup-recommender.js loads the first time 打線 opens, so its hooks register then (last in line).
    const startupHooks = await page.evaluate(() => siteHooks.list());
    assert.ok(!startupHooks.after.switchMainTab.includes('lineup-recommender') && !(startupHooks.after.renderLineupAnalysis || []).includes('lineup-recommender'), 'recommender is not loaded at startup');
    // R72 (WO-29): the page works the order out by itself; no 更多 → 計算 any more.
    await page.evaluate(() => switchMainTab('tabLineup'));
    await page.waitForFunction(() => document.getElementById('luRec')?.dataset.luState === 'ready' && window.uiV2LineupRec?.loaded, null, {timeout: 20000});
    const hooks = await page.evaluate(() => siteHooks.list());
    // WO-20 G2 (版面與動線): ui-app.js 'wo20-flow' draws the profile's first number, 比較 and 投球 after the profile.
    assert.deepEqual(hooks.after.renderPlayerProfile, ['player-health', 'team-insights', 'team-records', 'wo20-flow', 'ui-charts']);
    assert.deepEqual(hooks.after.switchMainTab, ['ui-comfort', 'player-health', 'game-analysis', 'team-records', 'ui-app', 'ui-app', 'ui-app-tools', 'ui-app-chip', 'ui-app-lens', 'wo20-live-bar', 'wo20-flow', 'wo20-route', 'ui-delight', 'ui-delight-search', 'night-words', 'lineup-loader', 'ui-charts', 'lineup-recommender']); // lineup-loader (WO-29): opens the order list with the page; night-words (WO-18): a page not read yet gets its words in the switch itself; ui-comfort (WO-20 G2): table folding + section bar in the switch's own task, before the first frame (no late layout shift); lineup-recommender: the model's order when 打線 opens; ui-app: Home, 版本紀錄, tools panel, chart card, live-game bar (WO-20 G2); wo20-route: page addresses and Back (WO-20 G2); ui-delight: home effects, search closes on page change
    assert.deepEqual(hooks.after.renderLineupAnalysis, ['ui-charts', 'ui-lineup', 'lineup-recommender']); // ui-lineup (WO-29): the order list; WO-38: the batting-order chart draws after it too
    assert.deepEqual(hooks.replaced, {calculateRecommendedLineup: 'lineup-recommender', evaluateCustomLineup: 'lineup-recommender', renderLineupAnalysis: 'lineup-recommender', renderDiagnostics: 'player-diagnostics', renderPitchingStudio: 'ui-charts', switchScorebookSubTab: 'game-analysis'});
    const source = require('./app-source.cjs').appHtml(); // index.html + app-*.js (WO-07 split)
    assert.doesNotMatch(source, /\brbi\b|selectRbi|currentSelectedRbi/, 'no RBI leftovers');
    assert.doesNotMatch(source, /\bprompt\(|\balert\(/, 'no prompt() or alert()');
    for (const file of ['team-insights.js', 'team-records.js', 'lineup-recommender.js']) assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /window\[name\] = function/, `${file} registers hooks`);
    checks.push('13-15-structure');

    // ---------- 14. Shared spray drawing ----------
    const spray = await page.evaluate(() => {
      switchMainTab('tabAnalytics');
      const bases = [...document.querySelectorAll('svg[data-field-base]')].map(svg => svg.querySelectorAll(':scope > path').length === 2 && svg.querySelectorAll(':scope > polygon').length === 1);
      const dot = sprayDotsSvg([{x: .5, y: .5, result: 'HR', batterName: 'A', trajectory: 'fly', location: 'SF'}], {tooltipId: 'teamSpatialPointTooltip'});
      return {bases, dot, oldTooltips: ['showProfileSprayTooltip', 'showTeamSpatialTooltip', 'showSprayTooltip'].some(n => typeof window[n] === 'function')};
    });
    assert.ok(spray.bases.length === 5 && spray.bases.every(Boolean), 'five charts share the field background');
    // WO-20 批 6 (DVZ-60/105): marks differ by shape (全壘打 ★), one light ink, no amber; the circle keeps the tooltip.
    assert.match(spray.dot, /data-k="HR"[^>]*><circle [^>]*r="9"[^>]*showSprayPointTooltip[\s\S]*<polygon /);
    assert.equal(spray.oldTooltips, false);
    checks.push('14-spray');

    // ---------- 18. Esc and the in-page dialog ----------
    for (const [openFn, id] of [['openDefenseModal', 'defenseModal'], ['openGuestModal', 'guestModal']]) {
      await page.evaluate(fn => window[fn](), openFn);
      await page.keyboard.press('Escape');
      assert.ok(await page.evaluate(id => document.getElementById(id).classList.contains('hidden'), id), `${id} closes with Esc`);
    }
    await page.evaluate(() => { switchMainTab('tabProfile'); openGuestModal(); addPlayerTag(selectedPlayerName); });
    await page.waitForSelector('#uiFormDialog');
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => [!!document.getElementById('uiFormDialog'), guestModal.classList.contains('hidden')]), [false, false], 'Esc closes only the dialog on top');
    await page.evaluate(() => closeGuestModal());
    const before = await page.evaluate(() => (playerTags[selectedPlayerName] || []).length);
    await page.evaluate(() => { addPlayerTag(selectedPlayerName); }); // waits on the dialog; not awaited here
    await page.fill('#uiFormDialog [data-dialog-field="0"]', '測試綽號');
    await page.click('#uiFormDialog button[type="submit"]');
    await page.waitForFunction(n => (playerTags[selectedPlayerName] || []).length === n + 1, before);
    checks.push('18-esc-dialog');

    // ---------- 19. Lists stay current; review newest first ----------
    const lists = await page.evaluate(() => {
      switchMainTab('tabAnalytics');
      const all = teamSprayPlayerFilter.options.length;
      filterStartDate.value = '2026-09-20'; filterEndDate.value = '2026-09-20'; renderAll();
      const narrowed = teamSprayPlayerFilter.options.length;
      const expected = getAnalysisAgg().players.length + 1;
      filterStartDate.value = ''; filterEndDate.value = ''; renderAll();
      switchMainTab('tabScorebook'); switchScorebookSubTab('review');
      const dates = [...reviewGameSelect.options].map(o => o.textContent.trim().slice(0, 10));
      return {all, narrowed, expected, sorted: dates.join() === [...dates].sort().reverse().join(), firstSelected: reviewGameSelect.selectedIndex === 0};
    });
    assert.ok(lists.narrowed === lists.expected && lists.narrowed < lists.all, 'team spray player list follows the date range');
    assert.ok(lists.sorted && lists.firstSelected, 'review list newest first');
    checks.push('19-lists');

    // ---------- 20. Chart labels ----------
    const chart = await page.evaluate(() => {
      switchMainTab('tabAnalytics');
      customChartType.value = 'scatter'; customXVar.value = 'avg'; customYVar.value = 'ops_plus'; renderCustomChart(getAnalysisAgg());
      const c = Chart.getChart('customChart');
      return {x: c.options.scales.x.title.text, y: c.options.scales.y.title.text, tip: c.options.plugins.tooltip.callbacks.label({raw: c.data.datasets[0].data[0]})};
    });
    // WO-23 item 3 (R72): wRC+ is off the pages; the custom chart's index axis is 隊內 OPS 比.
    // R72 (WO-28 G3 fix1, LAYMAN_R1 §2-4): the OPS+ option is now named 攻擊指數 (OPS+).
    // R72 (WO-20 G3, PO-264 no English on screen): the axis names drop the English abbreviations.
    // R72 (WO-20 G3 round 2, 總監 on PO-292 12/19): the advanced numbers show their codes again (OPS+), each with a detail;
    // common names stay Chinese (打擊率). Baseline changed: the y-axis title and the tooltip read 「OPS+」, not 「攻擊指數」.
    assert.deepEqual([chart.x, chart.y], ['打擊率', 'OPS+']);
    assert.match(chart.tip, /：打擊率 \d?\.\d{3}、OPS\+ \d+(\.\d)?$/);
    checks.push('20-chart-labels');

    // ---------- 21. CSV and full backup ----------
    await page.evaluate(() => switchMainTab('tabOverview'));
    await openTool(page, 'flToolsButton'); // CSV export lives in the tools panel
    const [csvDownload] = await Promise.all([page.waitForEvent('download'), page.click('#exportCsvBtn')]);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#globalToastContainer > *')].some(t => t.textContent === '已下載')), 'WO-52: the export says it is done');
    await page.click('#flTools .fl-tools-done');
    const csv = fs.readFileSync(await csvDownload.path(), 'utf8').replace(/^﻿/, '').trim().split('\n');
    assert.match(csv[0], /^選手,打席,打數,安打,.*,OPS,攻擊指數,wOBA,ISO,.*,RC,RC\/3 指數（100＝隊平均）$/); // R72 (WO-24 G2): SDI / xBA / xSLG / xwOBA columns removed (items 7, 9)
    // R72 (WO-31 G2 R-M13, PO-161 h): the last column was RC/局 (absolute runs, 2 decimals); it is now the index, 100＝隊平均.
    const header = csv[0].split(',');
    const values = csv.slice(1).map(line => line.split(','));
    assert.ok(values.every(v => /^\d\.\d{3}$/.test(v[header.indexOf('打擊率')]) && /^(-?\d+)?$/.test(v[header.indexOf('攻擊指數')])), 'rounded values');
    const [backupDownload] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBackupBtn')]);
    const backup = JSON.parse(fs.readFileSync(await backupDownload.path(), 'utf8'));
    assert.match(backupDownload.suggestedFilename(), /^淡江航太系壘_完整備份_\d{4}-\d{2}-\d{2}\.json$/);
    assert.deepEqual(Object.keys(backup.files), ['data/logs.json', 'data/games.json', 'data/avatars.json', 'data/tags.json', 'data/defense.json', 'data/guests.json', 'data/health.json']);
    assert.deepEqual(backup.files['data/health.json'], await page.evaluate(() => PlayerHealthStore.data()), 'backup includes all entered health fields');
    assert.equal(backup.files['data/games.json'].length, await page.evaluate(() => allGames.length));
    checks.push('21-csv-backup');
    await context.close();

    // ---------- 17. Data on the data branch; writes from old pages on main are merged in ----------
    const A = await open();
    const writes = [];
    A.page.on('request', req => { if (req.method() === 'PUT' && req.url().includes('/__mock-api/')) writes.push(JSON.parse(req.postData()).branch); });
    await A.page.evaluate(() => commitTagsToGitHub({...playerTags, 謝承祐: ['新版標籤']}, 'new page'));
    assert.deepEqual(writes, ['data'], 'the site writes to the data branch');
    assert.ok(!JSON.stringify((await cloudRead(A.page, 'data/tags.json', 'main')).data).includes('新版標籤'), 'main is not touched');
    // An old page (opened before the move) adds a log and deletes another on main.
    const mainLogs = (await cloudRead(A.page, 'data/logs.json', 'main')).data;
    const removed = mainLogs.find(l => !String(l.id).startsWith('log_game_')).id;
    const oldPageLogs = [...mainLogs.filter(l => l.id !== removed), {id: 'log_old_page', date: '2026-10-11', tag: '舊版頁面', name: '洪銘駿', jersey: 30, pa: 2, ab: 2, h: 1, h1: 1, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0}];
    assert.equal(await cloudWrite(A.page, 'data/logs.json', oldPageLogs, 'main'), 200);
    const B = await open();
    await B.page.waitForFunction(() => allLogs.some(l => l.id === 'log_old_page'));
    const merged = (await cloudRead(B.page, 'data/logs.json')).data;
    assert.ok(merged.some(l => l.id === 'log_old_page') && !merged.some(l => l.id === removed), 'the old page\'s addition and deletion reach the data branch');
    assert.match(await lastToast(B.page), /舊版頁面/);
    const marker = (await cloudRead(B.page, 'data/legacy-main.json')).data;
    assert.equal(marker['data/logs.json'], (await cloudRead(B.page, 'data/logs.json', 'main')).sha, 'marker records the merged main version');
    // Already merged: the next page does not merge again, so a later deletion on the data branch sticks.
    await B.page.evaluate(() => deleteSingleLog('log_old_page'));
    const C = await open();
    await C.page.waitForTimeout(1000);
    assert.equal(await C.page.evaluate(() => allLogs.some(l => l.id === 'log_old_page')), false, 'no second merge');
    for (const d of [A, B, C]) await d.context.close();
    checks.push('17-data-branch');

    // ---------- CI finding: Android/Linux monospace digits are wider than Windows Consolas ----------
    // Courier New has the same 0.6em digits as DejaVu Sans Mono / Droid Sans Mono; the overview table must still fit at 360px.
    {
      const {context, page} = await open(360, 740);
      await page.addStyleTag({content: '.font-mono { font-family: "Courier New", monospace !important; }'});
      const fit = await page.evaluate(() => ({client: viewSummary.clientWidth, scroll: viewSummary.scrollWidth}));
      assert.ok(fit.scroll <= fit.client + 4, `overview table fits 360px with wide digits (${fit.scroll}/${fit.client})`);
      await context.close();
    }
    checks.push('wide-digits-360');

    assert.deepEqual(errors, [], 'no pageerror or browser dialog');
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
