// app-pitching.js：投手統計與投手工作室。由 index.html 依序載入（第 5／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
    // ==========================================
    // 慢速壘球投手賽伯計量進階分析引擎 (Pitching Sabermetrics Engine)
    // ==========================================
    // ★★★ 依據使用者指示：徹底刪除任何模擬數據，完全 100% 依據真實場記賽事與防守記錄動態計算！
    const baselinePitchingStats = [];

    // 各守備事件預設增加的出局數（覆盤編輯切換事件類別時也以此帶入）。
    function defaultOutsForDefenseEvent(type) {
      return type === 'DP' ? 2 : ['GO', 'FO', 'K', '界外K', 'RUNNER_OUT'].includes(type) ? 1 : 0;
    }
    window.defaultOutsForDefenseEvent = defaultOutsForDefenseEvent;

    window.getAggregatedPitcherStats = getAggregatedPitcherStats;
    function renderPitcherAbilityCard(p) {
      const el = document.getElementById('pitcherAbilityCard');
      if (!el) return;
      if (typeof AbilityCard === 'undefined' || !p || !p.tracked) { el.innerHTML = ''; return; }
      const card = buildPitcherAbilityCard({name: p.name, tbf: p.tbf, bb: p.bb,
        k: (p.k_swing || 0) + (p.k_foul || 0) + (p.k_unc || 0), hit: p.hits || 0});
      el.innerHTML = `
        <div class="ability-card bg-slate-900/70 border border-slate-800 rounded-2xl p-4 space-y-3">
          <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 class="text-sm font-bold text-white">投手能力卡</h3>
            <span class="text-xs text-slate-400" data-ability-rank>${escHtml(card.note || '')}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">${card.items.map(abilityItemHtml).join('')}</div>
        </div>`;
    }

    // 投手可控表現 (WO-24 item 15): numbers + 95% range + sample only; never a score or a rank.
    function pitcherControllable(p) {
      const W = (typeof StatsWeights !== 'undefined') ? StatsWeights.CURRENT : null;
      const bf = p.tbf || 0;
      const wil = (x, n) => (typeof AbilityCard !== 'undefined' ? AbilityCard.wilson(x, n) : null);
      const kTotal = (p.k_swing || 0) + (p.k_foul || 0) + (p.k_unc || 0);
      const bbRun = W ? W.values.bb / W.scale : null; // runs a walk adds over an out, per the weights version
      const bbRange = wil(p.bb || 0, bf);
      return {
        bf,
        bbRate: bf > 0 ? (p.bb || 0) / bf : null, bbRange,
        kRate: bf > 0 ? kTotal / bf : null, kRange: wil(kTotal, bf),
        walkRunsPerBf: bf > 0 && bbRun !== null ? (p.bb || 0) / bf * bbRun : null,
        walkRunsRange: bbRange && bbRun !== null ? [bbRange[0] * bbRun, bbRange[1] * bbRun] : null,
        xbh: null, // 等資料: the scorebook records hits allowed as one total (C12)
        // PO-120 / PO-122: our fielding errors come from the one-tap E key (from its first game on; older games have none).
        // Data-gated (B14, scripts/data-gate.cjs): the split stays hidden until the gate is READY.
        // A count of 0 cannot be told apart from a game before the E key, so 0 stays null (等資料, same as before WO-25).
        ourErrors: p.errors > 0 ? p.errors : null,
        onBaseSplit: typeof StatsCore !== 'undefined' ? StatsCore.onBaseSplit({bf, h: p.hits || 0, bb: p.bb || 0, e: p.errors || 0}) : null,
        weights: W ? StatsWeights.versionText(W) : ''
      };
    }

    function getAggregatedPitcherStats() {
      const UNKNOWN_PITCHER = '未知投手';
      // The recorded outs of one defensive event, else the type default (V-42: 0..3 only).
      const eventOutsOf = evt => {
        const v = evt.outsAdded;
        return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 3 ? Number(v) : defaultOutsForDefenseEvent(evt.type);
      };
      // 1. 初始化聚合字典 (以基準數據打底)
      const pMap = {};
      baselinePitchingStats.forEach(bp => {
        pMap[bp.name] = { ...bp, gameIds: new Set() };
      });

      // 2. 遍歷所有歷史賽事中的我方守備半局與防守事件
      const targetGames = (typeof window !== 'undefined' && Array.isArray(window.allGames)) ? window.allGames : (Array.isArray(allGames) ? allGames : []);
      const s = document.getElementById('filterStartDate')?.value || '';
      const e = document.getElementById('filterEndDate')?.value || '';

      (targetGames || []).forEach(g => {
        if (s && g.date < s) return;
        if (e && g.date > e) return;
        // WO-25 item 2 (B30): the same exclusion as the batter side (buildGameLogs): a game switched off from the stats or
        // a simulated game never enters the pitcher totals. The switch and the player names are unchanged (PO-106).
        if (g.excludedFromLogs || (typeof isSimulatedGame === 'function' && isSimulatedGame(g))) return;

        // 沒有記錄登板投手的比賽，不自動算到任何人頭上。
        const defaultP = g.pitcherName || '';
        const entry = name => pMap[name] || (pMap[name] = {
          name, games: 0, gameIds: new Set(), outs: 0, tbf: 0, bb: 0,
          k_swing: 0, k_foul: 0, go: 0, fo: 0, dp: 0, runner_out: 0, hits: 0, errors: 0, runs: 0, untrackedHalves: 0,
          fullHalves: 0, walkFreeHalves: 0, errorRuns: {min: 0, max: 0, runs: 0, errors: 0}, unknown: name === UNKNOWN_PITCHER
        });
        (g.innings || []).forEach(inn => {
          const isOurDefense = !isInningOurBat(g.ourRole, inn.topBottom);
          if (!isOurDefense) return;

          const defEvents = inn.defensiveEvents || [];
          if (defEvents.length > 0) {
            // WO-25 item 29 (B15): a half-inning pitched whole by one pitcher with 3 recorded outs is a 完整守備半局; R/3 is
            // shown with that count. PO-122: unearned-run bounds per half, charged to the pitcher on each event.
            const owners = new Set(defEvents.map(evt => evt.pitcher || defaultP || UNKNOWN_PITCHER));
            const halfOuts = defEvents.reduce((a, evt) => a + eventOutsOf(evt), 0);
            if (owners.size === 1 && halfOuts >= 3) {
              const only = [...owners][0];
              if (only === UNKNOWN_PITCHER || !isGuestPlayerName(only)) {
                entry(only).fullHalves++;
                // Item 31 (A28): a complete half with no walk (auxiliary, never ranked).
                if (!defEvents.some(evt => evt.type === 'BB')) entry(only).walkFreeHalves++;
              }
            }
            const bounds = StatsCore.errorRunBoundsByPitcher(defEvents.map(evt => ({...evt, pitcher: evt.pitcher || defaultP || UNKNOWN_PITCHER})));
            Object.entries(bounds).forEach(([who, b]) => {
              if (who !== UNKNOWN_PITCHER && isGuestPlayerName(who)) return;
              const r = entry(who).errorRuns;
              r.min += b.min; r.max += b.max; r.runs += b.runs; r.errors += b.errors;
            });
            defEvents.forEach(evt => {
              // G83 / item 29: an event with no pitcher (and no game pitcher) goes to 未知投手 instead of being dropped;
              // that row never ranks. 臨時球員/外援選手不進入全隊投手賽伯計量常模。
              const pName = evt.pitcher || defaultP || UNKNOWN_PITCHER;
              if (pName !== UNKNOWN_PITCHER && isGuestPlayerName(pName)) return;
              const p = entry(pName);
              p.gameIds.add(g.id); // appearances = distinct games pitched
              // Item 28 (PO-114): per-game counts for the pitcher's earlier vs later comparison (StatsCore.pitcherFixedScale).
              const gl = (p.gameLines || (p.gameLines = {}))[g.id] || (p.gameLines[g.id] = {date: g.date || '', key: String(g.id || ''), bf: 0, bb: 0, k: 0, h: 0, outs: 0, runs: 0});
              const evOuts = eventOutsOf(evt), evRuns = Number(evt.runs);
              gl.outs += evOuts;
              if (Number.isFinite(evRuns) && evRuns > 0) gl.runs += evRuns;
              if (['GO', 'FO', 'K', '界外K', 'DP', 'BB', 'HIT', 'E'].includes(evt.type)) gl.bf++;
              if (evt.type === 'BB') gl.bb++;
              if (evt.type === 'K' || evt.type === '界外K') gl.k++;
              if (evt.type === 'HIT') gl.h++;
              p.outs += eventOutsOf(evt);
              if (evt.type === 'GO') { p.go++; p.tbf++; }
              else if (evt.type === 'FO') { p.fo++; p.tbf++; }
              else if (evt.type === 'K') { p.k_swing++; p.tbf++; }
              else if (evt.type === '界外K') { p.k_foul++; p.tbf++; }
              else if (evt.type === 'DP') { p.dp++; p.tbf++; }
              else if (evt.type === 'RUNNER_OUT') { p.runner_out++; }
              else if (evt.type === 'BB') { p.bb++; p.tbf++; }
              else if (evt.type === 'HIT') { p.hits++; p.tbf++; }
              // PO-120: our fielding error. A batter faced, not a hit and not a walk; no out (B14 split, PO-122).
              else if (evt.type === 'E') { p.errors++; p.tbf++; }
              const runs = Number(evt.runs); // stored text "2" still adds as 2; invalid or negative counts as 0 (V-42)
              if (Number.isFinite(runs) && runs > 0) p.runs += runs;
            });
          } else {
            // 該半局沒有逐筆守備事件：只記出賽，不推估出局、保送與三振
            // （原本假設 3 出局、0 保送、0 三振，會產生 ZCR 100% 等不存在的數字）。
            if (!defaultP || isGuestPlayerName(defaultP)) return;
            const p = entry(defaultP);
            p.gameIds.add(g.id);
            p.untrackedHalves++;
          }
        });
      });

      // 3. 計算慢速壘球專屬賽伯計量指標：只用有逐筆守備事件的樣本；沒有樣本的指標為 null，畫面顯示「資料不足」。
      const list = Object.values(pMap).map(p => {
        p.games = (p.games || 0) + p.gameIds.size;
        delete p.gameIds;
        p.gameLines = Object.values(p.gameLines || {});
        p.untrackedHalves = p.untrackedHalves || 0;
        const tracked = p.tbf > 0 || p.outs > 0;
        const ipFull = p.outs / 3;
        const ipDisplay = tracked ? Math.floor(p.outs / 3) + '.' + (p.outs % 3) : '—';
        // WO-23 item 2/9: K is always three cells; the scorer events are classified, so 未分類K is 0 here.
        p.k_unc = p.k_unc || 0;
        const k_total = p.k_swing + p.k_foul + p.k_unc;
        const totalBipOuts = p.go + p.fo + (p.dp * 2);
        // G112 C15: a DP is one ball in play that makes two outs, so it counts once in the denominator.
        const totalBip = p.go + p.fo + p.dp + p.hits;

        // A. 控球（不保送比例，ZCR）: (TBF - BB) / TBF = 1 - BB/TBF. WO-23 item 1: shown together with the walk share
        //    bbRate = BB/TBF as one number seen two ways (「控球 91%（保送 9%）」), never as two separate indicators.
        const zcr = p.tbf > 0 ? (p.tbf - p.bb) / p.tbf : null;
        const bbRate = p.tbf > 0 ? p.bb / p.tbf : null;
        // B. WO-24 item 8 (R12): the old uncalibrated FIP-style index is gone. In its place the page lists BB/BF, K/BF, the
        //    three K cells, R/3 and the on-base allowed (H + BB) / BF; numbers only, no score (pOBP is not a headline, B5).
        const onBase = StatsCore.pitcherOnBase({bf: p.tbf, h: p.hits, bb: p.bb});
        // C. 界外K占比 (FKR): K_foul / K_total — WO-23 item 2: description only, not a radar axis, rank or verdict.
        const fkr = k_total > 0 ? p.k_foul / k_total : null;
        // D. 場內擊球出局數比 (Outs/BIP): (GO + FO + 2×DP) / BIP — counts outs, can exceed 1 with DP. Depends on the defence
        //    (item 33): flagged defenseDependent, never ranked.
        const bipOutPct = totalBip > 0 ? totalBipOuts / totalBip : null;
        // D2. 至少一出局比例: (GO + FO + DP) / BIP — WO-23 item 4 (G38), a share that never exceeds 1.
        const bipOneOutPct = totalBip > 0 ? (p.go + p.fo + p.dp) / totalBip : null;
        // E. 每局四壞保送數 (BB/3出局): (BB * 3) / Outs — 計時賽沒有固定局數，以 3 個出局（一局）為基準
        // G112 D4: per-3-outs rates from the first out; under 6 outs the page adds 「樣本少」 and the raw counts.
        const bbPer3 = StatsCore.pitcherRate(p.bb, p.outs);
        // F. 每局失分 (R/3出局): (Runs * 3) / Outs (取代傳統 9 局 ERA)
        const rPer3 = StatsCore.pitcherRate(p.runs, p.outs);
        // G/H. WO-25 item 13 (A30): GO/AO and sWHIP were computed and never read; removed (GO% below replaces GO/AO,
        //    StatsCore.pitcherOnBase replaces sWHIP).
        // I. 三振率 (K%): K / TBF
        const kPct = p.tbf > 0 ? k_total / p.tbf : null;
        // G112 A13b: GO% = GO / (GO + FO) replaces GO/AO (which returned GO when FO was 0); DP is not added (A13a).
        const goPct = StatsCore.goShare(p.go, p.fo);

        return {
          ...p,
          tracked,
          ipFull,
          ipDisplay,
          k_total,
          zcr, bbRate,
          onBase,
          fkr,
          bipOutPct,
          bipOneOutPct,
          bbPer3,
          rPer3,
          kPct,
          goPct,
          // WO-25 item 15: strikeout split counts always, the foul share only from 10 K (ratioEligible).
          kSplit: StatsCore.kSplit(k_total, p.k_foul, p.k_swing),
          // Item 31 (A28): share of complete halves without a walk, Wilson 95 %; auxiliary, never ranked.
          walkFree: StatsCore.walkFreeShare(p.walkFreeHalves, p.fullHalves),
          // WO-25 item 27 (PO-116, C29): the ranking inputs (BB/BF, K/BF with Wilson 95 % / 68 %); PO-123 20 BF.
          rankInputs: StatsCore.pitcherRankInputs({bf: p.tbf, bb: p.bb, k: k_total}),
          // PO-122 item 1: on-base allowed split into hits, walks and our errors, each with its interval (gated B14).
          onBaseSplit: StatsCore.onBaseSplit({bf: p.tbf, h: p.hits, bb: p.bb, e: p.errors || 0}),
          // Item 33 (B30 second half): these numbers include the fielders' work; never ranked. Inherited runners are not
          // traced to the pitcher who put them on (docs/KNOWN_ISSUES.md).
          defenseDependent: ['runs', 'rPer3', 'hits', 'onBase', 'bipOutPct', 'bipOneOutPct', 'errorRuns']
        };
      });

      // Item 28 (PO-114): fixed-scale data per pitcher (scale bounds, team average, range, rank among the main pitchers,
      // earlier vs later, insufficient + reason). Calculation only; the card belongs to WO-28.
      const fixed = StatsCore.pitcherFixedScale(list);
      list.forEach(r => { r.fixedScale = fixed[r.name] || null; });
      // 有守備事件樣本的投手在前（依出局數），其餘依出賽的守備半局與場次
      list.sort((a, b) => (b.tracked - a.tracked) || (b.outs - a.outs) || (b.untrackedHalves - a.untrackedHalves) || (b.games - a.games));
      return list;
    };

    window.renderPitchingStudio = renderPitchingStudio;
    function renderPitchingStudio() {
      const pList = getAggregatedPitcherStats();
      const heroCardsContainer = document.getElementById('pitchingHeroCards');
      const tbody = document.getElementById('pitchingTableBody');
      const advCard = document.getElementById('pitchingTacticalAdvisoryCard');
      const countEl = document.getElementById('pitcherSampleCount');
      const goAoEl = document.getElementById('pitcherGoAoIndicator');

      if (!pList || pList.length === 0) {
        if (heroCardsContainer) {
          heroCardsContainer.innerHTML = `
            <div class="col-span-full p-8 text-center text-slate-500 font-mono bg-slate-950/60 rounded-2xl border border-slate-800 space-y-2">
              <div class="text-base font-bold text-teal-400">尚無慢壘投手出賽紀錄</div>
              <div class="text-xs text-slate-400">請在「實況即時記分」中開始比賽並記錄守備事件，或於「歷史賽事覆盤」中點擊編輯補登投手數據！</div>
            </div>
          `;
        }
        if (tbody) {
          tbody.innerHTML = '<tr><td colspan="14" class="p-8 text-center text-slate-500 font-mono">尚無投手出賽紀錄</td></tr>';
        }
        if (advCard) {
          advCard.innerHTML = '<div class="p-4 text-center text-slate-500 font-mono">尚無出賽數據產出球探戰術診斷</div>';
        }
        if (countEl) countEl.textContent = '總投球局數: 0 局';
        if (goAoEl) goAoEl.innerHTML = '<span>尚無投球數據</span>';
        const emptySelect = document.getElementById('pitchingPlayerSelect');
        if (emptySelect) emptySelect.innerHTML = '<option value="" disabled selected>此區間無投手紀錄</option>';
        const emptyBadge = document.getElementById('pitcherSelectAvatarBadge');
        if (emptyBadge) emptyBadge.innerHTML = '';
        if (pitcherOutProfileChartInst) { pitcherOutProfileChartInst.destroy(); pitcherOutProfileChartInst = null; }
        if (pitcherRadarChartInst) { pitcherRadarChartInst.destroy(); pitcherRadarChartInst = null; }
        return;
      }

      // G112 A12 / D4: a metric with no sample at all shows 「無資料」, never an estimate.
      const ctlRange = (r, f = v => (v * 100).toFixed(1) + '%') => (r ? `<span class="text-slate-500">（範圍 ${f(r[0])}～${f(r[1])}）</span>` : '');
      const fmt = (value, format) => (value === null || value === undefined || !Number.isFinite(value) ? '無資料' : format(value));
      // G112 D4: per-3-outs rates are always computed once there is an out; under 6 outs the rate keeps a
      // 「樣本少」 mark with the raw counts (n 出局、保送／失分 N).
      const PER3 = { bbPer3: ['bb', '保送'], rPer3: ['runs', '失分'] };
      const per3Mark = (p, key) => `（樣本少・${p.outs || 0} 出局、${PER3[key][1]} ${p[PER3[key][0]] || 0}）`;
      const per3Plain = (p, key, unit = '') => (p[key] === null || p[key] === undefined ? '無資料'
        : p[key].toFixed(2) + unit + (StatsCore.smallSample(p.outs) ? per3Mark(p, key) : ''));
      const per3Html = (p, key, unit = '') => (p[key] === null || p[key] === undefined ? '無資料'
        : p[key].toFixed(2) + unit + (StatsCore.smallSample(p.outs) ? `<span class="text-[10px] text-amber-300/80 font-normal whitespace-nowrap">${per3Mark(p, key)}</span>` : ''));

      // 檢查當前選取的投手是否存在
      let currentP = pList.find(p => p.name === selectedPitcherName);
      if (!currentP) {
        currentP = pList[0];
        selectedPitcherName = currentP.name;
      }
      // 投手可控表現 (WO-24 items 8 / 15, G112 §6): walks and strikeouts per batter faced with 95% ranges, and walks in runs
      // with the weights version in force. The scorebook keeps only the hit total, so extra-base hits wait for data (C12).
      const ctl = pitcherControllable(currentP);

      // 1. 填充投手選單
      const sel = document.getElementById('pitchingPlayerSelect');
      const badge = document.getElementById('pitcherSelectAvatarBadge');
      if (sel) {
        sel.innerHTML = pList.map(p => `
          <option value="${p.name}" ${p.name === selectedPitcherName ? 'selected' : ''}>
            #${NAME_TO_JERSEY[p.name] ?? ''} ${p.name} ${p.tracked ? `(IP: ${p.ipDisplay} 局 | 面對 ${p.tbf} 打者)` : '(資料不足)'}
          </option>
        `).join('');
      }
      if (badge && selectedPitcherName) {
        badge.innerHTML = renderAvatarElement(selectedPitcherName, 'w-9 h-9 sm:w-10 sm:h-10 text-sm ring-2 ring-teal-400 shadow');
      }

      renderPitcherAbilityCard(currentP); // WO-23 pitcher ability card (rates + n + range; no score, no rank)
      // 2. 渲染頂部 4 大慢壘投手進階核心指標看板（沒有逐筆守備事件時改為「資料不足」說明）
      const untrackedNote = currentP.untrackedHalves
        ? `另有 ${currentP.untrackedHalves} 個守備半局沒有逐筆守備事件（出局、保送、三振），未計入指標。` : '';
      if (heroCardsContainer && !currentP.tracked) {
        heroCardsContainer.innerHTML = `
          <div class="col-span-full p-6 text-center bg-slate-950/60 rounded-2xl border border-amber-800/50 space-y-2" data-pitching-no-data>
            <div class="text-base font-bold text-amber-300">資料不足：${currentP.name} 沒有逐筆守備事件</div>
            <div class="text-xs text-slate-400">本期出賽 ${currentP.games} 場，但 ${currentP.untrackedHalves} 個守備半局都沒有記錄出局、保送或三振，無法計算控球、三振、被上壘率等投手指標。可在「實況即時記分」記錄守備事件，或於「歷史賽事覆盤」編輯補登。</div>
          </div>
        `;
      } else if (heroCardsContainer) {
        heroCardsContainer.innerHTML = `
          <!-- 卡片 1: 控球（不保送比例，ZCR）＋保送：同一個數字的兩面 -->
          <div class="bg-slate-950 p-4 rounded-2xl border border-emerald-900/50 shadow-lg space-y-1.5 flex flex-col justify-between">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-300">控球（不保送比例）</span>
              <span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
            </div>
            <div>
              <span class="font-mono text-emerald-400 font-black text-2xl tracking-tight block tabular-nums">
                ${fmt(currentP.zcr, v => (v * 100).toFixed(1) + '%')}<span class="text-sm text-emerald-300/80 font-bold ml-1" data-zcr-bb>${currentP.bbRate === null ? '' : `（保送 ${(currentP.bbRate * 100).toFixed(1)}%）`}</span>
              </span>
              <span class="text-[10px] text-slate-500 font-mono block mt-0.5">拒絕自爆保送・逼出棒對決</span>
            </div>
            <div class="pt-1.5 border-t border-slate-800 text-[10px] text-emerald-300 font-mono flex justify-between">
              <span>每局保送: <b>${per3Html(currentP, 'bbPer3', ' 次')}</b></span>
              <span>ZCR＝1 − 保送率</span>
            </div>
          </div>

          <!-- 卡片 2: 投手可控表現（WO-24 item 8／15，原獨立防禦位置）：只列數字＋95% 範圍＋樣本，不評分、不排名 -->
          <div class="bg-slate-950 p-4 rounded-2xl border border-purple-900/50 shadow-lg space-y-1.5 flex flex-col justify-between" data-pitcher-controllable>
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-300">投手可控表現</span>
              <span class="text-[10px] text-slate-500 font-mono">面對 ${currentP.tbf} 打者</span>
            </div>
            <ul class="text-[11px] text-slate-300 font-mono space-y-0.5 tabular-nums">
              <li>保送 BB/BF：<b class="text-purple-300">${fmt(ctl.bbRate, v => (v * 100).toFixed(1) + '%')}</b>${ctlRange(ctl.bbRange)}</li>
              <li>三振 K/BF：<b class="text-purple-300">${fmt(ctl.kRate, v => (v * 100).toFixed(1) + '%')}</b>${ctlRange(ctl.kRange)}</li>
              <li>保送換算失分：<b class="text-purple-300">${fmt(ctl.walkRunsPerBf, v => v.toFixed(3) + ' 分／打席')}</b>${ctlRange(ctl.walkRunsRange, v => v.toFixed(3))}</li>
              <li>被長打：<span class="text-amber-300">等資料</span>（場記只記被安打總數）</li>
              <li>我方失誤：<span class="text-amber-300">等資料</span>（E 鍵上線後才有紀錄，滿 5 場有失誤才顯示）</li>
            </ul>
            <div class="pt-1.5 border-t border-slate-800 text-[10px] text-purple-300 font-mono flex justify-between gap-2">
              <span>被上壘率 (H+BB)/BF：<b>${fmt(currentP.onBase, v => (v * 100).toFixed(1) + '%')}</b></span>
              <span>只列數字、不評分</span>
            </div>
          </div>

          <!-- 卡片 3: 三振拆分；界外K占比只描述、不評分（WO-23 item 2） -->
          <div class="bg-slate-950 p-4 rounded-2xl border border-amber-900/50 shadow-lg space-y-1.5 flex flex-col justify-between">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-300">界外K占比（描述）</span>
              <span class="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
            </div>
            <div>
              <span class="font-mono text-amber-300 font-black text-2xl tracking-tight block tabular-nums">
                ${fmt(currentP.fkr, v => (v * 100).toFixed(1) + '%')}
              </span>
              <span class="text-[10px] text-slate-500 font-mono block mt-0.5">三振裡界外K的比例，不排名</span>
            </div>
            <div class="pt-1.5 border-t border-slate-800 text-[10px] text-amber-400 font-mono flex justify-between">
              <span data-k-split>三振 ${StatsCore.kSplitText(currentP.k_total, currentP.k_foul, currentP.k_swing)}</span>
            </div>
          </div>

          <!-- 卡片 4: 場內擊球出局數比 (Outs/BIP)＋至少一出局比例（WO-23 item 4） -->
          <div class="bg-slate-950 p-4 rounded-2xl border border-sky-900/50 shadow-lg space-y-1.5 flex flex-col justify-between">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-300">場內出局數比 (Outs/BIP)</span>
              <span class="w-2.5 h-2.5 rounded-full bg-sky-400"></span>
            </div>
            <div>
              <span class="font-mono text-sky-400 font-black text-2xl tracking-tight block tabular-nums">
                ${fmt(currentP.bipOutPct, v => (v * 100).toFixed(1) + '%')}
              </span>
              <span class="text-[10px] text-slate-500 font-mono block mt-0.5">雙殺算 2 出局，可超過 100%</span>
            </div>
            <div class="pt-1.5 border-t border-slate-800 text-[10px] text-sky-300 font-mono flex justify-between">
              <span>至少一出局: <b>${fmt(currentP.bipOneOutPct, v => (v * 100).toFixed(0) + '%')}</b></span>
              <span>雙殺製造: <b>${currentP.dp} 次</b></span>
            </div>
          </div>
          ${untrackedNote ? `<p class="col-span-full text-[11px] text-amber-300/90" data-pitching-untracked>${untrackedNote}</p>` : ''}
        `;
      }

      // 3. 繪製出局型態分析圖 (Pitching Out Profile Chart)
      if (countEl) countEl.textContent = currentP.tracked
        ? `面對 ${currentP.tbf} 打席 | 投球 ${currentP.ipDisplay} 局 (${currentP.outs} 出局)`
        : `出賽 ${currentP.games} 場 | 資料不足（未記錄守備事件）`;
      if (goAoEl) {
        // G112 A13a/A13b: GO% = GO / (GO + FO) (StatsCore.goShare; DP not added). 60% and 47% match the old GO/AO
        // cut-offs of 1.5 and 0.9.
        const styleText = currentP.goPct === null ? '資料不足' : currentP.goPct >= 0.60 ? '重度滾地球型 (內野封殺高、雙殺多)' : currentP.goPct > 0.47 ? '滾飛均衡型' : '高拋飛球型 (仰仗外野接殺)';
        goAoEl.innerHTML = `
          <span>出局型態風格: <b class="text-teal-300">${styleText}</b></span>
          <span>滾地出局比例 (GO%): <b class="text-amber-400">${fmt(currentP.goPct, v => (v * 100).toFixed(0) + '%')}</b></span>
        `;
      }

      const outCanvas = document.getElementById('pitcherOutProfileChart');
      if (!currentP.tracked && pitcherOutProfileChartInst) { pitcherOutProfileChartInst.destroy(); pitcherOutProfileChartInst = null; }
      if (currentP.tracked && outCanvas && outCanvas.getContext) {
        const ctx = outCanvas.getContext('2d');
        pitcherOutProfileChartInst = upsertChart(pitcherOutProfileChartInst, ctx, {
          type: 'doughnut',
          data: {
            labels: ['內野滾地刺殺 (GO)', '外野高飛接殺 (FO)', '兩好界外K (Foul-K)', '揮空三振 (K)', '雙殺守備 (DP)', '跑壘刺殺 (Out)'],
            datasets: [{
              // B29: slices are outs (a DP is 2), and the share is of their sum, so the slices add up to 100%.
              data: [currentP.go, currentP.fo, currentP.k_foul, currentP.k_swing, currentP.dp * 2, currentP.runner_out],
              backgroundColor: ['#22c55e', '#38bdf8', '#f59e0b', '#f43f5e', '#a855f7', '#64748b'],
              borderWidth: 0
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '62%',
            plugins: {
              legend: {
                position: 'right',
                labels: { color: '#cbd5e1', font: { size: 10 }, boxWidth: 10 }
              },
              tooltip: {
                callbacks: {
                  label: c => {
                    const total = (c.dataset.data || []).reduce((t, v) => t + (Number(v) || 0), 0);
                    const val = c.raw;
                    const pct = total > 0 ? ((val / total) * 100).toFixed(1) + '%' : '—';
                    const times = c.dataIndex === 4 ? `${currentP.dp} 次、${val} 出局` : `${val} 出局`;
                    return ` ${c.label}: ${times} (${pct})`;
                  }
                }
              }
            }
          }
        });
      }

      // 4. 繪製慢壘投手五維能力 PR 百分位雷達 (Pitcher 5-Tool Radar)
      // 只和同樣有守備事件樣本的投手比較；沒有樣本的投手不畫雷達。
      const radarCanvas = document.getElementById('pitcherRadarChart');
      if (!currentP.tracked && pitcherRadarChartInst) { pitcherRadarChartInst.destroy(); pitcherRadarChartInst = null; }
      if (currentP.tracked && radarCanvas && radarCanvas.getContext) {
        const ctx = radarCanvas.getContext('2d');
        // G42 / G112 A14: pitchers are ranked only among pitchers with at least STATS_THRESHOLDS.pitcher.rankTbf batters
        // faced, and only when that pool has 5 or more; otherwise there is no PR and the radar is not drawn.
        const rankTbf = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.pitcher) ? STATS_THRESHOLDS.pitcher.rankTbf : 20;
        const rankedPitchers = pList.filter(p => p.tracked && !p.unknown && p.tbf >= rankTbf);
        const inPool = currentP.tbf >= rankTbf;
        const PITCHER_MIN_POOL = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.pitcher && STATS_THRESHOLDS.pitcher.minPool) || 5; // WO-23 item 6
        const pitcherPr = (key, lowerIsBetter = false) => {
          try {
            return StatsCore.percentileRank(currentP[key], rankedPitchers.map(p => p[key]), {inPool, lowerIsBetter, minPool: PITCHER_MIN_POOL}).pr;
          } catch (e) { return null; }
        };
        const radarNote = document.getElementById('pitcherRadarNote');
        const prZcr = pitcherPr('zcr');
        const prK = pitcherPr('kPct');
        const prBip = pitcherPr('bipOutPct');
        const prIp = pitcherPr('outs');
        const anyPr = [prZcr, prK, prBip, prIp].some(v => v !== null);
        if (radarNote) radarNote.textContent = anyPr
          ? `與 ${rankedPitchers.length} 位面對滿 ${rankTbf} 位打者的投手比較 0–100 PR`
          : (rankedPitchers.length < PITCHER_MIN_POOL
            ? `面對滿 ${rankTbf} 位打者的投手只有 ${rankedPitchers.length} 人（未滿 ${PITCHER_MIN_POOL} 人），不給 PR；請看上方數值`
            : `${StatsCore.unrankedText(currentP.tbf, rankTbf, 'BF')}；請看上方數值`);
        if (!anyPr) {
          if (pitcherRadarChartInst) { pitcherRadarChartInst.destroy(); pitcherRadarChartInst = null; }
          radarCanvas.setAttribute('aria-label', '投手能力雷達圖（未排名，不給 PR）');
        } else
        pitcherRadarChartInst = upsertChart(pitcherRadarChartInst, ctx, {
          type: 'radar',
          data: {
            labels: ['控球 (ZCR)', '奪三振能力 (K%)', '場內出局數比 (Outs/BIP)', '吃局耐力 (IP)'],
            datasets: [{
              label: `${currentP.name} 投手 PR 值`,
              data: [prZcr, prK, prBip, prIp], // WO-23 item 2: FKR is description only, not an axis
              backgroundColor: 'rgba(20, 184, 166, 0.25)',
              borderColor: '#14b8a6',
              pointBackgroundColor: '#14b8a6',
              pointBorderColor: '#ffffff',
              borderWidth: 2
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              r: {
                min: 0, max: 100, ticks: { stepSize: 20, display: false },
                grid: { color: 'rgba(255, 255, 255, 0.08)' },
                angleLines: { color: 'rgba(255, 255, 255, 0.1)' },
                pointLabels: { color: '#94a3b8', font: { size: 10 } }
              }
            },
            plugins: { legend: { display: false } }
          }
        });
      }

      // 5. 渲染全隊投手數據總表
      if (tbody) {
        tbody.innerHTML = pList.map(p => {
          const isSelected = p.name === selectedPitcherName;
          return `
            <tr class="hover:bg-slate-800/60 transition cursor-pointer ${isSelected ? 'bg-teal-950/20 border-l-4 border-teal-400' : ''}" onclick="selectPitcherRow(${jsArg(p.name)})">
              <td class="p-3 font-bold text-white flex items-center space-x-2.5">
                ${renderAvatarElement(p.name, 'w-9 h-9 text-xs ring-1 ring-teal-400/80')}
                <span>#${NAME_TO_JERSEY[p.name] ?? ''} ${p.name}</span>
              </td>
              <td class="p-3 text-center">${p.games}</td>
              <td class="p-3 text-center text-teal-300 font-bold">${p.tracked ? p.ipDisplay : '<span class="text-amber-300 text-xs" title="沒有逐筆守備事件">資料不足</span>'}</td>
              <td class="p-3 text-center text-slate-400">${p.outs}</td>
              <td class="p-3 text-center text-slate-300">${p.tbf}</td>
              <td class="p-3 text-center font-bold text-emerald-400">${fmt(p.zcr, v => (v * 100).toFixed(1) + '%')}${p.bbRate === null ? '' : `<span class="block text-[10px] font-normal text-emerald-300/70">（保送 ${(p.bbRate * 100).toFixed(1)}%）</span>`}</td>
              <td class="p-3 text-center font-bold text-purple-300">${fmt(p.onBase, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="p-3 text-center text-amber-300 font-bold">${per3Html(p, 'bbPer3')}</td>
              <td class="p-3 text-center text-sky-400 font-bold">${fmt(p.bipOutPct, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="p-3 text-center text-amber-400 font-bold">${fmt(p.fkr, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="p-3 text-center text-slate-300">${p.k_total} <span class="text-[9px] text-slate-500 block" data-k-split>${StatsCore.kSplitText(p.k_total, p.k_foul, p.k_swing, false)}</span></td>
              <td class="p-3 text-center text-slate-300">${fmt(p.goPct, v => (v * 100).toFixed(0) + '%')}</td>
              <td class="p-3 text-center text-slate-300">${p.dp}</td>
              <td class="p-3 text-center text-rose-400 font-bold">${per3Html(p, 'rPer3')}</td>
            </tr>
          `;
        }).join('');
      }

      // 6. 渲染慢壘投手戰術診斷與改善方針
      if (advCard && !currentP.tracked) {
        advCard.innerHTML = `<div class="p-3.5 rounded-xl border bg-slate-950/80 border-amber-800/50 text-amber-200 text-[11px] leading-relaxed" data-pitching-no-data>資料不足：${currentP.name} 在此期間沒有逐筆守備事件，無法產生投手診斷。記錄守備事件（出局、保送、三振、失分）後會自動產生。</div>`;
      } else if (advCard) {
        const notes = [];
        if (untrackedNote) notes.push({ type: 'info', title: '【部分場次未記錄守備事件】', desc: untrackedNote });
        if (currentP.zcr !== null && currentP.zcr >= 0.93) {
          notes.push({
            type: 'success',
            title: `【極限好球帶控制】：保送壓制力卓越 (ZCR ${(currentP.zcr * 100).toFixed(1)}%)`,
            desc: `控球 ${(currentP.zcr * 100).toFixed(1)}%（保送 ${(currentP.bbRate * 100).toFixed(1)}%），平均每局（3 個出局）僅送出 ${per3Plain(currentP, 'bbPer3', ' 次')}保送！完全杜絕自爆，逼迫對手必須靠實體安打串聯，為球隊提供最穩固的防守基石。`
          });
        } else {
          notes.push({
            type: 'warning',
            title: `【警戒！四壞保送偏高】：每局保送 ${per3Plain(currentP, 'bbPer3', ' 次')}`,
            desc: `慢速壘球中保送等同於大局的催化劑。建議練習穩定高拋放球點與落點甜蜜區，寧可讓打者擊出場內交給身後 9 位防守隊友，也絕不能輕易奉送打者免費上壘！`
          });
        }

        // WO-23 item 2: no verdict is built on FKR (界外K占比 is description only).

        if (currentP.goPct !== null && currentP.goPct >= 0.60) {
          notes.push({
            type: 'info',
            title: `【重度下沉滾地球型】：滾地出局 ${(currentP.goPct * 100).toFixed(0)}%`,
            desc: `出棒多形成滾地球。戰術建議：內野二游防線（2B/SS）與自由手（SF）站位可稍微前趨封殺穿越球，並隨時準備啟動雙殺（DP）戰術！`
          });
        } else if (currentP.goPct !== null && currentP.goPct <= 0.44) {
          notes.push({
            type: 'info',
            title: `【高拋深遠飛球型】：滾地出局 ${(currentP.goPct * 100).toFixed(0)}%`,
            desc: `打者多擊成高飛球。戰術建議：外野四人防線（LF/SF/RC/RF）站位必須適度後退，嚴防被深遠長打擊穿全壘打牆，依靠四外野廣闊覆蓋率接殺出局。`
          });
        }

        advCard.innerHTML = notes.map(n => `
          <div class="p-3.5 rounded-xl border ${
            n.type === 'success' ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300' :
            n.type === 'warning' ? 'bg-rose-950/30 border-rose-800/60 text-rose-300' :
            'bg-slate-950/80 border-slate-800 text-slate-300'
          }">
            <h4 class="text-xs font-black mb-1 ${
              n.type === 'success' ? 'text-emerald-300' : n.type === 'warning' ? 'text-rose-300' : 'text-teal-300'
            }">${n.title}</h4>
            <p class="text-[11px] leading-relaxed text-slate-300">${n.desc}</p>
          </div>
        `).join('');
      }
    };

    window.selectPitcherRow = selectPitcherRow;
    function selectPitcherRow(pName) {
      selectedPitcherName = pName;
      renderPitchingStudio();
    };

    function renderAll() {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      updateChienFilterButton();
      const filteredLogs = getFilteredLogs();
      const fullAgg = getAggregatedStats(filteredLogs);

      // 簡承均超標過濾：僅對 1.全隊戰況與日誌 2.球員深度檔案 3.數據排行榜 4.賽伯計量實驗室 生效
      const analysisLogs = includeChien ? filteredLogs : filteredLogs.filter(l => l.name !== '簡承均');
      const analysisAgg = getAggregatedStats(analysisLogs);

      // 球員深度能力檔案：若簡承均被排除且當前選取為他（或選到支援選手），自動退回可用的選手
      if (!includeChien && selectedPlayerName === '簡承均' && analysisAgg.players.length > 0) {
        selectedPlayerName = analysisAgg.players[0].name;
      }
      if (isGuestPlayerName(selectedPlayerName) && analysisAgg.players.length > 0) {
        const firstOfficial = analysisAgg.players.find(p => isOfficialTeamPlayer(p.name));
        selectedPlayerName = firstOfficial ? firstOfficial.name : analysisAgg.players[0].name;
      }
      populatePlayerSelect(analysisAgg.players);

      // Every page is out of date now; only the shown one is redrawn here (the others when they are opened).
      dataVersion++;
      // 棒次分析與推薦 (不受排除影響，使用 fullAgg)：出席名單與自訂打線在這裡建立，其他頁面與場記會用到，所以照常執行。
      renderLineupAnalysis(fullAgg);
      pageDrawnAt.tabLineup = `${dataVersion}|${pageStateKey('tabLineup')}`;
      renderPage(currentTabId, {analysisAgg, fullAgg, analysisLogs});
      } finally { siteHooks.run('renderAll', arguments); }
    }


    document.getElementById('filterStartDate').addEventListener('change', () => {
      currentLogsPage = 1;
      renderAll();
    });
    document.getElementById('filterEndDate').addEventListener('change', () => {
      currentLogsPage = 1;
      renderAll();
    });
    document.getElementById('playerSelect').addEventListener('change', (e) => {
      selectedPlayerName = e.target.value;
      const badgeEl = document.getElementById('playerSelectAvatarBadge');
      if (badgeEl) {
        badgeEl.innerHTML = renderAvatarElement(selectedPlayerName, 'w-9 h-9 sm:w-10 sm:h-10 text-sm ring-2 ring-sky-400/80 shadow');
      }
      const anaAgg = getAnalysisAgg();
      renderPlayerProfile(anaAgg);
      renderDiagnostics(anaAgg);
    });


    document.getElementById('leaderboardMetricSelect').addEventListener('change', () => {
      renderLeaderboard(getAnalysisAgg());
    });
    let leaderboardMinPaEdited = false;
    document.getElementById('leaderboardMinPa').addEventListener('input', () => {
      leaderboardMinPaEdited = true;
      renderLeaderboard(getAnalysisAgg());
    });


    document.getElementById('comparePlayerA').addEventListener('change', (e) => {
      comparePlayerAName = e.target.value;
      renderComparison(getAggregatedStats(getFilteredLogs()));
    });
    document.getElementById('comparePlayerB').addEventListener('change', (e) => {
      comparePlayerBName = e.target.value;
      renderComparison(getAggregatedStats(getFilteredLogs()));
    });


    ['customChartType', 'customXVar', 'customYVar', 'customZVar'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => {
        renderCustomChart(getAnalysisAgg());
      });
    });


    document.getElementById('tabSummaryBtn').addEventListener('click', () => {
      document.getElementById('viewSummary').classList.remove('hidden');
      document.getElementById('viewLogs').classList.add('hidden');
      document.getElementById('tabSummaryBtn').className = 'bg-sky-600 text-white text-xs px-3 sm:px-3.5 py-1.5 rounded-lg font-bold shadow';
      document.getElementById('tabLogsBtn').className = 'bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-3 sm:px-3.5 py-1.5 rounded-lg font-medium';
    });


    document.getElementById('tabLogsBtn').addEventListener('click', () => {
      document.getElementById('viewSummary').classList.add('hidden');
      document.getElementById('viewLogs').classList.remove('hidden');
      document.getElementById('tabLogsBtn').className = 'bg-sky-600 text-white text-xs px-3 sm:px-3.5 py-1.5 rounded-lg font-bold shadow';
      document.getElementById('tabSummaryBtn').className = 'bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-3 sm:px-3.5 py-1.5 rounded-lg font-medium';
    });


    function downloadFile(content, type, filename) {
      const url = URL.createObjectURL(new Blob([content], { type }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // 成績匯總 CSV：中文欄名、數值四捨五入（比率三位、指數一位），含 wOBA（WO-24 起不含預期數據）。
    const CSV_COLUMNS = [
      ['name', '選手'], ['pa', '打席'], ['ab', '打數'], ['h', '安打'], ['h1', '一壘安打'], ['h2', '二壘安打'], ['h3', '三壘安打'], ['hr', '全壘打'],
      ['bb', '保送'], ['sf', '高飛犧牲打'], ['k', '三振'], ['avg', '打擊率'], ['obp', '上壘率'], ['slg', '長打率'], ['ops', 'OPS'], ['ops_plus', '隊內 OPS 比'],
      ['woba', 'wOBA'], ['iso', 'ISO'], ['babip', 'BABIP'], ['rc', 'RC'], ['rc_3', 'RC/局']
    ];
    function csvCell(p, key) {
      // A name starting with = + - @ would be read as a formula by Excel or Sheets; a leading ' keeps it text (V-59).
      if (key === 'name') return `"${String(p.name).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
      if (p[key] === null || p[key] === undefined || p[key] === '') return ''; // WO-22: no sample stays blank, not 0
      const v = Number(p[key]);
      if (!Number.isFinite(v)) return '';
      if (RATE_KEYS.includes(key)) return v.toFixed(3);
      if (['ops_plus', 'rc'].includes(key)) return v.toFixed(1);
      if (key === 'rc_3') return v.toFixed(2);
      return String(v);
    }
    document.getElementById('exportCsvBtn').addEventListener('click', () => {
      const agg = getAggregatedStats(getFilteredLogs());
      const rows = [CSV_COLUMNS.map(([, label]) => label).join(',')]
        .concat(agg.players.map(p => CSV_COLUMNS.map(([key]) => csvCell(p, key)).join(',')));
      downloadFile('\uFEFF' + rows.join('\n') + '\n', 'text/csv;charset=utf-8;', `淡江航太系壘成績匯總_${getTaipeiDateString()}.csv`);
    });

    // 完整備份：這台裝置目前的全部資料（日誌、賽事、頭像、標籤、守位排名、支援名冊，以及進行中的比賽）存成一個 JSON 檔。
    document.getElementById('downloadBackupBtn').addEventListener('click', () => {
      const backup = {
        app: '淡江航太系壘數據中心',
        exportedAt: new Date().toISOString(),
        note: '各欄位即雲端 data/ 資料夾中同名檔案的內容；activeGame 為這台裝置上尚未完賽的比賽。',
        files: {
          'data/logs.json': allLogs, 'data/games.json': allGames, 'data/avatars.json': playerAvatars,
          'data/tags.json': playerTags, 'data/defense.json': defenseRankings, 'data/guests.json': guestPlayers,
          'data/health.json': PlayerHealthStore.data()
        },
        activeGame: activeGame || null
      };
      downloadFile(JSON.stringify(backup, null, 2), 'application/json', `淡江航太系壘_完整備份_${getTaipeiDateString()}.json`);
      showToast('已下載完整備份（JSON）');
    });


    
