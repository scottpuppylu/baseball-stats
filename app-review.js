// app-review.js：歷史賽事同步、比賽覆盤與編輯、落點工作室、開機初始化（最後載入）。由 index.html 依序載入（第 7／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
    // ==========================================
    // 歷史賽事全自動同步引擎 (所有歷史比賽即時無縫併入全隊數據與個人三圍)
    // ==========================================
    window.syncAllGamesToTeamLogs = syncAllGamesToTeamLogs;
    function buildGameLogs(game) {
      if (!game || game.excludedFromLogs || isSimulatedGame(game)) return [];
      const logs = [];
      const statsMap = {};
      const allMatchBatters = getGameAllBatters(game);
      const offRoster = { pa: 0, names: new Set() };
      const sprayArchived = typeof isSprayChartArchived === 'function' && isSprayChartArchived(game);
      allMatchBatters.forEach(name => {
        // 支援外援/臨時選手只保留在該場 Box Score 中，絕不進入球隊正式常規日誌與個人三圍
        if (isGuestPlayerName(name)) return;
        statsMap[name] = {
          name,
          jersey: NAME_TO_JERSEY[name] ?? null,
          pa: 0, ab: 0, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0,
          k_swing: 0, k_foul: 0,
          bip: 0, ld: 0, gb: 0, fb: 0, pu: 0,
          pull: 0, cent: 0, oppo: 0,
          // WO-23 item 10 (PO-85): reach on error, fielder's choice and double play per PA, read from the existing result
          // keys (no new step). ROE stays out of OBP (DD-31); the lineup model reads it later (WO-25).
          roe: 0, fc: 0, dp: 0,
          outs: 0
        };
      });

      (game.innings || []).forEach(inn => {
        (inn.plateAppearances || []).forEach(pa => {
          // 慢壘鐵律：跑壘者出局 (RUNNER_OUT) 屬於跑壘事件，正在打擊之打者打席未結束，絕不能計入該打者 PA 或 AB！
          if (isRunnerOutPlay(pa)) {
            return;
          }
          const p = statsMap[pa.batterName];
          // B116: a batter outside the official roster (guest, misspelt name, unlisted sub) is still left out, but counted and reported.
          if (!p) { offRoster.pa++; if (pa.batterName) offRoster.names.add(pa.batterName); }
          if (p) {
            p.pa++;
            // R02: outs the batter is charged with on the recorded play (E 0, DP 2); RC/3 divides by these only.
            p.outs += StatsCore.batterOuts(pa);
            if (!['BB', 'SF'].includes(pa.result)) p.ab++;
            if (pa.result === '1H') { p.h++; p.h1++; }
            else if (pa.result === '2H') { p.h++; p.h2++; }
            else if (pa.result === '3H') { p.h++; p.h3++; }
            else if (pa.result === 'HR') { p.h++; p.hr++; }
            else if (pa.result === 'BB') p.bb++;
            else if (pa.result === 'SF') p.sf++;
            else if (['界外K', 'K_FOUL'].includes(pa.result)) { p.k++; p.k_foul++; }
            else if (pa.result === 'K') { p.k++; p.k_swing++; }
            else if (pa.result === 'E') p.roe++;
            else if (pa.result === 'FC') p.fc++;
            else if (pa.result === 'DP') p.dp++;

            // Statcast 擊球型態與落點統計
            if (pa.trajectory && pa.trajectory !== 'none') {
              p.bip++;
              if (pa.trajectory === 'line') p.ld++;
              else if (pa.trajectory === 'grounder') p.gb++;
              else if (pa.trajectory === 'fly') p.fb++;
              else if (pa.trajectory === 'popup') p.pu++;

              // A12: archived (estimated) spray points are left out of pull/centre/oppo, as the spray charts already do.
              const direction = sprayArchived ? null : PlayerHealth.direction(pa, PlayerHealthStore.data());
              if (direction) p[direction]++;
            }
          }
        });
      });

      const jerseyCounts = {};
      Object.values(statsMap).forEach(p => { if (p.jersey !== null) jerseyCounts[p.jersey] = (jerseyCounts[p.jersey] || 0) + 1; });
      Object.values(statsMap).forEach(p => {
        if (p.pa > 0) {
          // 姓名編為不含底線的 Unicode 碼點，保持逐場紀錄的 gameIdOf 尾碼規則。
          const suffix = p.jersey !== null && jerseyCounts[p.jersey] === 1 ? String(p.jersey) : `name-${Array.from(p.name).map(c => c.codePointAt(0).toString(16)).join('-')}`;
          logs.push({
            id: `log_game_${game.id}_${suffix}`,
            gameId: game.id,
            date: game.date,
            tag: `場記賽事: ${game.tag || '聯賽'} vs ${game.opponent}`,
            name: p.name,
            jersey: p.jersey,
            pa: p.pa,
            ab: p.ab,
            h: p.h,
            h1: p.h1,
            h2: p.h2,
            h3: p.h3,
            hr: p.hr,
            bb: p.bb,
            sf: p.sf,
            k: p.k,
            k_swing: p.k_swing,
            k_foul: p.k_foul,
            bip: p.bip,
            ld: p.ld,
            gb: p.gb,
            fb: p.fb,
            pu: p.pu,
            pull: p.pull,
            cent: p.cent,
            oppo: p.oppo,
            roe: p.roe,
            fc: p.fc,
            dp: p.dp,
            outs: p.outs
          });
        }
      });
      (buildGameLogs.offRoster = buildGameLogs.offRoster || {})[game.id] = offRoster.pa;
      if (offRoster.pa > 0 && typeof console !== 'undefined') console.warn(`[B116] game ${game.id}: ${offRoster.pa} PA by ${offRoster.names.size || 1} batter(s) outside the official roster are not in team stats`);
      return logs;
    }
    buildGameLogs.offRoster = {};
    // B116: plate appearances by batters outside the official roster (guests, misspelt names, unlisted subs).
    function countOffRosterPa(game) {
      let n = 0;
      for (const inn of (game && game.innings) || []) for (const pa of inn.plateAppearances || []) {
        if (isRunnerOutPlay(pa)) continue;
        if (!pa.batterName || isGuestPlayerName(pa.batterName)) n++;
      }
      return n;
    }

    function syncAllGamesToTeamLogs() {
      // 重新綁定日誌與比賽結果：由歷史場記庫 (allGames) 自動計算每位正式隊員的攻守與 Statcast 進階擊球數據，與手動日誌合併統一數據
      const targetGames = (typeof window !== 'undefined' && Array.isArray(window.allGames)) ? window.allGames : (Array.isArray(allGames) ? allGames : []);
      const rawLogs = (typeof window !== 'undefined' && Array.isArray(window.allLogs)) ? window.allLogs : (Array.isArray(allLogs) ? allLogs : []);
      const targetLogs = Array.isArray(rawLogs) ? rawLogs : [];

      // 1. 完整保留手動登記與大專總結等非場記日誌
      const manualLogs = targetLogs.filter(l => l && l.id && !l.id.startsWith('log_game_') && !l.id.startsWith('log_auto_'));

      // Both rebuild and single-game login use the same complete calculation.
      const generatedGameLogs = targetGames.flatMap(buildGameLogs);

      // 3. 完整綁定合併：以比賽日誌在前、手動日誌在後合成統一數據源
      allLogs = window.allLogs = [...generatedGameLogs, ...manualLogs];
      localCache.set('rebas_logs', JSON.stringify(allLogs));
      syncJerseyMaps();
      return generatedGameLogs.length;
    }

    window.syncGameToTeamLogs = syncGameToTeamLogs;
    async function syncGameToTeamLogs(game) {
      if (!game) return { count: 0, success: false };
      const logPrefix = `log_game_${game.id}_`;
      const oldAutoPrefix = `log_auto_${game.id}_`;
      const logs = buildGameLogs(game);
      allLogs = window.allLogs = [...logs, ...allLogs.filter(l => !l.id.startsWith(logPrefix) && !l.id.startsWith(oldAutoPrefix))];
      localCache.set('rebas_logs', JSON.stringify(allLogs));
      const success = await commitLogsToGitHub(allLogs, `登入場記至賽事日誌: ${game.date} vs ${game.opponent} (${logs.length}人)`);
      renderAll();
      return { count: logs.length, success };
    }

    // ==========================================
    // 歷史賽事覆盤與賽伯診斷 (Game Review)
    // ==========================================
    const pendingLogins = new Set();
    let isEditingReviewGame = false;
    // 檢核該場比賽是否已經登入全隊日誌庫
    window.isGameAlreadyLogged = isGameAlreadyLogged;
    function isGameAlreadyLogged(gameId) {
      if (!gameId || allGames.some(g => g.id === gameId && g.excludedFromLogs)) return false;
      const prefix1 = `log_game_${gameId}_`;
      const prefix2 = `log_auto_${gameId}_`;
      return allLogs.some(l => l.id.startsWith(prefix1) || l.id.startsWith(prefix2));
    }

    window.undoGameFromTeamLogs = async function(gameId) {
      const game = allGames.find(g => g.id === gameId);
      if (!game) return;
      if (!await askConfirm(`把 ${game.date} vs ${game.opponent} 從全隊紀錄移除？`, '這場的成績會從全隊和個人數據扣掉，比賽本身還在；之後可以再登入全隊日誌。', '移除')) return;

      const previousExcluded = game.excludedFromLogs;
      game.excludedFromLogs = true;
      localCache.set('rebas_all_games', JSON.stringify(allGames));
      const gamesSynced = await commitGamesToGitHub(allGames, `撤銷賽事統計: ${game.date} vs ${game.opponent}`);
      if (!gamesSynced) {
        if (previousExcluded === undefined) delete game.excludedFromLogs; else game.excludedFromLogs = previousExcluded;
        localCache.set('rebas_all_games', JSON.stringify(allGames));
        stagePendingChanges(GAMES_FILE_PATH, allGames); // the draft follows the rollback (a reload must not re-apply it)
        renderAll();
        renderSelectedGameReview(game.id);
        showSyncResult(false, '', '撤銷失敗：賽事排除狀態未上傳，日誌保持原樣，請直接重試。');
        return;
      }
      const prefix1 = `log_game_${game.id}_`;
      const prefix2 = `log_auto_${game.id}_`;
      allLogs = allLogs.filter(l => !l.id.startsWith(prefix1) && !l.id.startsWith(prefix2));
      localCache.set('rebas_logs', JSON.stringify(allLogs));
      const success = await commitLogsToGitHub(allLogs, `撤銷賽事日誌: ${game.date} vs ${game.opponent}`);

      renderAll();
      renderSelectedGameReview(game.id);
      showSyncResult(gamesSynced && success, '已自全隊日誌庫撤銷本場比賽紀錄！', '撤銷尚未完整同步；已保留本機撤銷狀態，請點擊「重新同步撤銷」重試。');
    };


    function renderGameReview() {
      const select = document.getElementById('reviewGameSelect');
      const badge = document.getElementById('reviewGameSummaryBadge');
      const container = document.getElementById('gameReviewDetailContainer');

      if (!select || !container) return;

      if (!allGames || allGames.length === 0) {
        select.innerHTML = '<option value="">目前尚無歷史賽事紀錄</option>';
        container.innerHTML = '<div class="p-8 text-center text-slate-500 font-mono">尚無比賽紀錄，請至「實況即時記分」開啟新比賽。</div>';
        return;
      }

      // 最新的比賽在最上面（同一天看開賽時間）。
      const gamesNewestFirst = [...allGames].sort((a, b) => -StatsCore.compareGames(a, b));
      select.innerHTML = gamesNewestFirst.map(g => `
        <option value="${g.id}" ${g.id === selectedReviewGameId ? 'selected' : ''}>
          ${g.date} vs ${g.opponent} (${g.finalScore ? (isGameScoreRecorded(g) ? g.finalScore.us + ':' + g.finalScore.opp : '比分未記錄') : '進行中'}) [${g.tag || '聯賽'}]
        </option>
      `).join('');

      if (!selectedReviewGameId || !allGames.find(g => g.id === selectedReviewGameId)) {
        selectedReviewGameId = gamesNewestFirst[0].id;
      }

      renderSelectedGameReview(selectedReviewGameId);
    }

    // Unsaved review edits live on a copy taken when editing starts; cancelling (or opening another game) puts it back.
    let reviewEditSnapshot = null;
    function restoreReviewEditSnapshot() {
      const snap = reviewEditSnapshot;
      reviewEditSnapshot = null;
      isEditingReviewGame = false;
      if (!snap) return;
      const idx = allGames.findIndex(g => g.id === snap.id);
      if (idx === -1 || JSON.stringify(allGames[idx]) === snap.json) return; // deleted, or nothing changed
      allGames[idx] = JSON.parse(snap.json);
      window.allGames = allGames;
      localCache.set('rebas_all_games', JSON.stringify(allGames));
      syncAllGamesToTeamLogs();
      renderAll();
    }

    window.toggleEditCurrentReviewGame = function() {
      if (isEditingReviewGame) {
        restoreReviewEditSnapshot();
      } else {
        const game = allGames.find(g => g.id === selectedReviewGameId);
        reviewEditSnapshot = game ? { id: game.id, json: JSON.stringify(game) } : null;
        isEditingReviewGame = true;
      }
      renderSelectedGameReview(selectedReviewGameId);
    };

    window.syncReviewGameToTeamLogs = async function() {
      const game = allGames.find(g => g.id === selectedReviewGameId);
      if (!game) return;
      pendingLogins.add(game.id);
      const previousExcluded = game.excludedFromLogs;
      delete game.excludedFromLogs;
      localCache.set('rebas_all_games', JSON.stringify(allGames));
      const gamesSynced = await commitGamesToGitHub(allGames, `重新納入賽事統計: ${game.date} vs ${game.opponent}`);
      if (!gamesSynced) {
        if (previousExcluded !== undefined) game.excludedFromLogs = previousExcluded;
        localCache.set('rebas_all_games', JSON.stringify(allGames));
        stagePendingChanges(GAMES_FILE_PATH, allGames); // the draft follows the rollback (a reload must not re-apply it)
        pendingLogins.delete(game.id);
        renderAll();
        renderSelectedGameReview(game.id);
        showSyncResult(false, '', '登入失敗：賽事納入狀態未上傳，日誌保持原樣，請直接重試。');
        return;
      }
      const { count, success } = await syncGameToTeamLogs(game);
      if (gamesSynced && success) pendingLogins.delete(game.id);
      renderAll();
      renderSelectedGameReview(game.id);
      showSyncResult(gamesSynced && success, `⚡ 成功將本場比賽 ${count} 位球員的數據正式登入全隊日誌與個人三圍！`, '登入尚未完整同步；已保留本機資料，請點擊「登入賽事日誌」重試。');
    };

    window.deleteReviewGame = async function() {
      const game = allGames.find(g => g.id === selectedReviewGameId);
      if (!game) return;
      if (!await askConfirm(`刪除 ${game.date} vs ${game.opponent} 這場比賽？`, '這場的成績會從全隊和個人數據扣掉。之後要找回來：「選擇比賽」最下面的「找回刪掉的比賽」。', '刪除這場')) return;

      const deletedId = game.id;
      // 1. 自 allGames 中移除
      allGames = allGames.filter(g => g.id !== deletedId);
      localCache.set('rebas_all_games', JSON.stringify(allGames));

      // 2. 自 allLogs 中同步清除對應該場比賽的所有日誌
      const prefix1 = `log_game_${deletedId}_`;
      const prefix2 = `log_auto_${deletedId}_`;
      allLogs = allLogs.filter(l => !l.id.startsWith(prefix1) && !l.id.startsWith(prefix2));
      localCache.set('rebas_logs', JSON.stringify(allLogs));

      // 3. 同時推播更新 GitHub 兩大數據庫。賽事上傳失敗就不送日誌（雲端會留下和賽事對不上的日誌），日誌改存成本機草稿。
      const gamesSynced = await commitGamesToGitHub(allGames, `刪除賽事: ${game.date} vs ${game.opponent}`);
      const logsSynced = gamesSynced ? await commitLogsToGitHub(allLogs, `連動清除賽事日誌: ${game.date} vs ${game.opponent}`) : (stagePendingChanges(DATA_FILE_PATH, allLogs), false);

      selectedReviewGameId = allGames.length > 0 ? allGames[0].id : null;
      renderAll();
      renderGameReview();
      // 覆盤自己有「已刪除・復原」提示（review-core.js），成功時不再多跳一句
      if (!(gamesSynced && logsSynced && window.reviewV2)) showSyncResult(gamesSynced && logsSynced, '已刪除這場比賽，全隊和個人成績已重算。', gamesSynced ? undefined : '刪除尚未同步：賽事上傳失敗，日誌也先不送出；已保留本機刪除，請點「重新同步」重試。');
    };

    window.renderSelectedGameReview = function(gameId) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      if (reviewEditSnapshot && reviewEditSnapshot.id !== gameId) restoreReviewEditSnapshot();
      selectedReviewGameId = gameId;
      const game = allGames.find(g => g.id === gameId);
      const container = document.getElementById('gameReviewDetailContainer');
      const badge = document.getElementById('reviewGameSummaryBadge');

      if (!game || !container) return;
      // R63: never write a 0:0 into a game whose score was not recorded; read it through a local copy instead.
      const shownScore = game.finalScore || { us: 0, opp: 0 };

      // B03: compare as numbers; a score saved as text ("10" vs "9") must not flip the result.
      const usRuns = Number(shownScore.us) || 0, oppRuns = Number(shownScore.opp) || 0;
      const isWin = usRuns > oppRuns;
      const isLoss = usRuns < oppRuns;
      const scoreRecorded = isGameScoreRecorded(game);
      const resultLabel = !scoreRecorded ? '比分未記錄' : isWin ? 'VICTORY 勝利' : isLoss ? 'DEFEAT 落敗' : 'TIE 平手';
      const resultStyle = isWin ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : isLoss ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : 'bg-slate-800 text-slate-300 border border-slate-600';
      const isLogged = !pendingLogins.has(game.id) && isGameAlreadyLogged(game.id);

      if (badge) {
        badge.innerHTML = `
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-1 rounded-full font-bold text-xs ${resultStyle}">
              ${resultLabel}${scoreRecorded ? ` (${shownScore.us} - ${shownScore.opp})` : ''}
            </span>
            ${game.excludedFromLogs ? `<button onclick="undoGameFromTeamLogs('${game.id}')" class="text-xs px-3 py-1 rounded-lg border border-slate-700 text-slate-400" title="重新上傳此場撤銷狀態">重新同步撤銷</button>` : ''}
            ${isLogged ? `
              <button onclick="undoGameFromTeamLogs('${game.id}')" class="text-xs bg-emerald-950/60 hover:bg-rose-950 text-emerald-300 hover:text-rose-300 px-3 py-1 rounded-lg border border-emerald-700/60 hover:border-rose-700 transition font-mono font-bold flex items-center gap-1 shadow-sm" title="點擊自全隊日誌中撤銷本場成績">
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span>日誌已同步 (點擊撤銷)</span>
              </button>
            ` : `
              <button onclick="syncReviewGameToTeamLogs()" class="text-xs bg-amber-600 hover:bg-amber-500 text-white px-3 py-1 rounded-lg transition font-mono font-bold flex items-center gap-1 shadow-md animate-pulse" title="點擊將本場成績登入全隊日誌與個人三圍">
                <span>⚡ 登入賽事日誌</span>
              </button>
            `}
            <button onclick="toggleEditCurrentReviewGame()" class="bg-amber-950/60 hover:bg-amber-900/80 border border-amber-600/70 text-amber-300 text-xs px-3 py-1 rounded-lg transition font-medium shadow-sm">
              ${isEditingReviewGame ? '✕ 取消編輯' : '✏️ 編輯賽事紀錄'}
            </button>
            <button onclick="deleteReviewGame()" class="bg-rose-950/50 hover:bg-rose-900/70 border border-rose-800/60 text-rose-300 text-xs px-2.5 py-1 rounded-lg transition shadow-sm">
              🗑️ 刪除賽事
            </button>
          </div>
          ${!scoreRecorded && game.status !== 'live' ? `<p class="review-score-missing mt-2 text-[11px] leading-relaxed text-center text-amber-200/90 bg-amber-950/40 border border-amber-800/50 rounded-lg px-3 py-2" style="text-wrap: balance">${StatsCore.isScoreOverride(game) ? '<span class="block">這場比分待確認，不判勝負、不選 MVP。</span>' : `<span class="block">比分未記錄，所以這場不判勝負、不選 MVP。</span><span class="block">${isEditingReviewGame ? '在下方補上兩隊得分並存檔，就會判定。' : '按「編輯賽事紀錄」補上兩隊得分，就會判定。'}</span>`}</p>` : ''}
        `;
      }

      // 如果處於編輯模式，渲染編輯表單
      if (isEditingReviewGame) {
        renderGameReviewEditor(game, container);
        return;
      }

      // 1. 逐局計分板 (Line Score)
      const maxInning = Math.max(7, ...game.innings.map(i => i.inningNum));
      const ourInnRuns = {};
      const ourInnHits = {};
      const oppInnRuns = {};

      game.innings.forEach(inn => {
        const isInnOurBat = isInningOurBat(game.ourRole, inn.topBottom);
        if (isInnOurBat) {
          ourInnRuns[inn.inningNum] = (ourInnRuns[inn.inningNum] || 0) + (Number(inn.runs) || 0);
          ourInnHits[inn.inningNum] = (ourInnHits[inn.inningNum] || 0) + (inn.hits || 0);
        } else {
          oppInnRuns[inn.inningNum] = (oppInnRuns[inn.inningNum] || 0) + (Number(inn.runs) || 0);
        }
      });

      const lineScoreHeaders = [];
      const ourLineScoreCells = [];
      const oppLineScoreCells = [];

      for (let i = 1; i <= maxInning; i++) {
        lineScoreHeaders.push(`<th class="p-2 w-8">${i}</th>`);
        ourLineScoreCells.push(`<td class="p-2 font-bold font-mono">${ourInnRuns[i] !== undefined ? ourInnRuns[i] : '0'}</td>`);
        oppLineScoreCells.push(`<td class="p-2 font-mono text-slate-400">${oppInnRuns[i] !== undefined ? oppInnRuns[i] : '0'}</td>`);
      }

      // 2. 全場盒式攻守數據表 (Full Box Score) - 完整支援先發與全部替補選手 (例如先發11人換2次替補共13人出賽)
      const orderedBatters = getGameOrderedBatters(game);
      const boxScoreMap = {};
      orderedBatters.forEach(b => {
        boxScoreMap[b.name] = {
          name: b.name,
          slot: b.slot,
          isSub: b.isSub,
          jersey: NAME_TO_JERSEY[b.name] ?? 0,
          pa: 0, ab: 0, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, kf: 0, r: 0,
          details: []
        };
      });

      let totalPAs = 0;
      // WO-31 R-M06 (PO-159): a half whose plays cannot add up keeps its total, but its per-PA runs stay out of R.
      const untrustedHalves = [];
      (game.innings || []).forEach(inn => {
        const playsOk = !(typeof StatsCore !== 'undefined' && StatsCore.playRunsTrusted) || StatsCore.playRunsTrusted(game, inn, isInningOurBat);
        if (!playsOk && (inn.plateAppearances || []).length) untrustedHalves.push(`第 ${inn.inningNum} 局${inn.topBottom === 'top' ? '上' : '下'}`);
        (inn.plateAppearances || []).forEach(pa => {
          // 慢壘規則嚴格防呆：跑者出局 (RUNNER_OUT) 屬於跑壘事件，正在打擊之打者打席未結束，絕不計入打者 PA 與 AB！
          if (isRunnerOutPlay(pa)) {
            return;
          }
          totalPAs++;
          let p = boxScoreMap[pa.batterName];
          if (!p) {
            boxScoreMap[pa.batterName] = {
              name: pa.batterName,
              slot: pa.slot || 99,
              isSub: true,
              jersey: NAME_TO_JERSEY[pa.batterName] ?? 0,
              pa: 0, ab: 0, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, kf: 0, r: 0,
              details: []
            };
            p = boxScoreMap[pa.batterName];
            orderedBatters.push({ slot: pa.slot || 99, name: pa.batterName, isSub: true });
          }
          if (p) {
            p.pa++;
            if (!['BB', 'SF'].includes(pa.result)) p.ab++;
            if (pa.result === '1H') { p.h++; p.h1++; }
            else if (pa.result === '2H') { p.h++; p.h2++; }
            else if (pa.result === '3H') { p.h++; p.h3++; }
            else if (pa.result === 'HR') { p.h++; p.hr++; }
            else if (pa.result === 'BB') p.bb++;
            else if (pa.result === 'SF') p.sf++;
            else if (['K', 'K_FOUL', '界外K'].includes(pa.result)) { p.k++; if (pa.result !== 'K') p.kf++; } // G113: keep the 界外K count for the split
            if (playsOk) p.r += (Number(pa.runsScored) || 0);
            p.details.push(`${pa.result}(${pa.location || ''})`);
          }
        });
      });

      let teamTotalPa = 0, teamTotalAb = 0, teamTotalH = 0, teamTotalR = 0, teamTotalBb = 0, teamTotalK = 0, teamTotalKf = 0, teamTotalH1 = 0, teamTotalH2 = 0, teamTotalH3 = 0, teamTotalHr = 0, teamTotalSf = 0;

      const boxRows = orderedBatters.map((b) => {
        const p = boxScoreMap[b.name] || { pa: 0, ab: 0, h: 0, bb: 0, k: 0, kf: 0, r: 0, details: [] };
        teamTotalPa += p.pa;
        teamTotalAb += p.ab;
        teamTotalH += p.h;
        teamTotalR += p.r;
        teamTotalBb += p.bb;
        teamTotalK += p.k;
        teamTotalKf += p.kf || 0;
        teamTotalH1 += (p.h1 || 0);
        teamTotalH2 += (p.h2 || 0);
        teamTotalH3 += (p.h3 || 0);
        teamTotalHr += (p.hr || 0);
        teamTotalSf += (p.sf || 0);

        // B131/R07: add OBP and SLG before rounding; an empty denominator shows '—', not .000.
        const tb = (p.h1 || 0) + 2*(p.h2 || 0) + 3*(p.h3 || 0) + 4*(p.hr || 0);
        const obpRaw = StatsCore.rate(p.h + p.bb, p.ab + p.bb + p.sf);
        const slgRaw = StatsCore.rate(tb, p.ab);
        const avg = statFix(StatsCore.rate(p.h, p.ab), 3);
        const ops = statFix(obpRaw === null || slgRaw === null ? null : obpRaw + slgRaw, 3);

        const slotBadge = b.isSub
          ? `<span class="text-[10px] font-mono text-purple-300 bg-purple-950/80 px-1.5 py-0.5 rounded border border-purple-800/60 font-bold">替補</span>`
          : `<span class="font-bold text-amber-400 font-mono">${b.slot}</span>`;

        return `
          <tr class="hover:bg-slate-800/50 transition ${b.isSub ? 'bg-purple-950/15' : ''}">
            <td class="p-2.5 text-center">${slotBadge}</td>
            <td class="p-2.5 font-bold text-white flex items-center space-x-2 ${b.isSub ? 'pl-5' : ''}">
              ${renderAvatarElement(b.name, 'w-8 h-8 text-xs')}
              <span>#${p.jersey} ${b.name}</span>
              ${b.isSub ? '<span class="text-[10px] text-purple-400 font-normal font-mono">(第' + b.slot + '棒替補)</span>' : ''}
            </td>
            <td class="p-2.5 text-center font-mono">${p.pa}</td>
            <td class="p-2.5 text-center font-bold text-slate-200 font-mono">${p.ab}</td>
            <td class="p-2.5 text-center font-bold text-emerald-400 font-mono">${p.h}</td>
            <td class="p-2.5 text-center text-sky-400 font-bold font-mono">${p.r}</td>
            <td class="p-2.5 text-center text-slate-300 font-mono">${p.bb}</td>
            <td class="p-2.5 text-center text-rose-400 font-mono">${p.k ? `<span role="button" tabindex="0" class="cursor-pointer" data-k-split data-touch-detail="三振 ${typeof StatsCore !== 'undefined' ? StatsCore.kSplitText(p.k, p.kf || 0, p.k - (p.kf || 0), false) : p.k}" data-touch-detail-label="關閉三振細項">${p.k}</span>` : 0}</td>
            <td class="p-2.5 text-center text-emerald-400 font-mono">${avg}</td>
            <td class="p-2.5 text-center text-sky-400 font-bold font-mono">${ops}</td>
            <td class="p-2.5 text-slate-400 text-[11px] truncate max-w-[140px] font-mono">${p.details.join(', ') || '-'}</td>
          </tr>
        `;
      }).join('');

      const teamTb = teamTotalH1 + 2*teamTotalH2 + 3*teamTotalH3 + 4*teamTotalHr;
      const teamSlgRaw = StatsCore.rate(teamTb, teamTotalAb);
      const teamObpRaw = StatsCore.rate(teamTotalH + teamTotalBb, teamTotalAb + teamTotalBb + teamTotalSf);
      const teamAvg = statFix(StatsCore.rate(teamTotalH, teamTotalAb), 3);
      const teamOps = statFix(teamObpRaw === null || teamSlgRaw === null ? null : teamObpRaw + teamSlgRaw, 3);

      const teamTotalRow = `
        <tr class="bg-slate-900/90 font-bold border-t-2 border-slate-700 text-amber-300">
          <td class="p-2.5 text-center font-mono">合計</td>
          <td class="p-2.5 font-bold text-white">全隊攻守總計 (${orderedBatters.length} 位打者出賽)</td>
          <td class="p-2.5 text-center font-mono">${teamTotalPa}</td>
          <td class="p-2.5 text-center font-mono">${teamTotalAb}</td>
          <td class="p-2.5 text-center font-mono text-emerald-400">${teamTotalH}</td>
          <td class="p-2.5 text-center font-mono text-sky-400">${teamTotalR}</td>
          <td class="p-2.5 text-center font-mono">${teamTotalBb}</td>
          <td class="p-2.5 text-center font-mono text-rose-400">${teamTotalK ? `<span role="button" tabindex="0" class="cursor-pointer" data-k-split data-touch-detail="三振 ${typeof StatsCore !== 'undefined' ? StatsCore.kSplitText(teamTotalK, teamTotalKf, teamTotalK - teamTotalKf, false) : teamTotalK}" data-touch-detail-label="關閉三振細項">${teamTotalK}</span>` : 0}</td>
          <td class="p-2.5 text-center font-mono text-emerald-400">${teamAvg}</td>
          <td class="p-2.5 text-center font-mono text-sky-400">${teamOps}</td>
          <td class="p-2.5 text-slate-400 text-[11px] font-mono">-</td>
        </tr>
      `;

      // 3. 該場擊球落點噴流點繪製
      const gamePoints = [];
      game.innings.forEach(inn => {
        (inn.plateAppearances || []).forEach(pa => {
          if (!isSprayChartArchived(game) && Number.isFinite(pa.x) && Number.isFinite(pa.y) && !StatsCore.untappedSpot(pa) && pa.trajectory !== 'none') gamePoints.push({ ...pa, inningNum: inn.inningNum });
        });
      });
      const sprayPointsHtml = gamePoints.length ? [sprayDotsSvg(gamePoints, { scale: 0.82, opacity: 0.85, withInning: true })] : [];

      // 4. 賽事覆盤問題診斷 (Tactical Diagnosis)
      const diagnosisNotes = [];
      const totalHits = Object.values(ourInnHits).reduce((a, b) => a + b, 0);
      const totalRuns = shownScore.us;

      // WO-28 item 8 (FIXED_COMMENTS D, B17/B23): only the numbers, no verdict. The scorebook keeps no runners left on
      // base, so the old 「殘壘偏高」／「效率良好」 lines were guesses.
      if (!scoreRecorded) {
        diagnosisNotes.push({ type: 'neutral', title: '全場攻擊', desc: `全場 ${totalHits} 安打、${teamTotalBb} 保送；比分未記錄，得分不寫。` });
      } else {
        diagnosisNotes.push({ type: 'neutral', title: '全場攻擊', desc: `全場 ${totalHits} 安打、${teamTotalBb} 保送，得 ${totalRuns} 分` });
      }

      container.innerHTML = `
        <!-- 逐局記分板 -->
        <div class="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-3 shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-slate-300 font-mono">逐局比分</span>
            <span class="text-xs text-sky-400 font-mono font-bold">${game.date} | ${game.tag}</span>
          </div>
          <div class="overflow-x-auto rounded-xl border border-slate-800">
            <table class="w-full text-center text-xs whitespace-nowrap">
              <thead class="bg-slate-900 text-slate-400 uppercase font-mono">
                <tr>
                  <th class="p-2 text-left w-28">隊伍</th>
                  ${lineScoreHeaders.join('')}
                  <th class="p-2 border-l border-slate-800 font-bold text-white w-10">R</th>
                  <th class="p-2 font-bold text-white w-10">H</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800 bg-slate-950">
                ${(game.ourRole === '先攻') ? `
                  <tr>
                    <td class="p-2 text-left font-bold text-sky-400">淡江航太</td>
                    ${ourLineScoreCells.join('')}
                    <td class="p-2 font-bold text-amber-400 border-l border-slate-800">${scoreRecorded ? shownScore.us : '未記'}</td>
                    <td class="p-2 font-bold text-sky-400">${totalHits}</td>
                  </tr>
                  <tr>
                    <td class="p-2 text-left font-bold text-slate-300">${game.opponent}</td>
                    ${oppLineScoreCells.join('')}
                    <td class="p-2 font-bold text-rose-400 border-l border-slate-800">${scoreRecorded ? shownScore.opp : '未記'}</td>
                    <td class="p-2 font-bold text-slate-500">-</td>
                  </tr>
                ` : `
                  <tr>
                    <td class="p-2 text-left font-bold text-slate-300">${game.opponent}</td>
                    ${oppLineScoreCells.join('')}
                    <td class="p-2 font-bold text-rose-400 border-l border-slate-800">${scoreRecorded ? shownScore.opp : '未記'}</td>
                    <td class="p-2 font-bold text-slate-500">-</td>
                  </tr>
                  <tr>
                    <td class="p-2 text-left font-bold text-sky-400">淡江航太</td>
                    ${ourLineScoreCells.join('')}
                    <td class="p-2 font-bold text-amber-400 border-l border-slate-800">${scoreRecorded ? shownScore.us : '未記'}</td>
                    <td class="p-2 font-bold text-sky-400">${totalHits}</td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
          ${scoreRecorded ? '<p class="text-[11px] text-slate-400">逐局得分可能不準，終場為準。</p>' : ''}
        </div>

        <!-- 盒式打擊數據表 -->
        <div class="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-3 shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-slate-300 font-mono">打者成績</span>
            <span class="text-xs text-amber-300 font-mono font-bold">全隊打席：${totalPAs} PA・出賽打者：${orderedBatters.length} 人</span>
          </div>
          ${(() => { const n = countOffRosterPa(game); return n > 0 ? `<p class="text-[11px] text-amber-200/90">有 ${n} 個打席的打者不在正式名單（外援、名字不符或替補未登錄），只列在這張表，不計入個人與全隊統計。</p>` : ''; })()}
          <div class="overflow-x-auto rounded-xl border border-slate-800">
            <table class="w-full text-left text-xs whitespace-nowrap font-mono">
              <thead class="bg-slate-900 text-slate-400 uppercase">
                <tr>
                  <th class="p-2.5 text-center w-10">棒次</th>
                  <th class="p-2.5">球員</th>
                  <th class="p-2.5 text-center">打席</th>
                  <th class="p-2.5 text-center">打數</th>
                  <th class="p-2.5 text-center">安打</th>
                  <th class="p-2.5 text-center" title="這個打者的打席讓幾分回來（含自己的全壘打與送回的跑者）">帶回分數</th>
                  <th class="p-2.5 text-center">保送</th>
                  <th class="p-2.5 text-center">三振</th>
                  <th class="p-2.5 text-center">打擊率</th>
                  <th class="p-2.5 text-center">OPS</th>
                  <th class="p-2.5">打席歷程</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800 bg-slate-950">
                ${boxRows}
                ${teamTotalRow}
              </tbody>
            </table>
          </div>
          ${untrustedHalves.length ? `<p class="text-[11px] text-slate-500 mt-2" data-plays-untrusted>${untrustedHalves.join('、')}每一棒的得分記錄對不上，不算進 R；這局總分照算。</p>` : ''}
        </div>

        <!-- 落點噴流圖與戰術診斷 -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div class="lg:col-span-6 bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3 shadow-xl">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <span class="text-xs font-bold text-slate-300 font-mono">落點圖</span>
              <span class="text-[11px] text-emerald-400 font-mono">${isSprayChartArchived(game) ? '推估座標已封存，不納入噴流圖；守位與成績保留' : `共 ${gamePoints.length} 顆擊球`}</span>
            </div>
            <div class="relative w-full max-w-[340px] mx-auto aspect-square select-none">
              <svg viewBox="0 0 400 400" class="w-full h-full rounded-xl border border-slate-800 bg-[#0d1712]">
                ${FIELD_BASE_SVG}
                ${sprayPointsHtml.join('')}
              </svg>
            </div>
          </div>

          <div class="lg:col-span-6 bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-4 shadow-xl">
            <div class="border-b border-slate-800 pb-2">
              <span class="text-xs font-bold text-amber-400 font-mono">📋 本場攻擊數字</span>
            </div>
            <div class="space-y-3">
              ${diagnosisNotes.map(n => `
                <div class="p-3.5 rounded-xl border ${n.type === 'danger' ? 'bg-rose-950/30 border-rose-800/50' : n.type === 'neutral' ? 'bg-slate-900/60 border-slate-700' : 'bg-emerald-950/30 border-emerald-800/50'}">
                  <h4 class="text-xs font-black ${n.type === 'danger' ? 'text-rose-300' : n.type === 'neutral' ? 'text-slate-300' : 'text-emerald-300'} mb-1">${n.title}</h4>
                  <p class="text-xs text-slate-300 leading-relaxed">${n.desc}</p>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;
      } finally { siteHooks.run('renderSelectedGameReview', arguments); }
    };

    // 歷史賽事編輯面板
    // R63: the editor shows an unrecorded score as empty boxes (placeholder 「未記錄」), never as 0.
    function scoreShownInEditor(game, side) {
      if (!game || !game.finalScore || !isGameScoreRecorded(game)) return '';
      const v = Number(game.finalScore[side]);
      return Number.isFinite(v) ? String(v) : '';
    }
    function renderGameReviewEditor(game, container) {
      const { teamNames, guestNames } = getAllAvailablePlayerNames();
      const allPlayers = [...teamNames, ...guestNames];
      const defaultPitcher = game.pitcherName || '';

      const inningsHtml = (game.innings || []).map((inn, innIdx) => {
        const isOurBat = isInningOurBat(game.ourRole, inn.topBottom);
        const plays = inn.plateAppearances || [];
        const defEvents = inn.defensiveEvents || [];

        // 進攻打席列
        const playsRows = plays.map((p, playIdx) => `
          <tr class="hover:bg-slate-900 transition">
            <td class="p-2 text-center text-slate-500">${playIdx + 1}</td>
            <td class="p-2">
              <select id="edit_play_batter_${innIdx}_${playIdx}" class="bg-slate-900 border border-slate-700 text-white text-xs rounded px-2 py-1">
                ${allPlayers.map(pl => `<option value="${pl}" ${pl === p.batterName ? 'selected' : ''}>#${NAME_TO_JERSEY[pl] ?? ''} ${pl}</option>`).join('')}
              </select>
              <select id="edit_play_side_${innIdx}_${playIdx}" aria-label="打席打擊側" class="bg-slate-900 border border-slate-700 text-white text-xs rounded px-2 py-1 mt-1">
                ${[['','依球員設定'],['R','右打'],['L','左打']].map(([v,label]) => `<option value="${v}" ${v === (p.battingSide || '') ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </td>
            <td class="p-2 text-center">
              <select id="edit_play_res_${innIdx}_${playIdx}" class="bg-slate-900 border border-slate-700 text-amber-300 font-bold text-xs rounded px-2 py-1">
                ${['1H', '2H', '3H', 'HR', 'BB', 'K', '界外K', 'GO', 'FO', 'LO', 'SF', 'E', 'FC', 'DP', 'OUT'].map(r => `<option value="${r}" ${r === p.result ? 'selected' : ''}>${r === 'OUT' ? '跑者出局' : r}</option>`).join('')}
              </select>
            </td>
            <td class="p-2 text-center">
              <select id="edit_play_traj_${innIdx}_${playIdx}" class="bg-slate-900 border border-slate-700 text-slate-300 text-xs rounded px-2 py-1">
                ${['grounder', 'line', 'fly', ...(p.trajectory === 'popup' ? ['popup'] : []), 'none'].map(t => `<option value="${t}" ${t === p.trajectory ? 'selected' : ''}>${t}</option>`).join('')}
              </select>
            </td>
            <td class="p-2 text-center">
              <select id="edit_play_loc_${innIdx}_${playIdx}" class="bg-slate-900 border border-slate-700 text-sky-300 text-xs rounded px-2 py-1 font-bold">
                ${(FIELD_LOCATIONS.includes(p.location) ? '' : `<option value="${p.location || ''}" selected>— 無落點</option>`) + FIELD_LOCATIONS.map(loc => `<option value="${loc}" ${loc === p.location ? 'selected' : ''}>${loc}</option>`).join('')}
              </select>
            </td>
            <td class="p-2 text-center">
              <input type="number" id="edit_play_r_${innIdx}_${playIdx}" aria-label="這打席回來幾分" title="這打席回來幾分" value="${p.runsScored || 0}" min="0" max="4" class="w-12 bg-slate-900 border border-slate-700 text-center text-sky-400 font-bold rounded py-1 text-xs">
            </td>
            <td class="p-2 text-center">
              <button type="button" onclick="deletePlayFromReviewInning('${game.id}', ${innIdx}, ${playIdx})" class="text-rose-400 hover:text-rose-300 text-xs transition">🗑️ 刪除</button>
            </td>
          </tr>
        `).join('');

        // ★★★ 守備半局與投手投球事件列 ★★★
        const fixes = suggestPitcherFixes(defEvents);
        const defRows = defEvents.map((evt, defIdx) => {
          const curPitcher = evt.pitcher || defaultPitcher;
          const fix = fixes[defIdx];
          return `
            <tr class="hover:bg-slate-900 transition">
              <td class="p-2 text-center text-slate-500">${defIdx + 1}</td>
              <td class="p-2">
                <select id="edit_def_pitcher_${innIdx}_${defIdx}" class="bg-slate-900 border border-teal-700 text-teal-300 font-bold text-xs rounded px-2 py-1">
                  ${curPitcher ? '' : '<option value="" selected>— 未指定投手 —</option>'}
                  ${allPlayers.map(pl => `<option value="${pl}" ${pl === curPitcher ? 'selected' : ''}>#${NAME_TO_JERSEY[pl] ?? ''} ${pl}</option>`).join('')}
                </select>
                ${fix ? `<button type="button" data-pitcher-fix="${innIdx}_${defIdx}" data-fix-pitcher="${escHtml(fix.pitcher)}" class="block mt-1 text-[11px] text-amber-300 hover:text-amber-200">↺ 投手可能誤填為 ${escHtml(fix.wrong)}：改回 ${escHtml(fix.pitcher)}</button>` : ''}
              </td>
              <td class="p-2 text-center">
                <select id="edit_def_type_${innIdx}_${defIdx}" onchange="syncDefenseOutsInput(${innIdx}, ${defIdx}, this.value)" class="bg-slate-900 border border-slate-700 text-amber-300 font-bold text-xs rounded px-2 py-1">
                  <option value="GO" ${evt.type === 'GO' ? 'selected' : ''}>🟢 滾地刺殺 (+1 Out)</option>
                  <option value="FO" ${evt.type === 'FO' ? 'selected' : ''}>🔵 飛球接殺 (+1 Out)</option>
                  <option value="K" ${evt.type === 'K' ? 'selected' : ''}>🔴 揮空三振 (+1 Out)</option>
                  <option value="界外K" ${evt.type === '界外K' ? 'selected' : ''}>🛑 界外三振 (+1 Out)</option>
                  <option value="DP" ${evt.type === 'DP' ? 'selected' : ''}>🟣 雙殺完成 (+2 Out)</option>
                  <option value="RUNNER_OUT" ${evt.type === 'RUNNER_OUT' ? 'selected' : ''}>🟣 跑者出局 (+1 Out)</option>
                  <option value="BB" ${evt.type === 'BB' ? 'selected' : ''}>🟡 保送 (BB)</option>
                  <option value="HIT" ${evt.type === 'HIT' ? 'selected' : ''}>🟠 被擊出安打 (Hit)</option>
                  <option value="E" ${evt.type === 'E' ? 'selected' : ''}>🔷 我方失誤上壘 (E)</option>
                  <option value="RUN" ${evt.type === 'RUN' ? 'selected' : ''}>💥 對方得分 (Run)</option>
                </select>
              </td>
              <td class="p-2 text-center">
                <input type="number" id="edit_def_outs_${innIdx}_${defIdx}" value="${evt.outsAdded ?? defaultOutsForDefenseEvent(evt.type)}" min="0" max="3" class="w-12 bg-slate-900 border border-slate-700 text-center text-emerald-400 font-bold rounded py-1 text-xs">
              </td>
              <td class="p-2 text-center">
                <input type="number" id="edit_def_runs_${innIdx}_${defIdx}" value="${evt.runs ?? 0}" min="0" max="4" class="w-12 bg-slate-900 border border-slate-700 text-center text-rose-400 font-bold rounded py-1 text-xs">
              </td>
              <td class="p-2">
                <input type="text" id="edit_def_desc_${innIdx}_${defIdx}" value="${evt.desc || ''}" placeholder="事件備註說明" class="w-full bg-slate-900 border border-slate-700 text-slate-300 rounded px-2 py-1 text-xs">
              </td>
              <td class="p-2 text-center">
                <button type="button" onclick="deleteDefenseEventFromReviewInning('${game.id}', ${innIdx}, ${defIdx})" class="text-rose-400 hover:text-rose-300 text-xs transition">🗑️ 刪除</button>
              </td>
            </tr>
          `;
        }).join('');

        return `
          <div class="bg-slate-900/60 p-4 rounded-xl border border-slate-800 space-y-3">
            <div class="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span class="text-xs font-bold ${isOurBat ? 'text-amber-300' : 'text-teal-300'} font-mono flex items-center gap-1.5">
                <span>${isOurBat ? '⚾' : '🛡️'}</span>
                第 ${inn.inningNum} 局 ${inn.topBottom === 'top' ? '上半' : '下半'} (${isOurBat ? '我方進攻' : '我方守備'}) - ${isOurBat ? '我方得分' : '對手得分'}：${inn.runs || 0}
              </span>
              ${isOurBat ? `
                <button type="button" onclick="addPlayToReviewInning('${game.id}', ${innIdx})" class="text-xs text-sky-400 hover:text-sky-300 bg-slate-800 px-2.5 py-1 rounded transition border border-slate-700">+ 新增打席</button>
              ` : `
                <button type="button" onclick="addDefenseEventToReviewInning('${game.id}', ${innIdx})" class="text-xs text-teal-400 hover:text-teal-300 bg-teal-950/60 border border-teal-700/70 px-2.5 py-1 rounded transition font-bold flex items-center gap-1">
                  <span>+ 新增投手/守備事件</span>
                </button>
              `}
            </div>

            ${isOurBat ? `
              <div class="overflow-x-auto rounded-lg border border-slate-800">
                <table class="w-full text-left text-xs whitespace-nowrap font-mono">
                  <thead class="bg-slate-950 text-slate-400">
                    <tr>
                      <th class="p-2 text-center w-10">序號</th>
                      <th class="p-2">打者</th>
                      <th class="p-2 text-center">打擊結果</th>
                      <th class="p-2 text-center">球型</th>
                      <th class="p-2 text-center">落點</th>
                      <th class="p-2 text-center">這打席回來幾分</th>
                      <th class="p-2 text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800">
                    ${playsRows || '<tr><td colspan="8" class="p-4 text-center text-slate-500">本局無打席</td></tr>'}
                  </tbody>
                </table>
              </div>
            ` : `
              <!-- 我方守備半局投手數據與事件編輯表 -->
              <div class="overflow-x-auto rounded-lg border border-slate-800">
                <table class="w-full text-left text-xs whitespace-nowrap font-mono">
                  <thead class="bg-slate-950 text-slate-400">
                    <tr>
                      <th class="p-2 text-center w-10">序號</th>
                      <th class="p-2 text-teal-300">登板投手</th>
                      <th class="p-2 text-center">事件類別</th>
                      <th class="p-2 text-center">增加出局</th>
                      <th class="p-2 text-center">失分</th>
                      <th class="p-2">實況描述</th>
                      <th class="p-2 text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800">
                    ${defRows || '<tr><td colspan="7" class="p-4 text-center text-slate-500">本半局尚無守備事件，請點擊右上角「+ 新增投手/守備事件」補登</td></tr>'}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `;
      }).join('');

      container.innerHTML = `
        <div class="bg-slate-950 p-4 sm:p-6 rounded-2xl border border-amber-500/60 space-y-6 shadow-2xl">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h3 class="text-sm sm:text-base font-black text-amber-300 flex items-center gap-2">
                <span>✏️</span> 編輯歷史賽事資訊、打席與投手守備數據
              </h3>
              <p class="text-xs text-slate-400 font-mono mt-0.5">修改賽事比分、打席與投手守備事件，儲存時將自動同步至雲端並即時重算打者與投手賽伯計量指標</p>
            </div>
            <button type="button" onclick="toggleEditCurrentReviewGame()" class="text-slate-400 hover:text-white text-xs px-2.5 py-1 rounded border border-slate-700 bg-slate-900 transition">✕ 取消</button>
          </div>

          <!-- 比賽基本資料編輯表單 (新增本場先發登板投手選取) -->
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 bg-slate-900/40 p-3.5 rounded-xl border border-slate-800 text-xs">
            <div>
              <label class="block text-slate-400 mb-1">對手隊伍：</label>
              <input type="text" id="editGameOpponent" value="${game.opponent}" class="w-full bg-slate-900 border border-slate-700 text-white rounded px-2.5 py-1.5 font-bold">
            </div>
            <div>
              <label class="block text-slate-400 mb-1">比賽日期：</label>
              <input type="date" id="editGameDate" value="${game.date}" class="w-full bg-slate-900 border border-slate-700 text-white rounded px-2.5 py-1.5 font-mono">
            </div>
            <div>
              <label class="block text-slate-400 mb-1">盃賽標籤：</label>
              <input type="text" id="editGameTag" value="${game.tag || '聯賽'}" class="w-full bg-slate-900 border border-slate-700 text-white rounded px-2.5 py-1.5">
            </div>
            <div>
              <label class="block text-teal-300 font-bold mb-1">先發登板投手：</label>
              <select id="editGamePitcher" class="w-full bg-slate-900 border border-teal-700 text-teal-300 font-bold rounded px-2.5 py-1.5 font-mono">
                ${game.pitcherName ? '' : '<option value="" selected>— 未記錄 —</option>'}
                ${allPlayers.map(pl => `<option value="${pl}" ${pl === game.pitcherName ? 'selected' : ''}>#${NAME_TO_JERSEY[pl] ?? ''} ${pl}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-slate-400 mb-1">淡江得分：</label>
              <input type="number" id="editGameScoreUs" value="${scoreShownInEditor(game, 'us')}" placeholder="未記錄" min="0" class="w-full bg-slate-900 border border-slate-700 text-amber-400 font-bold rounded px-2.5 py-1.5 font-mono">
            </div>
            <div>
              <label class="block text-slate-400 mb-1">對手得分：</label>
              <input type="number" id="editGameScoreOpp" value="${scoreShownInEditor(game, 'opp')}" placeholder="未記錄" min="0" class="w-full bg-slate-900 border border-slate-700 text-rose-400 font-bold rounded px-2.5 py-1.5 font-mono">
            </div>
          </div>

          <!-- 逐局打席與守備投手事件編輯清單 -->
          <div class="space-y-4">
            <h4 class="text-xs font-bold text-slate-200">逐局攻守事件與投手數據調整：</h4>
            ${inningsHtml}
          </div>

          <!-- 儲存與送出按鈕 -->
          <div class="pt-3 border-t border-slate-800 flex items-center justify-end space-x-3">
            <button type="button" onclick="toggleEditCurrentReviewGame()" class="px-4 py-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-300 text-xs font-medium hover:bg-slate-800 transition">取消返回</button>
            <button type="button" onclick="saveEditedReviewGame('${game.id}')" class="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950 text-xs font-black transition shadow-lg flex items-center gap-1.5">
              <span>💾</span> 儲存修改並同步至雲端 (自動更新全隊攻守與投手數據)
            </button>
          </div>
        </div>
      `;
    }

    // 覆盤編輯切換守備事件類別時，出局數改成該類別的預設值（例如滾地刺殺改成保送後出局歸 0、改成雙殺為 2），仍可再手動調整。
    window.syncDefenseOutsInput = function(innIdx, defIdx, type) {
      const input = document.getElementById(`edit_def_outs_${innIdx}_${defIdx}`);
      if (input) input.value = defaultOutsForDefenseEvent(type);
    };

    window.addPlayToReviewInning = function(gameId, innIdx) {
      const game = allGames.find(g => g.id === gameId);
      if (!game || !game.innings[innIdx]) return;
      if (isEditingReviewGame) applyReviewFormToGame(game);

      const inn = game.innings[innIdx];
      inn.plateAppearances = inn.plateAppearances || [];
      const defaultBatter = game.lineup[0] || '廖仲毅';
      inn.plateAppearances.push({
        playId: 'play_' + Date.now(),
        batterName: defaultBatter,
        slot: 1,
        result: '1H',
        trajectory: 'line',
        location: 'LF', // 接球守位；不附落點座標（覆盤補登不是實際量測的擊球位置，不畫進噴流圖）
        runsScored: 0,
        outsAdded: 0,
        outsAtEnd: 0,
        desc: `${defaultBatter} 擊出一壘安打`
      });

      renderSelectedGameReview(gameId);
      showToast('已新增打席，請調整打者與結果後儲存');
    };

    window.deletePlayFromReviewInning = function(gameId, innIdx, playIdx) {
      const game = allGames.find(g => g.id === gameId);
      if (!game || !game.innings[innIdx] || !game.innings[innIdx].plateAppearances) return;
      if (isEditingReviewGame) applyReviewFormToGame(game);

      game.innings[innIdx].plateAppearances.splice(playIdx, 1);
      renderSelectedGameReview(gameId);
      showToast('已移除該打席');
    };

    window.addDefenseEventToReviewInning = function(gameId, innIdx) {
      const game = allGames.find(g => g.id === gameId);
      if (!game || !game.innings[innIdx]) return;
      if (isEditingReviewGame) applyReviewFormToGame(game);

      const inn = game.innings[innIdx];
      inn.defensiveEvents = inn.defensiveEvents || [];
      const defaultP = game.pitcherName || '';
      inn.defensiveEvents.push({
        id: 'def_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        pitcher: defaultP,
        type: 'GO',
        runs: 0,
        outsAdded: 1,
        outsAtEnd: 1,
        desc: '內野滾地刺殺 (+1 出局)'
      });

      renderSelectedGameReview(gameId);
      showToast('已新增守備/投球事件，請調整投手與結果後儲存');
    };

    window.deleteDefenseEventFromReviewInning = function(gameId, innIdx, defIdx) {
      const game = allGames.find(g => g.id === gameId);
      if (!game || !game.innings[innIdx] || !game.innings[innIdx].defensiveEvents) return;
      if (isEditingReviewGame) applyReviewFormToGame(game);

      game.innings[innIdx].defensiveEvents.splice(defIdx, 1);
      renderSelectedGameReview(gameId);
      showToast('已移除該守備事件');
    };

    const FIELD_LOCATIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'];
    // Copies everything typed in the review editor into the game object (also used before adding or deleting a row,
    // so re-rendering the form does not throw away values not yet saved).
    // 守備事件的投手欄若只在單一出局事件出現別的名字（前後都是同一位投手），多半是記錄時誤把投手選單換成接到球的人（2026/10/31）。
    // 一個名字算是投手：出現在只有投手會有的事件（安打、保送、失分、三振），或連續兩個事件都是他。
    function suggestPitcherFixes(events) {
      const OUTS = ['GO', 'FO', 'DP', 'RUNNER_OUT'];
      const pitches = (e, i) => !OUTS.includes(e.type) || (events[i + 1] && events[i + 1].pitcher === e.pitcher);
      let current = '';
      for (let i = 0; i < events.length && !current; i++) if (events[i].pitcher && pitches(events[i], i)) current = events[i].pitcher;
      const fixes = {};
      events.forEach((e, i) => {
        if (!e.pitcher || !current || e.pitcher === current) return;
        if (pitches(e, i)) { current = e.pitcher; return; } // a real pitching change
        fixes[i] = {pitcher: current, wrong: e.pitcher};
      });
      return fixes;
    }
    window.suggestPitcherFixes = suggestPitcherFixes;
    // 點「投手可能誤填」：只改表單，按儲存才寫入。
    document.addEventListener('click', event => {
      const btn = event.target.closest('[data-pitcher-fix]');
      if (!btn) return;
      const p = document.getElementById(`edit_def_pitcher_${btn.dataset.pitcherFix}`);
      if (p) p.value = btn.dataset.fixPitcher;
      btn.textContent = '✓ 已改好，記得按儲存';
      btn.disabled = true;
    });
    function applyReviewFormToGame(game) {
      const oppInput = document.getElementById('editGameOpponent');
      const dateInput = document.getElementById('editGameDate');
      const tagInput = document.getElementById('editGameTag');
      const scoreUsInput = document.getElementById('editGameScoreUs');
      const scoreOppInput = document.getElementById('editGameScoreOpp');
      const pitcherInput = document.getElementById('editGamePitcher');

      if (oppInput) game.opponent = oppInput.value.trim();
      if (dateInput) game.date = dateInput.value;
      if (tagInput) game.tag = tagInput.value.trim();
      if (pitcherInput) game.pitcherName = pitcherInput.value;
      if (scoreUsInput || scoreOppInput) {
        // R63: the score is marked as entered (scoreTracked) only when the user typed or changed it here,
        // so saving other fields never turns an unrecorded 0:0 into a real score.
        // An unrecorded score is shown as empty boxes; typing into both (0:0 included) records it.
        const before = game.finalScore || { us: 0, opp: 0 };
        const typed = el => !!el && String(el.value).trim() !== '';
        const us = typed(scoreUsInput) ? (parseInt(scoreUsInput.value, 10) || 0) : (Number(before.us) || 0);
        const opp = typed(scoreOppInput) ? (parseInt(scoreOppInput.value, 10) || 0) : (Number(before.opp) || 0);
        const changed = !game.finalScore || us !== Number(before.us) || opp !== Number(before.opp);
        if (typed(scoreUsInput) || typed(scoreOppInput) || game.finalScore) game.finalScore = { ...(game.finalScore || {}), us, opp };
        if ((changed && (us > 0 || opp > 0)) || (typed(scoreUsInput) && typed(scoreOppInput) && !isGameScoreRecorded(game))) game.scoreTracked = true;
      }

      // 讀取每個打席與守備事件的修改值
      (game.innings || []).forEach((inn, innIdx) => {
        const isOurBat = isInningOurBat(game.ourRole, inn.topBottom);

        if (isOurBat) {
          (inn.plateAppearances || []).forEach((p, playIdx) => {
            const bSel = document.getElementById(`edit_play_batter_${innIdx}_${playIdx}`);
            const sideSel = document.getElementById(`edit_play_side_${innIdx}_${playIdx}`);
            const rSel = document.getElementById(`edit_play_res_${innIdx}_${playIdx}`);
            const tSel = document.getElementById(`edit_play_traj_${innIdx}_${playIdx}`);
            const lSel = document.getElementById(`edit_play_loc_${innIdx}_${playIdx}`);
            const rInput = document.getElementById(`edit_play_r_${innIdx}_${playIdx}`);

            if (bSel) p.batterName = bSel.value;
            if (sideSel) { if (['R','L'].includes(sideSel.value)) p.battingSide = sideSel.value; else delete p.battingSide; }
            if (rSel) p.result = rSel.value;
            if (tSel) p.trajectory = tSel.value;
            if (lSel && lSel.value) p.location = lSel.value; // the no-location option keeps the original value
            if (rInput) p.runsScored = parseInt(rInput.value, 10) || 0;
          });
          inn.runs = (inn.plateAppearances || []).reduce((acc, cur) => acc + (cur.runsScored || 0), 0);
          inn.hits = (inn.plateAppearances || []).filter(cur => ['1H', '2H', '3H', 'HR'].includes(cur.result)).length;
        } else {
          // ★★★ 讀取守備與投手投球事件修改 ★★★
          (inn.defensiveEvents || []).forEach((evt, defIdx) => {
            const pSel = document.getElementById(`edit_def_pitcher_${innIdx}_${defIdx}`);
            const tSel = document.getElementById(`edit_def_type_${innIdx}_${defIdx}`);
            const oInput = document.getElementById(`edit_def_outs_${innIdx}_${defIdx}`);
            const rInput = document.getElementById(`edit_def_runs_${innIdx}_${defIdx}`);
            const dInput = document.getElementById(`edit_def_desc_${innIdx}_${defIdx}`);

            if (pSel) evt.pitcher = pSel.value;
            if (tSel) evt.type = tSel.value;
            if (oInput) evt.outsAdded = parseInt(oInput.value, 10) || 0;
            if (rInput) evt.runs = parseInt(rInput.value, 10) || 0;
            if (dInput) evt.desc = dInput.value.trim();
          });
          inn.runs = (inn.defensiveEvents || []).reduce((acc, cur) => acc + (cur.runs || 0), 0);
          inn.hits = (inn.defensiveEvents || []).filter(cur => cur.type === 'HIT').length; // PO-120: E is not a hit
        }
      });
    }

    // WO-25 item 12 (PK20): the same two blocks as the v2 scorebook's recBlock, for the review editor. Per half-inning,
    // outs are only the sum of the saved outsAdded: a DP (or our SF) after 2 outs, or more than 3 outs in the half, is a
    // problem. Only problems the edit adds are blocked, so an old game that already had one can still be edited.
    function reviewOutsProblems(game) {
      const out = [];
      (game && game.innings || []).forEach(inn => {
        const ourBat = isInningOurBat(game.ourRole, inn.topBottom);
        const list = (ourBat ? inn.plateAppearances : inn.defensiveEvents) || [];
        const half = `${inn.inningNum} 局${inn.topBottom === 'top' ? '上' : '下'}`;
        let outs = 0;
        list.forEach((item, i) => {
          const code = ourBat ? item.result : item.type;
          if (outs >= 2 && (code === 'DP' || (ourBat && code === 'SF'))) out.push(`${half}第 ${i + 1} 筆：之前已 2 出局，不能記${code === 'DP' ? '雙殺' : '高飛犧牲打'}`);
          outs += Number(item.outsAdded) || 0;
        });
        if (outs > 3) out.push(`${half}：這樣改會讓這半局超過 3 出局`);
      });
      return out;
    }

    window.saveEditedReviewGame = async function(gameId) {
      const game = allGames.find(g => g.id === gameId);
      if (!game) return;
      const typed = ['editGameOpponent', 'editGameTag'].map(id => document.getElementById(id)?.value || '')
        .concat([...document.querySelectorAll('[id^="edit_def_desc_"]')].map(input => input.value));
      if (rejectUnsafeText(...typed)) return;

      // PK20: try the edit on a copy first; nothing is changed or uploaded when it adds an out problem.
      const draft = JSON.parse(JSON.stringify(game));
      applyReviewFormToGame(draft);
      const before = new Set(reviewOutsProblems(game));
      const added = reviewOutsProblems(draft).filter(p => !before.has(p));
      if (added.length) { showToast(`沒有儲存：${added[0]}`, 'error'); return; }

      applyReviewFormToGame(game);

      localCache.set('rebas_all_games', JSON.stringify(allGames));
      const gamesSynced = await commitGamesToGitHub(allGames, `修改賽事紀錄(含投手數據): ${game.date} vs ${game.opponent}`);

      // 重新計算並自動綁定更新全隊打擊與投手賽伯計量。賽事上傳失敗就不送日誌（雲端會留下和賽事對不上的日誌），日誌改存成本機草稿。
      syncAllGamesToTeamLogs();
      const logsSynced = gamesSynced ? await commitLogsToGitHub(allLogs, `連動更新賽事日誌: ${game.date} vs ${game.opponent}`) : (stagePendingChanges(DATA_FILE_PATH, allLogs), false);
      // Once the cloud holds this version, cancelling must not roll back past it.
      if (gamesSynced && reviewEditSnapshot && reviewEditSnapshot.id === game.id) reviewEditSnapshot.json = JSON.stringify(game);
      if (!gamesSynced || !logsSynced) {
        showSyncResult(false, '', gamesSynced ? '修改資料尚未完整同步；已保留本機變更，請再次點擊儲存重試。' : '修改資料尚未完整同步：賽事上傳失敗，日誌也先不送出；已保留本機變更，請再次點擊儲存重試。');
        return;
      }

      reviewEditSnapshot = null;
      isEditingReviewGame = false;
      renderAll();
      renderGameReview();
      showToast('💾 賽事、打擊與投手數據修改已儲存！全系統已完全自動同步更新！');
    };

    function renderSprayChartStudio() {
      const select = document.getElementById('sprayPlayerSelect');
      const container = document.getElementById('sprayPointsContainer');
      const metricsContainer = document.getElementById('sprayMetricsContainer');
      const tooltip = document.getElementById('sprayPointTooltip');

      if (!select || !container || !metricsContainer) return;

      const allPlayerNames = Object.values(JERSEY_TO_NAME);
      // 每次依目前正式隊員名單重建，保留原本選的人（新建檔的隊員也會出現）。
      const keepPlayer = select.value || 'all';
      select.innerHTML = `
          <option value="all">全隊所有擊球落點 (綜合)</option>
          ${allPlayerNames.map(n => `<option value="${escHtml(n)}">#${escHtml(NAME_TO_JERSEY[n] ?? '')} ${escHtml(n)}</option>`).join('')}
        `;
      select.value = allPlayerNames.includes(keepPlayer) ? keepPlayer : 'all';

      selectedSprayPlayer = select.value || 'all';

      // 提取符合條件的落點事件
      const points = [];
      allGames.forEach(game => {
        if (isSprayChartArchived(game)) return;
        if (!isGameInDateRange(game)) return;
        game.innings.forEach(inn => {
          inn.plateAppearances.forEach(pa => {
            if (selectedSprayPlayer !== 'all' && pa.batterName !== selectedSprayPlayer) return;
            if (!Number.isFinite(pa.x) || !Number.isFinite(pa.y) || StatsCore.untappedSpot(pa) || pa.trajectory === 'none' || isRunnerOutPlay(pa)) return;

            const isHit = ['1H', '2H', '3H', 'HR'].includes(pa.result);
            const isExtra = ['2H', '3H', 'HR'].includes(pa.result);
            const isOut = !isHit && pa.result !== 'BB';

            if (currentSprayFilter === 'hits' && !isHit) return;
            if (currentSprayFilter === 'extra' && !isExtra) return;
            if (currentSprayFilter === 'outs' && !isOut) return;

            points.push({ ...pa, gameDate: game.date, opponent: game.opponent, inningNum: inn.inningNum });
          });
        });
      });

      // 繪製落點圓點
      container.innerHTML = sprayDotsSvg(points, { scale: 0.9, opacity: 0.85, tooltipId: 'sprayPointTooltip' });

      // 計算 5 大方向與球型統計
      const totalBatted = points.length;
      const directionStats = PlayerHealth.summarize(points,PlayerHealthStore.data());
      let {pull:pullCount,cent:centerCount,oppo:oppoCount} = directionStats;
      let gbCount = 0, fbCount = 0, ldCount = 0, popCount = 0;

      points.forEach(p => {

        if (p.trajectory === 'grounder') gbCount++;
        else if (p.trajectory === 'fly') fbCount++;
        else if (p.trajectory === 'line') ldCount++;
        else if (p.trajectory === 'popup') popCount++;
      });

      const pullPct = totalBatted > 0 ? (pullCount / (directionStats.known || 1) * 100).toFixed(1) : '0.0';
      const centerPct = totalBatted > 0 ? (centerCount / (directionStats.known || 1) * 100).toFixed(1) : '0.0';
      const oppoPct = totalBatted > 0 ? (oppoCount / (directionStats.known || 1) * 100).toFixed(1) : '0.0';
      const gbPct = totalBatted > 0 ? (gbCount / totalBatted * 100).toFixed(1) : '0.0';
      const fbPct = totalBatted > 0 ? (fbCount / totalBatted * 100).toFixed(1) : '0.0';
      const goAo = fbCount > 0 ? (gbCount / fbCount).toFixed(2) : '無資料'; // WO-25 item 10 (C09): no fly outs → no ratio (the counts stay below)

      metricsContainer.innerHTML = `
        <div class="flex items-center justify-between border-b border-slate-800 pb-2">
          <span class="text-xs font-bold text-amber-300 font-mono">噴流擊球型態與落點分析</span>
          <span class="text-[11px] font-mono text-slate-400">總有效樣本: ${totalBatted} 球</span>
        </div>
        <!-- WO-28 G3 (D-10, NUMBER_INVENTORY 262/263): one game never reaches the share thresholds (rateBip / typeBip), so
             this panel lists counts only; 「—」 became 「無資料」. -->
        <div class="grid grid-cols-2 gap-3 text-xs" data-review-spray-counts>
          <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
            <span class="text-slate-400 text-[10px] block">拉打</span>
            <span class="text-amber-400 font-mono font-black text-lg block">${directionStats.known ? `${pullCount} 球` : '無資料'}</span>
            <span class="text-[9px] text-slate-500">依本打席打擊側判定拉打方向</span>
          </div>
          <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
            <span class="text-slate-400 text-[10px] block">中間</span>
            <span class="text-sky-400 font-mono font-black text-lg block">${directionStats.known ? `${centerCount} 球` : '無資料'}</span>
            <span class="text-[9px] text-slate-500">二游中路 / 中外野</span>
          </div>
          <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
            <span class="text-slate-400 text-[10px] block">推打</span>
            <span class="text-emerald-400 font-mono font-black text-lg block">${directionStats.known ? `${oppoCount} 球` : '無資料'}</span>
            <span class="text-[9px] text-slate-500">依本打席打擊側判定反方向</span>
          </div>
          <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
            <span class="text-slate-400 text-[10px] block">滾地／飛球</span>
            <span class="text-purple-400 font-mono font-black text-lg block" data-review-gbfb>滾地 ${gbCount}、飛球 ${fbCount}</span>
            <span class="text-[9px] text-slate-500">比例要累積更多球才看（單場不寫）</span>
          </div>
        </div>
        <div class="p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-[11px] text-slate-300 leading-relaxed">
          <span class="font-bold text-amber-300">💡 慢壘球探實戰解讀：</span>
            ${PlayerHealth.tendencyText(directionStats)} ${PlayerHealth.sampleText(directionStats)}
        </div>
      `;
    }


    window.setSprayFilter = function(filterType) {
      currentSprayFilter = filterType;
      ['all', 'hits', 'extra', 'outs'].forEach(t => {
        const btn = document.getElementById(`spray_btn_${t}`);
        if (btn) btn.setAttribute('aria-pressed', String(t === filterType)); // PO-317: a segmented row, only the chosen one wears the lens
      });
      renderSprayChartStudio();
    };


    // 立即從 localStorage 或 baseline 載入快取，0 毫秒極速呈現完整數據，絕不白屏或卡在「連線中...」
    try {
      const cached = localCache.get('rebas_logs');
      if (cached) {
        let parsed = sanitizeLoadedData(JSON.parse(cached));
        // 僅在記憶體中清理 log_game_ 與 log_auto_，讓下方 syncAllGamesToTeamLogs 重新從場記庫合成，絕不覆蓋或抹除手動登記日誌！
        allLogs = parsed.filter(l => l && l.id && !l.id.startsWith('log_game_') && !l.id.startsWith('log_auto_'));
      }
    } catch(e) {}
    try {
      const cachedGames = localCache.get('rebas_all_games');
      if (cachedGames) {
        let pGames = sanitizeLoadedData(JSON.parse(cachedGames));
        allGames = window.allGames = pGames.filter(g => !isSimulatedGame(g));
      }
    } catch(e) {}

    // KI-FIRST-PARTIAL: nothing stored on this device yet, so the pages are drawn from the built-in 2025 summary until the
    // cloud answers. Those numbers are not the team's numbers: html.fl-first-data keeps them covered (ui-simple.css).
    const firstData = window.flFirstData = on => document.documentElement.classList.toggle('fl-first-data', on);
    if (!allLogs || allLogs.length === 0) {
      allLogs = window.allLogs = JSON.parse(JSON.stringify(baseline2025Logs));
      firstData(!allGames || !allGames.length);
    }
    syncAllGamesToTeamLogs();
    syncJerseyMaps();
    if (allLogs.length > 0 && !selectedPlayerName) {
      selectedPlayerName = allLogs[0].name;
    }
    updateDhRuleButtons();
    renderAll();
    // Cache outgrew localStorage: apply the IndexedDB copy once read (cloud loads await the same promise, then apply on top).
    localCache.ready.then(({changed}) => {
      if (!changed) return;
      try {
        const logs = sanitizeLoadedData(JSON.parse(localCache.get('rebas_logs')) || []);
        const manual = logs.filter(l => l && l.id && !l.id.startsWith('log_game_') && !l.id.startsWith('log_auto_'));
        if (manual.length) allLogs = window.allLogs = manual;
      } catch (e) { /* invalid cache */ }
      try { allGames = window.allGames = sanitizeLoadedData(JSON.parse(localCache.get('rebas_all_games')) || []).filter(g => !isSimulatedGame(g)); } catch (e) { /* invalid cache */ }
      playerAvatars = readStoredJson('rebas_player_avatars', null) || playerAvatars;
      syncAllGamesToTeamLogs();
      syncJerseyMaps();
      renderAll();
      if (allGames.length) firstData(false);
    });

    // 背景迅速並行同步 GitHub (最多 3.5 秒超時保護)
    loadLogsFromGitHub();
  
