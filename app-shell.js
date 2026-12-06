// app-shell.js：通知 toast、對話框、換人、切頁（switchMainTab／renderPage）、守備排名 modal。由 index.html 依序載入（第 1／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
    function syncJerseyMaps() {
      JERSEY_TO_NAME = { ...DEFAULT_JERSEY_MAP };
      allLogs.forEach(l => {
        if (l.jersey !== null && l.jersey !== undefined && l.jersey !== '' && Number.isFinite(Number(l.jersey)) && Number(l.jersey) >= 0 && l.name && isOfficialTeamPlayer(l.name)) {
          JERSEY_TO_NAME[Number(l.jersey)] = l.name;
        }
      });
      // 確保支援與臨時選手絕不列入正式隊員背號名冊 JERSEY_TO_NAME
      (guestPlayers || []).forEach(g => {
        if (g && g.name && !isOfficialTeamPlayer(g.name)) {
          Object.keys(JERSEY_TO_NAME).forEach(k => {
            if (JERSEY_TO_NAME[k] === g.name) delete JERSEY_TO_NAME[k];
          });
        }
      });
      // 額外確保：任何非正式隊員絕不留在 JERSEY_TO_NAME
      Object.keys(JERSEY_TO_NAME).forEach(k => {
        if (isGuestPlayerName(JERSEY_TO_NAME[k])) {
          delete JERSEY_TO_NAME[k];
        }
      });
      NAME_TO_JERSEY = Object.fromEntries(
        Object.entries(JERSEY_TO_NAME).map(([k, v]) => [v, Number(k)])
      );
      // NAME_TO_JERSEY 僅供查詢背號用，支援選手可以查找背號
      (guestPlayers || []).forEach(g => {
        if (g && g.name && !isOfficialTeamPlayer(g.name)) {
          NAME_TO_JERSEY[g.name] = g.jersey !== undefined ? Number(g.jersey) : 0;
        }
      });
      window.JERSEY_TO_NAME = JERSEY_TO_NAME;
      window.NAME_TO_JERSEY = NAME_TO_JERSEY;
    }


    let allLogs = window.allLogs = [];
    // Several paths reassign only the local binding; keep window.allGames / window.allLogs live so stats never read a stale copy.
    Object.defineProperty(window, 'allGames', { get: () => allGames, set: value => { allGames = value; }, configurable: true });
    Object.defineProperty(window, 'allLogs', { get: () => allLogs, set: value => { allLogs = value; }, configurable: true });

    // 全域 Toast 輕量通知提示組件 (解決點擊無反應與回饋缺失問題)
    function showToast(msg, type = 'info') {
      let toastContainer = document.getElementById('globalToastContainer');
      if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.id = 'globalToastContainer';
        toastContainer.className = 'fixed bottom-5 right-5 z-50 flex flex-col space-y-2 pointer-events-none max-w-sm';
        document.body.appendChild(toastContainer);
      }
      const toast = document.createElement('div');
      const isErr = type === 'error' || (typeof msg === 'string' && (msg.includes('失敗') || msg.includes('錯誤')));
      toast.className = `pointer-events-auto px-4 py-2.5 rounded-xl border shadow-2xl text-xs font-bold transition-all duration-300 transform translate-y-2 opacity-0 flex items-center space-x-2 ${
        isErr 
          ? 'bg-rose-950/90 border-rose-600 text-rose-200' 
          : 'bg-slate-900/95 border-amber-500/70 text-amber-200'
      }`;
      // 純文字：訊息含姓名或符號時也不會被當成網頁標記。
      const text = document.createElement('span');
      text.textContent = msg;
      text.style.whiteSpace = 'pre-line';
      toast.append(text);
      toastContainer.appendChild(toast);
      requestAnimationFrame(() => {
        toast.classList.remove('translate-y-2', 'opacity-0');
        toast.classList.add('translate-y-0', 'opacity-100');
      });
      setTimeout(() => {
        toast.classList.remove('translate-y-0', 'opacity-100');
        toast.classList.add('translate-y-2', 'opacity-0');
        setTimeout(() => toast.remove(), 300);
      }, isErr ? 6000 : 3000); // 錯誤訊息取代原本會擋住畫面的 alert，停留久一點
    }

    function showSyncResult(success, successMessage, failureMessage = '雲端同步失敗；本機變更尚未完整同步，請稍後重試。') {
      if (success) {
        showToast(successMessage);
      } else {
        setStatusBadge('[寫入失敗] 雲端尚未完整同步，請重試', 'error');
        showToast(failureMessage, 'error');
      }
      return success;
    }

    // 頁面內的輸入視窗：取代瀏覽器的 prompt（手機上要連按兩次），一次填完所有欄位。回傳各欄位文字，取消（按鈕、背景、Esc）為 null。
    function askFormDialog({ title, note = '', fields, submitLabel = '確定' }) {
      return new Promise(resolve => {
        document.getElementById('uiFormDialog')?.remove();
        const dialog = document.createElement('div');
        dialog.id = 'uiFormDialog';
        dialog.className = 'fixed inset-0 z-[95] bg-black/80 flex items-center justify-center p-4';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-label', title);
        dialog.innerHTML = `
          <form class="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-sm space-y-3 shadow-2xl">
            <h3 class="text-sm font-black text-white">${escHtml(title)}</h3>
            ${note ? `<p class="text-[11px] text-slate-400 leading-relaxed">${escHtml(note)}</p>` : ''}
            ${fields.map((field, index) => `
              <label class="block text-xs text-slate-300 space-y-1">
                <span>${escHtml(field.label)}</span>
                <input data-dialog-field="${index}" type="${field.type || 'text'}" value="${escHtml(field.value ?? '')}" placeholder="${escHtml(field.placeholder || '')}"
                  ${field.maxLength ? `maxlength="${field.maxLength}"` : ''} ${field.required ? 'required' : ''}
                  class="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-white focus:outline-none focus:border-sky-500">
              </label>`).join('')}
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" data-dialog-cancel class="bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-xs">取消</button>
              <button type="submit" class="bg-sky-600 hover:bg-sky-500 text-white font-bold px-4 py-2 rounded-lg text-xs">${escHtml(submitLabel)}</button>
            </div>
          </form>`;
        const finish = values => {
          dialog.remove();
          document.removeEventListener('keydown', onKey, true);
          resolve(values);
        };
        const onKey = event => {
          if (event.key !== 'Escape') return;
          event.stopPropagation(); // only this dialog closes, not the window under it
          finish(null);
        };
        dialog.querySelector('form').addEventListener('submit', event => {
          event.preventDefault();
          finish(fields.map((field, index) => dialog.querySelector(`[data-dialog-field="${index}"]`).value.trim()));
        });
        dialog.querySelector('[data-dialog-cancel]').addEventListener('click', () => finish(null));
        dialog.addEventListener('click', event => { if (event.target === dialog) finish(null); });
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(dialog);
        dialog.querySelector('[data-dialog-field="0"]')?.focus();
      });
    }

    // 快速登記支援選手（換人、開賽打線、換投共用）：姓名與背號一次填完，成功時回傳 { name, jersey }。
    async function askNewGuest(tag, title) {
      const values = await askFormDialog({
        title,
        note: '登記後會加入支援名冊（同步至雲端）；支援選手的成績只留在該場比賽，不計入正式隊員。',
        fields: [
          { label: '姓名', placeholder: '例：張小華、外援A', required: true, maxLength: 20 },
          { label: '背號（選填）', type: 'number', value: '0' }
        ],
        submitLabel: '加入支援名冊'
      });
      if (!values || !values[0]) return null;
      const jersey = parseInt(values[1], 10) || 0;
      const name = addGuestPlayer(values[0], jersey, tag);
      return name ? { name, jersey } : null;
    }

    // Esc 關閉最上層的視窗（裁切頭像 → 換投 → 換人 → 支援名冊 → 守位設定）。
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const windows = [['cropModal', 'closeCropperModal'], ['pitcherChangeModal', 'closePitcherChangeModal'], ['substituteModal', 'closeSubstituteModal'],
        ['guestModal', 'closeGuestModal'], ['defenseModal', 'closeDefenseModal']];
      const open = windows.find(([id]) => document.getElementById(id) && !document.getElementById(id).classList.contains('hidden'));
      if (!open) return;
      event.preventDefault();
      window[open[1]]();
    });

    let currentFileSha = null;
    let currentAvatarsSha = null;
    let currentTagsSha = null;
    let currentDefenseSha = null;
    let selectedPlayerName = "";
    let playerAvatars = readStoredJson('rebas_player_avatars', null) || {};
    let playerTags = readStoredJson('rebas_player_tags', null) || {};


    let currentLogsPage = 1;
    const LOGS_PER_PAGE = 15;


    let radarChartInst = null;
    let donutChartInst = null;
    let profileBattedBallChartInst = null;
    let profileSprayPolarChartInst = null;
    let profileExpectedChartInst = null;
    let quadrantChartInst = null;
    let customChartInst = null;
    let luckRegressionChartInst = null;
    let compareRadarChartInst = null;
    let pitcherOutProfileChartInst = null;
    let pitcherRadarChartInst = null;
    let selectedPitcherName = "";
    let lineupFlowChartInst = null;
    let comparePlayerAName = "";
    let comparePlayerBName = "";


    // 自訂打線 1~10 棒全域選取陣列
    let customLineup = [];


    let activeCropImage = null;
    let cropTargetPlayer = '';
    let cropScale = 1.0;
    let cropBaseScale = 1.0;
    let cropOffsetX = 0;
    let cropOffsetY = 0;
    let cropRotation = 0;
    let isDragging = false;
    let dragStartX = 0, dragStartY = 0;
    let dragStartOffsetX = 0, dragStartOffsetY = 0;


    const CROP_CANVAS_SIZE = 300;
    const CROP_DIAMETER = 220;
    const CROP_RADIUS = 110;
    const CROP_CENTER = 150;


    const leaderboardGlossary = {
      wrc_plus: { title: "加權得分創造 (wRC+)", formula: "wRC+ = (wOBA / Team_wOBA) × 100", desc: "攻擊產值相當於全隊平均的幾 %。100 是平均，120 代表多 20%。" },
      ops: { title: "整體攻擊指數 (OPS)", formula: "OPS = OBP + SLG", desc: "上壘能力加長打能力，一個數字看整體攻擊力。慢壘 1.200 以上算優異。" },
      ops_plus: { title: "標準化攻擊指數 (OPS+)", formula: "OPS+ = (OPS / Team_OPS) × 100", desc: "用 OPS 和全隊平均比較，100 是全隊平均。" },
      woba: { title: "加權上壘率 (wOBA)", formula: "wOBA = (0.69×BB + 0.89×1H + 1.27×2H + 1.62×3H + 2.10×HR) / PA", desc: "按得分價值替保送和各種安打加權，看平均每打席的攻擊價值。" },
      rc: { title: "預估創造得分 (RC)", formula: "RC = (H + BB) × TB / (AB + BB)", desc: "估計這名打者總共幫球隊製造了幾分。打越多越高，屬累積數。" },
      rc_3: { title: "每局創造得分 (RC/3出局)", formula: "RC/局 = (RC × 3) / 出局", desc: "如果一整局都由他來打，預期能得幾分。本隊為計時賽、局數不固定，所以用 3 個出局當一局。出局：場記照實際記錄（失誤上壘不算、雙殺算 2）；紙本紀錄沒有細項，用 AB − H + SF。不到 6 個出局會標「樣本少」。" },
      avg: { title: "打擊率 (AVG)", formula: "AVG = H / AB", desc: "打數中打成安打的比例。慢壘隊均約 .500。" },
      obp: { title: "上壘率 (OBP)", formula: "OBP = (H + BB) / (AB + BB + SF)", desc: "每次上場沒有出局、成功上壘的比例，排前段棒次的首要依據。" },
      slg: { title: "長打率 (SLG)", formula: "SLG = TB / AB", desc: "平均每個打數推進幾個壘包，看球打得多遠。" },
      iso: { title: "純長打率 (ISO)", formula: "ISO = SLG - AVG", desc: "扣掉一壘安打後還剩多少打遠的能力。慢壘 .250 以上屬頂級。" },
      babip: { title: "場內安打率 (BABIP)", formula: "BABIP = (H - HR) / (AB - K - HR + SF)", desc: "打進場內的球有多少變成安打。偏高可能是運氣好，也可能是擊球強、跑得快。" },
      seca: { title: "次級打擊率 (SecA)", formula: "SecA = (TB - H + BB) / AB", desc: "打擊率看不到的貢獻：長打多推進的壘包加上保送。" },
      sdi: { title: "慢壘好球帶紀律指數 2.0 (SDI 2.0)", formula: "SDI 2.0 = (BB - 1.0×界外K - 2.0×揮空K) / PA", desc: "選球紀律分數：保送加分、三振扣分，揮空三振扣得比界外三振重。越高越好。" },
      ld_pct: { title: "平飛球率 (LD%)", formula: "LD% = Line Drives / BIP", desc: "打進場內的球裡平飛球的比例。平飛球最容易變安打（各型態的實際安打率見個人檔案的擊球型態卡片）。" },
      pull_pct: { title: "拉打率 (Pull%)", formula: "Pull% = 拉打邊落點 / 已判斷方向的擊球", desc: "打出去的球往拉打邊（右打者的左邊）的比例。太高時對手容易針對布陣。" },
      oppo_pct: { title: "反向推打率 (Oppo%)", formula: "Oppo% = 推打邊落點 / 已判斷方向的擊球", desc: "打出去的球往推打邊（右打者的右邊）的比例。高代表能把球打向全場。" },
      xba: { title: "預期打擊率 (xBA)", formula: "xBA = Σ(擊球型態期望值 + HR) / AB", desc: "只看擊球型態，這名打者「應該」有多少打擊率。實際明顯比預期高是運氣好，低是被接走。" },
      xwoba: { title: "預期加權上壘率 (xwOBA)", formula: "xwOBA = wOBA，但一壘安打改用擊球型態的期望值", desc: "看攻擊價值有多少來自擊球品質：一壘安打改用期望值，長打仍照實際結果，所以只排除部分運氣。" },
      contact_pct: { title: "擊球掌握率 (Contact%)", formula: "Contact% = (AB - K) / AB", desc: "打數中把球打出去、沒被三振的比例。慢壘好打者約 90% 以上。" },
      bb_pct: { title: "四壞保送率 (BB%)", formula: "BB% = BB / PA", desc: "每次上場選到保送的比例，看選球耐心。" },
      k_pct_asc: { title: "三振率 (K%) [低至高排序]", formula: "K% = K / PA", desc: "每次上場被三振的比例，越低越好，所以由低排到高。" },
      bb_k_ratio: { title: "保送三振比 (BB/K)", formula: "BB/K = BB / K (K=0 則計為 BB 數)", desc: "保送和三振的比例。大於 1 代表保送比三振多。" },
      h: { title: "安打數 (H)", formula: "H = 1H + 2H + 3H + HR (自算)", desc: "打出安打的總次數。" },
      hr: { title: "全壘打數 (HR)", formula: "全壘打累計總支數", desc: "打出全壘打的總支數。" },
      bb: { title: "四壞保送數 (BB)", formula: "四壞保送累計次數", desc: "選到保送的總次數。" },
      pa: { title: "打席數 (PA)", formula: "PA = AB + BB + SF", desc: "上場打擊的總次數。打席越多，比率數據越可信。" }
    };


    window.switchMainTab = function(tabId) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      const panels = {
        tabOverview: document.getElementById('panelOverview'),
        tabProfile: document.getElementById('panelProfile'),
        tabLeaderboard: document.getElementById('panelLeaderboard'),
        tabAnalytics: document.getElementById('panelAnalytics'),
        tabCompare: document.getElementById('panelCompare'),
        tabGlossary: document.getElementById('panelGlossary'),
        tabHealth: document.getElementById('panelHealth'),
        tabLineup: document.getElementById('panelLineup'),
        tabScorebook: document.getElementById('panelScorebook'),
        tabPitching: document.getElementById('panelPitching')
      };
      const buttons = {
        tabOverview: document.getElementById('btnTabOverview'),
        tabProfile: document.getElementById('btnTabProfile'),
        tabLeaderboard: document.getElementById('btnTabLeaderboard'),
        tabAnalytics: document.getElementById('btnTabAnalytics'),
        tabCompare: document.getElementById('btnTabCompare'),
        tabGlossary: document.getElementById('btnTabGlossary'),
        tabHealth: document.getElementById('btnTabHealth'),
        tabLineup: document.getElementById('btnTabLineup'),
        tabScorebook: document.getElementById('btnTabScorebook'),
        tabPitching: document.getElementById('btnTabPitching')
      };


      Object.keys(panels).forEach(key => {
        if (key === tabId) {
          if (panels[key]) panels[key].classList.remove('hidden');
          if (buttons[key]) buttons[key].className = 'tab-active text-xs px-3 py-1.5 rounded-lg border font-bold transition flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0';
        } else {
          if (panels[key]) panels[key].classList.add('hidden');
          if (buttons[key]) buttons[key].className = 'text-slate-400 hover:text-slate-200 text-xs px-3 py-1.5 rounded-lg border border-transparent font-medium transition flex items-center gap-1.5 whitespace-nowrap shrink-0';
        }
      });


      currentTabId = tabId;
      renderPage(tabId);
      } finally { siteHooks.run('switchMainTab', arguments); }
    };

    // ★ 只畫需要的頁面：資料或篩選改變（renderAll）時所有頁面標記為過期，但只重畫目前顯示的頁面；隱藏的頁面
    // 在打開時才重畫。資料沒變又回到看過的頁面就不重畫（頁面在隱藏時保留原內容，圖表也保留）。
    let currentTabId = 'tabHome';
    let dataVersion = 0;
    const pageDrawnAt = {}; // tabId -> data version and page selection it was last drawn with
    // What a page shows besides the shared data: selections that can change while the page is hidden.
    function pageStateKey(tabId) {
      if (tabId === 'tabProfile') return selectedPlayerName + '|' + JSON.stringify(PlayerHealthStore.data()[selectedPlayerName] || null);
      if (tabId === 'tabCompare') return comparePlayerAName + '|' + comparePlayerBName;
      return '';
    }
    // Scorebook and pitching depend on the live game and their own selections, and were always redrawn when shown.
    const ALWAYS_REDRAWN = new Set(['tabScorebook', 'tabPitching']);
    function renderPage(tabId, aggs = {}) {
      const stamp = `${dataVersion}|${pageStateKey(tabId)}`;
      if (pageDrawnAt[tabId] === stamp && !ALWAYS_REDRAWN.has(tabId)) return;
      const analysisAgg = () => aggs.analysisAgg || getAnalysisAgg();
      if (tabId === 'tabAnalytics') {
        const anaAgg = analysisAgg();
        renderQuadrantChart(anaAgg);
        renderCustomChart(anaAgg);
        renderTeamSpatialLab(anaAgg);
        renderLuckRegressionChart(anaAgg);
      } else if (tabId === 'tabCompare') {
        renderComparison(aggs.fullAgg || getFullAgg());
      } else if (tabId === 'tabProfile') {
        const anaAgg = analysisAgg();
        renderPlayerProfile(anaAgg);
        renderDiagnostics(anaAgg);
      } else if (tabId === 'tabLeaderboard') {
        renderLeaderboard(analysisAgg());
      } else if (tabId === 'tabOverview') {
        const anaAgg = analysisAgg();
        renderSummaryCards(anaAgg);
        renderSummaryTable(anaAgg);
        renderLogsTable(aggs.analysisLogs || getAnalysisLogs());
      } else if (tabId === 'tabLineup') {
        renderLineupAnalysis(aggs.fullAgg || getFullAgg());
      } else if (tabId === 'tabScorebook') {
        renderScorebook();
      } else if (tabId === 'tabPitching') {
        renderPitchingStudio();
      }
      pageDrawnAt[tabId] = `${dataVersion}|${pageStateKey(tabId)}`;
    }


    window.openDefenseModal = function() {
      renderDefenseModalUI();
      document.getElementById('defenseModal').classList.remove('hidden');
    };
    window.closeDefenseModal = function() {
      document.getElementById('defenseModal').classList.add('hidden');
    };


    function renderDefenseModalUI() {
      const container = document.getElementById('defenseRosterContainer');
      const allPlayerNames = Object.values(JERSEY_TO_NAME);


      container.innerHTML = POSITIONS.map(pos => {
        const ranks = defenseRankings[pos.key] || DEFAULT_DEFENSE_RANKINGS[pos.key] || [];
        const r1 = ranks[0] || '';
        const r2 = ranks[1] || '';
        const r3 = ranks[2] || '';
        const r4 = ranks[3] || '';
        const r5 = ranks[4] || '';


        return `
          <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2.5">
            <div class="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
              <span class="font-bold text-amber-400 font-mono text-xs">${pos.label}</span>
              <span class="text-[10px] text-slate-500 font-mono">1~5 順位能力設定</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div>
                <label class="block text-[10px] text-amber-300/90 mb-0.5 font-semibold">第 1 順位 (首選)</label>
                <select id="pos_${pos.key}_r1" class="w-full bg-slate-900 border border-amber-700/60 text-slate-100 rounded-lg px-1.5 py-1 text-xs focus:outline-none focus:border-amber-500 font-medium">
                  <option value="">-- 無 --</option>
                  ${allPlayerNames.map(n => `<option value="${n}" ${n === r1 ? 'selected' : ''}>#${NAME_TO_JERSEY[n] ?? ''} ${n}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[10px] text-slate-300 mb-0.5">第 2 順位 (次選)</label>
                <select id="pos_${pos.key}_r2" class="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-1.5 py-1 text-xs focus:outline-none focus:border-amber-500">
                  <option value="">-- 無 --</option>
                  ${allPlayerNames.map(n => `<option value="${n}" ${n === r2 ? 'selected' : ''}>#${NAME_TO_JERSEY[n] ?? ''} ${n}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[10px] text-slate-400 mb-0.5">第 3 順位 (三選)</label>
                <select id="pos_${pos.key}_r3" class="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-1.5 py-1 text-xs focus:outline-none focus:border-amber-500">
                  <option value="">-- 無 --</option>
                  ${allPlayerNames.map(n => `<option value="${n}" ${n === r3 ? 'selected' : ''}>#${NAME_TO_JERSEY[n] ?? ''} ${n}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[10px] text-slate-400 mb-0.5">第 4 順位 (備選)</label>
                <select id="pos_${pos.key}_r4" class="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-1.5 py-1 text-xs focus:outline-none focus:border-amber-500">
                  <option value="">-- 無 --</option>
                  ${allPlayerNames.map(n => `<option value="${n}" ${n === r4 ? 'selected' : ''}>#${NAME_TO_JERSEY[n] ?? ''} ${n}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[10px] text-slate-400 mb-0.5">第 5 順位 (應急)</label>
                <select id="pos_${pos.key}_r5" class="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-1.5 py-1 text-xs focus:outline-none focus:border-amber-500">
                  <option value="">-- 無 --</option>
                  ${allPlayerNames.map(n => `<option value="${n}" ${n === r5 ? 'selected' : ''}>#${NAME_TO_JERSEY[n] ?? ''} ${n}</option>`).join('')}
                </select>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }


    async function loadDefenseFromGitHub() {
      return loadDatabaseSource(DEFENSE_FILE_PATH, 'rebas_defense_rankings', (content, source) => {
        if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('Invalid defense rankings');
        defenseRankings = { ...DEFAULT_DEFENSE_RANKINGS, ...content };
      }, sha => { currentDefenseSha = sha; });
    }


    async function commitDefenseToGitHub(updatedDefense, commitMessage = "update: sync defense position rankings via portal") {
      setStatusBadge('雲端：正在同步各守位排名...', 'pending');


      const modalStatus = document.getElementById('defenseModalSyncStatus');
      if (modalStatus) modalStatus.textContent = '正在寫入 GitHub 雲端...';


      try {
        const result = await commitJsonFile(DEFENSE_FILE_PATH, updatedDefense, commitMessage);
        currentDefenseSha = result.sha;
        defenseRankings = result.data;
        localStorage.setItem('rebas_defense_rankings', JSON.stringify(defenseRankings));


        setStatusBadge('[連線正常] 守位排名已同步', 'success');
        if (modalStatus) modalStatus.textContent = '雲端同步完成！';


        const agg = getAggregatedStats(getFilteredLogs());
        renderLineupAnalysis(agg);
        return true;
      } catch (err) {
        setStatusBadge(`[寫入失敗] 守備排名同步失敗: ${err.message}`, 'error');
        if (modalStatus) modalStatus.textContent = `同步失敗: ${err.message}`;
        showToast(`守備排名寫入 GitHub 失敗：${err.message}`, 'error');
        return false;
      }
    }


    window.saveDefenseRankings = async function() {
      const updated = {};
      POSITIONS.forEach(pos => {
        const r1 = document.getElementById(`pos_${pos.key}_r1`)?.value || '';
        const r2 = document.getElementById(`pos_${pos.key}_r2`)?.value || '';
        const r3 = document.getElementById(`pos_${pos.key}_r3`)?.value || '';
        const r4 = document.getElementById(`pos_${pos.key}_r4`)?.value || '';
        const r5 = document.getElementById(`pos_${pos.key}_r5`)?.value || '';
        updated[pos.key] = [r1, r2, r3, r4, r5].filter(Boolean);
      });


      defenseRankings = updated;
      localStorage.setItem('rebas_defense_rankings', JSON.stringify(defenseRankings));
      closeDefenseModal();


      await commitDefenseToGitHub(defenseRankings, "update: update 5-rank position defensive priority rankings");
    };


