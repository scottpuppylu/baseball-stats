/* Batting-order recommendation driven by LineupModel (timed-game simulation).
   Attendance, the PA >= MIN_ATTENDANCE_PA preference, the pitcher requirement and fielding assignment follow the original
   rules; only the order is optimised. The original heuristic stays available as a comparison baseline.
   Coaches can lock hitters to slots; the model then orders everyone else and reports the cost against the free optimum.
   This layer stores only its own preferences (settings, locks) and never writes game data or calls the network. */
(() => {
  'use strict';
  const M = window.LineupModel;
  if (!M || typeof window.calculateRecommendedLineup !== 'function') return;
  const legacyRecommend = window.calculateRecommendedLineup;
  const SETTINGS_KEY = 'rebas_lineup_sim_settings';
  const LOCKS_KEY = 'rebas_lineup_locks';
  // PO-131／131a／131b（2026-12-07）：正式比賽全部 60 分鐘，比賽時間固定，不再讓人改；過去的比賽也是 60 分鐘。
  const GAME_MINUTES = 60;
  const HISTORY_FORMAT = {timeLimit: GAME_MINUTES, rule: 'noNewInning', maxInnings: 7}; // format the past games were played in
  const NEAR_TIE = 0.02; // runs per game（模型常數，WO-29／PO-126；畫面不用它判斷「一樣」）
  // WO-28 第 14 項／D5：畫面只講和基準打序的相對差；每場差不到 0.05 分一律寫「一樣」（只是顯示門檻，不改模型）。
  const SAME_SHOWN = 0.05;
  // d＝每場得分差（這一個 − 比較對象）。null → 無資料；|d| < 0.05 → 一樣；其他 → 多／少約 x 分。
  function relativeRunsText(d, other) {
    if (d == null || !Number.isFinite(d)) return '無資料';
    if (Math.abs(d) < 0.05) return `和${other}一樣`;
    return `比${other}每場${d > 0 ? '多' : '少'}約 ${Math.abs(d).toFixed(2)} 分`;
  }
  // 同上，短版（清單裡用）：一樣／多約 x 分／少約 x 分。
  function relativeRunsShort(d) {
    if (d == null || !Number.isFinite(d)) return '無資料';
    if (Math.abs(d) < 0.05) return '一樣';
    return `${d > 0 ? '多' : '少'}約 ${Math.abs(d).toFixed(2)} 分`;
  }
  window.lineupRelativeRunsText = relativeRunsText;
  // What the page's list (ui-lineup.js) draws: the last answer, and whether a new one is on its way.
  window.lineupRecNow = () => ({result: lastResult, pending, locks: loadLocks(), settings: loadSettings()});
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  const r3 = v => (Number.isFinite(v) ? v.toFixed(3).replace(/^0\./, '.') : '無資料');

  function loadSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (error) { saved = {}; }
    // PO-131b：已存的 timeLimit（例如舊的 90）一律忽略，不報錯。
    const timeLimit = GAME_MINUTES;
    const maxInnings = Math.min(9, Math.max(1, Math.round(Number(saved.maxInnings) || HISTORY_FORMAT.maxInnings)));
    return {timeLimit, maxInnings, rule: saved.rule === 'hardStop' ? 'hardStop' : 'noNewInning', role: saved.role === '後攻' ? '後攻' : '先攻'}; // role: the switch beside 指定打擊 (setLineupRole, app-lineup.js)
  }
  function saveSettings(settings) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (error) { /* preference only */ }
  }
  // Locks: {player name: 1-based slot}. At most one player per slot.
  function loadLocks() {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCKS_KEY));
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
      return Object.fromEntries(Object.entries(saved).filter(([, slot]) => Number.isInteger(slot) && slot >= 1));
    } catch (error) { return {}; }
  }
  window.lineupLocksNow = loadLocks; // the「不足 10 人」note names the locks that are waiting
  function saveLocks(locks) {
    try { localStorage.setItem(LOCKS_KEY, JSON.stringify(locks)); } catch (error) { /* preference only */ }
  }
  window.setLineupLock = function (name, slot) {
    const locks = loadLocks();
    const target = Number(slot) || 0;
    for (const other of Object.keys(locks)) if (locks[other] === target) delete locks[other];
    if (target) locks[name] = target; else delete locks[name];
    saveLocks(locks);
    renderLineupAnalysis(getFullAgg());
  };
  window.clearLineupLocks = function () {
    saveLocks({});
    renderLineupAnalysis(getFullAgg());
  };

  // Our offensive half-innings in finished games, used to calibrate minutes per plate appearance.
  function historicalInnings() {
    const counts = (allGames || [])
      .filter(g => g && g.status === 'finished' && Array.isArray(g.innings))
      .map(g => g.innings.filter(i => isInningOurBat(g.ourRole, i.topBottom) && (i.plateAppearances || []).length).length)
      .filter(n => n >= 1);
    return {games: counts.length, average: counts.length ? counts.reduce((a, b) => a + b, 0) / counts.length : null};
  }

  const cache = new Map();
  let lastResult = null;

  function modelFor(name, byName, team) {
    return M.batterModel(byName.get(name) || {name, pa: 0}, team);
  }

  function selectPlayers(players, models, targetSize, locks) {
    const historicalPaMap = {};
    allLogs.forEach(l => { historicalPaMap[l.name] = (historicalPaMap[l.name] || 0) + (Number(l.pa) || 0); });
    initAttendance(Object.values(JERSEY_TO_NAME), historicalPaMap);
    const hist = p => historicalPaMap[p.name] ?? p.pa;
    const present = players.filter(p => presentPlayersSet.has(p.name));
    const woba = p => models.get(p.name).woba;
    // Same preference as before: hitters with MIN_ATTENDANCE_PA+ career PA first (best projected bats), then the most experienced.
    const minPa = typeof MIN_ATTENDANCE_PA === 'number' ? MIN_ATTENDANCE_PA : 14;
    const primary = present.filter(p => hist(p) >= minPa).sort((a, b) => woba(b) - woba(a));
    const secondary = present.filter(p => hist(p) < minPa).sort((a, b) => hist(b) - hist(a));
    const chosen = [...primary, ...secondary].slice(0, targetSize);
    // A present hitter locked to a valid slot starts, replacing the weakest unlocked bat.
    const lockedNames = Object.keys(locks).filter(n => locks[n] <= targetSize);
    for (const name of lockedNames) {
      const player = present.find(p => p.name === name);
      if (!player || chosen.includes(player)) continue;
      if (chosen.length >= targetSize) {
        const replaceable = chosen.filter(p => !lockedNames.includes(p.name)).sort((a, b) => woba(a) - woba(b));
        if (!replaceable.length) continue;
        chosen.splice(chosen.indexOf(replaceable[0]), 1);
      }
      chosen.push(player);
    }
    // A slowpitch pitcher must bat, and the player the fielding match puts at P must be a ranked pitcher
    // (a ranked pitcher can be taken by a higher-priority position). Bring in ranked pitchers until that holds,
    // replacing the weakest bat that is not itself on the pitcher ranking.
    const pitcherRanks = defenseRankings.P || DEFAULT_DEFENSE_RANKINGS.P || [];
    const pitcherAssigned = list => {
      if (!list.length) return true;
      const assigned = matchPositionsForLineup(list, isDhEnabled);
      return pitcherRanks.includes(Object.keys(assigned).find(n => assigned[n].posKey === 'P'));
    };
    while (!pitcherAssigned(chosen)) {
      const pitcherName = pitcherRanks.find(n => present.some(p => p.name === n) && !chosen.some(p => p.name === n));
      if (!pitcherName) break;
      if (chosen.length >= targetSize) {
        const replaceable = chosen.filter(p => !pitcherRanks.includes(p.name) && !lockedNames.includes(p.name)).sort((a, b) => woba(a) - woba(b));
        if (!replaceable.length) break;
        chosen.splice(chosen.indexOf(replaceable[0]), 1);
      }
      chosen.push(present.find(p => p.name === pitcherName));
    }
    return {chosen, historicalPaMap, present};
  }

  // Valid locks as Map(0-based slot -> index in `chosen`), plus the reasons any lock could not apply.
  function resolveLocks(locks, chosen, present, targetSize) {
    const map = new Map(), ignored = [];
    for (const [name, slot] of Object.entries(locks)) {
      const index = chosen.findIndex(p => p.name === name);
      if (slot > targetSize) ignored.push(`${name}：本賽制只有 ${targetSize} 棒，未套用第 ${slot} 棒`);
      else if (!present.some(p => p.name === name)) ignored.push(`${name}：今日未出席，未套用`);
      else if (index < 0) ignored.push(`${name}：未能列入先發（投手規則優先），未套用`);
      else if (slot > chosen.length) ignored.push(`${name}：今天只排得出 ${chosen.length} 棒，未套用第 ${slot} 棒`);
      else if (map.has(slot - 1)) ignored.push(`${name}：第 ${slot} 棒已有人鎖定，未套用`);
      else map.set(slot - 1, index);
    }
    return {map, ignored};
  }

  // Everything the search depends on, and its cache key. Cheap: the search itself is simulateRecommendation.
  function prepare(players) {
    const targetSize = isDhEnabled ? 11 : 10;
    const team = M.teamRates(players);
    const byName = new Map(players.map(p => [p.name, p]));
    const models = new Map(players.map(p => [p.name, M.batterModel(p, team)]));
    const locks = loadLocks();
    const {chosen, historicalPaMap, present} = selectPlayers(players, models, targetSize, locks);
    const settings = loadSettings();
    const history = historicalInnings();
    const lockInfo = resolveLocks(locks, chosen, present, targetSize);
    const free = lockInfo.map.size ? selectPlayers(players, models, targetSize, {}).chosen : chosen;
    const freeChosen = free.some(p => !chosen.includes(p)) ? free : null; // who would start with nobody locked, when a lock changed that
    const key = JSON.stringify([targetSize, settings, history, present.map(p => p.name).sort(), chosen.map(p => p.name), [...lockInfo.map], lockInfo.ignored,
      players.map(p => [p.name, p.pa, p.bb, p.k, p.h1, p.h2, p.h3, p.hr, p.gb, p.fb, p.ld, p.pu])]);
    return {key, targetSize, team, byName, models, chosen, historicalPaMap, present, settings, history, lockInfo, freeChosen};
  }

  // The plain-data input of the search (it can be copied to a worker as is).
  function searchInput(prep) {
    const {chosen, models, byName, team, settings, history, targetSize, lockInfo, freeChosen} = prep;
    const nameIndex = new Map(chosen.map((p, i) => [p.name, i]));
    // The original heuristic ordering the same hitters: a start for the search and a like-for-like baseline.
    let legacy = null;
    try { legacy = legacyRecommend(chosen); } catch (error) { legacy = null; }
    const legacyNames = legacy && legacy.items ? legacy.items.map(i => i.player.name) : [];
    return {
      models: chosen.map(p => models.get(p.name)), team, settings, lineupSize: targetSize, history, historyFormat: HISTORY_FORMAT,
      legacyStarts: legacyNames.length === chosen.length && legacyNames.every(n => nameIndex.has(n)) ? [legacyNames.map(n => nameIndex.get(n))] : [],
      lockEntries: [...lockInfo.map], freeModels: freeChosen && freeChosen.map(p => models.get(p.name)),
      legacyModels: legacyNames.length === targetSize ? legacyNames.map(n => modelFor(n, byName, team)) : null
    };
  }

  function toSim(prep, out) {
    const {chosen, lockInfo, present, history, settings, team} = prep;
    return {
      names: out.order.map(i => chosen[i].name), runs: out.runs, detail: out.detail,
      freeRuns: out.freeRuns, freeNames: out.freeOrder.map(i => (prep.freeChosen || chosen)[i].name), // may hold someone a lock sent to the bench
      lockedSlots: [...lockInfo.map.keys()],
      ignoredLocks: lockInfo.ignored, present: present.map(p => p.name),
      sensitivity: out.sensitivity, bookRuns: out.bookRuns, randomRuns: out.randomRuns, worstRuns: out.worstRuns,
      legacyRuns: out.legacyRuns, minutesPerPa: out.minutesPerPa, cfg: out.cfg, history, settings, prior: team.prior, team,
      evaluations: out.evaluations
    };
  }

  function remember(key, sim) {
    cache.set(key, sim);
    if (cache.size > 30) cache.delete(cache.keys().next().value);
  }

  function optimise(players) {
    const prep = prepare(players);
    let sim = cache.get(prep.key);
    if (!sim) {
      if (search.key === prep.key) stopSearch(); // already needed: computed here instead
      sim = toSim(prep, M.simulateRecommendation(searchInput(prep)));
      remember(prep.key, sim);
    }
    const {byName, models, team, historicalPaMap, targetSize} = prep;
    return {sim, chosenByName: byName, models, team, historicalPaMap, targetSize};
  }

  // WO-29: the search takes seconds on a slow phone, so the page never runs it itself. A render that needs a new search
  // says so (pending), the same lineup-model.js runs in a worker, and the page renders again with the answer. Data that
  // changes while the page is hidden is searched the same way, so opening the page finds it ready. Direct calls
  // (帶入推薦打線 from the scorebook setup) and browsers without workers compute at once, as before.
  const modelScript = document.querySelector('script[src*="lineup-model"]');
  const lineupPanel = document.getElementById('panelLineup');
  const lineupHidden = () => !lineupPanel || lineupPanel.classList.contains('hidden');
  let workerUrl = null, workers = true;
  function runInWorker(kind, input, done) {
    let worker = null;
    const end = out => { if (!worker) return; worker.terminate(); worker = null; done(out); };
    try {
      if (!modelScript || typeof Worker !== 'function') throw new Error('no workers');
      workerUrl = workerUrl || URL.createObjectURL(new Blob([
        `importScripts(${JSON.stringify(modelScript.src)});\n` +
        'onmessage = e => { let out = null; try { out = self.LineupModel[e.data.kind](e.data.input); } catch (error) { out = null; } postMessage({out}); };'
      ], {type: 'text/javascript'}));
      worker = new Worker(workerUrl);
    } catch (error) { return null; }
    worker.onmessage = e => end(e.data.out);
    worker.onerror = () => end(null);
    worker.postMessage({kind, input});
    return () => { if (worker) worker.terminate(); worker = null; };
  }
  const search = {key: null, timer: 0, cancel: null};
  function stopSearch() {
    clearTimeout(search.timer);
    if (search.cancel) search.cancel();
    Object.assign(search, {key: null, timer: 0, cancel: null});
  }
  const rerender = () => { if (!lineupHidden()) renderLineupAnalysis(getFullAgg()); };
  const withoutWorkers = () => { workers = false; stopSearch(); rerender(); };
  function startSearch(prep) {
    if (search.key === prep.key) return;
    stopSearch();
    search.key = prep.key;
    search.timer = setTimeout(() => {
      const cancel = runInWorker('simulateRecommendation', searchInput(prep), out => {
        stopSearch();
        if (!out) return withoutWorkers();
        remember(prep.key, toSim(prep, out));
        rerender();
      });
      if (cancel) search.cancel = cancel; else withoutWorkers();
    }, lineupHidden() ? 300 : 0);
  }

  let rendering = 0, deferred = false, pending = false;

  const MIN_ORDER = 9; // nine can play: they get an order too, with a line saying who is missing
  function recommend(players) {
    const targetSize = isDhEnabled ? 11 : 10;
    if (!players || !players.length) return {items: [], hasDh: isDhEnabled, targetSize};
    pending = false;
    if (rendering && workers) {
      const prep = prepare(players);
      if (prep.chosen.length < MIN_ORDER) { stopSearch(); lastResult = null; return {items: prep.chosen.map(player => ({player})), hasDh: isDhEnabled, targetSize}; }
      if (!cache.has(prep.key)) {
        deferred = lineupHidden();
        pending = true;
        startSearch(prep);
        return {...legacyRecommend(players), pending: true};
      }
    }
    const {sim, chosenByName, models, historicalPaMap} = optimise(players);
    const rawBatters = sim.names.map(n => chosenByName.get(n));
    const assigned = rawBatters.length ? matchPositionsForLineup(rawBatters, isDhEnabled) : {};
    const items = rawBatters.map((p, idx) => {
      const m = models.get(p.name);
      const pa = sim.detail.paBySlot[idx];
      const onBase = sim.detail.onBaseShare[idx];
      const sens = sim.sensitivity[idx];
      const posInfo = assigned[p.name] || {posKey: 'DH', label: 'DH/指定打擊', rankText: '純打擊', isDh: false};
      const own = Math.round((1 - m.shrink) * 100);
      let reason = sens.locked ? `教練鎖定第 ${idx + 1} 棒。` : '';
      // B11：不寫「x% 來自本人」的百分比（shrink 只用一壘安打的先驗，代表不了上壘率或長打率），改講方向。
      reason += `估計上壘率 ${r3(m.obp)}、長打率 ${r3(m.slg)}。`;
      if (sens.locked) { /* the coach's choice: no swap advice */ }
      else if (!Number.isFinite(sens.loss)) reason += '其他棒次皆已鎖定。';
      else reason += sens.loss < SAME_SHOWN
        ? `和第 ${sens.partnerSlot} 棒互換也一樣。`
        : `換到別棒，每場少約 ${sens.loss.toFixed(2)} 分。`;
      if (posInfo.isDh) reason += '只打擊，不守備。';
      else if (posInfo.posKey === 'P') reason += '投手兼任打擊。';
      return {
        slot: idx + 1, player: p, posInfo,
        role: `${sens.locked ? '🔒 鎖定・' : ''}每場 ${pa.toFixed(1)} 打席・壘上有人 ${Math.round(onBase * 100)}%`,
        reason, histPa: historicalPaMap[p.name] || p.pa,
        model: {pa, onBase, loss: sens.loss, partnerSlot: sens.partnerSlot, same: sens.same || [], locked: !!sens.locked, obp: m.obp, slg: m.slg, own}
      };
    });
    lastResult = {items, sim, targetSize};
    return {items, hasDh: isDhEnabled, targetSize, model: sim};
  }
  window.siteHooks.replace('calculateRecommendedLineup', 'lineup-recommender', recommend);
  const renderLineupPage = window.renderLineupAnalysis;
  window.siteHooks.replace('renderLineupAnalysis', 'lineup-recommender', function (...args) {
    rendering++;
    try { return renderLineupPage.apply(this, args); } finally { rendering--; }
  });
  // The custom lineup's evaluation waits until its section is on screen, and its model run is done in the worker too.
  const evaluateCustomNow = window.evaluateCustomLineup;
  const customSection = document.getElementById('lineupEvalMetrics')?.closest('section');
  const customShown = () => !lineupHidden() && !customSection?.classList.contains('ui-tab-hidden');
  const analyses = new Map();
  let customDue = null, cancelAnalysis = null;
  const customNote = () => document.getElementById('customLineupComputing');
  function orderAnalysis(names, players, wait) {
    const {sim} = lastResult;
    const team = M.teamRates(players);
    const byName = new Map(players.map(p => [p.name, p]));
    const models = names.map(n => modelFor(n, byName, team));
    const key = JSON.stringify([names, sim.settings, sim.minutesPerPa, models.map(m => m.probs || m)]);
    if (!analyses.has(key)) {
      if (wait) return {key, input: {models, cfg: sim.cfg}};
      if (analyses.size > 30) analyses.clear();
      analyses.set(key, M.analyzeOrder({models, cfg: sim.cfg}));
    }
    return analyses.get(key);
  }
  if (typeof evaluateCustomNow === 'function') window.siteHooks.replace('evaluateCustomLineup', 'lineup-recommender', function (agg) {
    if (cancelAnalysis) { cancelAnalysis(); cancelAnalysis = null; }
    if (!customShown()) { customDue = agg; return; }
    customDue = null;
    const names = (customLineup || []).slice(0, isDhEnabled ? 11 : 10);
    const need = lastResult && workers ? orderAnalysis(names, agg.players, true) : null;
    if (need && need.input) {
      if (!customNote()) document.getElementById('lineupEvalMetrics').insertAdjacentHTML('beforebegin', '<p id="customLineupComputing" class="text-xs text-slate-400" role="status">計算中…</p>');
      cancelAnalysis = runInWorker('analyzeOrder', need.input, out => {
        cancelAnalysis = null;
        if (out) analyses.set(need.key, out);
        customNote()?.remove();
        evaluateCustomNow(agg);
      });
      if (cancelAnalysis) return;
    }
    customNote()?.remove();
    return evaluateCustomNow.call(this, agg);
  });
  document.addEventListener('ui-section', () => { if (customDue && customShown()) evaluateCustomLineup(customDue); });
  // As the page opens: what changed while it was hidden is ready, or is being searched.
  window.siteHooks.after('switchMainTab', 'lineup-recommender', () => {
    if (lineupHidden()) return;
    if (deferred || customDue) { deferred = false; renderLineupAnalysis(getFullAgg()); }
  });
  window.calculateLegacyRecommendedLineup = legacyRecommend;

  // Same model for any order (the custom lineup analyzer): expected runs and PA per slot (the chance of a third PA is not shown: it read 5.84 slots where 3.89 got one, WO-29),
  // and for each slot the best single swap. Null until a recommendation has fixed the game settings.
  window.analyzeLineupOrder = function (names, players) {
    if (!lastResult || !names || !names.length) return null;
    const {sim} = lastResult;
    const {detail, sensitivity} = orderAnalysis(names, players);
    const swaps = sensitivity.map(s => ({gain: -s.loss, partnerSlot: s.partnerSlot}));
    return {runs: detail.runs, innings: detail.innings, paBySlot: detail.paBySlot, swaps, recommendedRuns: sim.runs,
      baseRuns: sim.bookRuns};
  };

  // ---------- Summary under the recommended table ----------
  function slotBars(detail) {
    const max = Math.max(...detail.paBySlot, 1);
    return `<div class="flex items-end gap-1" role="img" aria-label="每棒每場預期打席">${detail.paBySlot.map((pa, i) => `
      <div class="flex-1 flex flex-col items-center justify-end gap-1 min-w-0">
        <span class="text-[10px] font-mono text-slate-300">${pa.toFixed(1)}</span>
        <div class="w-full lu-slotbar" style="height:${Math.max(4, (pa / max) * 48)}px"></div>
        <span class="text-[10px] font-mono text-slate-500">${i + 1}</span>
      </div>`).join('')}</div>`;
  }

  function renderSummary() {
    const anchor = document.getElementById('recDedicatedFielderInfo');
    if (!anchor || pending) return; // a new search is running: the last answer stays
    let box = document.getElementById('lineupModelSummary');
    if (!box) {
      box = document.createElement('div');
      box.id = 'lineupModelSummary';
      box.className = 'mt-4 space-y-3';
      anchor.after(box);
    }
    const subtitle = document.getElementById('recLineupSubtitle');
    const settings = loadSettings();
    if (subtitle) subtitle.textContent = `棒次照 ${settings.timeLimit} 分鐘的比賽模擬，守位和投手照教練排的順位。`;
    if (!lastResult || lastResult.items.length < MIN_ORDER) { box.innerHTML = ''; return; }
    const {sim} = lastResult;
    const locked = sim.lockedSlots.length > 0;
    const base = sim.bookRuns;
    // 第 14 項：不顯示每場得分的絕對值，只寫和基準打序（The Book：最強打者排 1、2、4 棒）的相對差。C13：較差的排法照實寫「本次搜尋中較差的排法」。
    const compare = [
      ['網站以前的排法', sim.legacyRuns], ['隨便排（平均）', sim.randomRuns], ['強打者排在後面', sim.worstRuns]
    ].filter(([, v]) => v != null).map(([label, v]) => `<li class="flex justify-between gap-3"><span class="text-slate-400 min-w-0">${label}</span><span class="text-slate-200 shrink-0">${relativeRunsShort(base == null ? null : v - base)}</span></li>`).join('');
    const lockCost = sim.freeRuns - sim.runs;
    // Why the order matters little: with a high on-base rate the three outs come slowly in every inning.
    const team = sim.team || {};
    const teamObp = (team.bb || 0) + (team.s1 || 0) + (team.s2 || 0) + (team.s3 || 0) + (team.hr || 0);
    const perInning = sim.detail.innings > 0 ? {pa: sim.detail.teamPa.mean / sim.detail.innings} : null;
    const spread = sim.worstRuns != null ? sim.freeRuns - sim.worstRuns : null;
    const prior = sim.prior || {};
    box.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
        <div class="bg-slate-950/80 border ${locked ? 'border-amber-700/60' : 'border-sky-800/60'} rounded-xl p-3 space-y-2">
          <div class="text-slate-400">${locked ? '鎖定後的棒次' : '這份棒次好多少'}</div>
          <div id="lineupModelDiff" class="text-lg font-black ${locked ? 'text-amber-300' : 'text-sky-300'} leading-snug">${relativeRunsText(base == null ? null : sim.runs - base, '常見排法')}</div>
          <div class="text-slate-500">常見排法：最強的三個人排第 1、2、4 棒。每場差不到 0.05 分就當作一樣。</div>
          <div class="text-slate-400">每場約 ${sim.detail.innings.toFixed(1)} 個進攻局；全隊每場大約 ${sim.detail.teamPa.p10}～${sim.detail.teamPa.p90} 個打席（十場有八場落在這裡）</div>
          ${locked ? `<div id="lineupLockCost" class="text-amber-200">和都不鎖定比：${lockCost < SAME_SHOWN ? '鎖定後一樣' : `鎖定後每場少約 ${lockCost.toFixed(2)} 分`}</div>` : ''}
          <div class="pt-1 border-t border-slate-800 text-slate-400">別種排法和常見排法比（每場）</div>
          <ul class="space-y-1">${compare}</ul>
          ${perInning && spread != null ? `<p id="lineupOrderImpact" class="text-slate-300 leading-relaxed pt-1 border-t border-slate-800">全隊上壘率 ${teamObp.toFixed(3).replace(/^0/, '')}，每局平均有 ${perInning.pa.toFixed(1)} 個人上場打，所以棒次的影響不大。試過的排法裡，最好和最差的每場${spread < SAME_SHOWN ? '一樣' : `只差約 ${spread.toFixed(2)} 分`}。</p>` : ''}
        </div>
        <div class="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2">
          <div class="text-slate-400">每一棒一場大約打幾次</div>
          ${slotBars(sim.detail)}
        </div>
        <div class="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2">
          <div class="text-slate-400">比賽設定</div>
          <div class="grid grid-cols-2 gap-2">
            <div class="flex flex-col gap-1"><span class="text-slate-500">比賽時間</span>
              <span id="lineupSimMinutes" class="px-2 py-1.5 text-slate-100">${settings.timeLimit} 分鐘（固定）</span></div>
            <label class="flex flex-col gap-1"><span class="text-slate-500">局數上限</span>
              <input id="lineupSimInnings" type="number" min="1" max="9" step="1" value="${settings.maxInnings}" class="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 font-mono"></label>
            <label class="flex flex-col gap-1 col-span-2"><span class="text-slate-500">時間到時</span>
              <select id="lineupSimRule" class="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100">
                <option value="noNewInning" ${settings.rule === 'noNewInning' ? 'selected' : ''}>不開新局（進行中的一局打完）</option>
                <option value="hardStop" ${settings.rule === 'hardStop' ? 'selected' : ''}>立即結束</option>
              </select></label>
          </div>
        </div>
      </div>
      ${lockCard(sim, lastResult.targetSize)}
      <details class="bg-slate-950/60 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-400 leading-relaxed">
        <summary class="cursor-pointer text-slate-300 font-bold">這份棒次怎麼算的？</summary>
        <ul class="list-disc pl-5 mt-2 space-y-1">
          <li>逐打席精確計算每個半局（出局數 × 壘上狀態的馬可夫鏈），包含保送推進、安打帶跑、雙殺、高飛犧牲打；再依比賽時鐘串起整場：時間到 ${settings.rule === 'hardStop' ? '立即結束' : '後不開新局'}，最多 ${settings.maxInnings} 局。</li>
          <li>比賽節奏：${sim.history.games >= 2 ? `依過去 ${sim.history.games} 場平均我方 ${sim.history.average.toFixed(1)} 個進攻局（${HISTORY_FORMAT.timeLimit} 分鐘賽制）校準，` : '歷史場次不足，採預設值，'}每打席平均約 ${sim.minutesPerPa.toFixed(1)} 分鐘，每半局換場 1 分鐘；對手半局假設與全隊平均打線同節奏。</li>
          <li>時間的隨機性：每個打席耗時上下約 ${Math.round(sim.cfg.paTimeCv * 100)}%，對手每半局的打席數也有長有短，所以「還能不能開新局」是機率而非一刀切，避免模型為了剛好擠進一局而排出不合理的棒次。</li>
          <li>樣本校正（經驗貝氏）：每位打者的保送、三振、各類安打率依打席數向全隊平均回歸；權重由全隊實際天分分布估計${prior.estimated ? `（安打 ${Math.round(prior.s1)}、保送 ${Math.round(prior.bb)}、三振 ${Math.round(prior.k)} 打席）` : '（人數不足，採保守預設）'}，打席越多，越接近本人的紀錄。</li>
          <li>搜尋：從 The Book 排法、能力排序與舊版規則出發，反覆嘗試任兩棒互換直到無法再提高預期得分（本次比較 ${sim.evaluations} 種排列）。有鎖定時，鎖定的棒次固定不動，只在其餘棒次間搜尋，並與完全最佳化比較。</li>
          <li>限制：棒次對得分的影響通常只有幾個百分點；寫「一樣」的棒次可依教練判斷互換。跑壘推進率為慢壘一般假設，未計盜壘與提前結束規則。</li>
        </ul>
      </details>`;
    const changed = () => {
      saveSettings({
        ...loadSettings(),
        maxInnings: Number(document.getElementById('lineupSimInnings').value),
        rule: document.getElementById('lineupSimRule').value
      });
      renderLineupAnalysis(getFullAgg());
    };
    for (const id of ['lineupSimInnings', 'lineupSimRule']) document.getElementById(id).addEventListener('change', changed);
    for (const select of box.querySelectorAll('[data-lock-name]')) {
      select.addEventListener('change', () => window.setLineupLock(select.dataset.lockName, select.value));
    }
    box.querySelector('#lineupLockClear')?.addEventListener('click', () => window.clearLineupLocks());
  }

  // Lock controls: starters in batting order first, then present bench players (locking one makes them start).
  function lockCard(sim, targetSize) {
    const locks = loadLocks();
    const names = [...sim.names, ...sim.present.filter(n => !sim.names.includes(n))];
    const options = name => [`<option value="0">不鎖定</option>`,
      ...Array.from({length: targetSize}, (_, i) => `<option value="${i + 1}" ${locks[name] === i + 1 ? 'selected' : ''}>第 ${i + 1} 棒</option>`)].join('');
    const rows = names.map(name => {
      const starter = sim.names.includes(name);
      const isLocked = Boolean(locks[name]);
      return `<label class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2 rounded-lg border px-2 py-1.5 ${isLocked ? 'border-amber-600/70 bg-amber-950/30' : 'border-slate-800 bg-slate-900/60'}">
        <span class="${starter ? 'text-slate-200' : 'text-slate-500'}">${isLocked ? '🔒 ' : ''}${esc(name)}${starter ? '' : ' <span class="text-[10px]">板凳</span>'}</span>
        <select data-lock-name="${esc(name)}" aria-label="${esc(name)} 鎖定棒次" class="w-full sm:w-auto bg-slate-950 border border-slate-700 rounded px-1 py-1 text-slate-100 text-[11px]">${options(name)}</select>
      </label>`;
    }).join('');
    const ignored = sim.ignoredLocks.length
      ? `<ul class="text-amber-300 space-y-0.5">${sim.ignoredLocks.map(t => `<li>⚠️ ${esc(t)}</li>`).join('')}</ul>` : '';
    // WO-21 (N07): the reasons sit in the card far below, so the title says that some locks did not apply.
    const note = document.getElementById('recLockNote');
    if (note) { note.hidden = !sim.ignoredLocks.length; note.textContent = sim.ignoredLocks.join('；'); }
    return `<div id="lineupLockCard" class="bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-slate-300 font-bold">🔒 鎖定棒次</span>
        ${Object.keys(locks).length ? '<button type="button" id="lineupLockClear" class="text-[11px] text-rose-300 border border-rose-800/60 rounded-lg px-2 py-1 hover:bg-rose-950/60">清除全部鎖定</button>' : ''}
      </div>
      ${ignored}
      <p class="text-[11px] text-slate-500">先固定誰打第幾棒，其他人再排成最好的順序。鎖定的板凳球員會排進先發，一棒只能鎖一個人。設定只存在這台裝置。</p>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">${rows}</div>
    </div>`;
  }

  // ---------- Expected runs for the custom lineup ----------
  function renderCustomCard(agg) {
    const anchor = document.getElementById('lineupEvalMetrics');
    if (!anchor || !lastResult || lastResult.items.length < MIN_ORDER) {
      document.getElementById('customLineupModelCard')?.remove();
      return;
    }
    let card = document.getElementById('customLineupModelCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'customLineupModelCard';
      card.className = 'mt-3';
      anchor.after(card);
    }
    const {sim} = lastResult;
    const players = agg.players;
    const names = (customLineup || []).slice(0, lastResult.targetSize);
    const result = orderAnalysis(names, players).detail;
    const diff = result.runs - sim.runs; // 和模型找到的打序比
    const diffBase = sim.bookRuns == null ? null : result.runs - sim.bookRuns; // 和基準打序比
    const duplicate = new Set(names).size !== names.length;
    const worse = diff <= -SAME_SHOWN;
    card.innerHTML = `
      <div class="bg-slate-950/80 border ${worse ? 'border-amber-600/60' : 'border-emerald-700/60'} rounded-xl p-3 text-xs flex flex-col gap-1">
        <span class="text-slate-300">你排的棒次：<b class="text-white">${relativeRunsText(diffBase, '常見排法')}</b></span>
        <span class="${worse ? 'text-amber-300' : 'text-emerald-300'}">${relativeRunsText(diff, '建議的棒次')}${duplicate ? '・有重複選手' : ''}</span>
      </div>`;
  }

  // Runs after the site's renderer (registered on index.html's siteHooks; see siteHooks.list()).
  const after = (name, hook) => window.siteHooks.after(name, 'lineup-recommender', hook);
  after('renderLineupAnalysis', agg => {
    if (!agg.players.length) { lastResult = null; document.getElementById('customLineupModelCard')?.remove(); }
    renderSummary();
  });
  after('evaluateCustomLineup', renderCustomCard);

  // The page drew itself before this file loaded. Start the search; the page is drawn again once, with the answer.
  try {
    const agg = getFullAgg();
    let first = null;
    rendering++;
    try { first = recommend(agg.players); } finally { rendering--; }
    if (!first.pending) renderLineupAnalysis(agg);
  } catch (error) { console.error('[lineup-recommender] init', error); }
})();
