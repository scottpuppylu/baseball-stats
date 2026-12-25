// app-scorebook.js：場記庫讀寫、記分簿、即時場記。由 index.html 依序載入（第 6／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
    // ==========================================
    // 數位圖像化場記系統與打球落點噴流分析引擎
    // ==========================================

        // 判斷該半局是否為我方進攻 (先攻則上半我方打，後攻/先守則下半我方打)
    function isInningOurBat(ourRole, topBottom) {
      return (ourRole === '先攻') ? (topBottom === 'top') : (topBottom === 'bottom');
    }

    let currentScorebookSubTab = 'live'; // 'live', 'review', 'spray'
    // 打擊結果不預設：記錄員必須親手點選，避免忘了選結果時被記成一壘安打。
    let currentPlayInput = window.currentPlayInput = {
      result: null,
      trajectory: null,
      location: null, // WO-23 item 14: no default spot
      x: null,
      y: null,
      runsScored: 0
    };
    let currentSelectedTraj = null; // 'grounder', 'line', 'fly' or 'none' (walks and strikeouts); picked for every plate appearance

    let setupLineupList = window.setupLineupList = [];
    let selectedReviewGameId = '';
    let selectedSprayPlayer = 'all';
    let currentSprayFilter = 'all'; // 'all', 'hits', 'extra', 'outs'

    async function loadGamesFromGitHub() {
      return loadDatabaseSource(GAMES_FILE_PATH, 'rebas_all_games', (content, source) => {
        if (!Array.isArray(content)) throw new Error('Invalid games');
        allGames = content.filter(g => !isSimulatedGame(g));
      }, sha => { currentGamesSha = sha; });
    }

    // The success message goes back to idle after 3 s, but never over a later result or while another upload runs (V-17).
    let inningSyncResetTimer = null, gamesWritesInFlight = 0;
    async function commitGamesToGitHub(updatedGames, commitMessage = "update: sync scorebook games via portal") {
      setStatusBadge('雲端資料庫：正在同步場記數據...', 'pending');

      const inningSyncBtn = document.getElementById('btnInningCloudSync');
      clearTimeout(inningSyncResetTimer);
      inningSyncResetTimer = null;
      if (inningSyncBtn) {
        inningSyncBtn.innerHTML = '<span>⏳</span> 雲端寫入中...';
        inningSyncBtn.disabled = true;
      }

      try {
        let result;
        gamesWritesInFlight++;
        try { result = await commitJsonFile(GAMES_FILE_PATH, updatedGames, commitMessage, g => g.id); } finally { gamesWritesInFlight--; }
        currentGamesSha = result.sha;
        allGames = result.merged ? result.data.filter(g => !isSimulatedGame(g)) : result.data;
        localCache.set('rebas_all_games', JSON.stringify(allGames));
        // Games another device added or changed also feed the team logs on this device.
        if (result.merged) syncAllGamesToTeamLogs();

        setStatusBadge(`[連線正常] 場記已即時同步 (${String(currentGamesSha || '').substring(0, 7)})`, 'success');

        if (inningSyncBtn) {
          inningSyncBtn.innerHTML = '<span>✓</span> 本局雲端同步成功！';
          inningSyncBtn.className = 'bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-black shadow-lg transition flex items-center gap-1.5';
          clearTimeout(inningSyncResetTimer);
          inningSyncResetTimer = setTimeout(() => {
            inningSyncResetTimer = null;
            if (inningSyncBtn && !gamesWritesInFlight) {
              inningSyncBtn.innerHTML = '<span>☁️</span> 上傳本局戰況至雲端';
              inningSyncBtn.className = 'bg-amber-600 hover:bg-amber-500 text-white px-4 py-2 rounded-xl text-xs font-black shadow-lg shadow-amber-600/30 transition flex items-center gap-1.5';
              inningSyncBtn.disabled = false;
            }
          }, 3000);
        }

        return true;
      } catch (err) {
        setStatusBadge(`[寫入失敗] 場記同步失敗: ${err.message}`, 'error');
        if (inningSyncBtn) {
          inningSyncBtn.innerHTML = '<span>✕</span> 同步失敗重試';
          inningSyncBtn.disabled = gamesWritesInFlight > 0; // another upload still running: unlocked when it ends
        }
        showToast(`場記資料同步至雲端失敗：${err.message}\n（本地 localStorage 已安全暫存，資料不會遺失！）`, 'error');
        return false;
      }
    }

    // 防止手滑刷新遺失比賽中數據
    window.addEventListener('beforeunload', (e) => {
      if (activeGame && activeGame.status === 'in_progress') {
        e.preventDefault();
        e.returnValue = '實況比賽正在進行中，確定要離開嗎？';
      }
    });

    window.switchScorebookSubTab = function(subTab) {
      currentScorebookSubTab = subTab;
      const btnLive = document.getElementById('btnScoreSubLive');
      const btnReview = document.getElementById('btnScoreSubReview');
      const btnSpray = document.getElementById('btnScoreSubSpray');

      const panelLive = document.getElementById('scoreSubPanelLive');
      const panelReview = document.getElementById('scoreSubPanelReview');
      const panelSpray = document.getElementById('scoreSubPanelSpray');

      const activeBtnClass = 'text-xs px-3 py-1.5 rounded-lg font-bold bg-amber-600 text-white shadow transition whitespace-nowrap';
      const inactiveBtnClass = 'text-xs px-3 py-1.5 rounded-lg font-medium text-slate-400 hover:text-slate-200 transition whitespace-nowrap';

      [btnLive, btnReview, btnSpray].forEach(b => { if (b) b.className = inactiveBtnClass; });
      [panelLive, panelReview, panelSpray].forEach(p => { if (p) p.classList.add('hidden'); });

      if (subTab === 'live') {
        if (btnLive) btnLive.className = activeBtnClass;
        if (panelLive) panelLive.classList.remove('hidden');
        renderLiveScorer();
      } else if (subTab === 'review') {
        if (btnReview) btnReview.className = activeBtnClass;
        if (panelReview) panelReview.classList.remove('hidden');
        renderGameReview();
      } else if (subTab === 'spray') {
        if (btnSpray) btnSpray.className = activeBtnClass;
        if (panelSpray) panelSpray.classList.remove('hidden');
        renderSprayChartStudio();
      }
    };

    function renderScorebook() {
      switchScorebookSubTab(currentScorebookSubTab);
    }

    window.loadLineupIntoGameSetup = function(sourceType) {
      const agg = getAggregatedStats(getFilteredLogs());
      const targetSize = isDhEnabled ? 11 : 10;
      const { teamNames, guestNames } = getAllAvailablePlayerNames();
      const allNames = [...teamNames, ...guestNames];

      if (sourceType === 'recommended') {
        const rec = calculateRecommendedLineup(agg.players);
        setupLineupList = rec.items.map(r => r.player.name);
        setupLineupPositions = rec.items.map(r => r.posInfo?.posKey || '');
      } else {
        setupLineupList = [...customLineup];
      }

      const added = [], dropped = setupLineupList.slice(targetSize);
      while (setupLineupList.length < targetSize) {
        const unused = allNames.find(n => !setupLineupList.includes(n)) || allNames[0];
        setupLineupList.push(unused); added.push(unused);
      }
      if (added.length || dropped.length) showToast([added.length ? `人數不夠，先補上${added.join('、')}` : '', dropped.length ? `只有 ${targetSize} 棒，${dropped.join('、')}沒有帶進來` : ''].filter(Boolean).join('；')); // never silently (WO-29)
      if (setupLineupList.length > targetSize) {
        setupLineupList = setupLineupList.slice(0, targetSize);
      }

      if (sourceType !== 'recommended') suggestSetupPositions();
    };

    window.startNewGameFromSetup = function() {
      const date = document.getElementById('setup_game_date').value || getTaipeiDateString();
      const opponent = document.getElementById('setup_game_opponent').value.trim() || '友隊選手';
      const tag = document.getElementById('setup_game_tag').value.trim() || '系壘例行賽';
      const role = document.getElementById('setup_game_role').value || '先攻';
      const targetSize = isDhEnabled ? 11 : 10;
      if (rejectUnsafeText(opponent, tag)) return;

      if (!opponent) {
        showToast('請填寫對手隊伍名稱！', 'error');
        return;
      }

      const cleanLineup = setupLineupList.slice(0, targetSize);
      if (cleanLineup.length !== targetSize || cleanLineup.some(n => !n) || new Set(cleanLineup).size !== targetSize) {
        showToast('請確認每棒都有球員，且同一球員不能重複出賽。', 'error'); return;
      }
      const positions = normalizeLineupPositions(cleanLineup, setupLineupPositions, isDhEnabled);
      if (positions.some(p => !p)) { showToast('請先指定每一棒的守位，再正式開賽。', 'error'); return; }
      const gameId = `game_${date.replace(/-/g, '')}_${Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')}`;

      activeGame = {
        id: gameId,
        date,
        opponent,
        tag,
        hasDh: isDhEnabled,
        dhSlot: isDhEnabled ? positions.indexOf('DH') + 1 : null,
        lineupPositions: [...positions],
        startingPositions: [...positions],
        positionChanges: [],
        ourRole: role, // '先攻' 或 '後攻'
        lineup: [...cleanLineup],
        startingLineup: [...cleanLineup], // 永久鎖定先發 10/11 人名單
        substitutions: [], // 完整記錄換人歷程
        pitcherName: cleanLineup[positions.indexOf('P')] || null,
        currentInning: 1,
        currentHalf: 'top', // ★★★ 棒球/壘球鐵律：不論先攻或後攻，比賽絕對皆從第 1 局「上半」開始！
        currentOuts: 0,
        currentBases: { first: null, second: null, third: null },
        currentBatterIdx: 0,
        status: 'in_progress',
        finalScore: { us: 0, opp: 0 },
        scoreTracked: true, // R63: live scorekeeping records every run, so a 0:0 here is a real score
        innings: [
          {
            inningNum: 1,
            topBottom: 'top',
            runs: 0,
            hits: 0,
            plateAppearances: [],
            defensiveEvents: []
          }
        ]
      };

      if (typeof window !== 'undefined') window.activeGame = activeGame;
      storeLocal('rebas_active_game', JSON.stringify(activeGame));
      renderLiveScorer();
    };

    // 渲染實況記分介面
    function renderLiveScorer() {
      const setupCard = document.getElementById('newGameSetupCard');
      const activeContainer = document.getElementById('activeGameContainer');

      if (!activeGame || activeGame.status !== 'in_progress') {
        if (setupCard) setupCard.classList.remove('hidden');
        if (activeContainer) activeContainer.classList.add('hidden');
        return;
      }

      renderLiveLineupCard();
      if (setupCard) setupCard.classList.add('hidden');
      if (activeContainer) activeContainer.classList.remove('hidden');

      // 判定當前半局為我方進攻還是我方防守 (慢壘攻守邏輯：先攻則上半打、下半守；後攻則上半守、下半打)
      const isOurBatting = isInningOurBat(activeGame.ourRole, activeGame.currentHalf);

      // 更新頂部資訊橫幅
      const titleEl = document.getElementById('liveGameTeamsTitle');
      const ruleBadge = document.getElementById('liveGameRuleBadge');
      const metaSub = document.getElementById('liveGameMetaSubtitle');

      if (titleEl) titleEl.textContent = `淡江航太系壘 VS ${activeGame.opponent}`;
      if (ruleBadge) {
        ruleBadge.textContent = activeGame.hasDh ? '11棒有DH (投手打擊)' : '10棒全打全守';
        ruleBadge.className = activeGame.hasDh
          ? 'text-[10px] font-mono px-2 py-0.5 rounded font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40'
          : 'text-[10px] font-mono px-2 py-0.5 rounded font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      }
      if (metaSub) {
        metaSub.textContent = `${activeGame.date} | ${activeGame.tag} | 我方${activeGame.ourRole} | ${isOurBatting ? '我方進攻打擊中' : '我方守備投球中'}`;
      }

      // 渲染比分板與壘包出局數大燈
      updateLiveScoreboard();
      updateBasesAndOutsDisplay();

      const battingSec = document.getElementById('liveBattingSection');
      const defenseSec = document.getElementById('liveDefenseSection');

      if (isOurBatting) {
        if (battingSec) battingSec.classList.remove('hidden');
        if (defenseSec) defenseSec.classList.add('hidden');
        updateLiveBatterCard();
        renderCurrentInningPlaysTable();
      } else {
        if (battingSec) battingSec.classList.add('hidden');
        if (defenseSec) defenseSec.classList.remove('hidden');
        updateLivePitcherCard();
        renderCurrentInningDefensePlays();
      }
    }

    function updateLiveScoreboard() {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      const tbody = document.getElementById('liveScoreboardBody');
      const innTitleBadge = document.getElementById('liveInningTitleBadge');
      const curRunsEl = document.getElementById('currentInningRunsDisplay');
      const curHitsEl = document.getElementById('currentInningHitsDisplay');
      const totalRunsEl = document.getElementById('totalTeamRunsDisplay');
      const oppScoreEl = document.getElementById('opponentScoreVal');

      if (!activeGame || !tbody) return;

      const isOurBatting = isInningOurBat(activeGame.ourRole, activeGame.currentHalf);

      const curInningObj = activeGame.innings.find(inn => inn.inningNum === activeGame.currentInning && inn.topBottom === activeGame.currentHalf) || activeGame.innings[activeGame.innings.length - 1];

      if (innTitleBadge) {
        const halfText = activeGame.currentHalf === 'top' ? '上半' : '下半';
        const roleText = isOurBatting ? '⚾ 我方進攻' : '🛡️ 我方守備';
        innTitleBadge.textContent = `第 ${activeGame.currentInning} 局 ${halfText} (${roleText})`;
        innTitleBadge.className = isOurBatting 
          ? 'px-3 py-1 rounded-full text-xs font-black font-mono tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow'
          : 'px-3 py-1 rounded-full text-xs font-black font-mono tracking-wider bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow';
      }

      if (curRunsEl) curRunsEl.textContent = curInningObj ? curInningObj.runs : 0;
      if (curHitsEl) curHitsEl.textContent = curInningObj ? curInningObj.hits : 0;
      if (totalRunsEl) totalRunsEl.textContent = activeGame.finalScore.us;
      if (oppScoreEl) oppScoreEl.textContent = activeGame.finalScore.opp;

      // 逐局計算我方各局得分與對方各局得分
      const ourInnRunsMap = {};
      const ourInnHitsMap = {};
      const oppInnRunsMap = {};

      activeGame.innings.forEach(inn => {
        const isInnOurBat = isInningOurBat(activeGame.ourRole, inn.topBottom);
        if (isInnOurBat) {
          ourInnRunsMap[inn.inningNum] = (ourInnRunsMap[inn.inningNum] || 0) + (inn.runs || 0);
          ourInnHitsMap[inn.inningNum] = (ourInnHitsMap[inn.inningNum] || 0) + (inn.hits || 0);
        } else {
          oppInnRunsMap[inn.inningNum] = (oppInnRunsMap[inn.inningNum] || 0) + (inn.runs || 0);
        }
      });

      const maxInningCols = Math.max(7, activeGame.currentInning);
      const ourRowCells = [];
      const oppRowCells = [];

      for (let i = 1; i <= maxInningCols; i++) {
        const ourVal = ourInnRunsMap[i] !== undefined ? ourInnRunsMap[i] : (i > activeGame.currentInning ? '-' : '0');
        const oppVal = oppInnRunsMap[i] !== undefined ? oppInnRunsMap[i] : (i > activeGame.currentInning ? '-' : '0');

        const isCurInning = (i === activeGame.currentInning);
        ourRowCells.push(`<td class="p-2 font-mono ${isCurInning && isOurBatting ? 'bg-amber-500/20 text-amber-300 font-bold' : ''}">${ourVal}</td>`);
        oppRowCells.push(`<td class="p-2 font-mono ${isCurInning && !isOurBatting ? 'bg-rose-500/20 text-rose-300 font-bold' : 'text-slate-400'}">${oppVal}</td>`);
      }

      const isOurFirst = (activeGame.ourRole === '先攻');
      const ourRowHtml = `
        <tr class="hover:bg-slate-900 transition">
          <td class="p-2 text-left font-bold text-sky-400">淡江航太</td>
          ${ourRowCells.join('')}
          <td class="p-2 font-bold text-amber-400 border-l border-slate-800 text-sm">${activeGame.finalScore.us}</td>
          <td class="p-2 font-bold text-sky-400 text-sm">${Object.values(ourInnHitsMap).reduce((a,b)=>a+b, 0)}</td>
        </tr>
      `;
      const oppRowHtml = `
        <tr class="hover:bg-slate-900 transition">
          <td class="p-2 text-left font-bold text-slate-300 truncate max-w-[90px]">${activeGame.opponent}</td>
          ${oppRowCells.join('')}
          <td class="p-2 font-bold text-rose-400 border-l border-slate-800 text-sm">${activeGame.finalScore.opp}</td>
          <td class="p-2 font-bold text-slate-500 text-sm">-</td>
        </tr>
      `;
      // ★★★ 依據正規攻守規則：先攻我方在上方(客隊)；後攻/先守我方在下方(主隊)！
      tbody.innerHTML = isOurFirst ? (ourRowHtml + oppRowHtml) : (oppRowHtml + ourRowHtml);
    }

    function updateLiveBatterCard() {
      renderLiveLineupCard();
      const card = document.getElementById('liveCurrentBatterCard');
      if (!card || !activeGame) return;

      const idx = activeGame.currentBatterIdx;
      const batterName = activeGame.lineup[idx] || activeGame.lineup[0];
      const slot = idx + 1;
      const jersey = NAME_TO_JERSEY[batterName] ?? '--';
      const isDh = activeGame.hasDh && (slot === (activeGame.dhSlot || 4));

      // 統計該打者此場累積成績
      let matchPa = 0, matchAb = 0, matchH = 0, matchHr = 0, matchBb = 0, matchR = 0;
      activeGame.innings.forEach(inn => {
        (inn.plateAppearances || []).forEach(pa => {
          // 慢壘規則嚴格防呆：跑者出局 (RUNNER_OUT) 屬於跑壘事件，打者打席未結束，絕不計入打者 PA 與 AB！
          if (isRunnerOutPlay(pa)) return;
          if (pa.batterName === batterName) {
            matchPa++;
            if (!['BB', 'SF'].includes(pa.result)) matchAb++;
            if (['1H', '2H', '3H', 'HR'].includes(pa.result)) matchH++;
            if (pa.result === 'HR') matchHr++;
            if (pa.result === 'BB') matchBb++;
            matchR += (pa.runsScored || 0);
          }
        });
      });

      const nextIdx = (idx + 1) % activeGame.lineup.length;
      const nextName = activeGame.lineup[nextIdx];

      card.innerHTML = `
        <div class="flex items-center space-x-3 sm:space-x-4">
          <div class="relative">
            ${renderAvatarElement(batterName, 'w-16 h-16 sm:w-18 sm:h-18 text-2xl sm:text-3xl ring-2 ring-amber-400/80 shadow-md')}
            <span class="absolute -bottom-1 -right-1 px-1.5 py-0.2 rounded bg-amber-500 text-slate-950 font-black font-mono text-[10px]">#${jersey}</span>
          </div>
          <div>
            <div class="flex items-center flex-wrap gap-2">
              <span class="text-xs font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">第 ${slot} 棒</span>
              <h3 class="text-base sm:text-lg font-black text-white">${batterName}</h3>
              <label class="text-xs text-slate-300">本打席打擊側
                <select data-live-batting-side class="bg-slate-950 border ${PlayerHealthStore.data()[batterName]?.bats === 'S' ? 'border-amber-500' : 'border-slate-700'} rounded px-2 py-1 text-xs" aria-label="本打席打擊側">
                  ${[['',PlayerHealthStore.data()[batterName]?.bats === 'S' ? '左右開弓：請選本打席側' : '依設定（'+PlayerHealth.BATS[PlayerHealthStore.data()[batterName]?.bats || 'U']+'）'],['R','本打席右打'],['L','本打席左打']].map(([value,label]) => `<option value="${value}" ${value === (currentPlayInput.battingSideBatter === batterName ? currentPlayInput.battingSide || '' : '') ? 'selected' : ''}>${label}</option>`).join('')}
                </select>
              </label>
            </div>
            <p class="text-xs text-slate-400 font-mono mt-0.5">
              本場打擊：<span class="text-white font-bold">${matchAb}</span> 打數 <span class="text-emerald-400 font-bold">${matchH}</span> 安打 | <span class="text-sky-400 font-bold">${matchR}</span> 得分
            </p>
          </div>
        </div>

        <div class="flex items-center justify-between sm:justify-end space-x-2 border-t sm:border-t-0 border-slate-800 pt-2 sm:pt-0">
          <button onclick="openSubstituteModal()" class="bg-purple-950/70 hover:bg-purple-900 text-purple-300 border border-purple-700/60 px-2.5 py-1.5 rounded-lg text-xs font-mono transition flex items-center gap-1 shadow" title="替換當前打者或指派非隊員支援">
            <span>🔄</span> 換人/替補
          </button>
          <div class="text-right">
            <span class="text-[10px] text-slate-500 uppercase block font-mono">下一棒準備</span>
            <span class="text-xs font-bold text-slate-300 font-mono">#${NAME_TO_JERSEY[nextName] ?? ''} ${nextName} (第 ${(nextIdx + 1)} 棒)</span>
          </div>
          <button onclick="changeCurrentBatterIndex(${nextIdx})" class="bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-mono transition">跳下一棒</button>
        </div>
      `;
    }

    // 我方防守：更新投手資訊卡 (支援場上調換、場下板凳隊員與非隊員支援直接登板)
    function updateLivePitcherCard() {
      renderLiveLineupCard();
      const pTitle = document.getElementById('defensePitcherNameTitle');
      const pAvatar = document.getElementById('defensePitcherAvatar');
      const pSelect = document.getElementById('defensePitcherSelect');

      if (!activeGame) return;

      const pitcherName = activeGame.pitcherName || '';
      const jersey = NAME_TO_JERSEY[pitcherName] ?? '--';

      if (pTitle) pTitle.textContent = pitcherName ? `登板投手：#${jersey} ${pitcherName}` : '登板投手：尚未選擇';
      if (pAvatar) pAvatar.innerHTML = pitcherName ? renderAvatarElement(pitcherName, 'w-14 h-14 sm:w-16 sm:h-16 text-xl sm:text-2xl ring-2 ring-sky-400/80 shadow-md') : '';

      if (pSelect) {
        const { teamNames, guestNames } = getAllAvailablePlayerNames();
        const lineupNames = activeGame.lineup || [];
        const benchNames = teamNames.filter(n => !lineupNames.includes(n));
        const nonLineupGuests = guestNames.filter(n => !lineupNames.includes(n));

        pSelect.innerHTML = `
          ${pitcherName ? '' : '<option value="" selected disabled>— 請選擇登板投手 —</option>'}
          <optgroup label="場上守備打線 (場內守位調換)">
            ${lineupNames.map(name => `
              <option value="${name}" ${name === pitcherName ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? ''} ${name} (場上)</option>
            `).join('')}
          </optgroup>
          ${benchNames.length > 0 ? `
            <optgroup label="場下板凳隊員 (替補登板)">
              ${benchNames.map(name => `
                <option value="${name}" ${name === pitcherName ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? ''} ${name} [場下隊員]</option>
              `).join('')}
            </optgroup>
          ` : ''}
          ${nonLineupGuests.length > 0 ? `
            <optgroup label="非隊員 / 支援外援 (場下支援)">
              ${nonLineupGuests.map(name => `
                <option value="${name}" ${name === pitcherName ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? '0'} ${name} (外援/支援)</option>
              `).join('')}
            </optgroup>
          ` : ''}
          <optgroup label="快捷操作">
            <option value="__NEW_GUEST_PITCHER__">+ 快速登記新外援/場下投手...</option>
          </optgroup>
        `;
      }
    }

    window.changeDefensePitcher = async function(newPitcherName) {
      if (!activeGame || !newPitcherName) return;

      if (newPitcherName === '__NEW_GUEST_PITCHER__') {
        const guest = await askNewGuest('投手支援', '登記場下／外援投手');
        if (!guest) { updateLivePitcherCard(); return; }
        newPitcherName = guest.name;
      }

      // 半局中途換投要確認：這個選單只代表登板投手。2026/10/31 的場記把接到球的守備員選進來、記完出局再換回，
      // 結果出局被算在守備員頭上、守位也被換掉。守備事件只記登板投手，不記誰處理這球（防守不記落點）。
      const currentHalf = (activeGame.innings || []).find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (activeGame.pitcherName && newPitcherName !== activeGame.pitcherName && (currentHalf?.defensiveEvents || []).length
          && !confirm(`確定要在這個半局中途換投，改由 ${newPitcherName} 投球嗎？\n\n守備事件只記登板投手，不需要記錄是誰接到球；不是換投請按「取消」。`)) {
        updateLivePitcherCard();
        return;
      }

      const isInLineup = (activeGame.lineup || []).includes(newPitcherName);

      if (isInLineup) {
        // 場上調換
        const beforeDefense = gameDefenseSnapshot();
        alignLineupPitcher(newPitcherName);
        saveLineupDefenseChange(beforeDefense, '換投');
        storeLocal('rebas_active_game', JSON.stringify(activeGame));
        updateLivePitcherCard();
        showToast(`已更換登板投手為：#${NAME_TO_JERSEY[newPitcherName] ?? ''} ${newPitcherName} (場上調換)`);
      } else {
        // 場下上場投手！打開投手登板指派彈窗
        openPitcherChangeModal(newPitcherName);
      }
    };

    window.openPitcherChangeModal = function(targetPlayerName = null) {
      if (!activeGame) return;
      const curPitcher = activeGame.pitcherName || '';
      const statusInfo = document.getElementById('pitcherCurrentStatusInfo');
      if (statusInfo) {
        statusInfo.innerHTML = `
          <div class="flex items-center justify-between text-slate-300">
            <span>目前登板投手：</span>
            <span class="text-amber-400 font-bold font-mono text-sm">${curPitcher ? `#${NAME_TO_JERSEY[curPitcher] ?? ''} ${curPitcher}` : '尚未選擇'}</span>
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed mt-1">
            慢壘允許牛棚場下隊員或非隊員外援登板救援。請確認登板投手，並決定是否同時替換場上進攻打線名額。
          </p>
        `;
      }

      const select = document.getElementById('modalNewPitcherSelect');
      if (select) {
        const { teamNames, guestNames } = getAllAvailablePlayerNames();
        const lineupNames = activeGame.lineup || [];
        const benchNames = teamNames.filter(n => !lineupNames.includes(n));
        const nonLineupGuests = guestNames.filter(n => !lineupNames.includes(n));

        const defaultPick = targetPlayerName || benchNames[0] || guestNames[0] || lineupNames[0];

        select.innerHTML = `
          ${benchNames.length > 0 ? `
            <optgroup label="場下板凳隊員 (推薦替補登板)">
              ${benchNames.map(name => `
                <option value="${name}" ${name === defaultPick ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? ''} ${name} [場下隊員]</option>
              `).join('')}
            </optgroup>
          ` : ''}
          ${nonLineupGuests.length > 0 ? `
            <optgroup label="非隊員 / 支援外援 (場下支援)">
              ${nonLineupGuests.map(name => `
                <option value="${name}" ${name === defaultPick ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? '0'} ${name} (外援/支援)</option>
              `).join('')}
            </optgroup>
          ` : ''}
          <optgroup label="場上守備打線 (場內守位調換)">
            ${lineupNames.map(name => `
              <option value="${name}" ${name === defaultPick ? 'selected' : ''}>#${NAME_TO_JERSEY[name] ?? ''} ${name} (場上球員)</option>
            `).join('')}
          </optgroup>
          <optgroup label="快捷操作">
            <option value="__NEW_GUEST_PITCHER__">+ 快速登記新外援/場下投手...</option>
          </optgroup>
        `;
      }

      // Populate pitcherReplaceSlotSelect
      const slotSelect = document.getElementById('pitcherReplaceSlotSelect');
      if (slotSelect) {
        slotSelect.innerHTML = (activeGame.lineup || []).map((name, i) => `
          <option value="${i}">第 ${i + 1} 棒 #${NAME_TO_JERSEY[name] ?? ''} ${name} ${name === curPitcher ? '(原投手)' : ''}</option>
        `).join('');
        const prevIdx = (activeGame.lineup || []).indexOf(curPitcher);
        if (prevIdx !== -1) slotSelect.value = String(prevIdx);
      }

      const modal = document.getElementById('pitcherChangeModal');
      if (modal) modal.classList.remove('hidden');
    };

    window.closePitcherChangeModal = function() {
      const modal = document.getElementById('pitcherChangeModal');
      if (modal) modal.classList.add('hidden');
      updateLivePitcherCard();
    };

    window.handleModalNewPitcherChange = async function(val) {
      if (val === '__NEW_GUEST_PITCHER__') {
        const guest = await askNewGuest('投手支援', '登記場下／外援投手');
        if (!guest) { openPitcherChangeModal(); return; }
        openPitcherChangeModal(guest.name);
      }
    };

    window.togglePitcherReplaceSlotUi = function() {
      const isReplace = document.getElementById('pitcherModeReplace')?.checked;
      const container = document.getElementById('pitcherReplaceSlotContainer');
      if (container) {
        if (isReplace) container.classList.remove('opacity-40', 'pointer-events-none');
        else container.classList.add('opacity-40', 'pointer-events-none');
      }
    };

    window.confirmPitcherChange = function() {
      if (!activeGame) return;
      const select = document.getElementById('modalNewPitcherSelect');
      const newPitcher = select ? select.value : '';
      if (!newPitcher || newPitcher === '__NEW_GUEST_PITCHER__') return;

      const isReplace = document.getElementById('pitcherModeReplace')?.checked;
      const slotSelect = document.getElementById('pitcherReplaceSlotSelect');
      const replaceSlotIdx = slotSelect ? parseInt(slotSelect.value, 10) : 0;

      if (isReplace && (!Number.isInteger(replaceSlotIdx) || replaceSlotIdx < 0 || replaceSlotIdx >= activeGame.lineup.length ||
          activeGame.lineup.some((n, i) => n === newPitcher && i !== replaceSlotIdx))) {
        showToast('此投手已在其他棒次，請選擇只換投或正確棒次。', 'error'); return;
      }
      const beforeDefense = gameDefenseSnapshot();

      if (isReplace && !isNaN(replaceSlotIdx) && replaceSlotIdx >= 0 && replaceSlotIdx < activeGame.lineup.length) {
        const oldBatter = activeGame.lineup[replaceSlotIdx];
        activeGame.substitutions = activeGame.substitutions || [];
        activeGame.substitutions.push({
          inning: activeGame.currentInning,
          half: activeGame.currentHalf,
          slot: replaceSlotIdx + 1,
          outPlayer: oldBatter,
          inPlayer: newPitcher,
          timestamp: Date.now()
        });
        activeGame.lineup[replaceSlotIdx] = newPitcher;
        showToast(`🔄 場下投手 #${NAME_TO_JERSEY[newPitcher] ?? ''} ${newPitcher} 已登板，並替換第 ${replaceSlotIdx + 1} 棒【${oldBatter}】的打擊名額！`);
      } else {
        showToast(`🔄 場下投手 #${NAME_TO_JERSEY[newPitcher] ?? ''} ${newPitcher} 已登板投球！`);
      }

      alignLineupPitcher(newPitcher);
      saveLineupDefenseChange(beforeDefense, '換投');
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      if (typeof window !== 'undefined') window.activeGame = activeGame;
      closePitcherChangeModal();
      updateLivePitcherCard();
      updateLiveBatterCard();
      updateLiveScoreboard();
    };

    // 慢壘特化：對方進攻紀錄 (專注投手出局數、保送與失分控制)
    window.recordDefenseEvent = function(eventType, runs = 0) {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      if (!activeGame) return;
      // 每筆守備事件都要歸屬到實際登板的投手，不自動代填。
      if (!activeGame.pitcherName) {
        showToast('請先在上方「登板投手」選擇投手，再記錄守備事件。', 'error');
        return;
      }
      // 3 出局後只允許補記失分（得分可能晚於第三個出局才登打）；新打者與出局要先換局。
      if (eventType !== 'RUN' && isLiveHalfInningOver()) return;

      const outsAdded = (eventType === 'DP') ? 2 : (['GO', 'FO', 'K', '界外K', 'RUNNER_OUT'].includes(eventType) ? 1 : 0);
      activeGame.currentOuts = Math.min(3, (activeGame.currentOuts || 0) + outsAdded);
      activeGame.finalScore.opp = (activeGame.finalScore.opp || 0) + runs;

      let curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (!curInning) {
        curInning = {
          inningNum: activeGame.currentInning,
          topBottom: activeGame.currentHalf,
          runs: 0,
          hits: 0,
          plateAppearances: [],
          defensiveEvents: []
        };
        activeGame.innings.push(curInning);
      }
      curInning.defensiveEvents = curInning.defensiveEvents || [];
      curInning.runs = (curInning.runs || 0) + runs;
      if (eventType === 'HIT') curInning.hits = (curInning.hits || 0) + 1;

      const descMap = {
        'GO': '內野滾地刺殺 (+1 出局)',
        'FO': '外野高飛/平飛接殺 (+1 出局)',
        'K': '投手送出漂亮三振 K！(+1 出局)',
        '界外K': '投手好投逼出對手界外三振 (+1 出局)',
        'DP': '內野俐落雙殺 DP！(+2 出局)',
        'RUNNER_OUT': '我方守備觸殺/刺殺對方跑壘者出局 (+1 出局)',
        'BB': '投手投出四壞保送',
        'HIT': '被擊出安打',
        'E': '我方失誤，打者上壘', // PO-120 (WO-25): not a hit, not a walk; the batter counts as faced
        'RUN': `對方進攻得分 (+${runs} 分)`
      };

      const newEvt = {
        id: 'def_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        pitcher: activeGame.pitcherName,
        type: eventType,
        runs: runs,
        outsAdded: outsAdded,
        outsAtEnd: activeGame.currentOuts,
        desc: descMap[eventType] || eventType
      };
      curInning.defensiveEvents.push(newEvt);

      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      updateLiveScoreboard();
      updateBasesAndOutsDisplay();
      renderCurrentInningDefensePlays();

      if (activeGame.currentOuts >= 3) {
        showToast('🎉 3 出局！我方守備半局順利結束！請點擊下方【換局】推進至我方進攻！');
      } else {
        showToast(`🛡️ 守備事件已記錄：${newEvt.desc}`);
      }
    };

    // 撤銷後依剩下的紀錄重算本半局的出局數，以及每一筆的「當時出局數」，後面的紀錄才不會停在撤銷前的數字。
    function recountHalfOuts(list) {
      let outs = 0;
      for (const item of list) { outs = Math.min(3, outs + (item.outsAdded || 0)); item.outsAtEnd = outs; }
      return outs;
    }

    window.deleteDefenseEvent = function(evtId) {
      if (!activeGame) return;
      const curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (!curInning || !curInning.defensiveEvents) return;

      const idx = curInning.defensiveEvents.findIndex(e => e.id === evtId);
      if (idx === -1) return;

      const evt = curInning.defensiveEvents[idx];
      curInning.defensiveEvents.splice(idx, 1);
      activeGame.currentOuts = recountHalfOuts(curInning.defensiveEvents);
      activeGame.finalScore.opp = Math.max(0, activeGame.finalScore.opp - evt.runs);
      curInning.runs = Math.max(0, curInning.runs - evt.runs);
      if (evt.type === 'HIT') curInning.hits = Math.max(0, (curInning.hits || 1) - 1);

      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      updateLiveScoreboard();
      updateBasesAndOutsDisplay();
      renderCurrentInningDefensePlays();
      showToast('已撤銷該筆守備事件');
    };

    function renderCurrentInningDefensePlays() {
      const tbody = document.getElementById('currentInningDefenseTableBody');
      if (!tbody || !activeGame) return;

      const curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      const events = (curInning && curInning.defensiveEvents) ? curInning.defensiveEvents : [];

      if (events.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="p-6 text-center text-slate-500 font-mono">本半局尚無守備紀錄，請點擊上方快捷鍵記錄出局、保送或失分。</td></tr>`;
        return;
      }

      tbody.innerHTML = events.map((e, i) => {
        let typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-300">${e.type}</span>`;
        if (e.type === 'K') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold">三振 K</span>`;
        else if (e.type === '界外K') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/30 text-amber-300 border border-amber-500/50 font-bold">界外K</span>`;
        else if (e.type === 'DP') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-purple-500/20 text-purple-300 border border-purple-500/40 font-bold">雙殺 DP</span>`;
        else if (e.type === 'RUNNER_OUT') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-purple-500/20 text-purple-300 border border-purple-500/40 font-bold">跑者出局</span>`;
        else if (e.type === 'BB') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">保送 BB</span>`;
        else if (e.type === 'E') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-sky-500/20 text-sky-300 border border-sky-500/40 font-bold">我方失誤 E</span>`;
        else if (e.type === 'RUN') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/30 text-rose-300 border border-rose-500/50 font-bold">失分</span>`;

        return `
          <tr class="hover:bg-slate-900 transition">
            <td class="p-2.5 text-center text-slate-500">${i + 1}</td>
            <td class="p-2.5 text-white font-bold">#${NAME_TO_JERSEY[e.pitcher] ?? ''} ${e.pitcher}</td>
            <td class="p-2.5 text-center">${typeBadge}</td>
            <td class="p-2.5 text-center text-emerald-400 font-bold">${e.outsAdded ? '+' + e.outsAdded : '-'}</td>
            <td class="p-2.5 text-center text-rose-400 font-bold">${e.runs ? '+' + e.runs : '-'}</td>
            <td class="p-2.5 text-center text-amber-300 font-bold">${e.outsAtEnd} 出局</td>
            <td class="p-2.5 text-slate-300">${e.desc}</td>
            <td class="p-2.5 text-center">
              <button onclick="deleteDefenseEvent('${e.id}')" class="text-rose-400 hover:text-rose-300 transition text-[11px]">撤銷</button>
            </td>
          </tr>
        `;
      }).join('');
    }

    window.changeCurrentBatterIndex = function(targetIdx) {
      if (!activeGame) return;
      activeGame.currentBatterIdx = targetIdx % activeGame.lineup.length;
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      updateLiveBatterCard();
    };

    function updateBasesAndOutsDisplay() {
      renderLiveLineupCard();
      if (!activeGame) return;
      const outs = activeGame.currentOuts || 0;
      const o1 = document.getElementById('outLamp1');
      const o2 = document.getElementById('outLamp2');
      const o3 = document.getElementById('outLamp3');

      // Only the colours change; size and diamond positions keep the markup's layout.
      const lamp = on => `w-3.5 h-3.5 rounded-full border transition ${on ? 'bg-rose-500 border-rose-400 shadow-md shadow-rose-500/50' : 'bg-slate-800 border-slate-700'}`;
      if (o1) o1.className = lamp(outs >= 1);
      if (o2) o2.className = lamp(outs >= 2);
      if (o3) o3.className = lamp(outs >= 3);

      const b = activeGame.currentBases || { first: null, second: null, third: null };
      const base = (position, on) => `absolute ${position} w-6 h-6 rotate-45 border-2 transition cursor-pointer shadow ${on ? 'bg-amber-400 border-amber-300 shadow-amber-400/50' : 'bg-slate-800 border-slate-600 hover:border-amber-400'}`;
      const d1 = document.getElementById('baseDiamond1');
      const d2 = document.getElementById('baseDiamond2');
      const d3 = document.getElementById('baseDiamond3');
      if (d1) d1.className = base('right-2 top-8', b.first);
      if (d2) d2.className = base('top-0', b.second);
      if (d3) d3.className = base('left-2 top-8', b.third);
    }

    window.toggleBaseRunner = function(baseKey) {
      if (!activeGame) return;
      activeGame.currentBases = activeGame.currentBases || { first: null, second: null, third: null };
      activeGame.currentBases[baseKey] = activeGame.currentBases[baseKey] ? null : 'Runner';
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      updateBasesAndOutsDisplay();
    };

    window.adjustOpponentScore = function(delta) {
      if (!activeGame) return;
      if (delta < 0 && (activeGame.finalScore.opp || 0) <= 0) return;
      activeGame.finalScore.opp = Math.max(0, activeGame.finalScore.opp + delta);
      // Keep the line score in step: credit the opponent's current half-inning, or their latest one while we bat.
      const oppHalves = activeGame.innings.filter(i => !isInningOurBat(activeGame.ourRole, i.topBottom));
      let target = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf && !isInningOurBat(activeGame.ourRole, i.topBottom));
      if (!target && delta < 0) target = [...oppHalves].reverse().find(i => (i.runs || 0) > 0);
      if (!target) target = oppHalves[oppHalves.length - 1];
      if (!target) {
        const oppHalf = isInningOurBat(activeGame.ourRole, 'top') ? 'bottom' : 'top';
        target = { inningNum: activeGame.currentInning, topBottom: oppHalf, runs: 0, hits: 0, plateAppearances: [], defensiveEvents: [] };
        activeGame.innings.push(target);
      }
      target.runs = Math.max(0, (target.runs || 0) + delta);
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      updateLiveScoreboard();
    };

    window.selectFieldPosition = function(posKey) {
      currentPlayInput.location = posKey;
      const posCoords = {
        'C': [200, 375],
        'P': [200, 287.5],
        '1B': [285, 280],
        '2B': [240, 220],
        '3B': [115, 280],
        'SS': [160, 220],
        'LF': [85, 165],
        'SF': [155, 115],
        'RC': [245, 115],
        'RF': [315, 165]
      };
      if (posCoords[posKey]) {
        currentPlayInput.x = parseFloat((posCoords[posKey][0] / 400).toFixed(3));
        currentPlayInput.y = parseFloat((posCoords[posKey][1] / 400).toFixed(3));
      }
      updateFieldTargetDisplay();
    };

    function clearFieldSpot() {
      currentPlayInput.location = null;
      currentPlayInput.x = null;
      currentPlayInput.y = null;
      updateFieldTargetDisplay();
    }

    function updateFieldTargetDisplay() {
      const marker = document.getElementById('fieldTargetMarker');
      const textDisp = document.getElementById('selectedLocationDisplay');
      if (!marker) return;

      const hasSpot = Number.isFinite(currentPlayInput.x) && Number.isFinite(currentPlayInput.y);
      if (hasSpot) marker.setAttribute('transform', `translate(${currentPlayInput.x * 400}, ${currentPlayInput.y * 400})`);
      marker.style.display = hasSpot ? '' : 'none';

      if (textDisp) {
        textDisp.innerHTML = hasSpot
          ? `📍 落點守位：<span class="text-white font-mono font-bold">${currentPlayInput.location || '—'}</span> (${Math.round(currentPlayInput.x*100)}%, ${Math.round(currentPlayInput.y*100)}%)`
          : '📍 落點：<span class="text-slate-400">未記落點（可不點）</span>';
      }

      ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'].forEach(pos => {
        const btn = document.getElementById(`fieldBtn_${pos}`);
        if (btn) {
          if (pos === currentPlayInput.location) {
            btn.className = 'py-1 rounded border border-amber-500 bg-amber-500/20 text-amber-300 font-bold transition text-[11px] font-mono shadow-sm';
          } else {
            btn.className = 'py-1 rounded border border-slate-800 bg-slate-900/90 text-slate-300 hover:border-amber-500/60 hover:text-amber-300 transition text-[11px] font-mono';
          }
        }
      });
    }

    // A ground-ball out is always a ground ball; a fly out, line out or sacrifice fly never is. The first type listed is
    // picked for the scorer when the chosen result rules out the current one.
    const TRAJECTORY_RULES = { GO: ['grounder'], FO: ['fly', 'line'], LO: ['line', 'fly'], SF: ['fly', 'line'] };
    const TRAJECTORY_NAMES = { grounder: '滾地球', line: '平飛球', fly: '高飛球' };
    function trajectoryAllowed(result, traj) {
      const allowed = TRAJECTORY_RULES[result];
      return !allowed || !traj || traj === 'none' || allowed.includes(traj);
    }
    function applyTrajectoryLocks() {
      const allowed = TRAJECTORY_RULES[currentPlayInput.result];
      ['grounder', 'line', 'fly'].forEach(t => {
        const btn = document.getElementById(`traj_${t}`);
        if (!btn) return;
        const locked = !!allowed && !allowed.includes(t);
        btn.disabled = locked;
        btn.classList.toggle('opacity-40', locked);
        btn.classList.toggle('cursor-not-allowed', locked);
        btn.title = locked ? `${sprayWords(currentPlayInput.result)[0] || currentPlayInput.result} 不可能是${TRAJECTORY_NAMES[t]}` : '';
      });
    }
    window.selectTrajectory = function(traj) {
      if (traj && !trajectoryAllowed(currentPlayInput.result, traj)) {
        showToast(`${sprayWords(currentPlayInput.result)[0] || currentPlayInput.result} 不可能是${TRAJECTORY_NAMES[traj]}，請改選擊球型態或打擊結果。`, 'error');
        return;
      }
      currentPlayInput.trajectory = traj;
      currentSelectedTraj = traj;
      ['grounder', 'line', 'fly'].forEach(t => {
        const btn = document.getElementById(`traj_${t}`);
        if (btn) {
          if (t === traj) {
            btn.className = 'py-2 rounded-lg border border-amber-500 bg-amber-500/20 text-amber-300 font-bold transition shadow-sm';
          } else {
            btn.className = 'py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 font-medium transition';
          }
        }
      });
      applyTrajectoryLocks();
    };

    window.selectOutcome = function(outc) {
      currentPlayInput.result = outc;
      // 安打防呆：慢壘安打落點絕不可為捕手 C 或跑者 Bases，若為 C 則自動智慧切換至合理的安打落點守位
      if (['1H', '2H', '3H', 'HR'].includes(outc)) {
        // WO-23 item 14: a hit is never moved to a fixed spot; without a tap it is recorded as 未記落點 (never required).
        if (currentPlayInput.location === 'C' || currentPlayInput.location === 'Bases') clearFieldSpot();
      }
      // The type follows the result's rule (GO → ground ball; FO, LO, SF → never a ground ball).
      const allowedTypes = TRAJECTORY_RULES[outc];
      if (allowedTypes && !allowedTypes.includes(currentPlayInput.trajectory)) selectTrajectory(allowedTypes[0]);
      else applyTrajectoryLocks();
      const allOutcomes = ['1H', '2H', '3H', 'HR', 'GO', 'FO', 'LO', 'SF', 'E', 'FC', 'DP'];
      allOutcomes.forEach(o => {
        const btn = document.getElementById(`res_${o}`);
        if (btn) {
          if (o === outc) {
            btn.classList.add('ring-2', 'ring-white', 'scale-105');
          } else {
            btn.classList.remove('ring-2', 'ring-white', 'scale-105');
          }
        }
      });
    };

    window.selectRunsScored = function(val) {
      currentPlayInput.runsScored = parseInt(val, 10);
      for (let i = 0; i <= 4; i++) {
        const btn = document.getElementById(`runs_${i}`);
        if (btn) {
          btn.className = (i === currentPlayInput.runsScored)
            ? 'flex-1 py-1 rounded bg-emerald-600 text-white font-bold font-mono'
            : 'flex-1 py-1 rounded bg-slate-900 text-slate-300 font-mono';
        }
      }
    };

    // 3 出局後不能再記錄新打席或出局，必須先換局（撤銷某筆紀錄後出局數會重算）。
    function isLiveHalfInningOver() {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      if (!activeGame || (activeGame.currentOuts || 0) < 3) return false;
      showToast('本半局已 3 出局，請先點「換局」再記錄；若有記錯，可先撤銷該筆紀錄。', 'error');
      return true;
    }

    window.recordQuickStrikeout = function(type = 'K') {
      if (isLiveHalfInningOver()) return;
      currentPlayInput.result = (type === '界外K' || type === 'foul') ? '界外K' : 'K';
      currentPlayInput.trajectory = 'none';
      currentPlayInput.location = 'C';
      currentPlayInput.x = 0.5;
      currentPlayInput.y = 0.93;
      currentPlayInput.runsScored = 0;
      submitBattedBallPlay();
    };

        // 跑壘者出局記錄 (壘上跑者遭觸殺、刺殺或牽制出局，+1 出局數，打者打席繼續)
    window.recordRunnerOut = function() {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      if (!activeGame) return;
      if (isLiveHalfInningOver()) return;
      activeGame.currentOuts = Math.min(3, (activeGame.currentOuts || 0) + 1);

      // 若壘上有人，優先清除跑者
      const b = activeGame.currentBases || { first: null, second: null, third: null };
      let runnerLoc = '壘上跑者';
      let runnerBase = null; // remembered so undo can put the runner back
      if (b.third) { b.third = null; runnerLoc = '三壘跑者'; runnerBase = 'third'; }
      else if (b.second) { b.second = null; runnerLoc = '二壘跑者'; runnerBase = 'second'; }
      else if (b.first) { b.first = null; runnerLoc = '一壘跑者'; runnerBase = 'first'; }

      let curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (!curInning) {
        curInning = {
          inningNum: activeGame.currentInning,
          topBottom: activeGame.currentHalf,
          runs: 0,
          hits: 0,
          plateAppearances: [],
          defensiveEvents: []
        };
        activeGame.innings.push(curInning);
      }

      const batterName = activeGame.lineup[activeGame.currentBatterIdx];
      const paRecord = {
        playId: 'play_runner_' + Date.now(),
        batterName,
        slot: activeGame.currentBatterIdx + 1,
        result: 'OUT',
        isRunnerOut: true,
        runnerBase,
        trajectory: 'none',
        location: 'Bases',
        x: 0.5,
        y: 0.7,
        runsScored: 0,
        outsAdded: 1,
        outsAtEnd: activeGame.currentOuts,
        desc: `${runnerLoc} 遭觸殺/刺殺出局 (+1 出局，${batterName} 仍在打擊區)`
      };

      curInning.plateAppearances = curInning.plateAppearances || [];
      curInning.plateAppearances.push(paRecord);

      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));

      updateLiveScoreboard();
      updateBasesAndOutsDisplay();
      renderCurrentInningPlaysTable();

      showToast(`🟣 已記錄：${paRecord.desc}`);

      if (activeGame.currentOuts >= 3) {
        showToast('3 出局！半局結束，請點擊下方【換局 (推進下一局)】');
      }
    };

    window.recordQuickWalk = function() {
      if (isLiveHalfInningOver()) return;
      currentPlayInput.result = 'BB';
      currentPlayInput.trajectory = 'none';
      currentPlayInput.location = 'C';
      currentPlayInput.x = 0.5;
      currentPlayInput.y = 0.93;
      currentPlayInput.runsScored = 0;
      submitBattedBallPlay();
    };

    window.submitBattedBallPlay = function() {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      if (!activeGame) return;
      if (isLiveHalfInningOver()) return;
      if (!currentPlayInput.result) {
        showToast('請先選擇打擊結果（安打、出局或其他），再送出此打席。', 'error');
        return;
      }
      if (!currentPlayInput.trajectory) {
        showToast('請先選擇擊球型態（滾地球、平飛球或高飛球），再送出此打席。', 'error');
        return;
      }
      if (!trajectoryAllowed(currentPlayInput.result, currentPlayInput.trajectory)) {
        showToast(`${sprayWords(currentPlayInput.result)[0] || currentPlayInput.result} 不可能是${TRAJECTORY_NAMES[currentPlayInput.trajectory]}，請修正擊球型態。`, 'error');
        return;
      }

      const idx = activeGame.currentBatterIdx;
      const batterName = activeGame.lineup[idx];
      const slot = idx + 1;

      // 防呆保護：若打擊結果為安打 (1H, 2H, 3H, HR)，但落點仍為捕手 C 或跑者 Bases，強制修正至合理守位
      if (['1H', '2H', '3H', 'HR'].includes(currentPlayInput.result)) {
        if (currentPlayInput.location === 'C' || currentPlayInput.location === 'Bases') clearFieldSpot(); // WO-23 item 14
      }

      let outsAdded = 0;
      // A fielder's choice retires a runner: one out.
      if (['GO', 'FO', 'LO', 'K', '界外K', 'FC'].includes(currentPlayInput.result)) outsAdded = 1;
      else if (currentPlayInput.result === 'DP') outsAdded = 2;
      else if (currentPlayInput.result === 'SF') outsAdded = 1;

      // Store only a side the scorer chose for this PA; otherwise the player's setting applies, so correcting it later re-corrects the play.
      const battingSide = currentPlayInput.battingSideBatter === batterName && ['R','L'].includes(currentPlayInput.battingSide) ? currentPlayInput.battingSide : null;
      if (PlayerHealthStore.data()[batterName]?.bats === 'S' && currentPlayInput.trajectory !== 'none' && !battingSide) {
        showToast('左右開弓者請先選擇本打席左打或右打','error'); return;
      }
      activeGame.currentOuts = Math.min(3, (activeGame.currentOuts || 0) + outsAdded);
      activeGame.finalScore.us += currentPlayInput.runsScored;

      let desc = '';
      if (currentPlayInput.result === 'K') desc = `${batterName} 揮棒落空遭三振 (+1 出局)`;
      else if (currentPlayInput.result === '界外K') desc = `${batterName} 兩好球後擊出界外球，界外三振出局 (+1 出局)`;
      else if (currentPlayInput.result === 'BB') desc = `${batterName} 選到四壞球保送上壘`;
      else if (currentPlayInput.result === 'HR') desc = `${batterName} 掃出中外野強勁大號全壘打！(+${currentPlayInput.runsScored} 分)`;
      else if (currentPlayInput.result === '1H') desc = `${batterName} 擊出${currentPlayInput.location ? ` ${currentPlayInput.location} 方向` : ''}一壘安打`;
      else if (currentPlayInput.result === '2H') desc = `${batterName} 掃出${currentPlayInput.location ? ` ${currentPlayInput.location} 方向` : ''}平飛二壘安打`;
      else if (currentPlayInput.result === '3H') desc = `${batterName} 擊出深遠三壘安打`;
      else if (currentPlayInput.result === 'DP') desc = `${batterName} 擊出雙殺打 (+2 出局)`;
      else if (currentPlayInput.result === 'FC') desc = `${batterName} 野手選擇上壘，壘上跑者出局 (+1 出局)`;
      else desc = `${batterName} 擊出${currentPlayInput.location ? ` ${currentPlayInput.location} 方向` : ''} ${currentPlayInput.result}`;

      const paRecord = {
        playId: 'play_' + Date.now(),
        batterName,
        slot,
        result: currentPlayInput.result,
        trajectory: currentPlayInput.trajectory,
        ...(battingSide ? {battingSide} : {}),
        location: currentPlayInput.location,
        x: currentPlayInput.x,
        y: currentPlayInput.y,
        runsScored: currentPlayInput.runsScored,
        outsAdded,
        outsAtEnd: activeGame.currentOuts,
        desc
      };

      appendPlayToActiveGame(paRecord);
    };

    function appendPlayToActiveGame(paObj) {
      if (typeof window !== 'undefined' && window.activeGame) activeGame = window.activeGame;
      let curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (!curInning) {
        curInning = {
          inningNum: activeGame.currentInning,
          topBottom: activeGame.currentHalf,
          runs: 0,
          hits: 0,
          plateAppearances: [],
          defensiveEvents: []
        };
        activeGame.innings.push(curInning);
      }

      curInning.plateAppearances = curInning.plateAppearances || [];
      curInning.plateAppearances.push(paObj);
      curInning.runs += paObj.runsScored;
      if (['1H', '2H', '3H', 'HR'].includes(paObj.result)) curInning.hits++;

      // 登打完成後重置打席輸入，避免上一打席狀態（例如三振/保送之捕手 C）殘留污染下一打席
      currentPlayInput = window.currentPlayInput = {
        result: null,
        trajectory: null,
        location: null, // WO-23 item 14: no default spot; an untapped ball in play stays 未記落點
        x: null,
        y: null,
        runsScored: 0
      };
      updateFieldTargetDisplay();
      selectOutcome(null);
      selectTrajectory(null);
      selectRunsScored(0);

      activeGame.currentBatterIdx = (activeGame.currentBatterIdx + 1) % activeGame.lineup.length;
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));

      updateLiveScoreboard();
      updateBasesAndOutsDisplay();
      updateLiveBatterCard();
      renderCurrentInningPlaysTable();

      showToast(`已登打打席紀錄：${paObj.desc}`);

      if (activeGame.currentOuts >= 3) {
        showToast('3 出局！半局結束，請點擊下方【結束半局換局】');
      }
    }

    window.deleteInningPlay = function(playIdx) {
      if (!activeGame) return;
      const curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (!curInning || !curInning.plateAppearances || !curInning.plateAppearances[playIdx]) return;

      const pa = curInning.plateAppearances[playIdx];
      curInning.plateAppearances.splice(playIdx, 1);
      curInning.runs = Math.max(0, curInning.runs - (pa.runsScored || 0));
      if (['1H', '2H', '3H', 'HR'].includes(pa.result)) curInning.hits = Math.max(0, curInning.hits - 1);
      activeGame.finalScore.us = Math.max(0, activeGame.finalScore.us - (pa.runsScored || 0));
      // Outs are recounted from what is left in this half-inning (each remaining play's outs-at-end too).
      activeGame.currentOuts = recountHalfOuts(curInning.plateAppearances);

      if (isRunnerOutPlay(pa)) {
        // A runner out never moved the batter, so the batter stays; the runner goes back to their base.
        if (pa.runnerBase) {
          activeGame.currentBases = activeGame.currentBases || { first: null, second: null, third: null };
          activeGame.currentBases[pa.runnerBase] = 'Runner';
        }
      } else if (!curInning.plateAppearances.slice(playIdx).some(p => !isRunnerOutPlay(p))) {
        // Undoing the latest batter brings that batter back up; undoing an older one leaves the current batter.
        activeGame.currentBatterIdx = ((pa.slot || 1) - 1) % activeGame.lineup.length;
      }
      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));

      updateLiveScoreboard();
      updateBasesAndOutsDisplay();
      updateLiveBatterCard();
      renderCurrentInningPlaysTable();
      showToast('已撤銷該筆打席紀錄');
    };

    function renderCurrentInningPlaysTable() {
      const tbody = document.getElementById('currentInningPlaysTableBody');
      if (!tbody || !activeGame) return;

      const curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      const plays = (curInning && curInning.plateAppearances) ? curInning.plateAppearances : [];

      if (plays.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" class="p-6 text-center text-slate-500 font-mono">本局尚無打席紀錄，請在上方動作盤登打。</td></tr>`;
        return;
      }

      tbody.innerHTML = plays.map((p, i) => {
        let resBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-300 font-bold">${sprayWords(p.result)[0] || p.result}</span>`;
        if (p.result === 'HR') resBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-amber-500/20 text-amber-300 border border-amber-500/50 font-bold">HR 全壘打</span>`;
        else if (['1H', '2H', '3H'].includes(p.result)) resBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">${sprayWords(p.result)[0]}</span>`;
        else if (p.result === 'BB') resBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-sky-500/20 text-sky-300 border border-sky-500/40 font-bold">BB 保送</span>`;
        else if (p.result === 'K') resBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold">K 三振</span>`;
        else if (p.result === '界外K') resBadge = `<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/30 text-rose-300 border border-rose-500/50 font-bold">界外K</span>`;

        return `
          <tr class="hover:bg-slate-900 transition">
            <td class="p-2.5 text-center text-slate-500">${i + 1}</td>
            <td class="p-2.5 text-center font-bold text-amber-400">第 ${p.slot} 棒</td>
            <td class="p-2.5 font-bold text-white flex items-center space-x-2">
              ${renderAvatarElement(p.batterName, 'w-8 h-8 text-xs')}
              <span>#${NAME_TO_JERSEY[p.batterName] ?? ''} ${p.batterName}</span>
            </td>
            <td class="p-2.5 text-center">${resBadge}</td>
            <td class="p-2.5 text-center text-slate-400">${TRAJECTORY_NAMES[p.trajectory] || '－'}</td>
            <td class="p-2.5 text-center font-mono text-sky-300 font-bold">${sprayWords('', '', p.location)[2] || '－'}</td>
            <td class="p-2.5 text-center text-slate-400">${p.outsAtEnd} 出局</td>
            <td class="p-2.5 text-slate-300 truncate max-w-[200px]">${p.desc}</td>
            <td class="p-2.5 text-center">
              <button onclick="deleteInningPlay(${i})" class="text-rose-400 hover:text-rose-300 transition text-[11px]">撤銷</button>
            </td>
          </tr>
        `;
      }).join('');
    }

    window.switchInningNext = function() {
      if (!activeGame) return;
      activeGame.currentOuts = 0;
      activeGame.currentBases = { first: null, second: null, third: null };

      if (activeGame.currentHalf === 'top') {
        activeGame.currentHalf = 'bottom';
      } else {
        activeGame.currentHalf = 'top';
        activeGame.currentInning++;
      }

      let curInning = activeGame.innings.find(i => i.inningNum === activeGame.currentInning && i.topBottom === activeGame.currentHalf);
      if (!curInning) {
        curInning = {
          inningNum: activeGame.currentInning,
          topBottom: activeGame.currentHalf,
          runs: 0,
          hits: 0,
          plateAppearances: [],
          defensiveEvents: []
        };
        activeGame.innings.push(curInning);
      }

      localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
      renderLiveScorer();
      showToast(`已換局！現在進入第 ${activeGame.currentInning} 局 ${activeGame.currentHalf === 'top' ? '上半' : '下半'}`);
      // 進入防守半局時，登板投手若和上一個防守半局不同（例如投手的棒次被代打、守位調整），提醒確認。
      if (!isInningOurBat(activeGame.ourRole, activeGame.currentHalf)) {
        const lastPitcher = activeGame.innings.flatMap(i => i.defensiveEvents || []).map(e => e.pitcher).filter(Boolean).pop();
        if (lastPitcher && activeGame.pitcherName !== lastPitcher) {
          showToast(`請確認登板投手：這個半局是 ${activeGame.pitcherName || '（尚未選擇）'}，上個防守半局是 ${lastPitcher}。不對請在上方換投。`, 'warning');
        }
      }
    };

    window.syncCurrentInningToCloud = async function() {
      if (!activeGame) return;
      showToast('正在將當局比賽戰況與日誌同步至雲端...');

      const existingIdx = allGames.findIndex(g => g.id === activeGame.id);
      if (existingIdx !== -1) {
        allGames[existingIdx] = JSON.parse(JSON.stringify(activeGame));
      } else {
        allGames.unshift(JSON.parse(JSON.stringify(activeGame)));
      }
      localCache.set('rebas_all_games', JSON.stringify(allGames));

      const success = await commitGamesToGitHub(allGames, `場記同步: 第${activeGame.currentInning}局 vs ${activeGame.opponent}`);
      showSyncResult(success, '✅ 當局場記已成功同步推播至雲端！', '當局場記同步失敗；已保留本機紀錄，請再次點擊上傳。');
    };

    // 完賽上傳期間鎖住即時記分區（inert：點擊與鍵盤都無效），避免上傳途中新增的打席在完賽後被清除。
    let finalizingGame = false;
    function setScorerLocked(locked) {
      finalizingGame = locked;
      const live = document.getElementById('scoreSubPanelLive');
      if (live) {
        live.inert = locked;
        live.classList.toggle('ui-finalizing', locked);
        live.setAttribute('aria-busy', String(locked));
      }
    }
    window.isFinalizingGame = () => finalizingGame;

    window.finishActiveGameAndSyncLogs = async function() {
      if (!activeGame || finalizingGame) return;
      if (!confirm(`確認正式完賽結束本場比賽（淡江航太 ${activeGame.finalScore.us} : ${activeGame.finalScore.opp} ${activeGame.opponent}）？\n賽事紀錄將儲存至歷史賽事庫，系統將自動綁定日誌並即時統一全隊數據與球員個人三圍成績！`)) return;

      setScorerLocked(true);
      showToast('完賽資料上傳中，記分區暫時鎖定…');
      const inProgress = JSON.parse(JSON.stringify(activeGame));
      const finishedGame = { ...JSON.parse(JSON.stringify(activeGame)), status: 'finished' };
      const putInHistory = game => {
        const index = allGames.findIndex(g => g.id === game.id);
        if (index !== -1) allGames[index] = game; else allGames.unshift(game);
        localCache.set('rebas_all_games', JSON.stringify(allGames));
      };
      let gamesSynced = false, logsSynced = false;
      try {
        putInHistory(finishedGame);
        // 1. 同步賽事紀錄至 GitHub (data/games.json)
        gamesSynced = await commitGamesToGitHub(allGames, `賽事完賽: vs ${finishedGame.opponent} (${finishedGame.finalScore.us}-${finishedGame.finalScore.opp})`);
        // 2. 關鍵綁定：自動將比賽成績與全隊日誌綁定統一，並同步推播至 GitHub (data/logs.json)
        if (gamesSynced) {
          syncAllGamesToTeamLogs();
          logsSynced = await commitLogsToGitHub(allLogs, `自動綁定賽事日誌: vs ${finishedGame.opponent}`);
        }
      } finally {
        setScorerLocked(false);
      }

      if (!gamesSynced || !logsSynced) {
        // Still the live game: history shows it in progress again (also in the unsent draft), so nothing looks finished
        // on this device until the retry succeeds.
        activeGame.status = 'in_progress';
        localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
        if (!gamesSynced) {
          putInHistory(JSON.parse(JSON.stringify(activeGame)));
          stagePendingChanges(GAMES_FILE_PATH, allGames); // the draft holds the in-progress game, not the failed finish
        }
        renderLiveScorer();
        showSyncResult(false, '', '完賽資料尚未完整同步；已保留本機比賽，請再次點擊完賽重試。');
        return;
      }
      // Safety net: anything recorded after the snapshot keeps the game open instead of being dropped.
      if (JSON.stringify({ ...activeGame, status: 'in_progress' }) !== JSON.stringify({ ...inProgress, status: 'in_progress' })) {
        activeGame.status = 'in_progress';
        localStorage.setItem('rebas_active_game', JSON.stringify(activeGame));
        renderLiveScorer();
        showToast('完賽上傳期間比賽內容有變動，比賽保持進行中；請確認後再按一次完賽。', 'warning');
        return;
      }

      const finishedGameId = finishedGame.id;
      activeGame = null;
      if (typeof window !== 'undefined') window.activeGame = null;
      localStorage.removeItem('rebas_active_game');

      renderLiveScorer();
      selectedReviewGameId = finishedGameId;
      switchScorebookSubTab('review');
      renderGameReview();
      renderAll();
      showToast(`🏆 比賽已完結！數據已全面綁定統一，全隊戰況與個人成績已即時更新！`);
    };

    window.discardActiveGame = function() {
      if (!confirm('確定要放棄當前記錄中的這場比賽嗎？未推播的數據將會遺失。')) return;
      const discardedId = activeGame ? activeGame.id : (window.activeGame ? window.activeGame.id : null);
      activeGame = null;
      if (typeof window !== 'undefined') window.activeGame = null;
      localStorage.removeItem('rebas_active_game');

      // 若該場比賽曾於換局或暫存推播時存入 allGames，一併徹底清除
      if (discardedId && allGames && allGames.length > 0) {
        allGames = allGames.filter(g => g.id !== discardedId);
        if (typeof window !== 'undefined') window.allGames = allGames;
        localCache.set('rebas_all_games', JSON.stringify(allGames));
        syncAllGamesToTeamLogs();
        commitGamesToGitHub(allGames, "清除放棄賽事: " + discardedId).then(success => {
          showSyncResult(success, '已自雲端清除放棄賽事', '放棄賽事的雲端清除失敗；本機已移除，請稍後重試同步。');
        });
      }

      // 重置開賽設定表單輸入框
      const oppInput = document.getElementById('setup_game_opponent');
      if (oppInput) oppInput.value = '';
      const tagInput = document.getElementById('setup_game_tag');
      if (tagInput) tagInput.value = '';

      renderLiveScorer();
      showToast('已在本機放棄當前比賽');
    };

