// app-lineup.js：出席、DH 規則、排棒模型與自訂打序。由 index.html 依序載入（第 2／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
    // 今日出賽名單過濾 (出席/未到剔除狀態)
    let presentPlayersSet = new Set();
    // C#6: a real 0 stays 0; only a missing index falls back to the neutral 100. WO-23: the legacy lineup scores read the hidden
    // team-relative wOBA index woba_idx (the old wRC-plus number, off the pages); WO-25 rebuilds these scores.
    const wrcOrNeutral = p => (p && p.woba_idx !== null && p.woba_idx !== undefined && p.woba_idx !== '' && Number.isFinite(Number(p.woba_idx)) ? Number(p.woba_idx) : 100);
    let attendanceInitialized = false;
    // Default attendance and lineup priority threshold; set once the coach changes attendance by hand.
    const MIN_ATTENDANCE_PA = 14;
    let attendanceEdited = false;


    // WO-28 G3 fix1 (LAYMAN_R1 盤點表以外: 已出席 16 vs 2 ticks): the first call can come while the roster still holds the
    // built-in jersey names, before the game logs replace them. Until the coach edits attendance by hand, the default
    // pick is applied again whenever the roster changes, so the badge, the ticks and the lineup use the same people.
    // The default rule itself is 14+ career PA or a plate appearance in the latest game (WO-29); everyone when fewer than 10.
    let attendanceRosterKey = '';
    function initAttendance(allNames, historicalPaMap) {
      const rosterKey = allNames.slice().sort().join('|');
      if (attendanceInitialized && !attendanceEdited && rosterKey !== attendanceRosterKey) attendanceInitialized = false;
      if (!attendanceInitialized && allNames.length > 0) {
        attendanceRosterKey = rosterKey;
        // 預設選取歷史總 PA >= MIN_ATTENDANCE_PA 之選手；若人數小於 10 人則全選
        // 打席還少、但最近一場有上場的人也算會來（PO-138 C-07：12/12 有打的人被劃掉）。
        const latest = allLogs.reduce((d, l) => (/^\d{4}-\d{2}-\d{2}$/.test(l.date) && l.date > d ? l.date : d), '');
        const justPlayed = new Set(latest ? allLogs.filter(l => l.date === latest && Number(l.pa) > 0).map(l => l.name) : []);
        const pa15 = allNames.filter(n => (historicalPaMap[n] || 0) >= MIN_ATTENDANCE_PA || justPlayed.has(n));
        if (pa15.length >= 10) {
          presentPlayersSet = new Set(pa15);
        } else {
          presentPlayersSet = new Set(allNames);
        }
        attendanceInitialized = true;
        restoreToday(allNames);
      }
    }


    // 今天點的出席和自己排的棒次留在這台裝置，重新整理還在；隔天自動回到預設。不寫雲端（WO-29）。
    const TODAY_KEY = 'rebas_lineup_today';
    const todayStamp = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
    function saveToday() {
      if (!attendanceEdited && !window.customLineupTouched) return;
      try { localStorage.setItem(TODAY_KEY, JSON.stringify({day: todayStamp(), present: attendanceEdited ? [...presentPlayersSet] : null, custom: window.customLineupTouched ? customLineup : null})); } catch (error) { /* preference only */ }
    }
    function restoreToday(allNames) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(TODAY_KEY)); } catch (error) { saved = null; }
      if (!saved || saved.day !== todayStamp()) return;
      const known = list => Array.isArray(list) && list.every(n => allNames.includes(n)); // a roster still loading: wait for the real one
      if (known(saved.present)) { presentPlayersSet = new Set(saved.present); attendanceEdited = true; }
      if (known(saved.custom) && saved.custom.length === (isDhEnabled ? 11 : 10)) { customLineup = saved.custom.slice(); window.customLineupTouched = true; }
    }


    window.selectAllAttendance = function() {
      attendanceEdited = true;
      const allNames = Object.values(JERSEY_TO_NAME);
      presentPlayersSet = new Set(allNames);
      renderAll();
    };


    window.selectPa15Attendance = function() {
      attendanceEdited = true;
      const historicalPaMap = {};
      allLogs.forEach(l => {
        historicalPaMap[l.name] = (historicalPaMap[l.name] || 0) + (Number(l.pa) || 0);
      });
      const allNames = Object.values(JERSEY_TO_NAME);
      presentPlayersSet = new Set(allNames.filter(n => (historicalPaMap[n] || 0) >= MIN_ATTENDANCE_PA));
      renderAll();
    };


    window.clearAttendance = function() {
      attendanceEdited = true;
      presentPlayersSet = new Set();
      renderAll();
    };


    window.toggleAttendancePlayer = function(name) {
      attendanceEdited = true;
      if (presentPlayersSet.has(name)) {
        presentPlayersSet.delete(name);
      } else {
        presentPlayersSet.add(name);
      }
      renderAll();
    };


    function renderAttendanceGrid(historicalPaMap) {
      const container = document.getElementById('attendanceGrid');
      const countBadge = document.getElementById('attendanceCountBadge');
      if (!container) return;


      const count = presentPlayersSet.size;
      if (countBadge) {
        // G3 self-check R8: a status capsule like the buttons beside it, one line, no square box.
        countBadge.textContent = `已出席 ${count} 人・${count < 10 ? '不足 10 人' : '陣容充足'}`;
        countBadge.className = count < 10
          ? 'g3-att-status text-rose-300'
          : 'g3-att-status text-emerald-300';
      }


      const allNames = Object.values(JERSEY_TO_NAME).filter(n => isOfficialTeamPlayer(n));
      const html = allNames.map(name => {
        const isPresent = presentPlayersSet.has(name);
        const pa = historicalPaMap[name] || 0;
        const jersey = NAME_TO_JERSEY[name] ?? '--';


        return `
          <div role="checkbox" aria-checked="${isPresent}" aria-label="${name} 出席" tabindex="0" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();const box=this.parentElement,i=[...box.children].indexOf(this);this.click();box.children[i]?.focus();}" onclick="toggleAttendancePlayer(${jsArg(name)})" class="cursor-pointer select-none rounded-xl p-2 border transition duration-150 flex items-center space-x-2.5 ${
            isPresent
              ? 'bg-sky-950/60 border-sky-500/70 shadow-sm hover:border-sky-400'
              : 'bg-slate-950/40 border-slate-800/80 opacity-40 hover:opacity-75'
          }">
            <div class="shrink-0 relative">
              ${renderAvatarElement(name, 'w-10 h-10 text-sm ring-1 ' + (isPresent ? 'ring-sky-400' : 'ring-slate-700'))}
              <span class="lu-mark ${isPresent ? 'is-in' : 'is-out'} absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold ${
                isPresent ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
              }">
                ${isPresent ? '✓' : '✕'}
              </span>
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between">
                <span class="font-bold text-xs truncate ${isPresent ? 'text-white' : 'text-slate-400 line-through'}">${name}</span>
                <span class="text-[10px] font-mono text-slate-500">#${jersey}</span>
              </div>
              <span class="block text-[9px] font-mono ${pa >= MIN_ATTENDANCE_PA ? 'text-amber-400' : 'text-slate-500'}" data-hist-pa>生涯 ${pa} 打席</span>
            </div>
          </div>
        `;
      }).join('');
      // Nobody came or left: the list stays as it is (a new order must not restyle and measure it again).
      if (container.drawnHtml !== html || !container.firstChild) { container.innerHTML = html; container.drawnHtml = html; }
    }


    // 核心棒次推薦演算法 (現代賽伯計量學 The Book + 慢速壘球得分期望值模型 + 出席名單篩選 + 5 順位守位媒合)
    
    // 指定打擊 (DH) 制度設定前置條件 (localStorage 持久化)
    // 規則確認：有 DH 制時投手 (P) 依然要打，所以總共會變 11 棒 (10 位守備員全打 + 1 位純打擊 DH)
    let isDhEnabled = window.isDhEnabled = readStoredJson('rebas_has_dh', false) === true;
    let customDhSlot = Number(localStorage.getItem('rebas_custom_dh_slot')) || 4;

    // 統一更新全系統 DH 賽制按鈕與說明標籤
    window.updateDhRuleButtons = updateDhRuleButtons;
    function updateDhRuleButtons() {
      const btnNoDh = document.getElementById('btnRuleNoDh');
      const btnWithDh = document.getElementById('btnRuleWithDh');
      const recTitleEl = document.getElementById('recLineupTitle');
      const recSubtitleEl = document.getElementById('recLineupSubtitle');

      const btnSetupDhOff = document.getElementById('btnSetupDhOff');
      const btnSetupDhOn = document.getElementById('btnSetupDhOn');
      const setupDhExpl = document.getElementById('setupDhExplanation');

      [[btnNoDh, !isDhEnabled], [btnWithDh, isDhEnabled], [btnSetupDhOff, !isDhEnabled], [btnSetupDhOn, isDhEnabled],
        [document.getElementById('btnRoleFirst'), lineupRole() === '先攻'], [document.getElementById('btnRoleLast'), lineupRole() === '後攻']].forEach(([b, on]) => b?.setAttribute('aria-pressed', String(!!on)));
      if (!isDhEnabled) {
        if (btnNoDh) btnNoDh.className = 'text-xs px-3 py-1.5 rounded-lg font-bold bg-sky-600 text-white shadow transition';
        if (btnWithDh) btnWithDh.className = 'text-xs px-3 py-1.5 rounded-lg font-medium text-slate-400 hover:text-slate-200 transition';
        if (btnSetupDhOff) btnSetupDhOff.className = 'text-xs px-3 py-1.5 rounded-lg font-bold bg-sky-600 text-white shadow transition';
        if (btnSetupDhOn) btnSetupDhOn.className = 'text-xs px-3 py-1.5 rounded-lg font-medium text-slate-400 hover:text-slate-200 transition';
        if (setupDhExpl) {
          setupDhExpl.innerHTML = '<span class="text-emerald-400 font-bold">10 棒攻守合一</span>：全員防守，無純DH';
        }
        if (recTitleEl) recTitleEl.textContent = '推薦棒次';
        if (recSubtitleEl) recSubtitleEl.textContent = '融合慢壘得分期望值模型與各守位排名，推算 10 位攻守合一打者與守備位置 （生涯 14 打席以上）';
      } else {
        if (btnWithDh) btnWithDh.className = 'text-xs px-3 py-1.5 rounded-lg font-bold bg-sky-600 text-white shadow transition';
        if (btnNoDh) btnNoDh.className = 'text-xs px-3 py-1.5 rounded-lg font-medium text-slate-400 hover:text-slate-200 transition';
        if (btnSetupDhOn) btnSetupDhOn.className = 'text-xs px-3 py-1.5 rounded-lg font-bold bg-sky-600 text-white shadow transition';
        if (btnSetupDhOff) btnSetupDhOff.className = 'text-xs px-3 py-1.5 rounded-lg font-medium text-slate-400 hover:text-slate-200 transition';
        if (setupDhExpl) {
          setupDhExpl.innerHTML = '<span class="text-amber-400 font-bold">11 棒特化打線</span>：10 守備員全打 + 1 純 DH';
        }
        if (recTitleEl) recTitleEl.textContent = '推薦棒次';
        if (recSubtitleEl) recSubtitleEl.textContent = '10 位守備員 (含投手 P) 全員上場打擊 + 1 位純打擊 DH，共推算 11 位先發棒次與最佳守位配置 （生涯 14 打席以上）';
      }

      const ruleBadge = document.getElementById('liveGameRuleBadge');
      if (ruleBadge && activeGame) {
        ruleBadge.textContent = activeGame.hasDh ? '11棒有指定打擊 (投手打擊)' : '10 人都打擊也都守備';
        ruleBadge.className = activeGame.hasDh
          ? 'text-[10px] font-mono px-2 py-0.5 rounded font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40'
          : 'text-[10px] font-mono px-2 py-0.5 rounded font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      }
    }

    // 先攻／後攻（WO-29）：存在排棒設定裡（lineup-recommender.js 的 loadSettings 讀同一個鍵），改了就重排。
    window.lineupRole = function() {
      try { return JSON.parse(localStorage.getItem('rebas_lineup_sim_settings')).role === '後攻' ? '後攻' : '先攻'; } catch (error) { return '先攻'; }
    };
    window.setLineupRole = function(role) {
      if (role !== lineupRole()) showToast(`改成${role}，棒次一樣`); // the order never moves, so the tap says so itself (WO-29)
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem('rebas_lineup_sim_settings')) || {}; } catch (error) { saved = {}; }
      try { localStorage.setItem('rebas_lineup_sim_settings', JSON.stringify({...saved, role: role === '後攻' ? '後攻' : '先攻'})); } catch (error) { /* preference only */ }
      renderLineupAnalysis(getFullAgg());
    };

    window.setDhRule = function(enableDh) {
      isDhEnabled = window.isDhEnabled = enableDh;
      localStorage.setItem('rebas_has_dh', JSON.stringify(isDhEnabled));

      const { teamNames, guestNames } = getAllAvailablePlayerNames();
      const officialNames = Object.values(JERSEY_TO_NAME);
      const allSetupNames = [...teamNames, ...guestNames];

      // 棒次分析嚴格只使用正式隊員名冊，絕不出現支援選手
      if (isDhEnabled && customLineup.length < 11) {
        const unused = officialNames.find(n => presentPlayersSet.has(n) && !customLineup.includes(n)) || officialNames.find(n => !customLineup.includes(n)) || officialNames[0];
        customLineup.push(unused);
      } else if (!isDhEnabled && customLineup.length > 10) {
        const out = customLineup.slice(10);
        customLineup = customLineup.slice(0, 10);
        if (window.customLineupTouched) showToast(`改成 10 棒，${out.join('、')}從自訂打線拿掉了`); // never silently (WO-29)
      }

      // 實況開賽設定打線長度同步更新 (允許包含支援選手)
      if (setupLineupList.length === 0) {
        loadLineupIntoGameSetup('custom');
      } else if (isDhEnabled && setupLineupList.length < 11) {
        const unused = allSetupNames.find(n => !setupLineupList.includes(n)) || allSetupNames[0];
        setupLineupList.push(unused);
      } else if (!isDhEnabled && setupLineupList.length > 10) {
        setupLineupList = setupLineupList.slice(0, 10);
      }
      window.setupLineupList = setupLineupList;

      if (customDhSlot > (isDhEnabled ? 11 : 10)) {
        customDhSlot = 4;
      }

      updateDhRuleButtons();
      const agg = getAggregatedStats(getFilteredLogs());
      renderLineupAnalysis(agg);
      showToast(isDhEnabled ? '已切換為【有 DH 制 (11 棒打線，投手兼打)】' : '已切換為【無 DH 制 (10 棒全打全守)】');
    };

    // 進行中實況比賽即時切換 DH 制 (10 棒 vs 11 棒)
    window.toggleActiveGameDh = function() {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      if (!activeGame) return;
      const targetHasDh = !activeGame.hasDh;
      if (!confirm(`確定要將此場實況比賽切換為【${targetHasDh ? '11 棒有 DH 制' : '10 棒無 DH 制'}】？`)) return;
      const beforeDefense = gameDefenseSnapshot();
      activeGame.hasDh = targetHasDh;
      const { teamNames, guestNames } = getAllAvailablePlayerNames();
      const allNames = [...teamNames, ...guestNames];
      if (targetHasDh) {
        if (activeGame.lineup.length < 11) {
          const unused = allNames.find(n => !activeGame.lineup.includes(n)) || (guestNames[0] || '支援選手');
          activeGame.lineup.push(unused);
        }
        activeGame.dhSlot = activeGame.dhSlot || 4;
      } else {
        if (activeGame.lineup.length > 10) {
          activeGame.lineup = activeGame.lineup.slice(0, 10);
        }
        activeGame.dhSlot = null;
      }
      ensureGameLineupPositions();
      if (targetHasDh && !activeGame.lineupPositions.includes('DH')) activeGame.lineupPositions[activeGame.lineup.length - 1] = 'DH';
      if (!targetHasDh) {
        const removedPosition = beforeDefense.positions[10];
        const formerDh = beforeDefense.positions.indexOf('DH');
        if (formerDh >= 0 && formerDh < 10 && removedPosition && removedPosition !== 'DH' && removedPosition !== 'P') {
          activeGame.lineupPositions[formerDh] = removedPosition;
        }
      }
      saveLineupDefenseChange(beforeDefense, '切換 DH');
      if (activeGame.currentBatterIdx >= activeGame.lineup.length) {
        activeGame.currentBatterIdx = 0;
      }
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      if (typeof window !== 'undefined') window.activeGame = activeGame;
      updateDhRuleButtons();
      renderLiveScorer();
      showToast(`已成功切換比賽為【${targetHasDh ? '11 棒有 DH 制' : '10 棒無 DH 制'}】！`);
    };

    window.setCustomDhSlot = function(slot) {
      customDhSlot = Number(slot);
      localStorage.setItem('rebas_custom_dh_slot', customDhSlot);
      const agg = getAggregatedStats(getFilteredLogs());
      renderCustomLineupPickers(agg.players);
      evaluateCustomLineup(agg);
    };

    // 智能挑選 11 人中最適合擔任 DH 的選手 (讓其餘 10 人去守 10 個守備位置之順位加權分最高)
    function findOptimalDhIn11(lineupBatters) {
      const batterNames = lineupBatters.map(b => b.name);
      let bestChoice = batterNames[0];
      let bestScore = -99999;

      for (const candidate of batterNames) {
        const otherBatters = batterNames.filter(b => b !== candidate);
        const unassignedB = new Set(otherBatters);
        const unassignedP = new Set(POSITIONS.map(p => p.key));
        let score = 0;

        for (let r = 0; r < 5; r++) {
          for (const pos of Array.from(unassignedP)) {
            const ranks = defenseRankings[pos] || DEFAULT_DEFENSE_RANKINGS[pos] || [];
            if (r < ranks.length) {
              const c = ranks[r];
              if (unassignedB.has(c)) {
                score += (5 - r);
                unassignedB.delete(c);
                unassignedP.delete(pos);
              }
            }
          }
        }
        score -= unassignedP.size * 6; // 未滿足之守位扣重分

        // 打擊長打火力加成 (長打型強砲更適合專職 DH)
        const pObj = lineupBatters.find(b => b.name === candidate);
        const iso = pObj ? (pObj.iso || 0) : 0;
        const wrc = pObj ? wrcOrNeutral(pObj) : 100;
        const totalScore = score * 10 + (iso * 15) + (wrc * 0.1);

        if (totalScore > bestScore) {
          bestScore = totalScore;
          bestChoice = candidate;
        }
      }
      return bestChoice;
    }

    // 依據守位順位進行守位媒合 (支援無 DH 10 棒全打全守，以及有 DH 11 棒含投手全打+1純DH)
    function matchPositionsForLineup(lineupBatters, hasDh, designatedDhName = null) {
      const batterNames = lineupBatters.map(b => b.name);
      const result = {};
      const rankLabels = ['第 1 優先守位', '第 2 優先守位', '第 3 優先守位', '第 4 優先守位', '第 5 優先守位']; // display words only (WO-28 G3 fix1)

      if (!hasDh) {
        // 無 DH 制：10 名打者必須全數守備 10 個守備位置 (P ~ RF)，無任何人為 DH
        const targetBatters = batterNames.slice(0, 10);
        const unassignedBatters = new Set(targetBatters);
        const unassignedPositions = new Set(POSITIONS.map(p => p.key));

        for (let r = 0; r < 5; r++) {
          for (const pos of Array.from(unassignedPositions)) {
            const ranks = defenseRankings[pos] || DEFAULT_DEFENSE_RANKINGS[pos] || [];
            if (r < ranks.length) {
              const choice = ranks[r];
              if (unassignedBatters.has(choice)) {
                const pObj = POSITIONS.find(p => p.key === pos);
                result[choice] = { posKey: pos, label: pObj ? pObj.label : pos, rankText: rankLabels[r], isDh: false };
                unassignedBatters.delete(choice);
                unassignedPositions.delete(pos);
              }
            }
          }
        }

        const remainingBattersList = Array.from(unassignedBatters);
        const remainingPosList = Array.from(unassignedPositions);
        for (let i = 0; i < remainingBattersList.length; i++) {
          const b = remainingBattersList[i];
          const pos = remainingPosList[i] || '彈性支援';
          const pObj = POSITIONS.find(p => p.key === pos);
          result[b] = { posKey: pos, label: pObj ? pObj.label : '彈性支援', rankText: '彈性支援', isDh: false };
        }

        return result;
      } else {
        // 有 DH 制：11 名打者 (10 位守備員包含投手 P 全打 + 1 位純 DH)
        let dhPlayer = designatedDhName;
        if (!dhPlayer || !batterNames.includes(dhPlayer)) {
          dhPlayer = findOptimalDhIn11(lineupBatters);
        }

        result[dhPlayer] = { posKey: 'DH', label: 'DH (指定打擊)', rankText: '純打擊不守備', isDh: true };

        // 剩下 10 位打者去配對 10 個守備位置 (包含投手 P！)
        const unassignedBatters = new Set(batterNames.filter(n => n !== dhPlayer));
        const unassignedPositions = new Set(POSITIONS.map(p => p.key));

        for (let r = 0; r < 5; r++) {
          for (const pos of Array.from(unassignedPositions)) {
            const ranks = defenseRankings[pos] || DEFAULT_DEFENSE_RANKINGS[pos] || [];
            if (r < ranks.length) {
              const choice = ranks[r];
              if (unassignedBatters.has(choice)) {
                const pObj = POSITIONS.find(p => p.key === pos);
                result[choice] = { posKey: pos, label: pObj ? pObj.label : pos, rankText: rankLabels[r], isDh: false };
                unassignedBatters.delete(choice);
                unassignedPositions.delete(pos);
              }
            }
          }
        }

        const remainingBattersList = Array.from(unassignedBatters);
        const remainingPosList = Array.from(unassignedPositions);
        for (let i = 0; i < remainingBattersList.length; i++) {
          const b = remainingBattersList[i];
          const pos = remainingPosList[i] || '彈性支援';
          const pObj = POSITIONS.find(p => p.key === pos);
          result[b] = { posKey: pos, label: pObj ? pObj.label : '彈性支援', rankText: '彈性支援', isDh: false };
        }

        return result;
      }
    }

    // 核心棒次推薦演算法 (支援 10 棒無 DH 或 11 棒有 DH)
    function calculateRecommendedLineup(players) {
      const targetSize = isDhEnabled ? 11 : 10;
      if (!players || players.length === 0) return { items: [], hasDh: isDhEnabled, targetSize };

      const allPlayerNames = Object.values(JERSEY_TO_NAME);
      const historicalPaMap = {};
      allLogs.forEach(l => {
        historicalPaMap[l.name] = (historicalPaMap[l.name] || 0) + (Number(l.pa) || 0);
      });

      // 初始化今日出席名單
      initAttendance(allPlayerNames, historicalPaMap);

      // 1. 出席名單過濾：僅保留今日出席之選手
      let presentPool = players.filter(p => presentPlayersSet.has(p.name));
      if (presentPool.length === 0) return { items: [], hasDh: isDhEnabled, targetSize };

      // 2. 歷史總 PA >= MIN_ATTENDANCE_PA 優先順位分流 (兼顧大樣本與出席名單)
      let primaryPool = presentPool.filter(p => (historicalPaMap[p.name] ?? p.pa) >= MIN_ATTENDANCE_PA);
      let secondaryPool = presentPool.filter(p => (historicalPaMap[p.name] ?? p.pa) < MIN_ATTENDANCE_PA)
        .sort((a, b) => (historicalPaMap[b.name] ?? b.pa) - (historicalPaMap[a.name] ?? a.pa));

      let activePool = [...primaryPool];
      if (activePool.length < targetSize) {
        const needed = Math.min(targetSize - activePool.length, secondaryPool.length);
        activePool = activePool.concat(secondaryPool.slice(0, needed));
      }

      // 投手 P 必保機制：慢壘投手必須親自打擊，若目前池中無人具備投手 P 順位，調入出席名單中最高順位之投手
      const pitcherRanks = defenseRankings['P'] || DEFAULT_DEFENSE_RANKINGS['P'] || [];
      const hasPitcher = activePool.some(p => pitcherRanks.includes(p.name));
      if (!hasPitcher) {
        const availablePitcher = presentPool.find(p => pitcherRanks.includes(p.name));
        if (availablePitcher && !activePool.some(p => p.name === availablePitcher.name)) {
          if (activePool.length >= targetSize) activePool.pop();
          activePool.push(availablePitcher);
        }
      }

      let pool = [...activePool];

      // ========================================================
      // ★★★ 現代賽伯計量學 (Tom Tango《The Book》) 最強二棒排兵模型 ★★★
      // 慢壘環境核心考量：計時賽、局數不固定，整隊通常僅輪 2 輪多至 3 輪打席！
      // 前 4~5 棒保證獲得 3~4 次打擊機會，後段 (8~11棒) 每場僅打 1~2 次！
      // 打席價值前傾效應極端劇烈，全隊最強火力必須最前置，絕不隱藏於後段！
      // ========================================================

      // (A) 【第一順位首選】：第 2 棒【全隊最強 MVP・進攻大核 (The Core MVP)】
      // 現代賽伯計量首要鐵律：第二棒第一局 100% 登場打擊，前有一棒上壘者，打席數比三四棒更多！
      // 必須將全隊綜合進攻破壞力最高 (woba_idx 最高、OPS 最高、wOBA 最頂尖) 之 MVP 打者置於第 2 棒！
      pool.sort((a, b) => {
        const mvpA = (wrcOrNeutral(a) * 0.45) + (a.ops * 38) + ((a.lineup_xwoba || a.woba) * 25) + (a.obp * 15) - (a.k_pct * 8);
        const mvpB = (wrcOrNeutral(b) * 0.45) + (b.ops * 38) + ((b.lineup_xwoba || b.woba) * 25) + (b.obp * 15) - (b.k_pct * 8);
        return mvpB - mvpA;
      });
      const p2 = pool.shift(); // ★★★ 第 2 棒首選誕生！全隊最強棒！

      // (B) 【第二順位選取】：第 4 棒【終極清道夫・長打重砲 (Clean-Up Slugger)】
      // 統計上壘上累積跑者數量最多之棒次！全隊長打率 (SLG)、純長打率 (ISO) 與全壘打能力最強之清壘重砲！
      pool.sort((a, b) => {
        const scoreA = (a.iso * 3.5) + (a.slg * 2.5) + (a.hr * 0.3) + (wrcOrNeutral(a) * 0.1);
        const scoreB = (b.iso * 3.5) + (b.slg * 2.5) + (b.hr * 0.3) + (wrcOrNeutral(b) * 0.1);
        return scoreB - scoreA;
      });
      const p4 = pool.shift();

      // (C) 【第三順位選取】：第 1 棒【開路先鋒・上壘機器 (Leadoff Table-Setter)】
      // 任務純粹：絕不出局、極大化 OBP 與選球紀律（隱藏欄 lineup_disc，WO-25 重建前算法不變），為最強第 2 棒與中心打線創造得分舞台！
      pool.sort((a, b) => {
        const scoreA = (a.obp * 4.0) + (Math.max(0, a.lineup_disc) * 1.5) + (a.contact_pct * 1.5) - (a.k_pct * 3.0);
        const scoreB = (b.obp * 4.0) + (Math.max(0, b.lineup_disc) * 1.5) + (b.contact_pct * 1.5) - (b.k_pct * 3.0);
        return scoreB - scoreA;
      });
      const p1 = pool.shift();

      // (D) 【第四順位選取】：第 3 棒【全能軸心・得點圈推進 (All-Around Anchor)】
      // 現代賽伯計量證實第 3 棒常遇兩出局無人上壘，需具備高安打率 (AVG) 與擊球掌握度 (Contact%)，有效銜接與推進！
      pool.sort((a, b) => {
        const scoreA = (a.avg * 3.0) + (a.ops * 1.8) + (a.contact_pct * 1.2);
        const scoreB = (b.avg * 3.0) + (b.ops * 1.8) + (b.contact_pct * 1.2);
        return scoreB - scoreA;
      });
      const p3 = pool.shift();

      // (E) 【第五順位選取】：第 5 棒【長打保護傘・重砲護衛 (Protection Power)】
      // 次佳長打能力者，保護第 4 棒迫使投手正面對決，並在得點圈持續清掃殘留壘包！
      pool.sort((a, b) => {
        const scoreA = (a.slg * 2.5) + (a.iso * 2.0) + (wrcOrNeutral(a) * 0.1);
        const scoreB = (b.slg * 2.5) + (b.iso * 2.0) + (wrcOrNeutral(b) * 0.1);
        return scoreB - scoreA;
      });
      const p5 = pool.shift();

      // (F) 【末棒選取】：第 10 棒或第 11 棒【第二開路先鋒・輪轉伏兵 (Second Leadoff)】
      // 慢壘僅輪 2~3 輪，後段輪回前段時，末棒若能上壘，能無縫串聯給 1 棒與【全隊最強第 2 棒】形成連鎖大局！
      let pLast = null;
      if (pool.length > 0) {
        pool.sort((a, b) => {
          const scoreA = (a.obp * 3.5) + (a.contact_pct * 1.5) - (a.k_pct * 2.0);
          const scoreB = (b.obp * 3.5) + (b.contact_pct * 1.5) - (b.k_pct * 2.0);
          return scoreB - scoreA;
        });
        pLast = pool.shift();
      }

      // (G) 【中段棒次排序 (6~8棒 或 6~9/10棒)】
      // 依進攻產能 (woba_idx) 與 Contact% 依序排列，避免出現連續高三振區間
      pool.sort((a, b) => {
        const ratingA = (a.woba_idx * 0.6) + (a.ops * 40) + (a.contact_pct * 20);
        const ratingB = (b.woba_idx * 0.6) + (b.ops * 40) + (b.contact_pct * 20);
        return ratingB - ratingA;
      });

      let rawBatters = [];
      if (isDhEnabled) {
        // 11 棒打線: p1, p2(最強棒), p3, p4(重砲), p5, p6, p7, p8, p9, p10, p11(pLast)
        const p6 = pool.shift() || null;
        const p7 = pool.shift() || null;
        const p8 = pool.shift() || null;
        const p9 = pool.shift() || null;
        const p10 = pool.shift() || null;
        const p11 = pLast;
        rawBatters = [p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11].filter(Boolean);
      } else {
        // 10 棒打線: p1, p2(最強棒), p3, p4(重砲), p5, p6, p7, p8, p9, p10(pLast)
        const p6 = pool.shift() || null;
        const p7 = pool.shift() || null;
        const p8 = pool.shift() || null;
        const p9 = pool.shift() || null;
        const p10 = pLast;
        rawBatters = [p1, p2, p3, p4, p5, p6, p7, p8, p9, p10].filter(Boolean);
      }

      // 4. 守備位置媒合 (依據是否為有 DH 11 棒制)
      const assignedPositions = matchPositionsForLineup(rawBatters, isDhEnabled);

      const roles = isDhEnabled ? [
        { num: 1, title: '開路先鋒 (Leadoff)', desc: '舊版規則：選上壘率高、保送多、三振少的打者' },
        { num: 2, title: '最強進攻大核 (The Core MVP)', desc: '舊版規則：放全隊綜合打擊最好的打者；第 2 棒整場打席數多' },
        { num: 3, title: '全能軸心 (All-Around)', desc: '舊版規則：選打擊率 (AVG) 高的打者' },
        { num: 4, title: '終極清道夫 (Clean-Up)', desc: '舊版規則：選長打力 (ISO) 與長打率 (SLG) 最高的打者' },
        { num: 5, title: '火力護衛 (Protection)', desc: '舊版規則：選長打力次高的打者' },
        { num: 6, title: '中段突穿 (Mid Punch)', desc: '舊版規則：選剩下打者中綜合打擊 (OPS) 較高的' },
        { num: 7, title: '戰術銜接 (Rally Anchor)', desc: '舊版規則：選沒被三振的打數比例較高的打者' },
        { num: 8, title: '後段支撐 (Lower Core)', desc: '舊版規則：依剩下打者的排序' },
        { num: 9, title: '伏兵前哨 (Pre-Turn)', desc: '舊版規則：選上壘率較高的打者，接回打線前段' },
        { num: 10, title: '雙核伏兵 (Co-Turn)', desc: '舊版規則：選上壘率較高的打者，接回打線前段' },
        { num: 11, title: '十一棒伏兵 (Second Leadoff)', desc: '舊版規則：放後段上壘率 (OBP) 最高的打者，接回第 1、2 棒' }
      ] : [
        { num: 1, title: '開路先鋒 (Leadoff)', desc: '舊版規則：選上壘率高、保送多、三振少的打者' },
        { num: 2, title: '最強進攻大核 (The Core MVP)', desc: '舊版規則：放全隊綜合打擊最好的打者；第 2 棒整場打席數多' },
        { num: 3, title: '全能軸心 (All-Around)', desc: '舊版規則：選打擊率 (AVG) 高的打者' },
        { num: 4, title: '終極清道夫 (Clean-Up)', desc: '舊版規則：選長打力 (ISO) 與長打率 (SLG) 最高的打者' },
        { num: 5, title: '火力護衛 (Protection)', desc: '舊版規則：選長打力次高的打者' },
        { num: 6, title: '中段突穿 (Mid Punch)', desc: '舊版規則：選剩下打者中綜合打擊 (OPS) 較高的' },
        { num: 7, title: '戰術銜接 (Rally Anchor)', desc: '舊版規則：選沒被三振的打數比例較高的打者' },
        { num: 8, title: '後段支撐 (Lower Core)', desc: '舊版規則：依剩下打者的排序' },
        { num: 9, title: '伏兵前哨 (Pre-Turn)', desc: '舊版規則：選上壘率較高的打者，接回打線前段' },
        { num: 10, title: '十棒伏兵 (Second Leadoff)', desc: '舊版規則：放後段上壘率 (OBP) 最高的打者，接回第 1、2 棒' }
      ];

      const items = rawBatters.map((p, idx) => {
        const posInfo = assignedPositions[p.name] || { posKey: 'DH', label: 'DH/指定打擊', rankText: '純打擊', isDh: false };
        let reason = roles[idx]?.desc || '舊版規則排序';
        if (posInfo.isDh) {
          reason = '專職 DH：純打擊，不守備';
        } else if (posInfo.posKey === 'P') {
          reason += '；投手兼任打擊（慢壘規則投手也要打擊）';
        }
        return {
          slot: idx + 1,
          player: p,
          posInfo,
          role: roles[idx]?.title || '後備輪替',
          reason,
          histPa: historicalPaMap[p.name] || p.pa
        };
      });

      return {
        items,
        hasDh: isDhEnabled,
        targetSize
      };
    }

    function renderLineupAnalysis(agg) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      const pList = agg.players;
      if (!pList || pList.length === 0) {
        for (const id of ['recommendedLineupBody', 'customLineupTableBody', 'customLineupPickersContainer', 'recDedicatedFielderInfo', 'customDedicatedFielderInfo', 'customDhControlBar', 'lineupDiagnosticFeedback', 'attendanceGrid']) {
          const el = document.getElementById(id); if (el) el.innerHTML = '';
        }
        const message = '此日期範圍內沒有打擊紀錄';
        document.getElementById('recDedicatedFielderInfo').textContent = message;
        document.getElementById('lineupEvalMetrics').textContent = message;
        document.getElementById('attendanceCountBadge').textContent = '本期無資料';
        if (lineupFlowChartInst) { lineupFlowChartInst.destroy(); lineupFlowChartInst = null; }
        return;
      }

      const historicalPaMap = {};
      allLogs.forEach(l => {
        historicalPaMap[l.name] = (historicalPaMap[l.name] || 0) + (Number(l.pa) || 0);
      });
      initAttendance(Object.values(JERSEY_TO_NAME), historicalPaMap);
      renderAttendanceGrid(historicalPaMap);

      // 更新頂部 DH 賽制控制按鈕與說明
      updateDhRuleButtons();

      const rec = calculateRecommendedLineup(pList);
      const tbody = document.getElementById('recommendedLineupBody');
      const recDedInfo = document.getElementById('recDedicatedFielderInfo');
      const targetSize = isDhEnabled ? 11 : 10;

      if (!rec.items || rec.items.length < 9) {
        tbody.innerHTML = `
          <tr>
            <td colspan="9" class="p-8 text-center bg-slate-950/60 text-amber-400 font-mono space-y-2">
              <div class="text-base font-bold">⚠️ 目前選取出席球員不足 ${targetSize} 人 (僅 ${rec.items ? rec.items.length : 0} 位)</div>
              <div class="text-xs text-slate-400">${isDhEnabled ? '有 DH 制需 11 位打者 (10 守備員含投手 + 1 純 DH)。' : '無 DH 制需 10 位打者 (全打全守)。'}到「出席」把到場的人點回來。</div>
              ${Object.keys((window.lineupLocksNow ? window.lineupLocksNow() : {})).length ? `<div class="text-xs text-slate-400" data-locks-wait>${Object.entries((window.lineupLocksNow ? window.lineupLocksNow() : {})).map(([n, k]) => `${window.flEscapeHtml(n)}鎖第 ${k} 棒`).join('、')}：人數夠了才套用。</div>` : ''}
            </td>
          </tr>
        `;
        if (recDedInfo) recDedInfo.innerHTML = '';
        renderCustomLineupPickers(pList);
        evaluateCustomLineup(agg);
        return;
      }

      // rec.pending: a new search is running in the background; the last answer stays until it is done (ui-lineup.js says so).
      if (!rec.pending) tbody.innerHTML = rec.items.map(item => {
        let posBadge = '';
        if (item.posInfo.isDh) {
          posBadge = `<span class="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-md inline-flex items-center gap-1 font-bold font-mono"><span>指定打擊</span><span class="text-[9px] text-amber-400/80 font-normal">(純打擊)</span></span>`;
        } else {
          posBadge = `<span class="bg-amber-950/60 border border-amber-800/60 px-2 py-0.5 rounded-md inline-flex items-center gap-1"><span>${item.posInfo.label}</span><span class="text-[9px] text-amber-400/80 font-normal">(${item.posInfo.rankText})</span></span>`;
        }

        return `
          <tr class="hover:bg-slate-800/60 transition ${item.posInfo.isDh ? 'bg-amber-950/15' : ''}">
            <td class="p-3 text-center font-mono font-black ${item.posInfo.isDh ? 'text-amber-400' : 'text-slate-400'} text-sm tabular-nums">${item.slot}</td>
            <td class="p-3 font-bold text-white flex items-center space-x-3">
              ${renderAvatarElement(item.player.name, 'w-10 h-10 text-sm ring-1 ring-slate-700')}
              <div>
                <span>#${NAME_TO_JERSEY[item.player.name] ?? ''} ${item.player.name}</span>
                <span class="block text-[10px] text-slate-500 font-mono" data-hist-pa><b class="lu-pos">${item.posInfo.label.replace(/ ?\(.*\)$/, '')}</b>生涯 ${item.histPa} 打席</span>
              </div>
            </td>
            <td class="p-3 text-center font-mono font-bold text-amber-300">
              ${posBadge}
            </td>
            <td class="p-3 font-medium text-slate-200">${item.role}</td>
            <td class="p-3 text-center font-mono text-emerald-400 font-bold tabular-nums">${statFix(item.player.obp, 3)}</td>
            <td class="p-3 text-center font-mono text-sky-400 font-bold tabular-nums">${statFix(item.player.slg, 3)}</td>
            <td class="p-3 text-center font-mono font-bold tabular-nums">${statFix(item.player.ops, 3)}</td>
            <td class="p-3 text-center font-mono text-amber-400 font-bold tabular-nums">${statFix(item.player.ops_plus, 0)}</td>
            <td class="p-3 text-slate-400 text-[11px] leading-relaxed max-w-xs lu-reason" title="${item.reason}">${item.reason}</td>
          </tr>
        `;
      }).join('');

      // 渲染推薦棒次之陣容配置說明卡
      if (recDedInfo && !rec.pending) {
        if (isDhEnabled) {
          const dhItem = rec.items.find(i => i.posInfo.isDh);
          const pItem = rec.items.find(i => i.posInfo.posKey === 'P');
          recDedInfo.innerHTML = `
            <div class="mt-3 p-3 bg-slate-950/80 rounded-xl border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-amber-400 font-bold flex items-center gap-1.5">
                  <span>⚾</span> 11 棒打線編制：
                </span>
                <span class="text-white">
                  ${dhItem ? `第 ${dhItem.slot} 棒 #${NAME_TO_JERSEY[dhItem.player.name] ?? ''} <b>${dhItem.player.name}</b> 只打擊` : ''}
                </span>
                <span class="text-slate-400">|</span>
                <span class="text-sky-300">
                  ${pItem ? `投手 P 位於第 ${pItem.slot} 棒 #${NAME_TO_JERSEY[pItem.player.name] ?? ''} <b>${pItem.player.name}</b> (兼任打擊)` : '投手 P 兼任打擊'}
                </span>
                <span class="text-slate-400">|</span>
                <span class="text-emerald-300">全隊 10 位守備員全數上場打擊</span>
              </div>
              <span class="text-[11px] text-slate-400 font-mono shrink-0">有指定打擊・11 棒</span>
            </div>
          `;
        } else {
          recDedInfo.innerHTML = `
            <div class="mt-3 p-3 bg-slate-950/80 rounded-xl border border-emerald-800/60 flex items-center justify-between text-xs text-emerald-300">
              <span class="flex items-center gap-1.5">
                <span class="shrink-0">✓</span> 10 個人都打擊也都守備，10 個守位都有人。
              </span>
            </div>
          `;
        }
      }

      // 同步自訂打線長度 (10 棒 vs 11 棒)
      // 還沒自己改過之前，自訂打線就是建議的棒次（customLineupTouched：updateCustomLineupSlot 設）。
      if (customLineup.length !== targetSize || (rec.model && !window.customLineupTouched)) {
        customLineup = rec.items.map(r => r.player.name);
        while (customLineup.length < targetSize) {
          const avail = pList.find(p => presentPlayersSet.has(p.name) && !customLineup.includes(p.name)) || pList.find(p => !customLineup.includes(p.name)) || pList[0];
          customLineup.push(avail.name);
        }
        if (isDhEnabled) {
          const dhIdx = rec.items.findIndex(r => r.posInfo.isDh);
          if (dhIdx !== -1) customDhSlot = dhIdx + 1;
        }
      }

      saveToday();
      renderCustomLineupPickers(pList);
      evaluateCustomLineup(agg);
      } finally { siteHooks.run('renderLineupAnalysis', arguments); }
    }

    window.applyRecommendedToCustom = function() {
      const agg = getAggregatedStats(getFilteredLogs());
      const rec = calculateRecommendedLineup(agg.players);
      customLineup = rec.items.map(r => r.player.name);
      if (rec.hasDh) {
        const dhIdx = rec.items.findIndex(r => r.posInfo.isDh);
        if (dhIdx !== -1) {
          customDhSlot = dhIdx + 1;
          localStorage.setItem('rebas_custom_dh_slot', customDhSlot);
        }
      }
      renderCustomLineupPickers(agg.players);
      evaluateCustomLineup(agg);
      showToast(`已把推薦棒次（${rec.items.length} 棒）和守位帶進自訂棒次分析`);
    };

    window.resetCustomLineupToDefault = function() {
      const agg = getAggregatedStats(getFilteredLogs());
      const rec = calculateRecommendedLineup(agg.players);
      window.customLineupTouched = false;
      try { localStorage.removeItem(TODAY_KEY); } catch (error) { /* preference only */ }
      saveToday();
      customLineup = rec.items.map(r => r.player.name);
      if (rec.hasDh) {
        const dhIdx = rec.items.findIndex(r => r.posInfo.isDh);
        if (dhIdx !== -1) { customDhSlot = dhIdx + 1; localStorage.setItem('rebas_custom_dh_slot', customDhSlot); }
      }
      renderCustomLineupPickers(agg.players);
      evaluateCustomLineup(agg);
    };

    function renderCustomLineupPickers(players) {
      const container = document.getElementById('customLineupPickersContainer');
      const controlBar = document.getElementById('customDhControlBar');
      // 棒次分析嚴格只使用正式隊員名單，徹底排除任何支援選手
      const allNames = Object.values(JERSEY_TO_NAME);
      const targetSize = isDhEnabled ? 11 : 10;

      // 清洗自訂打線：若先前存有支援選手，自動淨化替換為正式隊員
      const guestNameSet = new Set((guestPlayers || []).map(g => g.name));
      customLineup = (customLineup || []).map(name => {
        if (guestNameSet.has(name) || name.includes('支援') || !allNames.includes(name)) {
          return allNames.find(n => !customLineup.includes(n)) || allNames[0];
        }
        return name;
      });

      // 確保 customLineup 長度正確
      while (customLineup.length < targetSize) {
        // C#7: an empty slot takes an unused player who is present today; an absent player only when nobody present is left.
        const unused = allNames.find(n => presentPlayersSet.has(n) && !customLineup.includes(n)) || allNames.find(n => !customLineup.includes(n)) || allNames[0];
        customLineup.push(unused);
      }
      if (customLineup.length > targetSize) {
        customLineup = customLineup.slice(0, targetSize);
      }

      if (controlBar) {
        if (isDhEnabled) {
          controlBar.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950 border border-amber-500/40 shadow-sm">
              <div class="flex items-center space-x-2">
                <span class="text-xs text-amber-300 font-bold flex items-center gap-1.5">
                  指定打擊排第幾棒
                </span>
                <select onchange="setCustomDhSlot(this.value)" class="bg-slate-900 border border-amber-600/80 text-amber-300 text-xs rounded-lg px-2.5 py-1 font-mono focus:outline-none focus:border-amber-400 font-bold">
                  ${Array.from({ length: 11 }, (_, i) => `
                    <option value="${i + 1}" ${customDhSlot === (i + 1) ? 'selected' : ''}>第 ${i + 1} 棒 (#${NAME_TO_JERSEY[customLineup[i]] ?? ''} ${customLineup[i] || '未定'})</option>
                  `).join('')}
                </select>
              </div>
              <span class="text-xs text-slate-400">這一棒只打擊不守備，其他 10 棒都守備</span>
            </div>
          `;
        } else {
          controlBar.innerHTML = ''; // the switch above already says 無・10 棒
        }
      }

      container.className = isDhEnabled
        ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3'
        : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3';

      container.innerHTML = Array.from({ length: targetSize }, (_, i) => {
        const slot = i + 1;
        const currentName = customLineup[i] || allNames[0];
        const isCurrentDh = isDhEnabled && slot === customDhSlot;
        const away = name => !presentPlayersSet.has(name); // WO-52: say it where the choice is made, not only at the foot of the page

        return `
          <div class="p-3 rounded-xl border space-y-2 transition ${
            isCurrentDh
              ? 'bg-amber-950/20 border-amber-500/80 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
              : 'bg-slate-950 border-slate-800'
          }">
            <div class="flex items-center justify-between">
              <span class="text-xs font-mono font-black whitespace-nowrap ${isCurrentDh ? 'text-amber-400' : 'text-slate-400'}">第 ${slot} 棒</span>
              ${
                isCurrentDh
                  ? '<span class="text-[10px] text-amber-300 font-mono font-bold bg-amber-950/90 px-1.5 py-0.5 rounded border border-amber-600/70">指定打擊</span>'
                  : ''
              }
              ${away(currentName) ? '<span class="text-xs text-rose-300 whitespace-nowrap" data-slot-away>要換人</span>' : ''}
            </div>
            <select onchange="updateCustomLineupSlot(${i}, this.value)" class="w-full bg-slate-900 border text-slate-100 text-xs rounded-lg px-2 py-1.5 focus:outline-none font-medium ${
              isCurrentDh ? 'border-amber-600/80 focus:border-amber-400' : 'border-slate-700 focus:border-rose-500'
            }">
              ${allNames.map(name => `
                <option value="${name}" ${name === currentName ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? ''} ${name}${away(name) ? '（未出席）' : ''}</option>
              `).join('')}
            </select>
          </div>
        `;
      }).join('');
    }

    window.updateCustomLineupSlot = function(index, name) {
      customLineup[index] = name;
      window.customLineupTouched = true;
      saveToday();
      const agg = getAggregatedStats(getFilteredLogs());
      renderCustomLineupPickers(agg.players);
      evaluateCustomLineup(agg);
    };

    // 自訂棒次戰力診斷引擎 (深度數據分析升級版，支援 10 棒或 11 棒)
    function evaluateCustomLineup(agg) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      const pList = agg.players;
      const allNames = Object.values(JERSEY_TO_NAME);
      const targetSize = isDhEnabled ? 11 : 10;

      // 確保陣列長度吻合
      while (customLineup.length < targetSize) {
        // C#7: an empty slot takes an unused player who is present today; an absent player only when nobody present is left.
        const unused = allNames.find(n => presentPlayersSet.has(n) && !customLineup.includes(n)) || allNames.find(n => !customLineup.includes(n)) || allNames[0];
        customLineup.push(unused);
      }
      if (customLineup.length > targetSize) {
        customLineup = customLineup.slice(0, targetSize);
      }

      // C#7: a player with no record stands in at the team average (as the run model does), marked noData so the
      // table shows '—' instead of a .000 average next to a 100 index and 100% contact.
      const teamMean = key => {
        let w = 0, t = 0;
        pList.forEach(q => { const v = Number(q[key]), pa = Number(q.pa) || 0; if (!statMissing(q[key]) && pa > 0) { w += pa; t += v * pa; } });
        return w > 0 ? t / w : 0;
      };
      const noDataProfile = () => ({
        avg: Number(agg.teamAvg) || 0, obp: Number(agg.teamObp) || 0, slg: Number(agg.teamSlg) || 0, ops: Number(agg.teamOps) || 0,
        iso: Math.max(0, (Number(agg.teamSlg) || 0) - (Number(agg.teamAvg) || 0)), woba_idx: 100, ops_plus: 100,
        k_pct: teamMean('k_pct'), lineup_disc: teamMean('lineup_disc'), bb_pct: teamMean('bb_pct'), contact_pct: teamMean('contact_pct'), hr: 0, pa: 0, rc: 0, noData: true
      });
      const lineupPlayers = customLineup.map((name, idx) => {
        return pList.find(p => p.name === name) || Object.assign({ name }, noDataProfile());
      });

      // 檢查是否有重複指派
      const seen = new Set();
      const duplicates = [];
      lineupPlayers.forEach(p => {
        if (seen.has(p.name)) duplicates.push(p.name);
        seen.add(p.name);
      });

      // 區段深度指標計算
      // 1. 前段發動區 (1~2棒)
      const topObp = (lineupPlayers[0].obp + lineupPlayers[1].obp) / 2;
      const topBb = (lineupPlayers[0].bb_pct + lineupPlayers[1].bb_pct) / 2;
      const topContact = (lineupPlayers[0].contact_pct + lineupPlayers[1].contact_pct) / 2;

      // 2. 中心重砲區 (3~5棒)
      const coreSlg = (lineupPlayers[2].slg + lineupPlayers[3].slg + lineupPlayers[4].slg) / 3;
      const coreIso = (lineupPlayers[2].iso + lineupPlayers[3].iso + lineupPlayers[4].iso) / 3;
      const coreHr = lineupPlayers[2].hr + lineupPlayers[3].hr + lineupPlayers[4].hr;

      // 3. 中段銜接區 (6~8棒)
      const midOps = (lineupPlayers[5].ops + lineupPlayers[6].ops + lineupPlayers[7].ops) / 3;
      const opsPlusOf = p => Number(p.ops_plus) || 0;
      const midWrc = (opsPlusOf(lineupPlayers[5]) + opsPlusOf(lineupPlayers[6]) + opsPlusOf(lineupPlayers[7])) / 3;
      const midK = (lineupPlayers[5].k_pct + lineupPlayers[6].k_pct + lineupPlayers[7].k_pct) / 3;

      // 4. 末段伏兵與輪轉區 (10 棒為 9~10 棒；11 棒為 9~11 棒)
      const pLast = lineupPlayers[targetSize - 1];
      const pLastObp = pLast.obp;
      const turnPlayers = lineupPlayers.slice(8);
      const turnObp = turnPlayers.reduce((sum, p) => sum + p.obp, 0) / turnPlayers.length;

      // 5. 全打線宏觀指標
      const totalOps = lineupPlayers.reduce((a, b) => a + b.ops, 0) / targetSize;
      const totalWrc = lineupPlayers.reduce((a, b) => a + opsPlusOf(b), 0) / targetSize;

      // 預估單場得分：與推薦打線使用同一個計時賽模型 (lineup-model.js)；模型尚未載入時顯示「—」
      const analysis = typeof window.analyzeLineupOrder === 'function' ? window.analyzeLineupOrder(customLineup.slice(0, targetSize), pList) : null;
      // WO-28 第 14 項：只講相對差（和基準打序、和模型找到的打序），不顯示每場得分絕對值；差不到 0.05 分寫「一樣」。
      const relText = typeof window.lineupRelativeRunsText === 'function' ? window.lineupRelativeRunsText : null;
      const vsBase = analysis && relText && analysis.baseRuns != null ? relText(analysis.runs - analysis.baseRuns, '常見排法') : '建議的棒次算好就有';
      const vsModel = analysis && relText ? relText(analysis.runs - analysis.recommendedRuns, '建議的棒次') : '還沒算好';
      const SAME_SHOWN = 0.05;

      // 各棒 OPS 差距（標準差）
      const variance = lineupPlayers.reduce((sum, p) => sum + Math.pow(p.ops - totalOps, 2), 0) / targetSize;
      const stdDevOps = Math.sqrt(variance);

      // 渲染 8 大核心戰力指標卡片
      // 總監 12/24 (REVIEW 19): two cards answer 「好不好」 (全打線 OPS, 和基準打序比); the other six open under 「看各段數字」.
      // PO-272 (missed until 12/24): each part of the order beside the team average, middle line = team, right = better.
      const partMean = (a, b) => { const g = lineupPlayers.slice(a, b); return g.reduce((t, p) => t + p.ops, 0) / g.length; };
      const partBars = Number(agg.teamOps) > 0 && typeof window.flTeamRows === 'function' ? `<div data-part-bars>${window.flTeamRows([['1～2 棒', partMean(0, 2)], ['3～5 棒', partMean(2, 5)], ['6～8 棒', partMean(5, 8)], [`9～${targetSize} 棒`, partMean(8, targetSize)]], Number(agg.teamOps), 3)}</div>` : '';
      const moreOpen = document.querySelector('#lineupEvalMetrics details')?.open;
      document.getElementById('lineupEvalMetrics').innerHTML = `
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">全打線平均 OPS (${targetSize}棒)</span>
          <div class="flex items-baseline space-x-1.5">
            <span class="font-mono text-white font-black text-lg block tabular-nums">${statFix(totalOps, 3)}</span>
            <span class="text-[10px] font-mono text-slate-400">
              (隊平均 ${statFix(Number(agg.teamOps) || 0, 3)})
            </span>
          </div>
          <span class="text-[10px] text-slate-500 block">先發各棒 OPS 的平均</span>
        </div>
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">和常見排法比（模擬比賽估算）</span>
          <span class="text-cyan-300 font-black text-sm block leading-snug">${vsBase}</span>
          ${analysis && relText ? `<span class="text-[10px] text-slate-500 block">${vsModel}</span>` : ''}
        </div>
        <details class="col-span-full fl-form-more"${moreOpen ? ' open' : ''}><summary>看各段數字</summary>${partBars}<div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">第 1～2 棒上壘率 (OBP)</span>
          <span class="font-mono text-emerald-400 font-black text-lg block tabular-nums">${statFix(topObp, 3)}</span>
          <div class="flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span>保送率 ${statPct(topBb, 1)}</span>
            <span data-contact-name>沒被三振的打數比例 ${(topContact * 100).toFixed(0)}%</span>
          </div>
        </div>
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">第 3～5 棒長打率 (SLG)</span>
          <span class="font-mono text-sky-400 font-black text-lg block tabular-nums">${statFix(coreSlg, 3)}</span>
          <div class="flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span>長打力 ${statFix(coreIso, 3)}</span>
            <span>全壘打 ${coreHr} 支</span>
          </div>
        </div>
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">第 6～8 棒 OPS</span>
          <span class="font-mono text-amber-400 font-black text-lg block tabular-nums">${statFix(midOps, 3)}</span>
          <div class="flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span>攻擊指數: ${midWrc.toFixed(1)}</span>
            <span>三振率: ${(midK * 100).toFixed(1)}%</span>
          </div>
        </div>
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">最後一棒（第 ${isDhEnabled ? 11 : 10} 棒）上壘率 (OBP)</span>
          <span class="font-mono text-rose-400 font-black text-lg block tabular-nums">${statFix(pLastObp, 3)}</span>
          <div class="flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span>第 9～${isDhEnabled ? 11 : 10} 棒平均: ${statFix(turnObp, 3)}</span>
            <span>隊平均: ${statFix(Number(agg.teamObp) || 0, 3)}</span>
          </div>
        </div>
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">全打線平均攻擊指數 (${targetSize}棒)</span>
          <span class="font-mono text-purple-300 font-black text-lg block tabular-nums">${Math.round(totalWrc)}</span>
          <span class="text-[10px] text-slate-500 block">100＝隊平均</span>
        </div>
        <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
          <span class="text-[10px] text-slate-400 block font-medium">各棒差距</span>
          <span class="font-mono text-emerald-300 font-black text-lg block tabular-nums">${statFix(stdDevOps, 3)}</span>
          <span class="text-[10px] text-slate-500 block">OPS 最高的一棒 ${statFix(Math.max(...lineupPlayers.map(p => Number(p.ops) || 0)), 3)}，最低 ${statFix(Math.min(...lineupPlayers.map(p => Number(p.ops) || 0)), 3)}；數字越大，高低差越多</span>
        </div>
        </div></details>
      `;

      // 守備位置媒合 (自訂打線)
      const designatedDhName = isDhEnabled ? customLineup[customDhSlot - 1] : null;
      const assignedPositions = matchPositionsForLineup(lineupPlayers, isDhEnabled, designatedDhName);

      // 渲染逐棒深度數據與適配度檢驗表
      const tableBody = document.getElementById('customLineupTableBody');
      // 每棒的打席分布與換位建議都來自計時賽模型，不再套用固定的棒次角色。
      // WO-28 G3 fix1 (LAYMAN_R1 盤點表以外, P07): noData means no plate appearance in the chosen period (the 歷史 count is all-time).
      const nd = (p, text) => (p && p.noData ? '<span title="這段期間沒有打擊紀錄，分析以全隊平均代入">本期還沒上場</span>' : text);
      const slotRole = idx => analysis
        ? `每場 ${analysis.paBySlot[idx].toFixed(1)} 打席`
        : `第 ${idx + 1} 棒`;

      tableBody.innerHTML = lineupPlayers.map((p, idx) => {
        const slot = idx + 1;
        const posInfo = assignedPositions[p.name] || { posKey: 'DH', label: 'DH/指定打擊', rankText: '彈性支援', isDh: false };

        let fitGrade = '無資料';
        let fitClass = 'bg-slate-800 text-slate-400 border-slate-700';
        if (analysis) {
          const swap = analysis.swaps[idx];
          if (swap.gain >= SAME_SHOWN) {
            fitGrade = `和第 ${swap.partnerSlot} 棒互換，每場多約 ${swap.gain.toFixed(2)} 分`;
            fitClass = 'bg-amber-500/20 text-amber-300 border-amber-500/40';
          } else {
            fitGrade = '換到別棒一樣';
            fitClass = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
          }
        }

        let posBadge = '';
        if (posInfo.isDh) {
          posBadge = `<span class="bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded font-bold font-mono">指定打擊</span>`;
        } else {
          posBadge = `<span class="text-slate-200 font-mono">${posInfo.label}</span> <span class="text-[9px] text-slate-500 font-mono">(${posInfo.rankText})</span>`;
        }

        return `
          <tr class="hover:bg-slate-800/60 transition ${posInfo.isDh ? 'bg-amber-950/15' : ''}">
            <td class="p-2.5 text-center font-bold ${posInfo.isDh ? 'text-amber-400' : 'text-slate-400'}">${slot}</td>
            <td class="p-2.5 font-bold text-white flex items-center space-x-2 font-sans">
              ${renderAvatarElement(p.name, 'w-8 h-8 text-xs ring-1 ring-slate-700')}
              <span>#${NAME_TO_JERSEY[p.name] ?? ''} ${p.name}<b class="lu-pos">${posInfo.label.replace(/ ?\(.*\)$/, '')}</b></span>
            </td>
            <td class="p-2.5 text-center font-sans text-xs">
              ${posBadge}
            </td>
            <td class="p-2.5 text-slate-300 font-sans text-[11px]">${slotRole(idx)}</td>
            <td class="p-2.5 text-center text-slate-300 tabular-nums">${nd(p, statFix(p.avg, 3))}</td>
            <td class="p-2.5 text-center text-emerald-400 font-bold tabular-nums">${nd(p, statFix(p.obp, 3))}</td>
            <td class="p-2.5 text-center text-sky-400 font-bold tabular-nums">${nd(p, statFix(p.slg, 3))}</td>
            <td class="p-2.5 text-center text-white font-bold tabular-nums">${nd(p, statFix(p.ops, 3))}</td>
            <td class="p-2.5 text-center text-amber-400 font-bold tabular-nums">${nd(p, statFix(p.ops_plus, 0))}</td>
            <td class="p-2.5 text-center text-slate-300 tabular-nums">${nd(p, statFix(p.iso, 3))}</td>
            <td class="p-2.5 text-center text-slate-300 tabular-nums">${nd(p, statPct(p.bb_pct, 1))}</td>
            <td class="p-2.5 text-center text-slate-300 tabular-nums">${nd(p, statPct(p.contact_pct, 1))}</td>
            <td class="p-2.5 text-center font-sans">
              <span class="text-[10px] px-2 py-0.5 rounded-full border font-medium ${fitClass}">${fitGrade}</span>
            </td>
          </tr>
        `;
      }).join('');

      // 專職守備組與打線配置提示
      const customDedInfo = document.getElementById('customDedicatedFielderInfo');
      if (customDedInfo) {
        if (isDhEnabled) {
          const dhP = lineupPlayers[customDhSlot - 1];
          const pitcherP = lineupPlayers.find(p => assignedPositions[p.name]?.posKey === 'P');
          customDedInfo.innerHTML = `
            <div class="mt-3 p-3 bg-slate-950/80 rounded-xl border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-amber-400 font-bold flex items-center gap-1.5">
                  <span>⚾</span> 11 棒打線編制：
                </span>
                <span class="text-white">第 ${customDhSlot} 棒 #${NAME_TO_JERSEY[dhP.name] ?? ''} <b>${dhP.name}</b> 只打擊</span>
                <span class="text-slate-400">|</span>
                <span class="text-sky-300">${pitcherP ? `投手 P：第 ${lineupPlayers.indexOf(pitcherP)+1} 棒 #${NAME_TO_JERSEY[pitcherP.name] ?? ''} <b>${pitcherP.name}</b> (兼任打擊)` : '投手 P 兼任打擊'}</span>
                <span class="text-slate-400">|</span>
                <span class="text-emerald-300">10 位防守球員全體打擊 + 1 純 DH = 11 棒</span>
              </div>
              <span class="text-[11px] text-slate-400 font-mono shrink-0">有指定打擊・11 棒</span>
            </div>
          `;
        } else {
          customDedInfo.innerHTML = `
            <div class="mt-3 p-3 bg-slate-950/80 rounded-xl border border-emerald-800/60 flex items-center justify-between text-xs text-emerald-300">
              <span class="flex items-center gap-1.5">
                ${duplicates.length ? '有人排了兩次，守位還缺人。' : '<span class="shrink-0">✓</span> 10 個人都打擊也都守備，10 個守位都有人。'}
              </span>
            </div>
          `;
        }
      }

      // 戰術診斷回饋
      const feedbackEl = document.getElementById('lineupDiagnosticFeedback');
      const notes = [];

      if (duplicates.length > 0) {
        notes.push({
          type: 'danger',
          title: '球員重複排入打線',
          desc: `偵測到【${[...new Set(duplicates)].join('、')}】被重複指派至多個棒次，請確認先發 ${targetSize} 棒無重複球員。`
        });
      }

      // 自訂打線留著的人今天沒來：說出來，不自己換掉。
      const away = [...new Set(customLineup.filter(n => !presentPlayersSet.has(n)))];
      if (away.length) notes.push({type: 'danger', title: `${away.length} 個人今天沒有出席`, desc: `${away.join('、')}還排在打線裡，換人或到「出席」點回來。`});

      // 投手 P 必保檢驗：不論有無 DH 投手都要打擊！
      const pitcherRanks = defenseRankings['P'] || DEFAULT_DEFENSE_RANKINGS['P'] || [];
      // 與推薦打線一致：守位配對後實際守投手的人必須在投手排名中
      const pitcherBatter = lineupPlayers.find(p => assignedPositions[p.name]?.posKey === 'P' && pitcherRanks.includes(p.name));
      if (!pitcherBatter) {
        notes.push({
          type: 'danger',
          title: '沒有排投手',
          desc: `守位配對後，投手 (P) 位置不是由投手排名中的球員擔任（排名內的投手可能被更優先的守位占走或不在打線中）。請把投手排名中的球員排入打線，或調整守位排名。`
        });
      } else {
        notes.push({
          type: 'success',
          title: '已排投手',
          desc: `先發打線中包含投手 #${NAME_TO_JERSEY[pitcherBatter.name] ?? ''} ${pitcherBatter.name}（慢壘規則投手也要打擊）。`
        });
      }

      // 有 DH 制專屬 DH 火力檢驗
      if (isDhEnabled) {
        const dhPlayer = lineupPlayers[customDhSlot - 1];
        if (dhPlayer.woba_idx < 100 || dhPlayer.ops < agg.teamOps) {
          notes.push({
            type: 'info',
            title: `第 ${customDhSlot} 棒 DH (${dhPlayer.name})`,
            desc: `OPS ${statFix(dhPlayer.ops, 3)}，隊平均 ${statFix(agg.teamOps, 3)}。`
          });
        } else if (dhPlayer.woba_idx >= 120 || dhPlayer.iso >= 0.250) {
          notes.push({
            type: 'info',
            title: `第 ${customDhSlot} 棒 DH (${dhPlayer.name})`,
            desc: `OPS ${statFix(dhPlayer.ops, 3)}，隊平均 ${statFix(agg.teamOps, 3)}；長打力 (ISO) ${statFix(dhPlayer.iso, 3)}。`
          });
        }
      }

      // 換位建議：與推薦打線同一模型，找出任兩棒互換後每場得分提升最多的組合。
      if (analysis) {
        let bestSlot = -1;
        analysis.swaps.forEach((swap, i) => { if (bestSlot < 0 || swap.gain > analysis.swaps[bestSlot].gain) bestSlot = i; });
        const best = analysis.swaps[bestSlot];
        if (best && best.gain >= SAME_SHOWN) {
          notes.push({
            type: 'warning',
            title: `第 ${bestSlot + 1} 棒和第 ${best.partnerSlot} 棒互換：每場多約 ${best.gain.toFixed(2)} 分`,
            desc: `${lineupPlayers[bestSlot].name} 與 ${lineupPlayers[best.partnerSlot - 1].name} 互換後，模擬比賽估算每場多約 ${best.gain.toFixed(2)} 分。`
          });
        }
      }

      // 相鄰棒次 OPS 差距（B17：只寫數字；差距對得分有沒有影響交 WO-29 判斷）
      for (let i = 0; i <= targetSize - 2; i++) {
        const gap = lineupPlayers[i].ops - lineupPlayers[i + 1].ops;
        if (gap >= 0.450) {
          notes.push({
            type: 'info',
            title: `第 ${i + 1} 棒和第 ${i + 2} 棒 OPS 相差 ${statFix(gap, 3)}`,
            desc: `${lineupPlayers[i].name} OPS ${statFix(lineupPlayers[i].ops, 3)}；${lineupPlayers[i + 1].name} OPS ${statFix(lineupPlayers[i + 1].ops, 3)}。`
          });
          break;
        }
      }

      // 相鄰兩棒三振率（B17：只寫數字；不寫「追打壞球」，我們沒記球的位置）
      for (let i = 0; i <= targetSize - 2; i++) {
        if (lineupPlayers[i].k_pct >= 0.10 && lineupPlayers[i+1].k_pct >= 0.10) {
          notes.push({
            type: 'info',
            title: `第 ${i+1}～${i+2} 棒三振率`,
            desc: `${lineupPlayers[i].name} ${statPct(lineupPlayers[i].k_pct, 1)}、${lineupPlayers[i+1].name} ${statPct(lineupPlayers[i+1].k_pct, 1)}（全隊平均 ${statPct(teamMean('k_pct'), 1)}）。`
          });
          break;
        }
      }

      if (analysis && notes.filter(n => n.type === 'danger' || n.type === 'warning').length === 0) {
        notes.push({
          type: 'success',
          title: '打線順序已接近最佳',
          desc: '任兩棒互換，每場都多不到 0.05 分（一樣）。'
        });
      }

      feedbackEl.innerHTML = notes.map(n => `
        <div class="p-2.5 rounded-lg border ${
          n.type === 'danger'
            ? 'bg-rose-950/30 border-rose-800/60 text-rose-300'
            : n.type === 'warning'
            ? 'bg-amber-950/30 border-amber-800/60 text-amber-300'
            : n.type === 'info'
            ? 'bg-slate-900/60 border-slate-700 text-slate-200'
            : 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
        }">
          <span class="font-bold block text-xs mb-0.5">${n.title}</span>
          <span class="text-[11px] text-slate-300 block leading-relaxed">${n.desc}</span>
        </div>
      `).join('');

      // 繪製打線進攻威脅流暢圖
      const canvas = document.getElementById('lineupFlowChart');
      if (canvas && canvas.getContext) {
        const ctx = canvas.getContext('2d');

        // WO-20 圖表段 DVZ-06/07/33/78 (P-1 one axis, P-4 no line across categories, D-DATAVIZ 3): one horizontal bar
        // per batting slot in one neutral colour (the card says it does not judge), the team's 整體攻擊 as one grey dashed
        // line with its value, and each bar ends in its 整體攻擊 with the 攻擊指數 in brackets (PO-273: both stay visible).
        const dvl = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', ink2: '#b4bcc8'};
        const r3 = window.flDataViz ? flDataViz.rate : v => Number(v).toFixed(3);
        const flowNames = lineupPlayers.map((p, i) => `${i + 1}棒 ${p.name}${isDhEnabled && (i + 1) === customDhSlot ? '（指定打擊）' : ''}`);
        canvas.dataset.flSummary = `各棒整體攻擊（攻擊指數）：${lineupPlayers.map((p, i) => `${flowNames[i]} ${r3(p.ops)}（${Math.round(p.ops_plus)}）`).join('、')}；隊平均 ${r3(agg.teamOps)}`;
        const flowTitle = document.getElementById('lineupFlowTitle');
        const above = lineupPlayers.filter(p => p.ops >= agg.teamOps).length;
        if (flowTitle) flowTitle.textContent = `${lineupPlayers.length} 棒裡，${above} 棒高過隊平均`;
        const flowBox = canvas.parentElement;
        if (flowBox) flowBox.style.setProperty('height', `${Math.max(200, lineupPlayers.length * 28 + 30)}px`, 'important'); // beats the phone 220 px rule (ui-comfort.css:327)
        lineupFlowChartInst = upsertChart(lineupFlowChartInst, ctx, {
          type: 'bar',
          data: {
            labels: flowNames,
            datasets: [{
              label: '整體攻擊',
              data: lineupPlayers.map(p => p.ops),
              backgroundColor: lineupPlayers.map(p => p.ops >= agg.teamOps ? '#f5f5f7' : '#8b9099'),
              borderWidth: 0,
              borderRadius: 4,
              barThickness: 8
            }]
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { right: 78, top: 16 } },
            scales: {
              x: { beginAtZero: true, display: false, suggestedMax: Math.max(agg.teamOps || 0, ...lineupPlayers.map(p => p.ops || 0)) },
              y: { grid: { display: false }, border: { display: false }, ticks: { color: dvl.ink2, font: { size: 12 }, autoSkip: false } }
            },
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: { label: c => `整體攻擊 ${r3(c.raw)}｜攻擊指數 ${Math.round(lineupPlayers[c.dataIndex].ops_plus)}` } },
              flBarEnd: { format: (v, i) => `${r3(v)}（${Math.round(lineupPlayers[i].ops_plus)}）` },
              flAvgLine: { value: agg.teamOps, label: `隊平均 ${r3(agg.teamOps)}` }
            }
          }
        });
      }
      } finally { siteHooks.run('evaluateCustomLineup', arguments); }
    }
