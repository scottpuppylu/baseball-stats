// app-stats.js：打擊統計彙總、排行榜、球員比較、球員頁、診斷、圖表與表格。由 index.html 依序載入（第 4／7 個，接在內嵌腳本之後）；從 index.html 主內嵌腳本原樣搬出（WO-07／PO-54）。
    window.setDateRange = function(range) {
      currentLogsPage = 1;
      const s = document.getElementById('filterStartDate');
      const e = document.getElementById('filterEndDate');
      if (range === 'all') {
        s.value = ''; e.value = '';
      } else {
        // WO-25 item 3 (A21): one season start (STATS_THRESHOLDS.season.startMd) for every 學年度; ends the day before the next.
        const roc = {'2025': 114, '2026': 115}[range] || Number(range);
        if (Number.isFinite(roc) && roc > 100) {
          const md = (window.STATS_THRESHOLDS && STATS_THRESHOLDS.season && STATS_THRESHOLDS.season.startMd) || '09-16';
          const y = roc + 1911;
          const end = new Date(Date.UTC(y + 1, Number(md.slice(0, 2)) - 1, Number(md.slice(3)) - 1));
          s.value = `${y}-${md}`; e.value = end.toISOString().slice(0, 10);
        }
      }
      renderAll();
    };


    // ★★★ 核心保護架構：手動日誌庫 (data/logs.json) 與歷史場記 (data/games.json) 完全獨立，永不相互覆蓋！
    
    // 取得賽事正規棒次出賽打者清單 (包含先發 10/11 人與所有替補，依棒次順序排列)
    window.getGameOrderedBatters = getGameOrderedBatters;
    function getGameOrderedBatters(game) {
      if (!game) return [];
      const ordered = [];
      const addedNames = new Set();
      
      const startLineup = (game.startingLineup && game.startingLineup.length > 0)
        ? game.startingLineup
        : (game.lineup || []);
      
      const targetSlotsCount = Math.max(startLineup.length, (game.lineup || []).length, 10);
      
      for (let s = 1; s <= targetSlotsCount; s++) {
        let starter = startLineup[s - 1] || null;
        if (!starter && game.innings) {
          for (const inn of game.innings) {
            for (const pa of (inn.plateAppearances || [])) {
              if (pa.slot === s && pa.batterName) {
                starter = pa.batterName;
                break;
              }
            }
            if (starter) break;
          }
        }
        if (!starter && game.lineup && game.lineup[s - 1]) {
          starter = game.lineup[s - 1];
        }

        if (starter && !addedNames.has(starter)) {
          ordered.push({ slot: s, name: starter, isSub: false, subOrder: 0 });
          addedNames.add(starter);
        }

        if (game.substitutions && Array.isArray(game.substitutions)) {
          game.substitutions.forEach((sub, subIdx) => {
            if (sub.slot === s && sub.inPlayer && !addedNames.has(sub.inPlayer)) {
              ordered.push({ slot: s, name: sub.inPlayer, isSub: true, subOrder: subIdx + 1 });
              addedNames.add(sub.inPlayer);
            }
          });
        }
        if (game.innings) {
          game.innings.forEach(inn => {
            (inn.plateAppearances || []).forEach(pa => {
              if (pa.slot === s && pa.batterName && !addedNames.has(pa.batterName)) {
                ordered.push({ slot: s, name: pa.batterName, isSub: true, subOrder: 99 });
                addedNames.add(pa.batterName);
              }
            });
          });
        }
        if (game.lineup && game.lineup[s - 1] && !addedNames.has(game.lineup[s - 1])) {
          ordered.push({ slot: s, name: game.lineup[s - 1], isSub: true, subOrder: 100 });
          addedNames.add(game.lineup[s - 1]);
        }
      }

      if (game.innings) {
        game.innings.forEach(inn => {
          (inn.plateAppearances || []).forEach(pa => {
            if (pa.batterName && !addedNames.has(pa.batterName)) {
              ordered.push({ slot: pa.slot || targetSlotsCount, name: pa.batterName, isSub: true, subOrder: 999 });
              addedNames.add(pa.batterName);
            }
          });
        });
      }

      return ordered;
    }

    window.getGameAllBatters = getGameAllBatters;
    function getGameAllBatters(game) {
      const ordered = getGameOrderedBatters(game);
      const uniqueNames = [];
      ordered.forEach(b => {
        if (!uniqueNames.includes(b.name)) uniqueNames.push(b.name);
      });
      return uniqueNames;
    }

    // WO-31 R-M11: a game switched off from the stats (excludedFromLogs) or a simulated game is left out of every
    // spray and team chart, the same rule as the batting logs and the pitcher totals (PO-106: the switch is unchanged).
    window.isStatsExcludedGame = isStatsExcludedGame;
    function isStatsExcludedGame(g) {
      return !!(g && (g.excludedFromLogs || g.isSimulated || (typeof isSimulatedGame === 'function' && isSimulatedGame(g))));
    }

    function getFilteredLogs(opts) {
      // WO-31 R-M05: {allDates: true} skips the header date filter (the MVP pre-game baseline reads every earlier game).
      const allDates = !!(opts && opts.allDates);
      const s = allDates ? '' : (document.getElementById('filterStartDate')?.value || '');
      const e = allDates ? '' : (document.getElementById('filterEndDate')?.value || '');
      const rawLogs = (typeof window !== 'undefined' && Array.isArray(window.allLogs)) ? window.allLogs : (Array.isArray(allLogs) ? allLogs : []);
      // WO-25 item 16 (B05): a row imported twice (same id) counts once (StatsCore.dedupeLogs; the real data has no repeats).
      const targetLogs = StatsCore.dedupeLogs(Array.isArray(rawLogs) ? rawLogs : []);
      return targetLogs.filter(item => {
        if (!item || !item.name) return false;
        // 嚴格隔離：臨時球員/非隊員支援選手之日誌絕不計入全隊戰況、個人檔案、排行榜與賽伯計量常模
        if (isGuestPlayerName(item.name)) return false;
        if (s && item.date < s) return false;
        if (e && item.date > e) return false;
        return true;
      });
    }

    // WO-24: the batted-ball expected stats left every page (R51 #37/#38). The legacy lineup's #2-hitter score still reads
    // the old expected wOBA, so the same number is kept here as the hidden field lineup_xwoba until WO-25 rebuilds the
    // lineup (PO-99: no researched root cause -> the old algorithm stays). Nothing on screen shows it.
    const LEGACY_LINEUP_XRATE_DEFAULTS = {
      line: { hit: 0.68, tb: 0.95 }, grounder: { hit: 0.28, tb: 0.30 }, fly: { hit: 0.38, tb: 0.75 }, popup: { hit: 0.02, tb: 0.02 }
    };
    function legacyLineupHitRates() {
      const counts = {};
      Object.keys(LEGACY_LINEUP_XRATE_DEFAULTS).forEach(key => { counts[key] = { n: 0, hits: 0 }; });
      (allGames || []).forEach(g => (g.innings || []).forEach(inn => (inn.plateAppearances || []).forEach(pa => {
        const c = counts[pa.trajectory];
        if (!c || isRunnerOutPlay(pa) || pa.result === 'HR') return;
        c.n++;
        if ({ '1H': 1, '2H': 2, '3H': 3 }[pa.result]) c.hits++;
      })));
      const rates = {};
      Object.entries(LEGACY_LINEUP_XRATE_DEFAULTS).forEach(([key, d]) => { rates[key] = (counts[key].hits + 10 * d.hit) / (counts[key].n + 10); });
      return rates;
    }

    function getAnalysisLogs(opts) {
      const logs = getFilteredLogs(opts);
      const shouldInclude = (typeof window !== 'undefined' && window.includeChien !== undefined) ? window.includeChien : includeChien;
      return shouldInclude ? logs : logs.filter(l => l.name !== '簡承均');
    }

    // 取得當前分析用聚合數據（用於：1.戰況日誌 2.球員個人檔案與診斷 3.數據排行榜 4.賽伯計量實驗室）
    window.getAnalysisAgg = getAnalysisAgg;
    function getAnalysisAgg() {
      return getAggregatedStats(getAnalysisLogs());
    }

    // 取得全體完整聚合數據（用於：5.雙雄攻守對決 6.棒次分析與推薦 7.數位圖像場記）
    window.getFullAgg = getFullAgg;
    function getFullAgg() {
      return getAggregatedStats(getFilteredLogs());
    }


    // WO-31 R-M08 (PO-161 e): the 4 oldest scorebook games (09/19, 09/20) were typed by the old review editor, whose
    // default trajectory was 'line' (app-review.js): 42 of their 42 hits are line drives (R3 BL I-4 / D2). They are the
    // games already flagged sprayChartArchive.excluded (isSprayChartArchived). Their types count as unknown for the type
    // shares only; every other number (tracked, BABIP, direction, the legacy lineup fields) is unchanged.
    function typeDefaultGameIds() {
      const games = (typeof allGames !== 'undefined' && Array.isArray(allGames)) ? allGames : [];
      return new Set(games.filter(g => typeof isSprayChartArchived === 'function' && isSprayChartArchived(g)).map(g => g.id));
    }
    function getAggregatedStats(filteredLogs) {
      const grouped = {};
      const typeDefault = typeDefaultGameIds();
      filteredLogs.forEach(l => {
        if (!grouped[l.name]) {
          grouped[l.name] = {
            name: l.name, pa: 0, ab: 0, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0,
            k_swing: 0, k_foul: 0, k_unc: 0,
            bip: 0, ld: 0, gb: 0, fb: 0, pu: 0,
            // WO-31 R-M08: the same counts without the type-default games (typeDefaultGameIds); type shares read these.
            typeBip: 0, typeLd: 0, typeGb: 0, typeFb: 0, typePu: 0,
            pull: 0, cent: 0, oppo: 0,
            // Plate appearances from scorebook games that carry batted-ball types (the xStats sample)
            t_pa: 0, t_ab: 0, t_h: 0, t_bb: 0, t_sf: 0, t_h2: 0, t_h3: 0, t_hr: 0,
            outs: 0, outRows: 0, paperOuts: 0, typesUnknown: false,
            // WO-25 item 11 (B31): PA / BB / SF from rows whose hit types are known; the team SLG and wOBA baselines and
            // p.woba use only these rows, so a row that kept only an H total does not pull the baselines down.
            paK: 0, bbK: 0, sfK: 0, abK: 0,
            // WO-23 item 10: ROE / FC / DP counts exist only on scorebook rows; a player with paper rows only has them
            // unknown (null), never 0.
            roe: null, fc: null, dp: null
          };
        }
        if (l.bip !== undefined) {
          const g = grouped[l.name];
          const th1 = Number(l.h1) || 0, th2 = Number(l.h2) || 0, th3 = Number(l.h3) || 0, thr = Number(l.hr) || 0;
          g.t_pa += Number(l.pa) || 0;
          g.t_bb += Number(l.bb) || 0;
          g.t_sf += Number(l.sf) || 0;
          g.t_h += th1 + th2 + th3 + thr;
          g.t_h2 += th2; g.t_h3 += th3; g.t_hr += thr;
          g.t_ab = Math.max(0, g.t_pa - g.t_bb - g.t_sf);
        }
        grouped[l.name].pa += Number(l.pa) || 0;
        // R67 / R71 / G95: a row keeps its H total; long hits kept without singles make the rest singles,
        // and a row that only kept an H total has unknown hit types (no SLG/ISO), never guessed as singles.
        const parts = StatsCore.hitParts(l);
        grouped[l.name].h1 += parts.h1;
        grouped[l.name].h2 += parts.h2;
        grouped[l.name].h3 += parts.h3;
        grouped[l.name].hr += parts.hr;
        grouped[l.name].h += parts.h;
        if (!parts.known) grouped[l.name].typesUnknown = true;
        else {
          grouped[l.name].paK += Number(l.pa) || 0;
          grouped[l.name].bbK += Number(l.bb) || 0;
          grouped[l.name].sfK += Number(l.sf) || 0;
        }
        // R02 / G112 A1a: scorebook rows carry the outs actually recorded (E 0, DP 2, FC as recorded): p.outs counts
        // those (確認出局). Paper rows have no play detail and keep the old count AB - H + SF (p.paperOuts).
        if (Number.isFinite(Number(l.outs)) && l.outs !== null && l.outs !== undefined) {
          grouped[l.name].outs += Number(l.outs);
          grouped[l.name].outRows++;
        } else {
          const rowAb = Math.max(0, (Number(l.pa) || 0) - (Number(l.bb) || 0) - (Number(l.sf) || 0));
          grouped[l.name].paperOuts += Math.max(0, rowAb - parts.h + (Number(l.sf) || 0));
        }

        ['roe', 'fc', 'dp'].forEach(key => {
          if (l[key] === undefined || l[key] === null || l[key] === '') return;
          grouped[l.name][key] = (grouped[l.name][key] || 0) + (Number(l[key]) || 0);
        });

        grouped[l.name].bb += Number(l.bb) || 0;
        grouped[l.name].sf += Number(l.sf) || 0;
        grouped[l.name].k += Number(l.k) || 0;
        // G114 A10: k_swing missing (undefined, null, '') means the row has no K split (paper rows): those strikeouts are
        // not guessed as swinging; the ones not marked foul are 未分類K (k_unc). 合計 = 界外 + 揮空 + 未分類.
        const kSwingMissing = l.k_swing === undefined || l.k_swing === null || l.k_swing === '';
        // WO-23 item 9: a row whose recorded foul + swinging K are fewer than its K total keeps the rest as 未分類K too.
        const kp = StatsCore.kParts(l.k, l.k_foul, kSwingMissing ? null : l.k_swing);
        grouped[l.name].k_swing += kp.swing;
        grouped[l.name].k_unc += kp.unclassified;
        grouped[l.name].k_foul += kp.foul;

        grouped[l.name].bip += Number(l.bip) || 0;
        grouped[l.name].ld += Number(l.ld) || 0;
        grouped[l.name].gb += Number(l.gb) || 0;
        grouped[l.name].fb += Number(l.fb) || 0;
        grouped[l.name].pu += Number(l.pu) || 0;
        if (!(l.gameId && typeDefault.has(l.gameId))) {
          const g = grouped[l.name];
          g.typeBip += Number(l.bip) || 0; g.typeLd += Number(l.ld) || 0; g.typeGb += Number(l.gb) || 0;
          g.typeFb += Number(l.fb) || 0; g.typePu += Number(l.pu) || 0;
        }
        grouped[l.name].pull += Number(l.pull) || 0;
        grouped[l.name].cent += Number(l.cent) || 0;
        grouped[l.name].oppo += Number(l.oppo) || 0;

        grouped[l.name].ab = Math.max(0, grouped[l.name].pa - grouped[l.name].bb - grouped[l.name].sf);
        grouped[l.name].abK = Math.max(0, grouped[l.name].paK - grouped[l.name].bbK - grouped[l.name].sfK);
      });

      const list = Object.values(grouped);
      const teamAb = list.reduce((a, b) => a + b.ab, 0);
      const teamH = list.reduce((a, b) => a + b.h, 0);
      const teamH1 = list.reduce((a, b) => a + b.h1, 0);
      const teamH2 = list.reduce((a, b) => a + b.h2, 0);
      const teamH3 = list.reduce((a, b) => a + b.h3, 0);
      const teamHr = list.reduce((a, b) => a + b.hr, 0);
      const teamBb = list.reduce((a, b) => a + b.bb, 0);
      const teamSf = list.reduce((a, b) => a + b.sf, 0);
      const teamAvg = teamAb > 0 ? teamH / teamAb : 0;
      const teamObp = (teamAb + teamBb + teamSf) > 0 ? (teamH + teamBb) / (teamAb + teamBb + teamSf) : 0;
      // B31: total bases exist only for rows with known hit types, so the SLG denominator is those rows' AB.
      const teamAbK = list.reduce((a, b) => a + b.abK, 0);
      const teamSlg = teamAbK > 0 ? (teamH1 + 2*teamH2 + 3*teamH3 + 4*teamHr) / teamAbK : 0;
      const teamOps = teamObp + teamSlg;
      const teamPa = list.reduce((a, b) => a + b.paK, 0);  // B31: wOBA baseline from rows with known hit types
      const teamBbVal = list.reduce((a, b) => a + b.bbK, 0);
      const teamH1Val = list.reduce((a, b) => a + b.h1, 0);
      const teamH2Val = list.reduce((a, b) => a + b.h2, 0);
      const teamH3Val = list.reduce((a, b) => a + b.h3, 0);
      const teamHrVal = list.reduce((a, b) => a + b.hr, 0);
      // WO-24 item 5: wOBA reads the weights version file (stats-weights.js; now borrowed-mlb2013, the same numbers as before).
      const W = (typeof StatsWeights !== 'undefined' && StatsWeights.CURRENT) ? StatsWeights.CURRENT.values : {bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10};
      const teamWobaNum = W.bb * teamBbVal + W.h1 * teamH1Val + W.h2 * teamH2Val + W.h3 * teamH3Val + W.hr * teamHrVal;
      const teamWoba = teamPa > 0 ? teamWobaNum / teamPa : 0;
      const teamPaAll = list.reduce((a, b) => a + b.pa, 0);
      const legacyHitRates = legacyLineupHitRates();
      list.forEach(p => {
        // R07 / G63: a zero denominator is no value (null, shown as —), never 0.
        p.avg = StatsCore.rate(p.h, p.ab);
        p.obp = StatsCore.rate(p.h + p.bb, p.ab + p.bb + p.sf);
        p.tb = p.h1 + 2 * p.h2 + 3 * p.h3 + 4 * p.hr;
        // G95: hits kept only as an H total have unknown types, so total bases (SLG, ISO) cannot be computed.
        p.typesKnown = !p.typesUnknown;
        p.slg = p.typesKnown ? StatsCore.rate(p.tb, p.ab) : null;
        p.ops = p.obp !== null && p.slg !== null ? p.obp + p.slg : null;
        p.iso = p.slg !== null && p.avg !== null ? p.slg - p.avg : null;
        // B31: p.woba from rows with known hit types (unchanged for a player whose rows are all typed).
        // WO-31 R-S03 (R07 / G63): no typed plate appearance -> no value (null), not .000.
        p.woba = p.paK > 0 ? (W.bb * p.bbK + W.h1 * p.h1 + W.h2 * p.h2 + W.h3 * p.h3 + W.hr * p.hr) / p.paK : null;
        // WO-23 item 3: wRC-plus is off the pages (rho .999 with 隊內 OPS 比). The same number stays as the hidden field woba_idx,
        // read only by the legacy lineup scores so their output is unchanged until WO-25 rebuilds them (PO-99).
        p.woba_idx = teamWoba > 0 ? (p.woba / teamWoba) * 100 : 100; // legacy input unchanged (PO-99)
        // G112 A2a: OPS+ keeps the old formula (OPS / team OPS x 100); the B-Ref style index changed no ranking among
        // qualified batters (rho 1.000), so it was not adopted. A player without OPS has no OPS+.
        p.ops_plus = p.ops !== null && teamOps > 0 ? (p.ops / teamOps) * 100 : null;
        // WO-25 item 18 (A04): one player's weight in the team baselines (share of team PA), shown next to the raw rates;
        // the shrunk estimates beside them come from AbilityCard.item (betaPosterior), never replacing the raw value.
        p.paShare = teamPaAll > 0 ? p.pa / teamPaAll : 0;
        // WO-24 item 7 (R51 #12): the old discipline index left every page. The same number stays as the hidden field
        // lineup_disc, read only by the legacy lineup scores so their output is unchanged until WO-25 rebuilds them (PO-99).
        p.lineup_disc = p.pa > 0 ? (p.bb - p.k_foul - p.k_swing - 2.0 * p.k_unc) / p.pa : 0;

        const bipDenom = p.ab - p.k - p.hr + p.sf;
        // WO-31 R-S03: no ball in play -> no BABIP (null); runs created need total bases, so hits kept only as an H total
        // (typesKnown false, G95) give no RC, like SLG.
        p.babip = bipDenom > 0 ? (p.h - p.hr) / bipDenom : null;
        p.rc = (p.ab + p.bb) > 0 ? ((p.h + p.bb) * p.tb) / (p.ab + p.bb) : 0;
        // ★★★ RC/3出局（每局創造得分）：計時賽沒有固定局數，以 3 個出局（一個半局）為基準，而非棒球的 27 出局。
        // G112 A1a / D4: RC from every row, divided by scorebook outs plus the paper rows' AB - H + SF (at least 1).
        // Always a number once the player has a plate appearance; under 6 outs the page marks it 「樣本少」.
        p.rc_outs = p.outs + p.paperOuts;
        p.rc_3 = p.pa > 0 ? StatsCore.rcPer3(p.rc, p.rc_outs) : null;
        p.rc_small = p.rc_3 !== null && StatsCore.smallSample(p.rc_outs);
        p.seca = StatsCore.rate(p.tb - p.h + p.bb, p.ab); // WO-31 R-S03: kept for paper rows (G112 A1a)
        p.bb_pct = StatsCore.rate(p.bb, p.pa); // WO-31 R-S03: 0 PA -> null
        p.k_pct = StatsCore.rate(p.k, p.pa);
        p.contact_pct = StatsCore.rate(p.ab - p.k, p.ab);
        p.bb_k_ratio = StatsCore.rate(p.bb, p.k);

        // ★★★ 擊球型態與品質百分比（人工場記）：只有場記擊球型態的球員才有；沒有資料者標記 tracked=false，
        // 畫面改顯示「無資料」，下列中性數值只為避免舊程式出錯，不作為真實數據呈現。
        p.tracked = p.bip > 0 && p.t_ab > 0;
        // WO-25 item 14 (B32, G25 / G44): the rate and type thresholds come from stats-thresholds.js. The calculation layer
        // only flags them (rateEligible: ISO / BABIP / LD% from rateBip balls in play; typeEligible: type shares from
        // typeBip); below a threshold the raw counts stay and the page shows counts only (display: WO-28 / WO-20).
        // (WO-28 G3 ruling 2: the pages no longer use rateEligible for ISO; the flag itself is unchanged.)
        {
          const TB = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter : {rateBip: 50, typeBip: 25};
          p.bipCount = Math.max(0, bipDenom);
          p.rateEligible = StatsCore.rateEligible(p.bipCount, TB.rateBip);
          p.typeEligible = StatsCore.rateEligible(p.typeBip, TB.typeBip); // WO-31 R-M08: typed balls outside the default games
        }
        p.ld_pct = p.typeBip > 0 ? p.typeLd / p.typeBip : 0;
        p.gb_pct = p.typeBip > 0 ? p.typeGb / p.typeBip : 0;
        p.fb_pct = p.typeBip > 0 ? p.typeFb / p.typeBip : 0;
        p.pu_pct = p.typeBip > 0 ? p.typePu / p.typeBip : 0;

        // ★★★ 廣角噴流方向指標
        p.direction_n = p.pull + p.cent + p.oppo;
        p.direction_unknown = Math.max(0,p.bip - p.direction_n);
        p.directionTracked = p.direction_n > 0;
        p.pull_pct = p.direction_n > 0 ? p.pull / p.direction_n : 0;
        p.cent_pct = p.direction_n > 0 ? p.cent / p.direction_n : 0;
        p.oppo_pct = p.direction_n > 0 ? p.oppo / p.direction_n : 0;
        // Hidden legacy field (see legacyLineupHitRates): the same formula as the retired expected wOBA, read only by app-lineup.
        if (p.bip > 0 && p.t_ab > 0) {
          const xr = legacyHitRates;
          const nonHrFly = Math.max(0, p.fb - p.t_hr);
          const ldNonHr = Math.max(0, p.ld - Math.max(0, p.t_hr - p.fb));
          const xHits = ldNonHr * xr.line + p.gb * xr.grounder + nonHrFly * xr.fly + p.pu * xr.popup + p.t_hr;
          p.lineup_xwoba = p.t_pa > 0 ? (0.69 * p.t_bb + 0.89 * Math.max(0, xHits - (p.t_h2 + p.t_h3 + p.t_hr)) + 1.27 * p.t_h2 + 1.62 * p.t_h3 + 2.10 * p.t_hr) / p.t_pa : 0;
        } else {
          p.lineup_xwoba = p.woba === null ? 0 : p.woba; // unchanged legacy value (PO-99)
        }
      });

      // WO-31 R-M13 (PO-161 h): 每 3 出局估計得分 is shown only relative to the team: rc3_idx = RC/3 ÷ team RC/3 × 100
      // (team RC/3 = every player's RC ÷ every player's outs × 3, the same outs as p.rc_outs). The absolute value
      // over-states real runs by about 75 % (5 trusted games: 15 real runs vs about 26, R3 BL I-1), so it is not shown.
      // p.rc_3 itself is unchanged (lineup and the tests read it).
      const teamRcOuts = list.reduce((a, p) => a + (p.pa > 0 ? (Number(p.rc_outs) || 0) : 0), 0);
      const teamRc = list.reduce((a, p) => a + (p.pa > 0 ? (Number(p.rc) || 0) : 0), 0);
      const teamRc3 = teamRcOuts > 0 ? StatsCore.rcPer3(teamRc, teamRcOuts) : null;
      list.forEach(p => { p.rc3_idx = p.rc_3 !== null && p.rc_3 !== undefined && teamRc3 > 0 ? (p.rc_3 / teamRc3) * 100 : null; });

      return {
        players: list,
        teamRc3,
        teamAvg, teamObp, teamSlg, teamOps,
        // WO-25 items 11 / 18 (B31, A04): the wOBA baseline and the typed-row AB behind teamSlg, read by the tests.
        teamWoba, teamAbK,
        totalPa: list.reduce((a, b) => a + b.pa, 0),
        totalH: teamH,
        totalHr: teamHr
      };
    }

    // WO-23 item 6 (G114 A4): rate leaders use the one ranking threshold (stats-thresholds.js batter.rankPa; 40 PA until PO-123), in
    // every period; below it a player is 「還沒排（n／門檻 打席）」 (20 PA since PO-123). The players argument is kept for the callers.
    function rateQualifyingPa(players) { // eslint-disable-line no-unused-vars
      return (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.rankPa : 20;
    }

    // 指標數值的顯示格式（排行榜、自訂圖表共用）：百分比、三位小數的比率、一位小數的指數，計數不帶小數。
    const RATE_KEYS = ['avg', 'obp', 'slg', 'iso', 'babip', 'woba', 'seca', 'ops'];
    // WO-22 / G112 A12, D4: a rate with no sample at all (0 at bats, 0 plate appearances) is null and shows
    // 「無資料」, never 0, .000 or 100%.
    const NO_DATA = '無資料';
    // WO-28 PO-130: wOBA+ (the existing p.woba_idx, 100 = team average) is the one number shown for 綜合打擊 (D7).
    // D6: no plate appearance → 「—」 (only radar axes and wOBA+ use it; every other missing value is 「無資料」).
    const WOBA_PLUS_SUB = '100＝隊平均'; // PO-153: one baseline line only (WO-31 G2)
    function wobaPlusText(p) {
      if (!p || !(Number(p.pa) > 0) || !Number.isFinite(Number(p.woba_idx))) return '—';
      return String(Math.round(p.woba_idx));
    }
    // WO-20 圖表段 (PO-270, DVZ-14/16/17/66, PO-153/255): the attack index is shown as itself (a whole number, 100 = team
    // average) with a bar that grows from 100 — right and red with ▲ above the team, left and blue with ▼ below. The
    // old 「比隊平均高 x 成」 sentence is gone everywhere (DVZ-66: a conversion sentence, which PO-153 bans).
    function flDivergeBar(index, label) {
      if (statMissing(index)) return '';
      const v = Number(index), d = Math.max(-100, Math.min(100, v - 100));
      const side = d >= 0 ? 'above' : 'below', w = Math.abs(d) / 2; // 100 points of distance fill one half
      return `<span class="fl-diverge" role="img" aria-label="${label || '指數'} ${Math.round(v)}，${d > 0 ? '高於' : d < 0 ? '低於' : '等於'}隊平均 100"><span class="fl-diverge-track"><span class="fl-diverge-mid"></span><span class="fl-diverge-fill is-${side}" style="${d >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%"></span></span><span class="fl-diverge-mark is-${side}">${d > 0 ? '▲' : d < 0 ? '▼' : '＝'}</span></span>`;
    }
    // A value bar from 0 with the team average as a grey tick (A4/A11): max is the bar's full length.
    function flMeterBar(value, avg, max, label) {
      if (statMissing(value) || !(max > 0)) return '';
      const pct = v => Math.max(0, Math.min(100, Number(v) / max * 100)).toFixed(1);
      return `<span class="fl-meter-bar" role="img" aria-label="${label || ''}"><span class="fl-meter-fill" style="width:${pct(value)}%"></span>${statMissing(avg) ? '' : `<span class="fl-meter-avg" style="left:${pct(avg)}%"></span>`}</span>`;
    }
    // PO 12/24 (「類似的圖都要改，要讓東西都簡單易懂，點開詳細就可以更細節」): a player's number against the team everywhere is one bar from
    // the team average (middle), better to the right, and the average written under it. 40 % off the average fills one half.
    // o.lower: lower is better. o.detail: opens in the tap layer (細項 ⓘ). o.bare: the tile already says 隊平均 100.
    function flVsTeamBar(value, avg, fmt, label, o = {}) {
      if (statMissing(value) || !(Number(avg) > 0)) return '';
      const diff = (Number(value) / Number(avg) - 1) * (o.lower ? -1 : 1), w = Math.min(50, Math.abs(diff) / 0.4 * 50);
      const side = w < 0.05 ? '' : diff > 0 ? 'is-above' : 'is-below';
      const say = `${label} ${fmt(value)}，隊平均 ${fmt(avg)}`;
      const tap = o.detail ? ` role="button" tabindex="0" data-touch-detail="${o.detail}" data-touch-detail-label="關閉說明"` : ' role="img"';
      return `<span class="fl-vsteam"${tap} aria-label="${o.detail || say}"><span class="fl-vsteam-track"><span class="fl-vsavg-fill ${side || 'is-flat'}" style="left:${(diff > 0 ? 50 : 50 - w).toFixed(1)}%;width:${w.toFixed(1)}%"></span><span class="fl-vsavg-mid" style="left:50%"></span></span>${o.bare ? '' : `<span class="fl-vsteam-avg">隊平均 ${fmt(avg)}${o.detail ? ' <span class="wo28p-more-ico" aria-hidden="true">細項 ⓘ</span>' : ''}</span>`}</span>`;
    }
    // The 95 % range of OPS / BABIP in words (ability-card.js opsRange/babipRange, whole-game bootstrap): opens in the tap layer.
    function flRangeDetail(kind, name, value, avg, label) {
      const A = typeof AbilityCard !== 'undefined' ? AbilityCard : null;
      let r = null;
      try { const rows = getFilteredLogs().filter(x => x.name === name); r = A && rows.length ? (kind === 'ops' ? A.opsRange(rows, StatsCore) : A.babipRange(rows, StatsCore)) : null; } catch (e) { r = null; }
      if (statMissing(value) || !r || !r.range) return '';
      const f = v => statFix(v, 3);
      return `${label} ${f(value)}，95% 範圍 ${f(r.range[0])}～${f(r.range[1])}（用 ${r.games} 場逐場重抽樣）${statMissing(avg) ? '' : `，隊平均 ${f(avg)}`}${kind === 'babip' ? '。分不出運氣與實力' : ''}${r.fewHr ? `。全壘打只有 ${r.hr} 支，範圍會隨這幾場跳動` : ''}`;
    }
    window.flDivergeBar = flDivergeBar; window.flMeterBar = flMeterBar; window.flVsTeamBar = flVsTeamBar;
    // PO 12/24 (simple charts), was a dumbbell with two dots, a link and a dashed tick: two bars per number, back to back as on
    // a match page — left player to the left, right player to the right, the longer bar is the bigger number, the team average
    // under the name. Both halves of a row share one scale from 0.
    function flDumbbell(rows, nameA, nameB) {
      const ok = rows.filter(r => !statMissing(r.a) || !statMissing(r.b));
      if (!ok.length) return '';
      const row = r => {
        const max = Math.max(Number(r.a) || 0, Number(r.b) || 0) || 1;
        const w = v => (statMissing(v) ? 0 : Math.max(0, Math.min(100, Number(v) / max * 100))).toFixed(1);
        const f = v => statMissing(v) ? '無資料' : r.fmt(Number(v));
        return `<div class="fl-db-row" role="img" aria-label="${r.label}：${nameA} ${f(r.a)}，${nameB} ${f(r.b)}，隊平均 ${f(r.team)}">
          <b class="fl-db-val is-a tabular-nums">${f(r.a)}</b><span class="fl-db-half is-a"><span style="width:${w(r.a)}%"></span></span>
          <span class="fl-db-label">${r.label}<small>${statMissing(r.team) ? '' : `隊平均 ${f(r.team)}`}</small></span>
          <span class="fl-db-half is-b"><span style="width:${w(r.b)}%"></span></span><b class="fl-db-val is-b tabular-nums">${f(r.b)}</b>
        </div>`;
      };
      return `<div class="fl-db" data-compare-dumbbell>
        <p class="fl-db-key"><b class="is-a">${nameA}</b><b class="is-b">${nameB}</b></p>
        ${ok.map(row).join('')}
      </div>`;
    }
    window.flDumbbell = flDumbbell;
    // WO-28 item 8 (B23, D10): r with its sample size and a 95% range (Fisher z); fewer than 10 people → no r at all.
    function correlationText(r, n) {
      if (!(n >= 10) || !Number.isFinite(r)) return `人數太少（${Number(n) || 0} 人），看不出關係`;
      const f = v => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
      const z = Math.atanh(Math.max(-0.999999, Math.min(0.999999, r))), se = 1 / Math.sqrt(n - 3);
      const lo = Math.tanh(z - 1.959963984540054 * se), hi = Math.tanh(z + 1.959963984540054 * se);
      // WO-28 G3 fix1 (LAYMAN_R1 §14-2): r gets a plain strength phrase and one sentence on what r means (display only;
      // spec item 8 bans the old strength labels, so the phrase says how clear the relation is).
      // WO-28 G3 fix2 (LAYMAN_R2 §14-2): the range says what it is and how strong its weaker end still is.
      const word = x => (x >= 0.7 ? '關係很明顯' : x >= 0.4 ? '有一些關係' : x >= 0.2 ? '關係很弱' : '幾乎看不出關係');
      const strength = word(Math.abs(r));
      const crosses = lo < 0 && hi > 0;
      const weak = word(Math.min(Math.abs(lo), Math.abs(hi)));
      const tail = crosses ? '' : weak === strength ? `，整段都算${strength}` : `，較弱的一端算「${weak}」`;
      const base = `r＝${f(r)}，${strength}（只有 ${n} 人，真正的 r 大約在 ${f(lo)}～${f(hi)} 之間${tail}）`;
      if (crosses) return `${base}；人數還不夠，看不出有沒有關係`;
      return `${base}。r 越接近 ${r < 0 ? '−1，一項越高另一項越低' : '1，兩項越常一起高、一起低'}`;
    }
    // WO-28 PO-129: the label on every radar point; an axis with no PR reads 「—」.
    // WO-28 item 6 (B19, NEUTRAL_METRICS.md): no 「X 較高」 badge on these rows; both numbers are listed side by side.
    // rc / h / hr are season totals (more games → bigger): direction-neutral by director ruling D-3 (WO-28 G3, 2026-12-08),
    // so the compare page gives them no 「較高」 badge and no better / worse colour.
    const NEUTRAL_METRICS = Object.freeze(['ld_pct', 'gb_pct', 'fb_pct', 'pu_pct', 'pull_pct', 'cent_pct', 'oppo_pct', 'babip', 'pa', 'ab', 'rc', 'h', 'hr']);
    // 95% ranges of one player's rates from the existing AbilityCard functions (raw value ranges, no shrinkage).
    function compareRanges(name) {
      const A = typeof AbilityCard !== 'undefined' ? AbilityCard : null;
      if (!A || typeof getFilteredLogs !== 'function') return {};
      const P = (typeof ABILITY_PARAMS !== 'undefined' && ABILITY_PARAMS && ABILITY_PARAMS.items) || {};
      // WO-31 R-S04: the same rows as the numbers beside them (renderComparison reads getFullAgg = getFilteredLogs).
      const c = getFilteredLogs().filter(r => r.name === name).reduce((acc, r) => A.addRow(acc, r, StatsCore), A.emptyCounts());
      const out = {};
      for (const key of ['avg', 'obp', 'slg', 'iso', 'woba', 'k_pct', 'bb_pct']) {
        const unitVar = P[key] && P[key].unitVar;
        out[key] = A.item(key, c, {params: unitVar ? {unitVar} : null});
      }
      const r = A.wilson(c.ab - c.k, c.ab);
      out.contact = r ? {raw: (c.ab - c.k) / c.ab, range: r, lowerIsBetter: false} : null;
      return out;
    }
    // 'same' = the two ranges overlap (看不出差別); 'a' / 'b' = that player is clearly better; 'none' = list numbers only.
    function compareVerdict(m, a, b) {
      if (m.neutral || NEUTRAL_METRICS.includes(m.key) || !m.range || !a || !b) return 'none';
      const cmp = AbilityCard.selfCompare(a, b);
      if (!cmp.comparable) return 'none';
      if (!cmp.changed) return 'same';
      return cmp.direction === 'better' ? 'a' : 'b';
    }
    function statMissing(v) { return v === null || v === undefined || v === '' || !Number.isFinite(Number(v)); }
    // 總監 12/24 (REVIEW 20): three decimals are the rates (打擊率, 上壘率, 長打率, ISO, BABIP, OPS): below 1 the leading zero is
    // dropped everywhere (.485, 1.217), the way the box score and the home page already wrote them.
    function statFix(v, digits) { return statMissing(v) ? NO_DATA : digits === 3 ? Number(v).toFixed(3).replace(/^(-?)0\./, '$1.') : Number(v).toFixed(digits); }
    function statPct(v, digits) { return statMissing(v) ? NO_DATA : (Number(v) * 100).toFixed(digits) + '%'; }
    // WO-28 item 4 (NUMBER_INVENTORY rows 61-91): below the data-layer thresholds (rateEligible / typeEligible, set in
    // getAggregatedStats) a rate is collapsed to 「資料累積中（目前 n／需要 m）」; the counts stay listed. Display only.
    function batterBipNeed(kind) {
      const TB = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter : {rateBip: 50, typeBip: 25};
      return kind === 'type' ? TB.typeBip : TB.rateBip;
    }
    function accumText(now, need, unit = '') {
      return `資料累積中（目前 ${Math.max(0, Number(now) || 0)}／需要 ${need}${unit}）`;
    }
    const rateShort = p => p && p.rateEligible === false;
    const typeShort = p => p && p.typeEligible === false;
    function rateAccum(p) { return accumText(p.bipCount, batterBipNeed('rate'), ' 顆擊球'); }
    function typeAccum(p) { return accumText(p.typeBip, batterBipNeed('type'), ' 顆有型態的擊球'); } // WO-31 R-M08
    // 總監 12/24 (REVIEW 14): the radar and the card both show the number; under the batted-ball threshold it carries 「樣本少」 (the count opens with a tap).
    function rateFix(p, key) { return !rateShort(p) || statMissing(p[key]) ? statFix(p[key], 3) : `${statFix(p[key], 3)}<span class="fl-small-sample" role="button" tabindex="0" data-accum data-touch-detail="${rateAccum(p)}" data-touch-detail-label="關閉樣本說明">樣本少</span>`; }
    // table cell: the number, 「樣本少」 under it
    function rateFixCell(p, key) { return rateFix(p, key); }
    function typeFixCell(p) {
      return `<span class="inline-block text-[11px] leading-tight text-slate-500 font-sans font-normal whitespace-nowrap" data-accum title="${typeAccum(p)}"><span aria-hidden="true">滿 ${batterBipNeed('type')} 顆才算<br>目前 ${Math.max(0, Number(p.typeBip) || 0)}</span><span class="wo28-sr-only">${typeAccum(p)}</span></span>`;
    }
    // WO-28 G3 (D-03, NUMBER_INVENTORY 89): hit types by Chinese name with their counts only.
    function hitTypeLabels(p) {
      return [['一壘安打', p.h1], ['二壘安打', p.h2], ['三壘安打', p.h3], ['全壘打', p.hr]].map(([name, n]) => `${name} ${Number(n) || 0}`);
    }
    // WO-28 G3 (D-03/D-04), 總監 12/24 (REVIEW 8): below its data threshold there is no chart, only one line under the title.
    function chartAccumNote(canvas, text) {
      const box = canvas && canvas.parentElement;
      if (!box || !box.parentElement) return;
      let note = box.parentElement.querySelector(':scope > [data-chart-accum]');
      const caption = box.nextElementSibling && box.nextElementSibling !== note ? box.nextElementSibling : note && note.nextElementSibling;
      box.style.display = text ? 'none' : '';
      if (caption) caption.style.display = text ? 'none' : '';
      if (!text) { if (note) note.remove(); return; }
      if (!note) {
        note = document.createElement('p');
        note.setAttribute('data-chart-accum', '');
        note.className = 'text-xs text-slate-400';
        box.after(note);
      }
      note.textContent = text;
    }
    // WO-28 G3 (D-02): leaderboard metrics that wait for a data-layer flag before they are ranked.
    // R72 WO-28 G3 audit (B1): ISO is slugging minus average, both counted per at-bat, so the leaderboard ranks it by the
    // plate-appearance threshold like AVG / SLG; it no longer waits for rateBip balls in play (that made the whole ISO board
    // 「還沒排」). Display only: rateEligible itself and the other entries are unchanged.
    // WO-31 R-M10: the direction shares wait for the same rateBip (50) balls as the profile's direction line (rateShort).
    // WO-31 R-M10: a rate list of fewer than StatsCore.MIN_POOL (6) qualified players shows values without places (the
    // same rule as every PR and rank range on the site). Counting boards keep their places.
    function leaderboardSmallPool(isCounting, n) {
      return !isCounting && n > 0 && n < StatsCore.MIN_POOL;
    }
    const LEADERBOARD_WAIT = Object.freeze({babip: 'rate', seca: 'rate', ld_pct: 'type', pull_pct: 'rate', cent_pct: 'rate', oppo_pct: 'rate'});
    // Shown precision per metric (formatMetric): equal shown values share a place.
    function shownDecimals(key) {
      if (key.endsWith('_pct')) return 3;
      if (key === 'woba_idx' || key === 'rc3_idx') return 0;
      if (RATE_KEYS.includes(key)) return 3;
      if (['ops_plus', 'rc'].includes(key)) return 1;
      if (['rc_3', 'bb_k_ratio'].includes(key)) return 2;
      return 2;
    }
    // WO-28 G3 (D-02, PANEL_SPEC 07): places as text. Only equal shown values share a place (StatsCore.sharedRanks); a
    // range from sampling error needs a per-metric interface that does not exist yet (WO25_INTERFACE_MAP 128, WO-20).
    function leaderboardPlaces(list, key, lowerIsBetter) {
      const values = list.map(p => p[key]);
      const lo = StatsCore.sharedRanks(values, {decimals: shownDecimals(key), lowerIsBetter});
      const n = list.length;
      return lo.map(a => {
        const hi = a + lo.filter(b => b === a).length - 1;
        const short = a === hi ? `第 ${a} 名` : `第 ${a}～${hi} 名`;
        return {lo: a, hi, short, text: n > 1 && a === 1 && hi === n ? `${short}（分不出先後）` : short};
      });
    }
    // WO-28 G3 (D-02, PANEL_SPEC 09): the threshold line in plain words.
    // G3 round 2 (AUDIT_1215 56): the box beside it already reads 「至少 [20] 打席」, so this line no longer repeats the number.
    function leaderboardMinPaText(minPa, edited, counting) {
      if (edited) return '門檻是你自己設的；打席不夠的人不排名';
      if (counting) return '累積數字，不設門檻';
      return '打席不夠的人不排名，門檻可以自己調';
    }
    // G112 D4: RC/3 is always shown once there is a plate appearance; under 6 outs it carries 「樣本少（出局 n）」.
    // WO-28 G3 fix2 (LAYMAN_R2 §3-7/§4-9): a yardstick for 每 3 出局估計得分 = the middle value among the players at the
    // ranking threshold (their own rc_3, nothing recomputed). Fewer than 3 such players → no yardstick.
    function rc3TeamMid(agg) {
      const need = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.rankPa : 20;
      const v = ((agg && agg.players) || []).filter(x => x.pa >= need && !statMissing(x.rc_3)).map(x => Number(x.rc_3)).sort((a, b) => a - b);
      if (v.length < 3) return null;
      const m = v.length >> 1;
      return {value: v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2, n: v.length, need};
    }
    // WO-31 R-M13: the index only (100 = team average, an integer); never the absolute runs.
    // WO-31 G2 (R-M13 compare line): 「指數 28。」 stays on one line and the 樣本少 note (a block .ui-note) follows the
    // full stop, so neither the number nor 「。」 is left alone on a phone line.
    function rc3Sentence(p) {
      const num = statMissing(p && p.rc3_idx) ? NO_DATA : String(Math.round(p.rc3_idx));
      const mark = p && p.rc_small && !statMissing(p.rc3_idx) ? `<span class="text-[10px] text-amber-300/80 font-normal whitespace-nowrap">（樣本少・出局 ${Number(p.rc_outs) || 0}）</span>` : '';
      return `<span style="white-space:nowrap" data-rc3-keep>指數 <b class="text-white">${num}</b>。</span>${mark}`;
    }
    function rc3Text(p) {
      if (statMissing(p && p.rc3_idx)) return NO_DATA;
      const mark = p.rc_small ? `<span class="text-[10px] text-amber-300/80 font-normal whitespace-nowrap">（樣本少・出局 ${Number(p.rc_outs) || 0}）</span>` : '';
      return String(Math.round(p.rc3_idx)) + mark;
    }
    // WO-28 D7/PO-130: the menus now use woba_idx (綜合打擊 wOBA+). An old saved or scripted value 'woba' still works
    // and shows the same wOBA+ number, so one name never carries two numbers.
    // WO-31 R-M13: an old saved 'rc_3' shows the RC/3 index (the absolute value is no longer shown).
    function metricSelectKey(value) { return value === 'woba' ? 'woba_idx' : value === 'rc_3' ? 'rc3_idx' : value; }
    // WO-28 G3 (KNOWN_ISSUES): woba_idx of a 0-PA player is 0 in the data (the WO-29 field, unchanged). The custom chart
    // treats it as missing: no point / bar (Chart.js skips null) and 「—」 in axis labels and tooltips. Display only.
    function customChartValue(d, key) {
      if (!d) return null;
      if (key === 'woba_idx' && !(Number(d.pa) > 0)) return null;
      return d[key];
    }
    function customChartText(key, value, pa) {
      if (key === 'woba_idx') return wobaPlusText({pa: statMissing(value) ? 0 : pa, woba_idx: value}); // 0 PA / missing -> 「—」
      return formatMetric(key, value);
    }
    function customChartName(d, keys) {
      return keys.some(k => k === 'woba_idx') && customChartValue(d, 'woba_idx') === null ? `${d.name}（—）` : d.name;
    }
    function formatMetric(key, value) {
      if (statMissing(value)) return NO_DATA;
      const v = Number(value);
      if (key.endsWith('_pct')) return (v * 100).toFixed(1) + '%';
      if (key === 'woba_idx' || key === 'rc3_idx') return String(Math.round(v)); // WO-28 PO-130 / WO-31 R-M13: an integer index (100 = team average)
      if (RATE_KEYS.includes(key)) return statFix(v, 3);
      if (['ops_plus', 'rc'].includes(key)) return v.toFixed(1);
      if (['rc_3', 'bb_k_ratio'].includes(key)) return v.toFixed(2);
      return String(Math.round(v * 100) / 100);
    }

    // A55/C96/G15: everyone whose shown value equals the best one (rounded to the shown digits). A cumulative stat
    // (positiveOnly) needs a value above 0; a missing value never leads.
    function summaryLeaders(list, valueOf, digits, positiveOnly = false) {
      const shown = p => { const v = valueOf(p); return statMissing(v) ? null : Number(Number(v).toFixed(digits)); };
      const rows = (list || []).map(p => ({ p, v: shown(p) })).filter(r => r.v !== null && (!positiveOnly || r.v > 0));
      if (!rows.length) return [];
      const best = Math.max(...rows.map(r => r.v));
      return rows.filter(r => r.v === best).map(r => r.p);
    }
    window.summaryLeaders = summaryLeaders;

    function renderSummaryCards(agg) {
      const pList = agg.players;
      const minPa = rateQualifyingPa(pList);
      const qualified = pList.filter(p => p.pa >= minPa);
      // A55/G15: leaders share the title on equal shown values; nobody leads with 0 HR or when nobody qualifies.
      const avgLead = summaryLeaders(qualified, p => p.avg, 3);
      const hrLead = summaryLeaders(pList, p => p.hr, 0, true);
      const wrcLead = summaryLeaders(qualified, p => p.ops_plus, 1);
      const topAvg = avgLead[0], topHr = hrLead[0], topWrc = wrcLead[0];
      // WO-28 G3 (D-13): a shared title says which place is shared (「n 人並列第 1 名」). A range from sampling error is not
      // written here: no interface gives one for the batting average leader yet (WO25_INTERFACE_MAP 128, WO-20).
      const leadSub = (lead, extra) => lead.length > 1 ? `${lead.length} 人並列第 1 名${extra}` : `#${NAME_TO_JERSEY[lead[0].name] ?? ''} ${lead[0].name}${extra}`;
      const NUM = v => (statMissing(v) ? NO_DATA : statFix(v, 3));

      // WO-28 G3 (D-09, PO-124): one number per tile; the breakdown that used to sit under it opens in the tap layer
      // (.ui-touch-detail via [data-touch-detail], B39). D-01: the sixth tile says how far above the team average the
      // best attack index is (100 = team average), in 成; the index itself is in the tap layer. Its words may wrap to a
      // second line instead of being cut at 390 px beside the avatar (never truncated).
      // G3 round 2 (G3_VERIFY 7, AUDIT 14, PO-124): the leader tiles show the number and who; 「滿 20 打席才列入」 moved to the
      // tap layer (it broke as 「滿 20／打席才列入」 beside the avatar and crowded the tile).
      const cards = [
        { label: '團隊打擊率', val: statFix(agg.teamAvg, 3), sub: '點開看安打數 ›', detail: `團隊打擊率 ${statFix(agg.teamAvg, 3)}：安打 ${agg.totalH}`, player: null },
        { label: '團隊整體攻擊 (OPS)', val: statFix(agg.teamOps, 3), sub: '點開看上壘率、長打率 ›', detail: `團隊整體攻擊 (OPS) ${statFix(agg.teamOps, 3)}＝上壘率 ${NUM(agg.teamObp)}＋長打率 ${NUM(agg.teamSlg)}`, player: null },
        { label: '區間總打席', val: agg.totalPa, sub: '點開看全壘打數 ›', detail: `區間總打席 ${agg.totalPa}：全壘打 ${agg.totalHr} 支`, player: null },
        { label: '區間打擊王', val: topAvg ? statFix(topAvg.avg, 3) : NO_DATA, sub: topAvg ? leadSub(avgLead, '') : `無人滿 ${minPa} 打席`, player: avgLead.length === 1 ? topAvg.name : null,
          chart: topAvg ? flVsTeamBar(topAvg.avg, agg.teamAvg, v => statFix(v, 3), '打擊率') : '',
          detail: topAvg ? `打擊率 ${statFix(topAvg.avg, 3)}；隊平均 ${statFix(agg.teamAvg, 3)}；滿 ${minPa} 打席才列入` : '' },
        { label: '區間全壘打王', val: topHr ? `${topHr.hr} 支` : NO_DATA, sub: topHr ? leadSub(hrLead, '') : '區間內還沒有全壘打', player: hrLead.length === 1 ? topHr.name : null },
        { label: '攻擊指數最高', val: topWrc ? String(Math.round(topWrc.ops_plus)) : NO_DATA, sub: topWrc ? leadSub(wrcLead, '') : `無人滿 ${minPa} 打席`,
          chart: topWrc ? flVsTeamBar(topWrc.ops_plus, 100, v => String(Math.round(v)), '攻擊指數') : '',
          detail: topWrc ? `攻擊指數 ${Math.round(topWrc.ops_plus)}（100＝隊平均）；滿 ${minPa} 打席才列入。攻擊指數＝自己的整體攻擊 ÷ 全隊整體攻擊 × 100` : '', player: wrcLead.length === 1 ? topWrc.name : null }
      ];


      document.getElementById('teamSummaryCards').innerHTML = cards.map(c => `
        <div class="bg-slate-900/90 border border-slate-800/90 rounded-2xl p-3 sm:p-4 flex items-center justify-between gap-2 sm:gap-3 shadow-lg hover:border-slate-700 transition">
          <div class="flex-1 min-w-0${c.detail ? ' cursor-pointer' : ''}"${c.detail ? ` role="button" tabindex="0" data-touch-detail="${escHtml(c.detail)}" data-touch-detail-label="關閉細項" data-summary-detail` : ''}>
            <span class="text-[10px] sm:text-[11px] font-semibold text-slate-400 block truncate">${c.label}</span>
            <span class="${c.small ? 'text-lg sm:text-xl leading-tight' : 'text-xl sm:text-2xl truncate'} font-black text-sky-400 my-0.5 block tracking-tight tabular-nums" data-summary-val>${c.val}</span>
            ${c.chart || ''}
            <span class="text-[9px] sm:text-[10px] text-slate-500 block leading-tight" style="overflow-wrap:anywhere">${c.sub}</span>
          </div>
          ${c.player ? `<div class="shrink-0 cursor-pointer" onclick="selectedPlayerName=${jsArg(c.player)}; switchMainTab('tabProfile');" title="點擊檢視 ${c.player} 檔案">${renderAvatarElement(c.player, 'w-12 h-12 sm:w-16 sm:h-16 text-base sm:text-xl ring-2 ring-sky-400/80 shadow-md hover:scale-105 transition')}</div>` : ''}
        </div>
      `).join('');
      if (typeof window !== 'undefined' && window.flSimpleTeam) window.flSimpleTeam(agg);
    }


    function renderLeaderboard(agg) {
      const metric = metricSelectKey(document.getElementById('leaderboardMetricSelect').value);
      // 比率類指標預設套用區間打席門檻（單一門檻 batter.rankPa，PO-123 起 20 打席）；累積類（打席、安打、全壘打、保送、創造得分）不設門檻。教練改過門檻就沿用教練的值。
      const COUNTING_METRICS = ['pa', 'h', 'hr', 'bb', 'rc'];
      const minPaInput = document.getElementById('leaderboardMinPa');
      const autoMinPa = COUNTING_METRICS.includes(metric) ? 0 : rateQualifyingPa(agg.players);
      if (!leaderboardMinPaEdited) minPaInput.value = autoMinPa;
      const minPa = Number(minPaInput.value) || 0;


      const info = leaderboardGlossary[metric] || { title: metric, formula: '', desc: '' };
      // WO-19 A1 (PO-102): the card shows the metric and its 打席 rule; the formula and the explanation open on tap.
      document.getElementById('leaderboardMetricCard').innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-1">
          <span class="font-bold text-amber-300 text-xs" data-leaderboard-metric-title>${info.title}</span>
        </div>
        <p class="text-[10px] text-slate-400" data-leaderboard-min-pa>${leaderboardMinPaText(minPa, leaderboardMinPaEdited, COUNTING_METRICS.includes(metric))}</p>
        <details class="lb-metric-more" data-leaderboard-more>
          <summary>公式與說明</summary>
          ${info.formula ? `<span class="font-mono text-sky-400 text-[10px] sm:text-[11px] bg-slate-900 px-2 py-0.5 rounded-md border border-slate-800">${info.formula}</span>` : ''}
          <p class="text-[10px] sm:text-[11px] text-slate-300 leading-relaxed">${info.desc}</p>
        </details>
      `;


      const isAscending = metric.endsWith('_asc');
      const realKey = isAscending ? metric.replace('_asc', '') : metric;
      // Batted-ball metrics rank only players with scorebook batted-ball types.
      const needsTracking = ['ld_pct', 'pull_pct', 'oppo_pct'].includes(realKey);
      // R03: a player with no value for this metric (no sample) is left out, not ranked as 0.
      let filtered = agg.players.filter(p => p.pa >= minPa && !statMissing(p[realKey]) && (!needsTracking || p.tracked) && (!['pull_pct','cent_pct','oppo_pct'].includes(realKey) || p.directionTracked));
      if (needsTracking) {
        document.getElementById('leaderboardMetricCard').insertAdjacentHTML('beforeend', '<p class="text-[10px] text-amber-300">此指標只列出有場記擊球型態紀錄的球員；只有手動補登日誌者不列入排名。</p>');
      }


      filtered.sort((a, b) => {
        const valA = a[realKey] ?? 0;
        const valB = b[realKey] ?? 0;
        return isAscending ? valA - valB : valB - valA;
      });


      const formatVal = (val, key) => formatMetric(key, val);
      // WO-28 G3 (D-02, NUMBER_INVENTORY 61/62/65/69): BABIP / SecA wait for rateBip balls in play (ISO: PA gate only, B1), LD% for typeBip
      // typed balls (the data-layer flags rateEligible / typeEligible). A player below the flag is not ranked: the row
      // stays at the bottom with 「還沒排」 and 「資料累積中（目前 n／需要 m）」 instead of a rate. Display only.
      const waitKind = LEADERBOARD_WAIT[realKey] || null;
      const waits = p => (waitKind === 'rate' ? rateShort(p) : waitKind === 'type' ? typeShort(p) : false);
      const waiting = filtered.filter(waits).sort((a, b) => (Number(waitKind === 'type' ? b.typeBip : b.bipCount) || 0) - (Number(waitKind === 'type' ? a.typeBip : a.bipCount) || 0));
      filtered = filtered.filter(p => !waits(p));
      // PANEL_SPEC 19: BB/K with no strikeout has no ratio; the player is listed (not ranked) as 「沒被三振（保送 n 次）」.
      const noK = realKey === 'bb_k_ratio' ? agg.players.filter(p => p.pa >= minPa && Number(p.k) === 0 && Number(p.pa) > 0) : [];
      waiting.push(...noK);
      // WO-28 G3 (D-02, NUMBER_INVENTORY 55): a place is written as text; players with the same shown value share it
      // (StatsCore.sharedRanks at the shown precision): 「第 a 名」 or 「第 a～b 名」, and 「（分不出先後）」 when everyone ties.
      const places = leaderboardPlaces(filtered, realKey, isAscending);
      // WO-31 R-M10: a rate list of fewer than StatsCore.MIN_POOL (6) players shows the values without places, the same
      // rule as every PR and rank range on the site. Counting boards (PA, H, HR, BB, RC) keep their places.
      if (leaderboardSmallPool(COUNTING_METRICS.includes(metric), filtered.length)) {
        places.forEach(pl => { pl.lo = 99; pl.short = '先不排'; pl.text = `夠格的不到 ${StatsCore.MIN_POOL} 人，先不排`; pl.noPlace = true; });
        document.getElementById('leaderboardMetricCard').insertAdjacentHTML('beforeend', `<p class="text-[10px] text-slate-400" data-leaderboard-small-pool>夠格的不到 ${StatsCore.MIN_POOL} 人，只列數值，先不排名次。</p>`);
      }


      const podium = document.getElementById('leaderboardPodium');
      const top3 = filtered.slice(0, 3);
      const waitNote = waitKind && !top3.length && waiting.length
        ? `<div class="col-span-full rounded-2xl border border-dashed border-slate-700 bg-slate-950/40 p-3 text-xs text-slate-400" data-leaderboard-waiting>還沒有人可以排名。擊球最多的人：${waitKind === 'type' ? typeAccum(waiting[0]) : rateAccum(waiting[0])}</div>` : '';
      const podiumColors = [
        { border: 'border-amber-400/70', bg: 'bg-gradient-to-br from-amber-950/30 to-slate-900', text: 'text-amber-300', title: '第 1 名', ring: 'ring-4 ring-amber-400 shadow-xl shadow-amber-500/30' },
        { border: 'border-slate-300/60', bg: 'bg-gradient-to-br from-slate-800/40 to-slate-900', text: 'text-slate-200', title: '第 2 名', ring: 'ring-4 ring-slate-300 shadow-xl shadow-slate-400/20' },
        { border: 'border-amber-700/60', bg: 'bg-gradient-to-br from-amber-900/25 to-slate-900', text: 'text-amber-600', title: '第 3 名', ring: 'ring-4 ring-amber-700 shadow-xl shadow-amber-800/20' }
      ];


      podium.innerHTML = top3.map((p, idx) => `
        <div class="border ${podiumColors[idx].border} ${podiumColors[idx].bg} rounded-2xl p-3.5 sm:p-4 flex items-center space-x-3.5 shadow-xl">
          <div class="text-2xl sm:text-3xl font-black ${podiumColors[idx].text} w-5 sm:w-6 text-center tabular-nums">${places[idx].noPlace ? '·' : places[idx].lo}</div>
          <div class="shrink-0 cursor-pointer" onclick="selectedPlayerName=${jsArg(p.name)}; switchMainTab('tabProfile');" title="點擊檢視 ${p.name} 檔案">
            ${renderAvatarElement(p.name, 'w-16 h-16 sm:w-20 sm:h-20 text-2xl sm:text-3xl ' + podiumColors[idx].ring)}
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex justify-between items-center">
              <span class="font-black text-white text-sm sm:text-base truncate">#${NAME_TO_JERSEY[p.name] ?? "--"} ${p.name}</span>
              <span class="text-[9px] sm:text-[10px] ${podiumColors[idx].text} px-2 py-0.5 rounded-full bg-slate-950/80 border border-slate-800 whitespace-nowrap" data-leaderboard-place>${places[idx].text}</span>
            </div>
            <div class="flex justify-between items-baseline mt-1.5">
              <span class="text-[11px] sm:text-xs text-slate-400">${p.pa} 打席</span>
              <span class="text-lg sm:text-xl font-black font-mono text-sky-400 tabular-nums">${formatVal(p[realKey], realKey)}</span>
            </div>
          </div>
        </div>
      `).join('') + waitNote;


      // WO-20 圖表段 (PO-270/274, DVZ-14/17/23): every ranked row's metric cell gets a bar from 0 (index metrics: from 100,
      // ▲▼) with the team value as a grey dashed tick where the team has one; the number stays written beside it.
      const LB_INDEX = ['ops_plus', 'woba_idx', 'rc3_idx'];
      const LB_TEAM = {avg: agg.teamAvg, obp: agg.teamObp, slg: agg.teamSlg, ops: agg.teamOps, iso: agg.teamSlg - agg.teamAvg};
      const lbMax = Math.max(0, ...filtered.map(p => Number(p[realKey])).filter(Number.isFinite), Number(LB_TEAM[realKey]) || 0);
      const lbBar = p => statMissing(p[realKey]) ? '' : LB_INDEX.includes(realKey) ? flDivergeBar(p[realKey], info.title)
        : flMeterBar(p[realKey], LB_TEAM[realKey], lbMax, `${info.title} ${formatVal(p[realKey], realKey)}${statMissing(LB_TEAM[realKey]) ? '' : `，隊平均 ${formatVal(LB_TEAM[realKey], realKey)}`}`);
      if (filtered.length) document.getElementById('leaderboardMetricCard').insertAdjacentHTML('beforeend', `<p class="text-[10px] text-slate-400" data-leaderboard-bar-key>${LB_INDEX.includes(realKey) ? '長條從 100（隊平均）往右是高於、往左是低於' : statMissing(LB_TEAM[realKey]) ? '長條：數值（最長＝本榜最高）' : `長條：數值｜灰色虛線：隊平均 ${formatVal(LB_TEAM[realKey], realKey)}`}</p>`);
      const tbody = document.getElementById('leaderboardTableBody');
      tbody.innerHTML = '';
      [...filtered, ...waiting].forEach((p, idx) => {
        const wait = idx >= filtered.length;
        const place = wait ? null : places[idx];
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-800/60 transition cursor-pointer';
        tr.onclick = () => {
          selectedPlayerName = p.name;
          switchMainTab('tabProfile');
        };


        const zeroK = noK.includes(p);
        const rankBadge = wait ? `<span class="text-slate-500 text-[11px]" data-leaderboard-place>${zeroK ? '先不比' : '還沒排'}</span>`
          : place.lo <= 3
          ? `<span class="px-2.5 py-0.5 rounded-full font-black text-xs whitespace-nowrap ${place.lo === 1 ? 'bg-amber-500/20 text-amber-300' : place.lo === 2 ? 'bg-slate-300/20 text-slate-200' : 'bg-amber-700/20 text-amber-500'}" data-leaderboard-place aria-label="${place.short}">${place.short.replace(/第 | 名/g, '')}</span>`
          : `<span class="text-slate-500 whitespace-nowrap" data-leaderboard-place aria-label="${place.short}">${place.short.replace(/第 | 名/g, '')}</span>`;


        tr.innerHTML = `
          <td class="p-3 text-center tabular-nums">${rankBadge}</td>
          <td class="p-3 font-bold text-white flex items-center space-x-3">
            ${renderAvatarElement(p.name, 'w-10 h-10 sm:w-11 sm:h-11 text-sm ring-1 ring-slate-700')}
            <span>${NAME_TO_JERSEY[p.name] !== undefined ? `<span class="text-slate-400 font-mono text-xs mr-1">#${NAME_TO_JERSEY[p.name]}</span>` : ''}${p.name}</span>
          </td>
          <td class="p-3 text-center font-mono tabular-nums">${p.pa}</td>
          <td class="p-3 text-center font-mono tabular-nums">${p.ab}</td>
          <td class="p-3 text-center font-mono tabular-nums">${p.h}</td>
          <td class="p-3 text-center font-mono tabular-nums">${p.hr}</td>
          <td class="p-3 text-center font-mono tabular-nums">${statFix(p.avg, 3)}</td>
          <td class="p-3 text-center font-mono tabular-nums">${statFix(p.obp, 3)}</td>
          <td class="p-3 text-center font-mono tabular-nums">${statFix(p.slg, 3)}</td>
          <td class="p-3 text-center font-mono tabular-nums">${statFix(p.ops, 3)}</td>
          <td class="p-3 text-center font-mono tabular-nums">${statFix(p.ops_plus, 1)}</td>
          <td class="p-3 text-center font-mono font-black text-amber-400 text-sm tabular-nums">${zeroK ? `<span class="text-[11px] text-slate-400 font-sans font-normal whitespace-nowrap" data-no-k>沒被三振（保送 ${Number(p.bb) || 0} 次）</span>` : wait ? (waitKind === 'type' ? typeFixCell(p) : rateFixCell(p, realKey)) : `${formatVal(p[realKey], realKey)}${lbBar(p).replace('class="fl-', 'data-lb-bar class="fl-')}`}</td>
        `;
        tbody.appendChild(tr);
      });
    }


    function populateCompareSelect(players) {
      const selA = document.getElementById('comparePlayerA');
      const selB = document.getElementById('comparePlayerB');
      if (!selA || !selB) return;
      selA.disabled = selB.disabled = players.length === 0;
      if (!players.length) {
        selA.innerHTML = selB.innerHTML = '<option value="">此日期範圍內沒有打擊紀錄</option>';
        return;
      }


      if (!comparePlayerAName || !players.find(p => p.name === comparePlayerAName)) {
        comparePlayerAName = players[0].name;
      }
      if (!comparePlayerBName || !players.find(p => p.name === comparePlayerBName)) {
        comparePlayerBName = players.length > 1 ? players[1].name : players[0].name;
      }


      selA.innerHTML = players.map(d => {
        const j = NAME_TO_JERSEY[d.name] !== undefined ? `#${NAME_TO_JERSEY[d.name]} ` : '';
        return `<option value="${d.name}" ${d.name === comparePlayerAName ? 'selected' : ''}>${j}${d.name}</option>`;
      }).join('');
      selB.innerHTML = players.map(d => {
        const j = NAME_TO_JERSEY[d.name] !== undefined ? `#${NAME_TO_JERSEY[d.name]} ` : '';
        return `<option value="${d.name}" ${d.name === comparePlayerBName ? 'selected' : ''}>${j}${d.name}</option>`;
      }).join('');
    }


    function renderComparison(agg) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      const pList = agg.players;
      if (pList.length === 0) {
        populateCompareSelect([]);
        for (const id of ['compareCardA', 'compareCardB', 'compareTableBody', 'compareSprayPointsA', 'compareSprayPointsB', 'compareSprayStatsA', 'compareSprayStatsB', 'compareSprayTacticalSummary']) {
          const el = document.getElementById(id); if (el) el.innerHTML = '';
        }
        document.getElementById('compareCardA').textContent = '此日期範圍內沒有打擊紀錄';
        document.getElementById('compareHeadA').textContent = '選手 A';
        document.getElementById('compareHeadB').textContent = '選手 B';
        document.getElementById('compareSprayTitleA').textContent = '選手 A 噴流落點';
        document.getElementById('compareSprayTitleB').textContent = '選手 B 噴流落點';
        document.getElementById('compareSprayCountA').textContent = document.getElementById('compareSprayCountB').textContent = '落點 0 球';
        if (compareRadarChartInst) { compareRadarChartInst.destroy(); compareRadarChartInst = null; }
        return;
      }


      populateCompareSelect(pList);


      const pA = pList.find(p => p.name === comparePlayerAName) || pList[0];
      const pB = pList.find(p => p.name === comparePlayerBName) || (pList.length > 1 ? pList[1] : pList[0]);


      document.getElementById('compareHeadA').innerHTML = `
        <div class="flex items-center justify-center gap-2">
          ${renderAvatarElement(pA.name, 'w-8 h-8 sm:w-9 sm:h-9 text-sm ring-2 ring-sky-400')}
          <span>#${NAME_TO_JERSEY[pA.name] ?? ''} ${pA.name}</span>
        </div>
      `;
      document.getElementById('compareHeadB').innerHTML = `
        <div class="flex items-center justify-center gap-2">
          ${renderAvatarElement(pB.name, 'w-8 h-8 sm:w-9 sm:h-9 text-sm ring-2 ring-amber-400')}
          <span>#${NAME_TO_JERSEY[pB.name] ?? ''} ${pB.name}</span>
        </div>
      `;


      const tagsA = (playerTags[pA.name] || []).map(t => `<span class="bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px] px-2 py-0.5 rounded-full font-medium">#${t}</span>`).join(' ');
      const tagsB = (playerTags[pB.name] || []).map(t => `<span class="bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px] px-2 py-0.5 rounded-full font-medium">#${t}</span>`).join(' ');


      document.getElementById('compareCardA').innerHTML = `
        <div class="flex items-center space-x-3 sm:space-x-4">
          <div class="shrink-0 cursor-pointer" onclick="selectedPlayerName=${jsArg(pA.name)}; switchMainTab('tabProfile');" title="點擊檢視 ${pA.name} 檔案">
            ${renderAvatarElement(pA.name, 'w-24 h-24 sm:w-28 sm:h-28 text-3xl sm:text-4xl ring-4 ring-sky-500/70 shadow-2xl')}
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex justify-between items-baseline">
              <span class="text-lg sm:text-xl font-black text-sky-400 truncate">#${NAME_TO_JERSEY[pA.name] ?? ""} ${pA.name}</span>
              <span class="text-xs font-mono text-slate-400">打席 ${pA.pa}</span>
            </div>
            ${tagsA ? `<div class="flex flex-wrap gap-1 mt-1">${tagsA}</div>` : ''}
            <p class="text-xs text-slate-300 font-mono mt-1 tabular-nums">打擊率／上壘率／長打率 <span class="g3-cmp-stat">${statFix(pA.avg, 3)} / ${statFix(pA.obp, 3)} / ${statFix(pA.slg, 3)}</span></p>
            <p class="text-xs text-slate-400 font-mono mt-0.5 tabular-nums"><span class="g3-cmp-stat">整體攻擊 (OPS) ${statFix(pA.ops, 3)}</span><span class="g3-cmp-stat">保送率 ${statPct(pA.bb_pct, 1)}</span></p>
          </div>
        </div>
      `;


      document.getElementById('compareCardB').innerHTML = `
        <div class="flex items-center space-x-3 sm:space-x-4">
          <div class="shrink-0 cursor-pointer" onclick="selectedPlayerName=${jsArg(pB.name)}; switchMainTab('tabProfile');" title="點擊檢視 ${pB.name} 檔案">
            ${renderAvatarElement(pB.name, 'w-24 h-24 sm:w-28 sm:h-28 text-3xl sm:text-4xl ring-4 ring-amber-500/70 shadow-2xl')}
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex justify-between items-baseline">
              <span class="text-lg sm:text-xl font-black text-amber-400 truncate">#${NAME_TO_JERSEY[pB.name] ?? ""} ${pB.name}</span>
              <span class="text-xs font-mono text-slate-400">打席 ${pB.pa}</span>
            </div>
            ${tagsB ? `<div class="flex flex-wrap gap-1 mt-1">${tagsB}</div>` : ''}
            <p class="text-xs text-slate-300 font-mono mt-1 tabular-nums">打擊率／上壘率／長打率 <span class="g3-cmp-stat">${statFix(pB.avg, 3)} / ${statFix(pB.obp, 3)} / ${statFix(pB.slg, 3)}</span></p>
            <p class="text-xs text-slate-400 font-mono mt-0.5 tabular-nums"><span class="g3-cmp-stat">整體攻擊 (OPS) ${statFix(pB.ops, 3)}</span><span class="g3-cmp-stat">保送率 ${statPct(pB.bb_pct, 1)}</span></p>
          </div>
        </div>
      `;


      // Same metric groups and order as the leaderboard and the custom chart (綜合產值 → 打擊三圍 → 紀律 → 擊球品質 → 基礎累積).
      // WO-28 item 6 (B19): neutral rows (NEUTRAL_METRICS) and rows without a range only list both numbers, no badge.
      // Rows with a range: the two 95% ranges overlap → 「看不出差別」, else 「A 較高」 (AbilityCard.selfCompare rule).
      const metricsMeta = [
        { group: '綜合產值' },
        { key: 'ops_plus', label: '攻擊指數（隊平均＝100）', sub: '隊平均有算進他自己', fmt: v => v.toFixed(1) },
        { key: 'woba_idx', label: '綜合打擊指數 (wOBA+)', sub: WOBA_PLUS_SUB, fmt: v => v.toFixed(0), text: p => wobaPlusText(p), range: 'woba' },
        { key: 'ops', label: '整體攻擊 (OPS)', fmt: v => statFix(v, 3) },
        { key: 'rc', label: '創造分 (RC)', fmt: v => v.toFixed(1), neutral: true },
        { key: 'rc3_idx', label: '每 3 出局估計得分指數', sub: '100＝隊平均', fmt: v => v.toFixed(0) }, // WO-31 R-M13
        { group: '打擊三圍與長打' },
        { key: 'avg', label: '打擊率 (AVG)', fmt: v => statFix(v, 3), range: 'avg' },
        { key: 'obp', label: '上壘率 (OBP)', fmt: v => statFix(v, 3), range: 'obp' },
        { key: 'slg', label: '長打率 (SLG)', fmt: v => statFix(v, 3), range: 'slg' },
        { key: 'iso', label: '長打力 (ISO)', fmt: v => statFix(v, 3), range: 'iso' },
        { key: 'babip', label: '場內安打率 (BABIP)', fmt: v => statFix(v, 3), neutral: true },
        { group: '紀律與接觸' },
        { key: 'bb_pct', label: '保送率 (BB%)', fmt: v => (v * 100).toFixed(1) + '%', range: 'bb_pct' },
        { key: 'k_pct', label: '三振率 (K%)', fmt: v => (v * 100).toFixed(1) + '%', lowerBetter: true, range: 'k_pct' },
        { key: 'bb_k_ratio', label: '保送／三振 (BB/K)', fmt: v => v.toFixed(2) },
        { key: 'contact_pct', label: '沒被三振的打數比例', fmt: v => (v * 100).toFixed(1) + '%', range: 'contact' },
        { group: '擊球品質與方向（場記擊球型態）' },
        { key: 'ld_pct', label: '平飛球比例 (LD%)', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { key: 'gb_pct', label: '滾地球比例', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { key: 'fb_pct', label: '高飛球比例', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { key: 'pu_pct', label: '內野高飛比例', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { key: 'pull_pct', label: '拉打率 (Pull%)', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { key: 'cent_pct', label: '中線比例', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { key: 'oppo_pct', label: '推打方向比例 (Oppo%)', fmt: v => (v * 100).toFixed(1) + '%', neutral: true },
        { group: '基礎累積' },
        { key: 'pa', label: '打席數 (PA)', fmt: v => v, neutral: true },
        { key: 'ab', label: '打數 (AB)', fmt: v => v, neutral: true },
        { key: 'h', label: '安打數 (H)', fmt: v => v, neutral: true },
        { key: 'hr', label: '全壘打 (HR)', fmt: v => v, neutral: true }
      ];
      const rangesA = compareRanges(pA.name), rangesB = compareRanges(pB.name);


      const tbody = document.getElementById('compareTableBody');
      tbody.innerHTML = '';


      // Batted-ball metrics exist only for players with scorebook batted-ball types.
      const STATCAST_KEYS = ['ld_pct', 'gb_pct', 'fb_pct', 'pu_pct', 'pull_pct', 'cent_pct', 'oppo_pct'];
      // WO-31 G2 (R-M13 label): keep the closing 「得分指數」 together so 「指數」 never sits alone on a phone line. Word joiners
      // (U+2060), not a nowrap span: .ui-wrap-table forces white-space normal !important on the first column.
      const labelCell = m => `<td class="p-3 font-medium text-slate-200">${String(m.label).replace(/得分指數$/, '得\u2060分\u2060指\u2060數')}${m.sub ? `<span class="block text-[10px] text-slate-500 font-normal">${m.sub}</span>` : ''}</td>`;
      // WO-28 G3 fix2 (LAYMAN_R2 §4-2): the reason for 「還分不出」 is written once, just above the table (outside the table,
      // so the phone column folding still sees only metric rows).
      {
        const table = tbody.closest('table');
        let note = table.parentElement.querySelector(':scope > [data-compare-note]');
        if (!note) {
          note = document.createElement('p');
          note.className = 'px-3 py-2 text-[11px] text-slate-400 bg-slate-950/40';
          note.dataset.compareNote = '';
          table.before(note);
        }
        // the summary chart sits above the note and the table (PO-270: a table only with a chart that sums it up)
        let db = table.parentElement.querySelector(':scope > [data-compare-dumbbell-box]');
        if (!db) { db = document.createElement('div'); db.dataset.compareDumbbellBox = ''; note.before(db); }
        const f3 = v => statFix(v, 3);
        db.innerHTML = flDumbbell([
          { label: '打擊率', a: pA.avg, b: pB.avg, team: agg.teamAvg, fmt: f3 },
          { label: '上壘率', a: pA.obp, b: pB.obp, team: agg.teamObp, fmt: f3 },
          { label: '長打率', a: pA.slg, b: pB.slg, team: agg.teamSlg, fmt: f3 },
          { label: '整體攻擊', a: pA.ops, b: pB.ops, team: agg.teamOps, fmt: f3 },
          { label: '攻擊指數', a: pA.ops_plus, b: pB.ops_plus, team: 100, fmt: v => String(Math.round(v)) }
        ], pA.name, pB.name);
        note.innerHTML = `中間欄的意思：「某人較高」＝差得夠多，不像只是運氣；「還分不出」＝兩人打席都還少，這個差距可能只是運氣；「只列數字」＝這列不判斷誰好。`;
      }
      // R72 WO-28 G3 director ruling 2: ISO is per at-bat, so it follows the PA gate like AVG/SLG (no 50-ball wait). Display only.
      const RATE_GATED = ['babip'], TYPE_GATED = ['ld_pct', 'gb_pct', 'fb_pct', 'pu_pct'];
      metricsMeta.forEach(m => {
        // WO-28 G3 fix2 (LAYMAN_R2 §4-2/門檻-3): below 50 batted balls (25 typed balls) the profile shows 「資料累積中」;
        // the comparison now says the same instead of a number. Display only (rateEligible / typeEligible unchanged).
        // G3 round 2 (AUDIT_1215 10): when neither player has batted-ball types (or directions) yet, the four type rows (three
        // direction rows) fold into one short grey row instead of a column of 「無資料」.
        // The folded row keeps the four cells of a metric row, so the phone column folding still reads it as one.
        const emptyBoth = TYPE_GATED.includes(m.key) ? (!pA.tracked && !pB.tracked ? ['pu_pct', '擊球型態'] : null)
          : ['pull_pct', 'cent_pct', 'oppo_pct'].includes(m.key) ? (!pA.directionTracked && !pB.directionTracked ? ['oppo_pct', '擊球方向'] : null) : null;
        if (emptyBoth) {
          if (m.key === emptyBoth[0]) {
            const tr = document.createElement('tr');
            tr.dataset.compareEmpty = TYPE_GATED.includes(m.key) ? '4' : '3'; // metrics folded into this row
            tr.innerHTML = `${labelCell({label: emptyBoth[1]})}<td class="p-3 text-center text-slate-500">還沒記</td><td class="p-3 text-center"><span class="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">資料不足</span></td><td class="p-3 text-center text-slate-500">還沒記</td>`;
            tbody.appendChild(tr);
          }
          return;
        }
        const gate = RATE_GATED.includes(m.key) ? rateShort : TYPE_GATED.includes(m.key) ? typeShort : null;
        if (gate && (gate(pA) || gate(pB))) {
          // Same two short lines as the other narrow tables (A-49): 「滿 50 顆才算／目前 n」; the full sentence stays for screen readers and the tooltip.
          const side = p => gate(p) ? (gate === rateShort ? rateFixCell(p, m.key) : typeFixCell(p)) : (statMissing(p[m.key]) ? NO_DATA : m.fmt(Number(p[m.key])));
          const tr = document.createElement('tr');
          tr.className = 'hover:bg-slate-800/50 transition';
          tr.innerHTML = `
            ${labelCell(m)}
            <td class="p-3 text-center font-mono text-slate-400 tabular-nums">${side(pA)}</td>
            <td class="p-3 text-center"><span class="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400" data-compare-verdict="accum">累積中</span></td>
            <td class="p-3 text-center font-mono text-slate-400 tabular-nums">${side(pB)}</td>
          `;
          tbody.appendChild(tr);
          return;
        }
        if (m.group) {
          const tr = document.createElement('tr');
          tr.className = 'ui-group-row';
          tr.innerHTML = `<td colspan="4" class="px-3 pt-3 pb-1 text-[11px] font-bold text-sky-300 bg-slate-950/60">${m.group}</td>`;
          tbody.appendChild(tr);
          return;
        }
        const missingA = statMissing(pA[m.key]), missingB = statMissing(pB[m.key]); // WO-22: no sample is not 0
        const valA = missingA ? 0 : Number(pA[m.key]);
        const valB = missingB ? 0 : Number(pB[m.key]);
        const textA = m.text ? m.text(pA) : m.fmt(valA), textB = m.text ? m.text(pB) : m.fmt(valB);
        const directionMetric = ['pull_pct','cent_pct','oppo_pct'].includes(m.key);
        const availableA = directionMetric ? pA.directionTracked : pA.tracked, availableB = directionMetric ? pB.directionTracked : pB.tracked;
        if ((STATCAST_KEYS.includes(m.key) && (!availableA || !availableB)) || missingA || missingB) {
          const tr = document.createElement('tr');
          tr.className = 'hover:bg-slate-800/50 transition';
          tr.innerHTML = `
            ${labelCell(m)}
            <td class="p-3 text-center font-mono text-slate-400 tabular-nums">${(STATCAST_KEYS.includes(m.key) ? availableA : true) && !missingA ? textA : NO_DATA}</td>
            <td class="p-3 text-center"><span class="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">資料不足</span></td>
            <td class="p-3 text-center font-mono text-slate-400 tabular-nums">${(STATCAST_KEYS.includes(m.key) ? availableB : true) && !missingB ? textB : NO_DATA}</td>
          `;
          tbody.appendChild(tr);
          return;
        }

        const verdict = compareVerdict(m, rangesA[m.range], rangesB[m.range]);
        let leadHtml = '';
        let classA = 'font-mono text-slate-300 tabular-nums';
        let classB = 'font-mono text-slate-300 tabular-nums';
        if (verdict === 'same') {
          leadHtml = '<span class="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400" data-compare-verdict="same">還分不出</span>';
        } else if (verdict === 'a') {
          leadHtml = `<span class="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800/60 font-bold" data-compare-verdict="a">${escHtml(pA.name)} ${m.lowerBetter ? '較好' : '較高'}</span>`;
          classA = 'font-mono text-sky-400 font-bold tabular-nums';
        } else if (verdict === 'b') {
          leadHtml = `<span class="text-[10px] px-2 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800/60 font-bold" data-compare-verdict="b">${escHtml(pB.name)} ${m.lowerBetter ? '較好' : '較高'}</span>`;
          classB = 'font-mono text-amber-400 font-bold tabular-nums';
        } else if (!m.neutral) {
          // WO-28 G3 fix2 (LAYMAN_R2 §4-2): rows without a range (攻擊指數, OPS …) said nothing; they now say so.
          leadHtml = '<span class="text-[10px] px-2 py-0.5 rounded bg-slate-800/40 text-slate-500" data-compare-verdict="none">只列數字</span>';
        }

        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-800/50 transition';
        if (m.neutral) tr.dataset.neutral = '1';
        tr.innerHTML = `
          ${labelCell(m)}
          <td class="p-3 text-center ${classA}">${textA}</td>
          <td class="p-3 text-center">${leadHtml}</td>
          <td class="p-3 text-center ${classB}">${textB}</td>
        `;
        tbody.appendChild(tr);
      });


      // WO-25 item 26: one axis list (StatsCore.RADAR_AXES) for both radars and the diagnosis bars.
      // WO-20 批 2 (R1/R3/R4, PO-255): both players' actual values on the scale centred on the team average (no PR).
      // DVZ: A = neutral solid line, B = second data colour dashed, no fill, no legend (the names sit above the chart).
      const radarModel = batterRadarModel(pList);
      const rA = radarModel.radii(pA), rB = radarModel.radii(pB);


      const radarCanvas = document.getElementById('compareRadarChart');
      if (radarCanvas && radarCanvas.getContext) {
        const radarCtx = radarCanvas.getContext('2d');
        const shortA = rA.some(v => v === null);
        const shortB = rB.some(v => v === null);
        const emptyBoth = rA.every(v => v === null) && rB.every(v => v === null);
        radarLead('compareRadarChart', [rA, rB], [pA.name, pB.name]);
        radarSampleNote(radarCanvas, emptyBoth ? '兩人四項都還不能畫，先不畫雷達（四項數值點下方看）'
          : shortA || shortB ? `${[shortA ? unrankedText(pA, true) : '', shortB ? unrankedText(pB, true) : ''].filter(Boolean).join('；')}：空白的軸還沒有數字，數值點下方看。` : '',
          [{p: pA, who: pA.name}, {p: pB, who: pB.name}], emptyBoth);
        radarScaleBox(radarCanvas, emptyBoth ? '' : radarScaleHtml(radarModel));
        const dvR = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', s2: '#7aa7ff', avg: '#8e98a6', ink2: '#b4bcc8'};
        const PAIR_INK = {a: '#38bdf8', b: '#fbbf24'}; // 總監 12/24: the left player is blue and the right one gold on the whole page (.fl-db-dot); grey dashes = team average
        compareRadarChartInst = upsertChart(compareRadarChartInst, radarCtx, {
          type: 'radar',
          data: {
            labels: radarAxisLabels([{valueTexts: radarModel.texts(pA)}, {valueTexts: radarModel.texts(pB)}]), // name + each player's number (G3 round 2)
            datasets: [
              {
                label: pA.name,
                data: rA,
                valueTexts: radarModel.texts(pA),
                fill: false,
                borderColor: PAIR_INK.a,
                pointBackgroundColor: PAIR_INK.a,
                borderWidth: 2
              },
              {
                label: pB.name,
                data: rB,
                valueTexts: radarModel.texts(pB),
                fill: false,
                borderColor: PAIR_INK.b,
                pointBackgroundColor: PAIR_INK.b,
                pointStyle: 'rectRot',
                borderWidth: 2
              },
              radarAvgRing(dvR)
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { r: radarScaleOpts(dvR, rA, rB) },
            plugins: {
              legend: { display: true, position: 'top', onClick: null, labels: { filter: i => i.text !== '隊平均', color: '#cbd5e1', usePointStyle: true, pointStyle: 'line', boxWidth: 22, font: { size: 12, weight: '600' }, padding: 12 } },
              title: radarTitle(),
              tooltip: { enabled: false }
            },
            layout: { padding: { bottom: 30, left: 6, right: 6 } }
          },
          plugins: [radarPrLabelPlugin]
        });
      }
      // ★★★ 渲染雙雄球場擊球噴流圖對照 ★★★
      renderDualSprayCharts(pA, pB, agg);

      } finally { siteHooks.run('renderComparison', arguments); }
    }


    
    // 打擊方向傾向：全站同一組門檻（拉打比例 > 55% 為拉打型、推打比例 > 38% 為推打型，其餘為廣角均衡）。
    const SPRAY_TENDENCY = { pull: 0.55, oppo: 0.38 };
    function sprayTendency(pullShare, oppoShare) {
      return pullShare > SPRAY_TENDENCY.pull ? 'pull' : oppoShare > SPRAY_TENDENCY.oppo ? 'oppo' : 'balanced';
    }

    // 落點球場底圖：五個落點圖共用（實況記分的互動球場另有自己的標示）。帶 data-field-base 的 svg 於載入時補上。
    const FIELD_BASE_SVG = '<rect width="400" height="400" fill="#0d1712" />'
      + '<path d="M 4.1 174.1 A 215 215 0 0 1 395.9 174.1 L 200 370 Z" fill="#14291c" stroke="#22c55e" stroke-width="2.5" />'
      + '<line x1="200" y1="370" x2="4.1" y2="174.1" stroke="#f8fafc" stroke-width="2" stroke-dasharray="4,2" />'
      + '<line x1="200" y1="370" x2="395.9" y2="174.1" stroke="#f8fafc" stroke-width="2" stroke-dasharray="4,2" />'
      + '<path d="M 93.9 263.9 A 107.8 107.8 0 0 1 306.1 263.9 L 200 370 Z" fill="#2d1d17" stroke="#9a3412" stroke-width="1.5" />'
      + '<circle cx="200" cy="287.5" r="40" fill="#38241c" opacity="0.6" />'
      + '<polygon points="200,370 282.5,287.5 200,205 117.5,287.5" fill="none" stroke="#e2e8f0" stroke-width="2" />';
    // WO-20 批 6 (DVZ-99): positions in Chinese, one neutral ink (no colour per position), the outfield names just outside the arc.
    const FIELD_LABELS_SVG = '<g class="fl-field-labels select-none pointer-events-none" font-size="11" font-weight="700" fill="#94a3b8">'
      + '<text x="200" y="392" text-anchor="middle">捕手</text><text x="200" y="310" text-anchor="middle">投手</text>'
      + '<text x="296" y="292" text-anchor="start">一壘</text><text x="246" y="212" text-anchor="start">二壘</text>'
      + '<text x="104" y="292" text-anchor="end">三壘</text><text x="154" y="212" text-anchor="end">游擊</text>'
      + '<text x="58" y="150" text-anchor="middle">左外</text><text x="148" y="43" text-anchor="middle">自由手</text>'
      + '<text x="252" y="43" text-anchor="middle">右中</text><text x="342" y="150" text-anchor="middle">右外</text></g>';
    document.querySelectorAll('svg[data-field-base]').forEach(svg => {
      svg.insertAdjacentHTML('afterbegin', FIELD_BASE_SVG + (svg.hasAttribute('data-field-labels') ? FIELD_LABELS_SVG : ''));
    });

    // 落點圓點：五個落點圖共用同一套記號（scale 依圖的大小微調）。給 tooltipId 時，滑過圓點會在該處顯示詳情；
    // 觸控裝置則由 ui-comfort.js 依 <title> 顯示。
    // PO-315 (12/24): each kind has its own colour again (the same table as the 立體 replay, spray3d.js COLOR) and keeps its
    // shape (一壘 ●, 二壘 ◆, 三壘 ▲, 全壘打 ★); outs are a ring drawn first and faint, so the hits sit on top. Every dot keeps one <circle> with the
    // <title> (the touch tooltip and the counts read it); the other shapes are drawn over a clear circle of the same size.
    const SPRAY_DOT_STYLE = {
      HR: {shape: 'star', r: 9, label: '全壘打', ink: '#f59e0b'}, '3H': {shape: 'triangle', r: 7.5, label: '三壘安打', ink: '#a855f7'},
      '2H': {shape: 'diamond', r: 7, label: '二壘安打', ink: '#38bdf8'}, '1H': {shape: 'circle', r: 5.5, label: '一壘安打', ink: '#22c55e'}
    };
    const SPRAY_OUT_STYLE = {shape: 'ring', r: 5, label: '出局', ink: '#f43f5e'};
    function sprayShapePoints(shape, cx, cy, r) {
      const pt = (a, rad) => `${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`;
      if (shape === 'diamond') return [0, 1, 2, 3].map(i => pt(-Math.PI / 2 + i * Math.PI / 2, r)).join(' ');
      if (shape === 'triangle') return [0, 1, 2].map(i => pt(-Math.PI / 2 + i * 2 * Math.PI / 3, r)).join(' ');
      return Array.from({length: 10}, (_, i) => pt(-Math.PI / 2 + i * Math.PI / 5, i % 2 ? r * 0.45 : r)).join(' ');
    }
    function sprayMarkSvg(style, size = 10) {
      const c = size / 2, r = size / 2 - 1;
      if (style.shape === 'ring') return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${c}" cy="${c}" r="${r - 0.5}" fill="none" stroke="${style.ink}" stroke-width="1.5"/></svg>`;
      if (style.shape === 'circle') return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${c}" cy="${c}" r="${r - 0.5}" fill="${style.ink}"/></svg>`;
      return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><polygon points="${sprayShapePoints(style.shape, c, c, r + 0.5)}" fill="${style.ink}"/></svg>`;
    }
    // The key is drawn from the same table as the dots, so the two always match.
    function sprayLegendHtml() {
      return ['1H', '2H', '3H', 'HR'].map(k => SPRAY_DOT_STYLE[k]).concat([SPRAY_OUT_STYLE])
        .map(s => `<span class="fl-spray-key">${sprayMarkSvg(s)}${s.label}</span>`).join('');
    }
    // PO-315: the dot's note is in words; the stored codes (FO, line, SF …) never reach the screen.
    const SPRAY_RESULT_TEXT = {'1H': '一壘安打', '2H': '二壘安打', '3H': '三壘安打', HR: '全壘打', FO: '飛球出局', GO: '滾地出局', LO: '平飛出局',
      FC: '野手選擇', E: '失誤上壘', DP: '雙殺打', SF: '高飛犧牲打', OUT: '出局'};
    const SPRAY_TRAJ_TEXT = {fly: '高飛球', line: '平飛球', grounder: '滾地球', popup: '內野飛球'};
    const SPRAY_PLACE_TEXT = {P: '投手', C: '捕手', '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外野', CF: '中外野', SF: '自由手', RC: '右中外野', LC: '左中外野', RF: '右外野'};
    const sprayWords = (res, traj, loc) => {
      const word = (table, v) => table[v] || (/^[A-Za-z0-9_]*$/.test(String(v ?? '')) ? '' : String(v)); // an unknown code is left out, a Chinese value is kept
      return [word(SPRAY_RESULT_TEXT, res), word(SPRAY_TRAJ_TEXT, traj), word(SPRAY_PLACE_TEXT, loc)];
    };
    function sprayDotsSvg(points, { scale = 1, tooltipId = '', opacity = 0.9, withInning = false, outOpacity = 0.45 } = {}) {
      const order = points.map((p, i) => ({p, i, hit: !!SPRAY_DOT_STYLE[p.result]})).sort((a, b) => (a.hit - b.hit) || (a.i - b.i));
      return order.map(({p}) => {
        const style = SPRAY_DOT_STYLE[p.result] || SPRAY_OUT_STYLE;
        const radius = style.r;
        const title = [p.batterName, withInning && p.inningNum ? `第${p.inningNum}局` : '', ...sprayWords(p.result, p.trajectory, p.location)].filter(Boolean).join('｜');
        const hover = tooltipId
          ? ` class="hover:scale-150 transition cursor-pointer" onmouseenter="showSprayPointTooltip(${jsArg(tooltipId)}, ${jsArg(p.batterName)}, ${jsArg(p.gameDate)}, ${jsArg(p.opponent)}, ${jsArg(p.inningNum)}, ${jsArg(p.result)}, ${jsArg(p.trajectory)}, ${jsArg(p.location)})"`
          : '';
        const cx = p.x * 400, cy = p.y * 400, r = +(radius * scale).toFixed(2);
        if (style.shape === 'ring') return `<g data-k="${SPRAY_DOT_STYLE[p.result] ? p.result : 'out'}" class="fl-dot is-out"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${style.ink}" fill-opacity="0.12" stroke="${style.ink}" stroke-width="1.5" opacity="${outOpacity}"${hover}><title>${escHtml(title)}</title></circle></g>`;
        if (style.shape === 'circle') return `<g data-k="${SPRAY_DOT_STYLE[p.result] ? p.result : 'out'}" class="fl-dot"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${style.ink}" stroke="#0b1220" stroke-width="1" opacity="${opacity}"${hover}><title>${escHtml(title)}</title></circle></g>`;
        return `<g data-k="${SPRAY_DOT_STYLE[p.result] ? p.result : 'out'}" class="fl-dot"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${style.ink}" fill-opacity="0" opacity="${opacity}"${hover}><title>${escHtml(title)}</title></circle>`
          + `<polygon points="${sprayShapePoints(style.shape, cx, cy, r * 1.15)}" fill="${style.ink}" stroke="#0b1220" stroke-width="1" opacity="${opacity}" pointer-events="none"/></g>`;
      }).join('');
    }
    document.querySelectorAll('[data-spray-legend]').forEach(el => { el.innerHTML = sprayLegendHtml(); });
    // WO-20 批 6 (DVZ-91): every spray chart is one image for screen readers, with its counts in words.
    function sprayAriaText(keys) {
      const n = k => keys.filter(x => x === k).length;
      const parts = ['1H', '2H', '3H', 'HR'].filter(k => n(k)).map(k => `${SPRAY_DOT_STYLE[k].label} ${n(k)}`);
      const outs = keys.filter(k => !SPRAY_DOT_STYLE[k]).length;
      return keys.length ? `擊球落點圖：共 ${keys.length} 球，${parts.concat(outs ? [`出局 ${outs}`] : []).join('、') || '沒有安打'}` : '擊球落點圖：還沒有落點';
    }
    document.querySelectorAll('svg[data-field-base]').forEach(svg => {
      svg.setAttribute('role', 'img');
      const label = () => svg.setAttribute('aria-label', sprayAriaText([...svg.querySelectorAll('g.fl-dot')].map(g => g.dataset.k)));
      label();
      new MutationObserver(label).observe(svg, {childList: true, subtree: true});
    });
    window.showSprayPointTooltip = function(tooltipId, name, date, opp, inn, res, traj, loc) {
      const tooltip = document.getElementById(tooltipId);
      if (tooltip) {
        const [what, how, where] = sprayWords(res, traj, loc);
        tooltip.innerHTML = `<span>#${escHtml(NAME_TO_JERSEY[name] ?? '')} <b>${escHtml(name)}</b>｜${escHtml(date)} vs ${escHtml(opp)}（第 ${escHtml(inn)} 局）${what ? `｜<b class="text-white">${escHtml(what)}</b>` : ''}${how ? `｜${escHtml(how)}` : ''}${where ? `｜落點 <b>${escHtml(where)}</b>` : ''}</span>`;
      }
    };

    // WO-28 G3 (D-04, NUMBER_INVENTORY 111): the two-player spray boxes list counts; the shares open only past the
    // data-layer flags (direction: rateEligible, line drives: typeEligible), otherwise 「資料累積中（目前 n／需要 m）」.
    // WO-20 圖表段 批 7 (DVZ-44): the four direction tiles are one neutral ink (colour means above / below the team average
    // only), and no text under 11 px. Old: amber / sky / emerald / purple values, 9–10 px labels.
    function dualSprayTiles(p) {
      const tile = (label, cls, body) => `<div class="bg-slate-900/90 p-1.5 rounded"><span class="text-slate-400 block text-[11px]">${label}</span><b class="${cls}">${body}</b></div>`;
      const dir = (n, pct) => !p.directionTracked ? NO_DATA : rateShort(p) ? `${Number(n) || 0} 球` : `${(pct * 100).toFixed(0)}%<span class="block text-[11px] text-slate-500 font-normal">${Number(n) || 0} 球</span>`;
      const ld = !p.tracked ? NO_DATA : typeShort(p) ? `${Number(p.typeLd) || 0} 球` : `${(p.ld_pct * 100).toFixed(0)}%<span class="block text-[11px] text-slate-500 font-normal">${Number(p.typeLd) || 0} 球</span>`;
      return (p.directionTracked ? tile('拉打', 'text-slate-100', dir(p.pull, p.pull_pct)) + tile('中間', 'text-slate-100', dir(p.cent, p.cent_pct))
        + tile('推打', 'text-slate-100', dir(p.oppo, p.oppo_pct)) : '') + // without a batting side the line below the two fields says so once
         tile('平飛', 'text-slate-100', ld)
        // 批 7 (DVZ-67/68/100): the card shows one 樣本少 badge; the threshold sentence and its denominator open under it.
        + (p.directionTracked && rateShort(p) ? `<details class="col-span-full text-[11px] text-slate-500 font-sans" data-accum="dual-direction"><summary class="cursor-pointer"><span class="fl-small-sample">樣本少</span></summary>比例：${rateAccum(p)}；分母是有記落點方向的擊球</details>` : '');
    }
    function dualSprayLine(p) {
      if (!p.directionTracked) return '打擊側或方向樣本待補';
      const counts = `拉打 ${Number(p.pull) || 0}、中間 ${Number(p.cent) || 0}、推打 ${Number(p.oppo) || 0} 球`;
      if (rateShort(p)) return `${counts}（方向比例${rateAccum(p)}）`;
      return `拉打 ${(p.pull_pct * 100).toFixed(0)}%／推打 ${(p.oppo_pct * 100).toFixed(0)}%（${counts}）${typeShort(p) ? '' : `，平飛球比例 ${(p.ld_pct * 100).toFixed(0)}%`}`;
    }

    window.renderDualSprayCharts = function(pA, pB, teamAgg) { // teamAgg (optional, WO-28 G3 fix2): the yardstick line
      const titleA = document.getElementById('compareSprayTitleA');
      const titleB = document.getElementById('compareSprayTitleB');
      const countA = document.getElementById('compareSprayCountA');
      const countB = document.getElementById('compareSprayCountB');
      const ptsA = document.getElementById('compareSprayPointsA');
      const ptsB = document.getElementById('compareSprayPointsB');
      const statsA = document.getElementById('compareSprayStatsA');
      const statsB = document.getElementById('compareSprayStatsB');
      const summary = document.getElementById('compareSprayTacticalSummary');

      if (!ptsA || !ptsB) return;

      if (titleA) titleA.textContent = `#${NAME_TO_JERSEY[pA.name] ?? ''} ${pA.name}（藍方）`;
      if (titleB) titleB.textContent = `#${NAME_TO_JERSEY[pB.name] ?? ''} ${pB.name}（金方）`;

      const extractPoints = (name) => {
        const pts = [];
        (allGames || []).forEach(g => {
          if (isSprayChartArchived(g)) return;
          if (isStatsExcludedGame(g)) return; // WO-31 R-M11
          if (!isGameInDateRange(g)) return;
          (g.innings || []).forEach(inn => {
            (inn.plateAppearances || []).forEach(pa => {
              if (pa.batterName === name && Number.isFinite(pa.x) && Number.isFinite(pa.y) && pa.trajectory !== 'none' && !isRunnerOutPlay(pa)) {
                pts.push(pa);
              }
            });
          });
        });
        return pts;
      };

      const ptsListA = extractPoints(pA.name);
      const ptsListB = extractPoints(pB.name);

      // 批 7 (DVZ-100): say what the count is. A place on the field is not a direction (pull / oppo needs the batting side).
      if (countA) countA.textContent = `落點 ${ptsListA.length} 球`;
      if (countB) countB.textContent = `落點 ${ptsListB.length} 球`;

      const renderSvgDots = (pts) => {
        if (pts.length === 0) return '<text x="200" y="260" text-anchor="middle" fill="#64748b" font-size="12">尚無場記落點</text>';
        return sprayDotsSvg(pts);
      };

      ptsA.innerHTML = renderSvgDots(ptsListA);
      ptsB.innerHTML = renderSvgDots(ptsListB);
      // G3 round 2 (AUDIT_1215 10): two empty fields filled most of a phone screen; with no point for either player the
      // fields and their key fold away and the summary below says so in one line.
      const noPts = !ptsListA.length && !ptsListB.length;
      const fieldGrid = ptsA.closest('.grid');
      if (fieldGrid) {
        fieldGrid.style.display = noPts ? 'none' : '';
        const key = fieldGrid.previousElementSibling;
        if (key && key.matches('[data-spray-legend]')) key.style.display = noPts ? 'none' : '';
      }

      if (statsA) {
        statsA.innerHTML = `
          ${dualSprayTiles(pA)}
        `;
      }
      if (statsB) {
        statsB.innerHTML = `
          ${dualSprayTiles(pB)}
        `;
      }

      if (summary) {
        const sprayType = p => !p.directionTracked ? '打擊側或方向樣本待補' : rateShort(p) ? '樣本還不夠，先不判斷' : ({ pull: '本期拉打較多', oppo: '本期推打較多', balanced: '拉、中、推分布平均' })[sprayTendency(p.pull_pct, p.oppo_pct)];
        const typeA = sprayType(pA);
        const typeB = sprayType(pB);
        // G3 round 2 (AUDIT_1215 11): when neither player has a direction yet, say so once (it was said four times).
        const noDir = !pA.directionTracked && !pB.directionTracked;
        const dirLine = p => noDir ? '' : `${dualSprayLine(p)}，`;
        summary.innerHTML = `
          <div class="flex items-center space-x-2 mb-1">
            <span class="font-bold text-amber-300">兩人擊球方向比較：</span>
            ${noDir ? `<span class="text-slate-400">${noPts ? '兩人的落點都還沒記。' : '還沒設定左右打，不能分拉打、推打。'}</span>` : `<span class="text-sky-300"><b>${pA.name}</b> (${typeA})</span>
            <span class="text-slate-500">VS</span>
            <span class="text-amber-300"><b>${pB.name}</b> (${typeB})</span>`}
          </div>
          <p class="text-slate-400 text-[11px] leading-relaxed">
            【${pA.name}】：${dirLine(pA)}每 3 出局估計得分${rc3Sentence(pA)}<br>
            【${pB.name}】：${dirLine(pB)}每 3 出局估計得分${rc3Sentence(pB)}
            <span class="block" data-rc3-base>每 3 出局估計得分指數：100＝隊平均</span>
            ${noDir ? '' : '拉／推已依各打席打擊側判定。'}
          </p>
        `;
      }
    };
    // G42: team percentile PR (0–100) = share of the pool the player is better than, ties count half
    // (StatsCore.percentileRank). The pool is batters with at least STATS_THRESHOLDS.batter.rankPa PA and a
    // value for this key; a player outside the pool, or a pool under StatsCore.MIN_POOL, gets null (shown as 「還沒排（n／rankPa 打席）」).
    // No shrinking toward 50 any more. opts.inPool says whether the ranked player is one of the pool.
    function getPercentile(val, key, pList, invert = false, opts = {}) {
      const valueOf = d => {
        if (key === 'bb_pct') return StatsCore.rate(d.bb, d.pa);
        if (key === 'k_pct') return StatsCore.rate(d.k, d.pa);
        return d[key];
      };
      const rankPa = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.rankPa : 20;
      const pool = (pList || []).filter(d => d.pa === undefined || d.pa >= rankPa).map(valueOf);
      try {
        return StatsCore.percentileRank(val, pool, {inPool: opts.inPool === true, lowerIsBetter: invert}).pr;
      } catch (e) {
        return null; // inPool claimed but the value is not in the pool: do not guess a rank
      }
    }
    // inPool for getPercentile: the player has enough PA to be ranked.
    // G112 A3: a batter outside the PR pool shows the numbers and 「還沒排（n／rankPa 打席）」, no grey or estimated PR.
    function unrankedText(p, withName = false) {
      const n = rankPaNow();
      const who = withName ? `${p.name} ` : '';
      return (Number(p.pa) || 0) < n ? `${who}${StatsCore.unrankedText(p.pa, n)}`
        // R72 WO-28 G3 director ruling 4: back to the cba9cbf wording (「先不比」 had weak support).
        : `${who}部分項目未排名（該項沒有數值，或滿 ${n} 打席的隊友不到 ${StatsCore.MIN_POOL} 人）`;
    }
    // B42: a radar with no value on any axis is not drawn; say why in plain words (WO-20 批 2: no PR wording).
    function radarEmptyText(p) {
      const n = rankPaNow(), pa = Math.max(0, Math.floor(Number(p.pa) || 0));
      return pa < n ? `未滿 ${n} 打席，先不畫雷達（目前 ${pa} 打席）` : `四項都還沒有數字可畫，先不畫雷達`;
    }
    function rankPaNow() { return (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.rankPa : 20; }
    // G42: a one-line note under a radar when some axes have no PR (shown blank).
    // B42: the note sits inside the radar card and the card grows with it (it used to spill onto the next card); the
    // promised values are right there in a tap-open list. A radar with no PR on any axis is not drawn at all.
    // PO-314: the axis is 「三振率」, so every place shows the strikeout rate itself (K 2, PA 17 → 12%); fewer is further out.
    function radarRawText(p, axis) {
      const raw = StatsCore.radarValue(p, axis);
      if (raw === null || raw === undefined || !Number.isFinite(Number(raw))) return '無資料';
      const v = Number(raw);
      return /_pct$/.test(axis.field) ? `${(v * 100).toFixed(0)}%` : v.toFixed(3).replace(/^0\./, '.');
    }
    // WO-20 批 2 (R1 corrected 12/19, R3, R4; PO-254/255/256): both batter radars draw each person's actual value against
    // the team average; no percentile anywhere. One axis = one straight scale centred on the PA-weighted team average
    // (the person included), half-width = max(avg − 5th pct, 95th pct − avg) of the people who reached the ranking PA;
    // fewer than 5 such people → every player × season in the history; still fewer → the current lowest / highest.
    // The arithmetic is display-only (ui-dataviz.js flRadarScale); no stat formula changes (PO-99).
    const radarModelCache = new WeakMap();
    function radarSeasonPool() {
      const A = typeof AbilityCard !== 'undefined' ? AbilityCard : null;
      if (!A) return [];
      const bySeason = {};
      getFilteredLogs({allDates: true}).forEach(r => { const k = A.seasonOf(r.date); if (k) (bySeason[k] = bySeason[k] || []).push(r); });
      return Object.values(bySeason).flatMap(rows => getAggregatedStats(rows).players || []);
    }
    function batterRadarModel(pList) {
      const hit = radarModelCache.get(pList); if (hit) return hit;
      const R = window.flRadarScale, n = rankPaNow();
      const vals = (list, axis) => list.map(x => StatsCore.radarValue(x, axis)).filter(v => v !== null && v !== undefined && Number.isFinite(Number(v)));
      const withPa = pList.filter(x => (Number(x.pa) || 0) > 0);
      const pool = withPa.filter(x => Number(x.pa) >= n);
      let hist = null;
      const axes = StatsCore.RADAR_AXES.map(axis => {
        const live = axis.key === 'babip' ? withPa.filter(x => (x.bip || 0) > 0) : withPa;
        const avg = R.weightedAvg(live.map(x => ({v: StatsCore.radarValue(x, axis), w: x.pa})));
        const P = vals(axis.key === 'babip' ? pool.filter(x => (x.bip || 0) > 0) : pool, axis);
        if (P.length < 5 && !hist) hist = radarSeasonPool().filter(x => Number(x.pa) >= n);
        const H = P.length < 5 ? vals(axis.key === 'babip' ? hist.filter(x => (x.bip || 0) > 0) : hist, axis) : [];
        return {axis, sc: R.axisScale(avg, P, H, vals(live, axis))};
      });
      const model = {axes, n, radii: q => axes.map(({axis, sc}) => radarAxisReady(q, axis) ? R.radius(StatsCore.radarValue(q, axis), sc, axis.lowerIsBetter) : null),
        texts: q => axes.map(({axis}) => radarAxisReady(q, axis) ? radarVertexText(q, axis) : '無資料')};
      radarModelCache.set(pList, model);
      return model;
    }
    // A person below the ranking PA gets no shape (R7 keeps 無資料 for the values); BABIP needs a ball in play.
    function radarAxisReady(q, axis) {
      if (!q || (Number(q.pa) || 0) < rankPaNow()) return false;
      if (axis.key === 'babip' && !(q.bip > 0)) return false;
      const v = StatsCore.radarValue(q, axis);
      return v !== null && v !== undefined && Number.isFinite(Number(v));
    }
    const radarNum = (axis, v) => /_pct$/.test(axis.field) ? `${(Number(v) * 100).toFixed(0)}%` : (window.flDataViz ? flDataViz.rate(v) : Number(v).toFixed(3));
    // the vertex text is the real number of the stat behind the axis (三振率 is the strikeout rate itself)
    function radarVertexText(q, axis) {
      const v = StatsCore.radarValue(q, axis);
      return axis.field === 'bb_pct' ? `保送 ${radarNum(axis, v)}` : `${radarNum(axis, v)}${axis.key === 'babip' && q.rateEligible === false ? ' 樣本少' : ''}`;
    }
    function radarScaleSource(sc, n) {
      return sc.source.startsWith('pool') ? `滿 ${n} 打席的 ${sc.n} 人`
        : sc.source.startsWith('history') ? `滿 ${n} 打席的人不到 5 位，改用歷年每人每季 ${sc.n} 筆`
        : `人數太少，改用目前最低到最高（${sc.n} 人）`;
    }
    // the tap layer: each axis's scale (centre ring = team average, outer ring, centre) and where the ends come from
    // a symmetric end below 0 is not a real rate: say so instead of printing a negative number
    const radarEnd = (axis, v, what) => v < 0 ? `${what}在 ${radarNum(axis, 0)} 以外（不會低於 0，沒有人到得了${what}）` : `${what} ${radarNum(axis, v)}`;
    function radarScaleHtml(model) {
      const rows = model.axes.map(({axis, sc}) => {
        if (!sc) return `<li>${escHtml(axis.label)}：隊平均無資料</li>`;
        const out = axis.lowerIsBetter ? sc.lo : sc.hi, inner = axis.lowerIsBetter ? sc.hi : sc.lo;
        const name = axis.field === 'bb_pct' ? '保送率' : axis.label;
        return `<li>${escHtml(axis.label)}${name === axis.label ? '' : `（${escHtml(name)}）`}：中間虛線圈＝隊平均 ${radarNum(axis, sc.avg)}，${radarEnd(axis, out, '最外圈')}，${radarEnd(axis, inner, '圓心')}${axis.lowerIsBetter ? '（越少越往外）' : ''}；<span class="ui-nobr">兩端取自${escHtml(radarScaleSource(sc, model.n))}</span></li>`; // G3_VERIFY 7: no 「9／人」 widow
      }).join('');
      return `<p class="mt-1 text-slate-400">每一軸都以隊平均為中間圈，往外、往內每一格一樣寬。</p><ul class="mt-1 space-y-0.5 text-slate-300" data-radar-scale>${rows}</ul>`;
    }
    // the team average is a grey dashed ring at 50 on every axis (D-DATAVIZ 3 baseline style); it carries no label
    const radarAvgRing = c => ({label: '隊平均', data: StatsCore.RADAR_AXES.map(() => 50), fill: false, borderColor: c.avg, borderDash: [4, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0, avgRing: true});
    const radarScaleOpts = (c, ...sets) => ({
      min: window.flRadarScale ? flRadarScale.radarMin(sets.flat()) : 0, max: 100, ticks: { stepSize: 25, display: false },
      grid: { color: 'rgba(255, 255, 255, 0.08)' },
      angleLines: { color: 'rgba(255, 255, 255, 0.1)' },
      pointLabels: { color: 'rgba(0, 0, 0, 0)', font: { size: 14, lineHeight: 1.25 }, padding: 6 } // drawn by radarPrLabelPlugin
    });
    const RADAR_NAME_INK = '#cbd5e1';
    const RADAR_TITLE = '虛線圈＝隊平均，越外圈越好';
    const radarTitle = () => ({display: true, text: RADAR_TITLE, color: '#cbd5e1', font: {size: 13, weight: '500'}, padding: {top: 0, bottom: 8}});
    // PO-369/371: the title above a radar says the answer. sets = one or two lists of radii (50 = the team average, more is better).
    function radarLead(canvasId, sets, names = []) {
      const el = document.querySelector(`[data-radar-lead="${canvasId}"]`); if (!el) return;
      const NUM = ['零', '一', '兩', '三', '四'], ok = sets[0].map((v, i) => sets.every(s => s[i] !== null && s[i] !== undefined) ? i : -1).filter(i => i >= 0), n = ok.length;
      if (!n) { el.textContent = '四項能力'; return; }
      if (sets.length === 1) {
        const up = ok.filter(i => sets[0][i] > 50).length;
        el.textContent = up === n ? `${NUM[n]}項都比隊平均好` : up ? `${NUM[n]}項裡有${NUM[up]}項比隊平均好` : `${NUM[n]}項都沒有超過隊平均`;
      } else {
        const a = ok.filter(i => sets[0][i] > sets[1][i]).length, b = ok.filter(i => sets[1][i] > sets[0][i]).length;
        el.textContent = a === b ? `${NUM[n]}項裡兩人各贏${NUM[a]}項` : `${NUM[n]}項裡${names[a > b ? 0 : 1]}贏${NUM[Math.max(a, b)]}項`;
      }
    }
    // 批 2: the scale of every axis sits one tap away under the radar (its own <details>, after the sample note).
    function radarScaleBox(canvas, html) {
      const host = canvas && canvas.parentElement, card = host && host.parentElement;
      if (!card) return;
      let box = card.querySelector(':scope > .radar-scale-box');
      if (!box) { box = document.createElement('details'); box.className = 'radar-scale-box radar-raw text-[11px] text-slate-400 mt-2 leading-relaxed w-full'; card.appendChild(box); }
      box.hidden = !html || host.hidden;
      card.classList.toggle('radar-card-scaled', !box.hidden);
      box.innerHTML = html ? `<summary class="cursor-pointer text-sky-300 font-bold">看每一軸的刻度和隊平均</summary>${html}` : '';
    }
    function radarSampleNote(canvas, text, people = [], empty = false) {
      const host = canvas && canvas.parentElement;
      const card = host && host.parentElement;
      if (!card) return;
      let el = host.nextElementSibling;
      if (!el || !el.classList.contains('radar-sample-note')) {
        if (!text) { card.classList.remove('radar-card-noted', 'radar-card-empty'); host.hidden = false; return; }
        el = document.createElement('div');
        el.className = 'radar-sample-note text-[11px] text-slate-400 mt-2 leading-relaxed w-full';
        host.after(el);
      }
      el.hidden = !text;
      card.classList.toggle('radar-card-noted', !!text);
      host.hidden = !!(text && empty);
      card.classList.toggle('radar-card-empty', host.hidden);
      if (!text) { el.textContent = ''; return; }
      // B45 (WO-28): the raw values read in the axis direction; the labels are the axis labels (item 3).
      const list = people.map(({p, who}) => `<li>${who ? `<b class="text-slate-300">${escHtml(who)}</b>　` : ''}${StatsCore.RADAR_AXES.map(axis => `${escHtml(axis.label)} ${radarRawText(p, axis)}`).join('・')}</li>`).join('');
      el.innerHTML = `<p>${escHtml(text)}</p>${list ? `<details class="radar-raw mt-1"><summary class="cursor-pointer text-sky-300 font-bold">看四項原始數字</summary><ul class="mt-1 space-y-0.5 text-slate-300">${list}</ul></details>` : ''}`;
    }
    // WO-28 PO-129 → WO-20 批 2 (PO-255/274): every radar point carries its actual value (dataset.valueTexts; 「無資料」
    // for an axis without one), drawn next to the point. On the compare radar the two players' labels sit on either side
    // of the point in their own colours; when the two points are too close to tell apart (or an axis has no value), the
    // labels go under the axis name instead (D13). The team-average ring (avgRing) carries no label.
    // G3 round 2 (G3_VERIFY 3): the numbers sat beside the points, so 「三振 13%」 ran into its axis name and 「保送 8%」 sat on a
    // line. Each axis label is now the name plus one line per player (radarAxisLabels), so Chart.js fits the whole block
    // outside the web; the scale draws nothing visible (pointLabels colour is clear) and this plugin writes the lines in
    // their colours inside the boxes Chart.js reserved: never on a line, never on another label.
    const radarAxisLabels = sets => StatsCore.RADAR_AXES.map((a, i) => [window.g3Codes ? window.g3Codes(a.label) : a.label,
      ...sets.map(ds => { const text = ds.valueTexts && ds.valueTexts[i] !== undefined && ds.valueTexts[i] !== null ? ds.valueTexts[i] : '無資料'; return String(text).replace(/\n/g, ' '); }), ...(a.lowerIsBetter ? ['越少越外圈'] : [])]);
    const radarPrLabelPlugin = {
      id: 'radarPrLabels',
      afterDatasetsDraw(chart) {
        const scale = chart.scales && chart.scales.r;
        if (!scale) return;
        const ctx = chart.ctx, sets = (chart.data.datasets || []).filter(ds => !ds.avgRing);
        const items = scale._pointLabelItems || [], labels = chart.data.labels || [];
        const size = (scale.options.pointLabels.font && scale.options.pointLabels.font.size) || 12;
        ctx.save();
        ctx.textBaseline = 'middle';
        items.forEach((it, i) => {
          if (!it || it.visible === false) return;
          const lines = [].concat(labels[i]);
          const strong = chart.options.radarStrong === i; // the pitcher radar's first axis
          const lh = (it.bottom - it.top) / lines.length;
          const align = it.textAlign || 'center';
          const x = align === 'left' ? it.left : align === 'right' ? it.right : (it.left + it.right) / 2;
          ctx.textAlign = align;
          lines.forEach((line, k) => {
            const ds = k ? sets[k - 1] : null, small = k > sets.length; // the last line (「越少越外圈」) is a quiet note
            ctx.font = `${small ? 500 : k || strong ? 700 : 600} ${small ? size - 1 : size}px ui-sans-serif, system-ui, sans-serif`;
            ctx.fillStyle = small ? '#94a3b8' : k ? ((ds && (ds.prLabelColor || ds.borderColor)) || '#e2e8f0') : RADAR_NAME_INK;
            ctx.fillText(line, x, it.top + lh * (k + 0.5));
          });
        });
        ctx.restore();
      }
    };
    function isRankable(p) {
      const rankPa = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.rankPa : 20;
      return !!p && Number(p.pa) >= rankPa;
    }


        let profileSprayFilter = 'all'; // 'all', 'hits', 'extra', 'outs'
    window.setProfileSprayFilter = function(filter) {
      profileSprayFilter = filter;
      ['all', 'hits', 'extra', 'outs'].forEach(t => {
        const btn = document.getElementById(`prof_spray_${t}`);
        if (btn) btn.setAttribute('aria-pressed', String(t === filter)); // PO-317: a segmented row, only the chosen one wears the lens
      });
      renderPlayerStudioSprayChart(selectedPlayerName);
    };

    window.renderPlayerStudioSprayChart = function(playerName) {
      const container = document.getElementById('profileSprayPointsContainer');
      const metricsCard = document.getElementById('profileSprayMetricsCard');
      const tooltip = document.getElementById('profileSprayPointTooltip');
      const titleEl = document.getElementById('profileSprayTitle');
      if (!container || !metricsCard) return;

      if (titleEl) {
        titleEl.innerHTML = `落點圖`;
      }

      const points = [];
      let noSpot = 0; // WO-23 item 14: balls in play with no tapped spot are counted, never placed on a default spot
      (allGames || []).forEach(game => {
        if (isSprayChartArchived(game)) return;
        if (isStatsExcludedGame(game)) return; // WO-31 R-M11
        if (!isGameInDateRange(game)) return;
        (game.innings || []).forEach(inn => {
          (inn.plateAppearances || []).forEach(pa => {
            if (pa.batterName !== playerName) return;
            if (pa.trajectory === 'none' || isRunnerOutPlay(pa) || ['K', '界外K', 'BB'].includes(pa.result)) return;
            if (!Number.isFinite(pa.x) || !Number.isFinite(pa.y)) { noSpot++; return; }

            const isHit = ['1H', '2H', '3H', 'HR'].includes(pa.result);
            const isExtra = ['2H', '3H', 'HR'].includes(pa.result);
            const isOut = !isHit && pa.result !== 'BB';

            if (profileSprayFilter === 'hits' && !isHit) return;
            if (profileSprayFilter === 'extra' && !isExtra) return;
            if (profileSprayFilter === 'outs' && !isOut) return;

            points.push({ ...pa, gameDate: game.date, opponent: game.opponent, inningNum: inn.inningNum });
          });
        });
      });

      if (points.length === 0) {
        container.innerHTML = '';
        metricsCard.innerHTML = `
          <div class="bg-slate-950 p-6 rounded-2xl border border-slate-800 text-center space-y-2">
            <span class="text-amber-400 font-bold block text-sm">此選手尚無符合篩選條件的場記擊球紀錄</span>
            <p class="text-xs text-slate-500 font-mono">在「實況即時記分」完成比賽後，每顆落點將自動即時呈現在此！</p>
          </div>
        `;
        if (tooltip) tooltip.textContent = '';
        return;
      }

      container.innerHTML = sprayDotsSvg(points, { tooltipId: 'profileSprayPointTooltip' });

      const directionStats = PlayerHealth.summarize(points,PlayerHealthStore.data());
      let {pull:pullCount,cent:centerCount,oppo:oppoCount} = directionStats;
      let gbCount = 0, fbCount = 0, ldCount = 0, puCount = 0;
      points.forEach(p => {

        if (p.trajectory === 'grounder') gbCount++;
        else if (p.trajectory === 'fly') fbCount++;
        else if (p.trajectory === 'line') ldCount++;
        else if (p.trajectory === 'popup') puCount++;
      });

      const total = points.length;
      const pullPct = (pullCount / (directionStats.known || 1) * 100).toFixed(1);
      const centPct = (centerCount / (directionStats.known || 1) * 100).toFixed(1);
      const oppoPct = (oppoCount / (directionStats.known || 1) * 100).toFixed(1);
      const goAo = fbCount > 0 ? (gbCount / fbCount).toFixed(2) : NO_DATA; // WO-25 item 10 (C09): no fly outs → no ratio (the counts stay below)
      // WO-28 G3 (D-10, NUMBER_INVENTORY 255/256): this panel's own sample (it follows the spray filter) against the same
      // thresholds as the cards: direction shares from rateBip known-direction balls, 滾地／飛球比 from typeBip typed balls.
      // Below them the share is collapsed to 「資料累積中（目前 n／需要 m）」 and the counts stay.
      const dirShort = directionStats.known > 0 && directionStats.known < batterBipNeed('rate');
      const typedCount = gbCount + fbCount + ldCount + puCount;
      const typeShortHere = typedCount < batterBipNeed('type');
      const dirCell = (n, pct) => !directionStats.known ? NO_DATA : dirShort ? `${n} 球` : pct + '%';

      metricsCard.innerHTML = `
        <div class="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-4">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-amber-300">擊球方向與型態</span>
            <span class="text-[11px] font-mono text-slate-400">${noSpot ? `<span data-no-spot>${total + noSpot} 顆擊球中，${total} 顆記了落點</span><span class="block text-slate-500">圖上只畫記了落點的 ${total} 顆</span>` : `有落點的球：${total} 顆`}</span>
          </div>
          <div class="grid grid-cols-2 gap-3 text-xs">
            ${!directionStats.known ? '<p class="col-span-full text-slate-400" data-no-direction>還沒設定左右打，不能分拉打、推打。</p>' : `
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
              <span class="text-slate-400 text-[10px] block">拉打比例</span>
              <span class="text-amber-400 font-mono font-black text-lg block">${dirCell(pullCount, pullPct)}</span>
              <span class="text-[9px] text-slate-500">依本打席打擊側判定拉打方向；跟著上方噴流篩選計算，所以和總覽卡的拉打比例（全部有方向的擊球）可能不同</span>
            </div>
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
              <span class="text-slate-400 text-[10px] block">中線比例</span>
              <span class="text-sky-400 font-mono font-black text-lg block">${dirCell(centerCount, centPct)}</span>
              <span class="text-[9px] text-slate-500">二游中路 / 中外野</span>
            </div>
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
              <span class="text-slate-400 text-[10px] block">推打方向比例</span>
              <span class="text-emerald-400 font-mono font-black text-lg block">${dirCell(oppoCount, oppoPct)}</span>
              <span class="text-[9px] text-slate-500">依本打席打擊側判定反方向</span>
            </div>`}
            <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 space-y-1">
              <span class="text-slate-400 text-[10px] block">滾地球比飛球</span>
              <span class="${typeShortHere ? 'text-slate-400 font-sans text-xs' : 'text-purple-400 font-mono font-black text-lg'} block" data-accum-type>${typeShortHere ? accumText(typedCount, batterBipNeed('type'), ' 顆有型態的擊球') : goAo}</span>
              <span class="text-[9px] text-slate-500">只算有落點的球：滾地 ${gbCount}、飛球 ${fbCount}</span>
            </div>
          </div>
          ${dirShort ? `<div class="text-[11px] text-slate-400" data-accum="studio-direction">方向比例 ${accumText(directionStats.known, batterBipNeed('rate'), ' 顆擊球')}；拉打 ${pullCount}、中間 ${centerCount}、推打 ${oppoCount}</div>` : ''}
          <div class="p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-[11px] text-slate-300 leading-relaxed">
            <span class="font-bold text-amber-300">本期方向：</span>
            ${PlayerHealth.tendencyText(directionStats)}<br>${PlayerHealth.sampleText(directionStats)}
          </div>
        </div>
      `;
    };

    // ============================================================================================ WO-23 ability card
    // G112 §6 + G114: every item shows the raw number, its sample size and a 95% range; scores (20-80) only for
    // AVG/SLG/ISO/wOBA/K% when the season reliability is at least .5; rank intervals only at 40 PA. The math lives in
    // ability-card.js and the season parameters in ability-params.js (refit once per season, never between games).
    // span = the rows the page is showing (its date range); career = every row of the player.
    function buildAbilityCard(name, logs, careerLogs) {
      const A = AbilityCard, P = (typeof ABILITY_PARAMS !== 'undefined' && ABILITY_PARAMS) || {items: {}};
      const rankPa = STATS_THRESHOLDS.batter.rankPa;
      const rows = logs || [];
      const career = careerLogs || ((typeof allLogs !== 'undefined' && Array.isArray(allLogs) && allLogs.length) ? allLogs : rows);
      const countsOf = list => list.reduce((c, r) => A.addRow(c, r, StatsCore), A.emptyCounts());
      const byName = new Map();
      for (const r of rows) { if (!byName.has(r.name)) byName.set(r.name, []); byName.get(r.name).push(r); }
      const mine = byName.get(name) || [];
      const mineCareer = career.filter(r => r.name === name);
      const span = countsOf(mine), whole = countsOf(mineCareer), team = countsOf(rows);
      const seasons = rows.map(r => A.seasonOf(r.date)).filter(Boolean).sort();
      const current = seasons.length ? seasons[seasons.length - 1] : null;
      const isNew = current !== null && !mineCareer.some(r => { const s = A.seasonOf(r.date); return s && s < current; });
      const teamValue = key => {
        const def = A.ITEMS[key];
        const n = def.n(team);
        if (!(n > 0)) return null;
        return def.kind === 'binomial' ? def.x(team) / n : def.y(team);
      };
      const items = Object.keys(A.ITEMS).map(key => {
        const it = A.item(key, span, {params: P.items[key], teamMean: teamValue(key), isNew, gameRows: mine, qualified: span.pa >= rankPa});
        if (it.unranked) it.scoreText = StatsCore.unrankedText(span.pa, rankPa); // item 6: no score below 40 PA
        if (!it.noData) { it.rawText = A.fmt(it, it.raw); it.rangeText = A.rangeText(it); }
        return it;
      });
      // WO-28 item 1: PR of every item among the players at rankPa (D2 range ends, D4 team-average PR). Each other
      // player's item is built with the same settings as this player's; OBP needs no bootstrap there (raw value, D3).
      const ranked = span.pa >= rankPa;
      const others = ranked ? [...byName.entries()].filter(([n, list]) => n !== name && countsOf(list).pa >= rankPa) : [];
      const otherCards = others.map(([n, list]) => {
        const c = countsOf(list);
        const own = career.filter(r => r.name === n);
        const nw = current !== null && !own.some(r => { const s = A.seasonOf(r.date); return s && s < current; });
        return Object.fromEntries(Object.keys(A.ITEMS).map(key => [key, A.item(key, c, {params: P.items[key], teamMean: teamValue(key), isNew: nw, qualified: true})]));
      });
      // WO-20 批 2 (PO-255/273, R1 corrected 12/19): each row's track uses the radar's team-average-centred scale. Pool =
      // players at rankPa (p5/p95), else everyone who batted (min/max); the value itself is the plain rate (same formula as
      // teamValue). Display only: the PR below stays in the data for the leaderboard and the tests, the card no longer shows it.
      const meterCounts = [...byName.values()].map(countsOf).filter(c => c.pa > 0);
      const rateOf = (key, c) => { const def = A.ITEMS[key], n = def.n(c); return n > 0 ? (def.kind === 'binomial' ? def.x(c) / n : def.y(c)) : null; };
      for (const it of items) {
        const tv = teamValue(it.key), R = window.flRadarScale;
        const vals = cs => cs.map(c => rateOf(it.key, c)).filter(v => v !== null && Number.isFinite(v));
        it.meterScale = R && tv !== null && Number.isFinite(tv) ? R.axisScale(tv, vals(meterCounts.filter(c => c.pa >= rankPa)), [], vals(meterCounts)) : null;
        it.teamRate = tv;
      }
      for (const it of items) {
        const pr = A.prSummary(StatsCore, it, otherCards.map(oc => A.prValue(oc[it.key])), teamValue(it.key), ranked);
        it.prState = pr.state; it.pr = pr.pr; it.prRange = pr.prRange; it.teamPr = pr.teamPr; it.prPoolN = pr.poolN;
      }
      const selfCompare = Object.keys(A.ITEMS).map(key => {
        const a = items.find(i => i.key === key);
        // WO-31 R-M16: the career side gets the same settings as the span side (team value, new-player flag, ranked).
        const b = A.item(key, whole, {params: P.items[key], gameRows: mineCareer, teamMean: teamValue(key), isNew, qualified: whole.pa >= rankPa});
        const cmp = A.selfCompare(a, b);
        // WO-28 G3 fix2 (LAYMAN_R2 §3-20): display flag only - which rows show a pulled-toward-average estimate.
        return {key, label: a.label, comparable: cmp.comparable, changed: cmp.changed, direction: cmp.direction, shrunk: a.estimate != null,
          span: a.noData ? '無資料' : `${A.fmt(a, a.estimate ?? a.raw)}（${A.rangeText(a) || '無區間'}）`,
          career: b.noData ? '無資料' : `${A.fmt(b, b.estimate ?? b.raw)}（${A.rangeText(b) || '無區間'}）`};
      });
      // Rank interval on wOBA among players at 40 PA (OBP when hit types are unknown for someone in the pool).
      let rankText;
      if (span.pa >= rankPa) {
        const pool = [...byName.entries()].map(([n, list]) => [n, countsOf(list)]).filter(([, c]) => c.pa >= rankPa);
        const wobaVar = P.items.woba && P.items.woba.unitVar;
        const useWoba = wobaVar > 0 && pool.every(([, c]) => c.partsKnown && c.woba_den > 0);
        const entries = pool.map(([id, c]) => {
          if (useWoba) return {id, value: c.woba_num / c.woba_den, se: Math.sqrt(wobaVar / c.woba_den)};
          const den = c.ab + c.bb + c.sf, v = den > 0 ? (c.h + c.bb) / den : NaN;
          return {id, value: v, se: den > 0 ? Math.sqrt(Math.max(v * (1 - v), 0.25 / den) / den) : 0};
        });
        // WO-31 R-M10: a pool under StatsCore.MIN_POOL (6) gives no rank range (the same rule as every PR on the site).
        const r = pool.length >= StatsCore.MIN_POOL ? A.rankIntervals(entries)[name] : null;
        rankText = r ? `${A.rankText(r)}（${useWoba ? '加權上壘率' : '上壘率'}）`
          : pool.length < StatsCore.MIN_POOL ? `還沒排（滿 ${rankPa} 打席的隊友不到 ${StatsCore.MIN_POOL} 人）` : StatsCore.unrankedText(span.pa, rankPa);
      } else rankText = StatsCore.unrankedText(span.pa, rankPa);
      // Last 20 PA: whole games, newest first, raw counts only (no score, no range).
      // WO-31 R-M11: single games only: a season-summary row (年度總數據 and the like, teamInsights.isSummaryTag) is not
      // "recent" (it sorted first by its date). Paper rows of one game stay.
      const summaryTag = tag => (window.teamInsights && teamInsights.isSummaryTag ? teamInsights.isSummaryTag(tag) : /總數據|彙總|總計|總結/.test(String(tag || '')));
      const singleGame = r => !summaryTag(r.tag) && Number(r.pa) > 0;
      const recent = mine.filter(singleGame).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))
        || (StatsCore.compareGameOrder({date: b.date, key: b.gameId}, {date: a.date, key: a.gameId})));
      const last = A.emptyCounts();
      let games = 0;
      for (const r of recent) {
        if (last.pa + (Number(r.pa) || 0) > 20) break;
        A.addRow(last, r, StatsCore); games++;
      }
      const last20 = {pa: last.pa, ab: last.ab, h: last.h, hr: last.hr, bb: last.bb, k: last.k, games};
      // The three WO-23 slots, settled by WO-24 (director G1 ruling 1). Kept in the data only, never drawn on this card:
      // 綜合打擊 and 創造分 stay off while the weights are borrowed (K-15), and 投手可控表現 lives on the pitcher page.
      const placeholders = [
        {label: '綜合打擊', text: '停用（權重借用 MLB 比例，K-15）', status: 'off'},
        {label: '創造分', text: '停用（權重借用 MLB 比例，K-15）', status: 'off'},
        {label: '投手可控表現', text: '見投手頁', status: 'pitcher-page'}
      ];
      // PO-123a: ranked from rankPa (20), smallSample until sampleSolidPa (40); WO-28 shows the 樣本少 hint from it.
      const smallSample = StatsCore.sampleFlag(span.pa, 'PA').smallSample;
      return {name, pa: span.pa, isNew, season: current, items, rankText, selfCompare, last20, placeholders, smallSample};
    }

    // Pitcher card: rates with sample size and a Wilson range; no score and no rank while fewer than 5 pitchers reach
    // STATS_THRESHOLDS.pitcher.rankTbf (20 BF since PO-123; G111 §8, ability-params.js pitchers.atRankTbf).
    function buildPitcherAbilityCard(pitcher) {
      const A = AbilityCard, P = (typeof ABILITY_PARAMS !== 'undefined' && ABILITY_PARAMS) || {};
      const c = {tbf: Number(pitcher.tbf) || 0, bb: Number(pitcher.bb) || 0, k: Number(pitcher.k) || 0, hit: Number(pitcher.hit) || 0};
      const items = Object.keys(A.PITCHER_ITEMS).map(key => {
        const it = A.item(key, c, {params: (P.pitcherItems || {})[key], pitcher: true});
        if (!it.noData) { it.rawText = A.fmt(it, it.raw); it.rangeText = A.rangeText(it); }
        return it;
      });
      const pool = (P.pitchers && P.pitchers.atRankTbf) || 0;
      const ranked = pool >= A.MIN_PITCHER_POOL;
      return {name: pitcher.name, tbf: c.tbf, items, rankText: undefined, smallSample: StatsCore.sampleFlag(c.tbf, 'BF').smallSample,
        note: ranked ? '' : `投手達 ${STATS_THRESHOLDS.pitcher.rankTbf} 打席的只有 ${pool} 人，先不評分、不排名`};
    }

    // The raw layer shows K% itself, so its label is 三振率 (the PR row reads 少被三振 because a low K% ranks high).
    // G113: the batter profile reads its strikeout split through this one helper (full line + plain sr-only line).
    function batterKSplit(p) {
      return {full: StatsCore.kSplitText(p.k, p.k_foul, p.k_swing), plain: StatsCore.kSplitText(p.k, p.k_foul, p.k_swing, false)};
    }
    function abilityRawLabel(key, fallback) {
      if (key === 'k_pct') return '三振率';
      return (AbilityCard.PLAIN_LABELS && AbilityCard.PLAIN_LABELS[key]) || fallback;
    }
    function abilityItemHtml(it) {
      // WO-28 G3 fix1 (LAYMAN_R1 §3-17): the raw wOBA is named as the raw value (the bar above is its PR, wOBA+ is the 100 index).
      const head = `<span class="text-xs font-bold text-slate-300">${escHtml(abilityRawLabel(it.key, it.label))}${it.key === 'woba' ? '（原始值）' : ''}</span>`;
      if (it.noData) return `<div class="ab-item p-3 rounded-xl bg-slate-950/70 border border-slate-800" data-ability-item="${it.key}">${head}<div class="text-sm text-slate-500 mt-1">無資料</div></div>`;
      // WO-28 item 1/2: the tap-open layer shows the raw number, its sample and the 95% range; no score, no reliability sentence.
      // WO-17a R8 (PO-153): the woba note that restated the 100-index in other words is gone; the page already
      // gives the one baseline line.
      return `<div class="ab-item min-w-0 p-3 rounded-xl bg-slate-950/70 border border-slate-800" data-ability-item="${it.key}">
        <div class="flex items-start justify-between gap-2">${head}</div>
        <div class="font-mono tabular-nums text-white text-base font-bold mt-0.5">${escHtml(it.rawText)} <span class="text-[10px] text-slate-500 font-normal">${it.n} ${it.unit === 'AB' ? '打數' : '打席'}</span></div>
        <div class="text-[10px] text-slate-400 font-mono tabular-nums">95% 範圍 ${escHtml(it.rangeText || '無資料')}</div>
      </div>`;
    }

    // WO-20 批 2 (PO-255/273/274): one row per item = the actual value, the team average and a track on the radar's
    // team-average-centred scale (AbilityCard.meterRowHtml); no PR on the card. R72: WO-28 item 1 PR rows retired here.
    const METER_LABELS = {k_pct: '三振率', bbk: '每打席保送減三振'};
    let abilityIdx = null; // the player's 綜合打擊指數 (woba_idx, the leaderboard number)
    function abilityRowHtml(it, top) {
      const A = AbilityCard, sc = it.meterScale;
      // PO-130: no raw wOBA on the page surface, so the 綜合打擊 row reads as its index (100＝隊平均) on the same scale.
      if (it.key === 'woba' && Number.isFinite(it.teamRate) && it.teamRate > 0) {
        const k = 100 / it.teamRate, idx = v => Number.isFinite(v) ? v * k : null;
        const own = abilityIdx !== null ? abilityIdx : idx(it.raw);
        return A.meterRowHtml({key: it.key, label: '綜合打擊指數', top, lowerIsBetter: false,
          value: it.noData ? null : own, text: it.noData ? '' : String(Math.round(own)), teamValue: 100, teamText: '100',
          range: it.range ? [idx(it.range[0]), idx(it.range[1])] : null, scale: sc ? {lo: sc.lo * k, hi: sc.hi * k} : null});
      }
      return A.meterRowHtml({key: it.key, label: METER_LABELS[it.key] || A.PLAIN_LABELS[it.key], top, lowerIsBetter: !!it.lowerIsBetter,
        value: it.noData ? null : it.raw, text: it.noData ? '' : (it.rawText || A.fmt(it, it.raw)),
        teamValue: it.teamRate, teamText: Number.isFinite(it.teamRate) ? A.fmt(it, it.teamRate) : '',
        range: it.range, scale: sc ? {lo: sc.lo, hi: sc.hi} : null});
    }

    function toggleAbilityDetails(btn) {
      const card = btn.closest('.ability-card');
      if (!card) return;
      const open = !card.classList.contains('is-open');
      card.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      const label = btn.querySelector('[data-ability-toggle-label]');
      if (label) label.textContent = open ? '收合' : '詳細';
    }

    // PO-365: this span against the career in three columns; the verdict is said once, and only a real change is marked on its row.
    function selfCompareHtml(rows) {
      if (!rows.length) return '<div>無資料</div>';
      const cell = t => { const m = /^(.*?)（(.*)）$/.exec(String(t)); return m ? `<b>${escHtml(m[1])}</b><i>${escHtml(m[2])}</i>` : `<b>${escHtml(String(t))}</b>`; };
      const label = s => escHtml(abilityRawLabel(s.key, s.label));
      const same = rows.every(s => s.span === s.career), moved = rows.filter(s => s.changed);
      const verdict = same ? '現在看的就是全部比賽，選一段日期才比得出變化。'
        : moved.length ? `${moved.map(s => `${label(s)}${s.direction === 'better' ? '變好' : '變差'}`).join('、')}${moved.length < rows.length ? '，其他還看不出變化' : ''}。`
          : '每一項都還看不出變化。';
      const asIs = rows.filter(s => !s.shrunk).map(label);
      return `<div class="font-bold text-slate-300">這段期間和生涯比</div>
            <p data-ability-self-verdict>${verdict}</p>
            <div class="ab-self-grid${same ? ' is-same' : ''}">
              <div class="ab-self-row is-head"><span>項目</span>${same ? '<span>全部比賽</span>' : '<span>這段期間</span><span>生涯</span>'}</div>
              ${rows.map(s => `<div class="ab-self-row" data-shrunk="${s.shrunk ? 1 : 0}"><span>${label(s)}${s.changed ? `<em>${s.direction === 'better' ? '變好' : '變差'}</em>` : ''}</span><span class="font-mono tabular-nums">${cell(s.span)}</span>${same ? '' : `<span class="font-mono tabular-nums">${cell(s.career)}</span>`}</div>`).join('')}
            </div>
            <p class="text-slate-500" data-ability-shrink-note>小字是可能的範圍${same ? '' : '，兩邊的範圍完全錯開才算有變化'}。打席還少時，一兩場就會讓數字大起大落，所以這裡先往隊平均調整一點，和上面的數字會不同${asIs.length ? `；${asIs.join('、')}沒有調整` : ''}。</p>`;
    }

    function renderAbilityCard(name) {
      const el = document.getElementById('playerAbilityCard');
      if (!el) return;
      if (typeof AbilityCard === 'undefined' || !name) { el.innerHTML = ''; return; }
      let card;
      try { card = buildAbilityCard(name, getAnalysisLogs()); } catch (e) { console.warn('[ability-card]', e); el.innerHTML = ''; return; }
      // the 綜合打擊指數 row uses the leaderboard's own number (woba_idx = wOBA ÷ team wOBA × 100)
      try { const q = getAnalysisAgg().players.find(x => x.name === name); abilityIdx = q && q.pa > 0 && Number.isFinite(Number(q.woba_idx)) ? Number(q.woba_idx) : null; } catch (e) { abilityIdx = null; }
      const changed = card.selfCompare.filter(s => s.comparable);
      const rankPa = STATS_THRESHOLDS.batter.rankPa, minPool = StatsCore.MIN_POOL;
      const order = AbilityCard.PR_ORDER;
      const rowsOf = order.map(k => card.items.find(it => it.key === k)).filter(Boolean);
      const smallPool = rowsOf.some(it => it.prState === 'small-pool');
      const unranked = card.pa < rankPa;
      // PO-123a / D6: 20-39 PA adds 「樣本還不多（n 打席）」. WO-28 G3 (E, PERF.md): the hint sits next to the title but
      // outside the serif <h3>, in the body font; inside the <h3> it cost 100-150 ms of font fallback on every profile load.
      // Same row as before, so the collapsed card keeps its height.
      const hint = !unranked && card.smallSample ? `<span class="ab-hint" data-ability-hint>樣本還不多（${card.pa} 打席）</span>` : '';
      const note = (unranked
        ? `<div class="ab-note-line" data-ability-unranked>未滿 ${rankPa} 打席：數字照列，樣本少、場場會跳</div>`
        : (smallPool ? `<div class="ab-note-line" data-ability-smallpool>隊上滿 ${rankPa} 打席的人還不到 ${minPool} 位，長條兩端先用全隊最低到最高</div>` : '')); // WO-28 G3 fix2 (LAYMAN_R2 門檻-6): one sentence, with the count
      el.innerHTML = `
        <div class="ability-card bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
          <div class="flex items-center justify-between gap-3">
            <div class="flex flex-wrap items-baseline gap-x-2 min-w-0"><h3 class="text-sm font-bold text-white">能力長條 <span class="text-[11px] text-slate-500 font-normal font-mono tabular-nums" data-ability-pa>${card.pa} 打席</span></h3>${hint}</div>
            <button type="button" class="ab-toggle text-xs text-sky-300 px-3 min-h-[40px] min-w-[44px] -my-2 -mr-2 rounded-lg" aria-expanded="false" aria-controls="playerAbilityDetails"><span data-ability-toggle-label>詳細</span> <span class="ab-chev inline-block" aria-hidden="true">▾</span></button>
          </div>
          ${note}
          ${AbilityCard.VS_AVG_KEY}
          <div class="pr-rows mt-1" data-ability-summary>${rowsOf.slice(0, AbilityCard.PR_SUMMARY).map((it, i) => abilityRowHtml(it, i === 0, card.pa)).join('')}</div>
          <div class="ab-details" id="playerAbilityDetails"><div class="ab-details-inner space-y-3"></div></div>
        </div>`;
      const toggle = el.querySelector('.ab-toggle');
      // Details are drawn on first open (G3 perf): the collapsed card stays light on every profile switch.
      // card.placeholders and card.rankText stay in the data only (WO-28 item 2: the rank range is not drawn).
      const detailsHtml = () => `
          <div class="pr-rows pt-2" data-ability-more>${rowsOf.slice(AbilityCard.PR_SUMMARY).map(it => abilityRowHtml(it, false, card.pa)).join('')}</div>
          <p class="text-[11px] text-slate-500 leading-relaxed">原始數字、樣本數和 95% 範圍（真正數字大概落在這段）。</p>
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">${rowsOf.map(abilityItemHtml).join('')}</div>
          <div class="text-[11px] text-slate-400 space-y-1" data-ability-self>
            ${selfCompareHtml(changed)}
          </div>
          <div class="text-[11px] text-slate-400" data-ability-last20>最近 ${card.last20.pa} 個打席（取最近最多 20 打席，剛好落在 ${card.last20.games} 場）：${card.last20.h} 安打、${card.last20.hr} 全壘打、${card.last20.bb} 保送、${card.last20.k} 三振</div>
`;
      const inner = el.querySelector('.ab-details-inner');
      if (toggle) toggle.addEventListener('click', () => {
        if (inner && !inner.dataset.filled) { inner.innerHTML = detailsHtml(); inner.dataset.filled = '1'; }
        toggleAbilityDetails(toggle);
      });
    }

function renderPlayerProfile(agg) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      const pList = agg.players;
      let p = pList.find(d => d.name === selectedPlayerName);
      if (!p && pList.length > 0) {
        p = pList[0];
        selectedPlayerName = p.name;
      }
      const bioEl = document.getElementById('playerProfileBio');
      const cardEl = document.getElementById('playerProfileCard');
      const pickName = document.getElementById('playerPickName'), pickNo = document.getElementById('playerPickJersey');
      if (pickName) pickName.textContent = p ? p.name : '未選球員';
      if (pickNo) pickNo.textContent = p ? `#${NAME_TO_JERSEY[p.name] ?? '--'}` : '';
      if (!p) {
        if (bioEl) bioEl.textContent = '此日期範圍內沒有打擊紀錄';
        if (cardEl) cardEl.innerHTML = '';
        for (const id of ['playerSelectAvatarBadge', 'profileSprayPointsContainer', 'profileSprayMetricsCard', 'playerAbilityCard']) {
          const el = document.getElementById(id); if (el) el.innerHTML = '';
        }
        document.getElementById('profileSprayTitle').textContent = '此日期範圍內沒有擊球紀錄';
        if (radarChartInst) { radarChartInst.destroy(); radarChartInst = null; }
        if (donutChartInst) { donutChartInst.destroy(); donutChartInst = null; }
        if (profileBattedBallChartInst) { profileBattedBallChartInst.destroy(); profileBattedBallChartInst = null; }
        if (profileSprayPolarChartInst) { profileSprayPolarChartInst.destroy(); profileSprayPolarChartInst = null; }
        return;
      }

      // WO-25 item 26: the radar axes come from StatsCore.RADAR_AXES (same list as the compare radar and the diagnosis bars).
      // WO-20 批 2 (R1/R3/R4, PO-255): the radar draws the actual values on a scale centred on the team average (no PR).
      const radarModel = batterRadarModel(pList), radarR = radarModel.radii(p);

      renderAbilityCard(p.name); // WO-23 ability card (own container, below the five core cards)
      const currentTags = playerTags[p.name] || [];

      // 1. 渲染左側個人簡介卡片 (Bio)
      if (bioEl) {
        bioEl.innerHTML = `
          <div class="space-y-3">
            <div class="pf-head flex items-start gap-4">
              <div class="relative group cursor-pointer shrink-0" onclick="triggerAvatarUpload()" title="點頭像換照片（裁切完即時同步至雲端）">
                ${renderAvatarElement(p.name, 'w-36 h-36 text-5xl ring-4 ring-sky-500/70 shadow-[0_0_35px_rgba(56,189,248,0.35)] hover:scale-105 transition duration-200')}
                <div class="absolute inset-0 bg-slate-950/85 rounded-full flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition duration-200">
                  <span class="text-sm text-sky-300 font-bold">更換頭像</span>
                  <span class="text-xs text-slate-300 mt-0.5">即時同步</span>
                </div>
                <button type="button" class="pf-camera absolute bottom-0 right-0 bg-sky-600 hover:bg-sky-500 text-white p-2.5 rounded-full shadow-xl border-2 border-slate-950 flex items-center justify-center transition" aria-label="頭像選項：換照片或清除頭像" aria-haspopup="menu" aria-expanded="false" onclick="event.stopPropagation(); openAvatarMenu(this, ${jsArg(p.name)})">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                </button>
              </div>
              <div class="pf-info flex-1 min-w-0 space-y-2">
                <div class="pf-tags flex flex-wrap items-center gap-1.5">
                  ${currentTags.map((t, idx) => `
                    <span class="inline-flex items-center gap-1 bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[11px] px-2.5 py-0.5 rounded-full font-medium shadow-sm group">
                      <span>#${t}</span>
                      <button onclick="removePlayerTag(${jsArg(p.name)}, ${idx})" class="fl-bare-x" title="移除標籤" aria-label="移除標籤">&times;</button>
                    </span>
                  `).join('')}
                  ${currentTags.length < 3 ? `
                    <button onclick="addPlayerTag(${jsArg(p.name)})" class="inline-flex items-center gap-1 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-amber-300 border border-slate-700/80 hover:border-amber-500/40 text-[11px] px-2 py-0.5 rounded-full font-medium transition shadow-sm">
                      <span>+ 標籤</span>
                      <span class="text-[9px] text-slate-500 font-mono">(${currentTags.length}/3)</span>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>
            <!-- 傳統累計數據網格 -->
            <div class="p-3 bg-slate-900/80 rounded-xl border border-slate-800 text-xs text-slate-300 font-mono leading-relaxed space-y-1">
              <div class="flex items-center justify-between border-b border-slate-800/80 pb-1">
                <span class="text-slate-400 text-[10px] font-sans">基礎打擊累積</span>
                <span class="text-[10px] text-amber-400 font-bold" data-ab-box>${p.pa} 打席 / ${p.ab} 打數</span>
              </div>
              <div class="grid grid-cols-4 gap-1 text-center pt-0.5">
                <div><span class="text-slate-500 block text-[9px] font-sans">安打</span><b class="text-emerald-400 text-sm">${p.h}</b></div>
                <div><span class="text-slate-500 block text-[9px] font-sans">全壘打</span><b class="text-amber-400 text-sm">${p.hr}</b></div>
                <div><span class="text-slate-500 block text-[9px] font-sans">保送</span><b class="text-sky-400 text-sm">${p.bb}</b></div>
                <div role="button" tabindex="0" class="cursor-pointer" data-touch-detail="三振 ${batterKSplit(p).full}" data-touch-detail-label="關閉三振細項" aria-label="三振 ${p.k}，點開看界外和揮空"><span class="text-slate-500 block text-[9px] font-sans">三振</span><b class="text-rose-400 text-sm">${p.k}</b><span class="wo28-sr-only" data-k-split>${batterKSplit(p).plain}</span>${p.k > 0 && (Number(p.k_foul) || Number(p.k_swing)) ? `<span class="fl-ksplit" aria-hidden="true"><i style="flex:${Number(p.k_swing) || 0}"></i><i class="is-foul" style="flex:${Number(p.k_foul) || 0}"></i></span>` : ''}</div>
              </div>
            </div>
          </div>
        `;
      }

      // 2. 渲染下層全寬 5 大核心數據指標卡片 (微網格模組化自適應，徹底解決手機、橫向平板與電腦版文字溢出、字元擠壓與重疊問題)
      if (cardEl) {
        cardEl.innerHTML = `
          <!-- 全寬 5 大核心賽伯計量指標卡片 (手機 1 欄 / 小平板 2 欄 / 橫向平板 3 欄 / 電腦版 5 欄自適應) -->
          <div class="pf-metric-grid grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
            <!-- 卡片 1: 打擊三圍 (微網格排版，徹底解決電腦版單行過長溢出問題)；WO-20 圖表段 (PO-273/274): each number keeps its place, a bar with the team tick sits under it -->
            <div class="bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-slate-800 shadow-md flex flex-col justify-between space-y-2 hover:border-slate-700 transition">
              <div class="flex items-center justify-between">
                <span class="text-slate-400 text-xs font-semibold">打擊率／上壘率／長打率</span>
              </div>
              <div class="grid grid-cols-3 gap-1 bg-slate-900/80 p-2 rounded-xl border border-slate-800/80 text-center">
                <div class="px-0.5">
                  <span class="text-[10px] text-slate-400 block font-sans">打擊率</span>
                  <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block">${statFix(p.avg, 3)}</span>${flVsTeamBar(p.avg, agg.teamAvg, v => statFix(v, 3), '打擊率')}
                </div>
                <div class="px-0.5 border-x border-slate-800">
                  <span class="text-[10px] text-slate-400 block font-sans">上壘率</span>
                  <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block">${statFix(p.obp, 3)}</span>${flVsTeamBar(p.obp, agg.teamObp, v => statFix(v, 3), '上壘率')}
                </div>
                <div class="px-0.5">
                  <span class="text-[10px] text-slate-400 block font-sans">長打率</span>
                  <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block">${statFix(p.slg, 3)}</span>${flVsTeamBar(p.slg, agg.teamSlg, v => statFix(v, 3), '長打率')}
                </div>
              </div>
              <div class="text-[10px] text-slate-500 font-mono flex flex-wrap justify-between gap-x-3 gap-y-0.5 px-1" data-pf-rate-row>
                <span>長打力: <b class="text-slate-300 font-bold">${statFix(p.iso, 3)}</b></span>
                <span${(d => d ? ` role="button" tabindex="0" data-babip-range data-touch-detail="${d}" data-touch-detail-label="關閉說明"` : '')(rateShort(p) ? '' : flRangeDetail('babip', p.name, p.babip, null, '場內安打率'))}>場內安打率: <b class="text-slate-300 font-bold">${rateFix(p, 'babip')}</b></span>
              </div>
            </div>

            <!-- 卡片 2: 攻擊指數 (OPS / OPS+) -->
            <div class="bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-slate-800 shadow-md flex flex-col justify-between space-y-2 hover:border-slate-700 transition">
              <div class="flex items-center justify-between">
                <span class="text-slate-400 text-xs font-semibold">整體攻擊</span>
              </div>
              <div class="grid grid-cols-2 gap-1.5 bg-slate-900/80 p-2 rounded-xl border border-slate-800/80 text-center">
                <div>
                  <span class="text-[10px] text-slate-400 block font-sans">整體攻擊 (OPS)</span>
                  <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block">${statFix(p.ops, 3)}</span>${flVsTeamBar(p.ops, agg.teamOps, v => statFix(v, 3), '整體攻擊', {detail: flRangeDetail('ops', p.name, p.ops, agg.teamOps, '整體攻擊')})}
                </div>
                <div class="border-l border-slate-800">
                  <span class="text-[10px] text-slate-400 block font-sans">攻擊指數（隊平均 100）</span>
                  <span class="font-mono text-white font-black text-xs sm:text-sm xl:text-base tabular-nums block">${statFix(p.ops_plus, 1)}</span>${flVsTeamBar(p.ops_plus, 100, v => String(Math.round(v)), '攻擊指數', {bare: true})}
                </div>
              </div>
              <div class="text-[10px] text-slate-500 font-mono text-center flex justify-between px-1">
                <span>攻擊指數：用整體攻擊跟隊平均比</span>
              </div>
            </div>

            <!-- 卡片 3: 綜合打擊 wOBA+（WO-28 PO-130：表面只放 wOBA+ 一個數字，原始 wOBA 在點開層） -->
            <div class="bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-slate-800 shadow-md flex flex-col justify-between space-y-2 hover:border-slate-700 transition" data-woba-plus-card>
              <!-- G3 round 2 (G3_VERIFY 2): the title, a chip and the body label all said 綜合打擊; the name is said once, in the title -->
              <div class="flex items-center justify-between">
                <span class="text-slate-400 text-xs font-semibold">綜合打擊指數</span>
              </div>
              <div class="bg-slate-900/80 p-2 rounded-xl border border-slate-800/80 text-center">
                <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block" data-woba-plus>${wobaPlusText(p)}</span>${flVsTeamBar(p.pa > 0 && Number.isFinite(Number(p.woba_idx)) ? Math.round(p.woba_idx) : null, 100, v => String(Math.round(v)), '綜合打擊指數', {bare: true})}
                <span class="text-[10px] text-slate-500 block font-sans leading-snug">${WOBA_PLUS_SUB}</span>
              </div>
              <details class="text-[10px] text-slate-500 px-1">
                <summary class="cursor-pointer select-none">看原始數字</summary>
                <span class="block mt-1 font-mono tabular-nums">wOBA ${p.pa > 0 ? statFix(p.woba, 3) : NO_DATA}</span>
              </details>
            </div>

            <!-- 卡片 4: 選球 BB%（WO-24：舊紀律指數下架，R51 #12） -->
            <div class="bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-purple-900/50 shadow-md flex flex-col justify-between space-y-2 hover:border-purple-700/60 transition">
              <!-- G3 round 2 (G3_VERIFY 2): 選球／保送率／保送率 said one thing three times; the title names the number -->
              <div class="flex items-center justify-between">
                <span class="text-purple-300 text-xs font-semibold">保送率</span>
              </div>
              <div class="bg-slate-900/80 p-2 rounded-xl border border-slate-800/80 text-center">
                <span class="text-[10px] text-slate-400 block font-sans">保送 ${p.bb}／${p.pa} 打席</span>
                <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block">${statPct(p.bb_pct, 1)}</span>${(() => { const tp = agg.players.reduce((a, q) => a + (q.pa || 0), 0), tb = agg.players.reduce((a, q) => a + (q.bb || 0), 0), t = tp > 0 ? tb / tp : null; return flVsTeamBar(p.bb_pct, t, v => statPct(v, 1), '保送率'); })()}
              </div>
              <div class="flex items-center justify-between text-[10px] text-slate-400 font-mono px-1">
                <span role="button" tabindex="0" class="cursor-pointer wo28-k-tap" data-touch-detail="三振 ${batterKSplit(p).full}" data-touch-detail-label="關閉三振細項">三振 ${p.k} 次 <span class="text-sky-300" aria-hidden="true">›</span><span class="wo28-sr-only" data-k-split>三振 ${batterKSplit(p).full}</span></span>
              </div>
            </div>

            <!-- 卡片 5: 每 3 出局估計得分（RC/3，WO-28 改名） -->
            <div class="bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-amber-500/40 shadow-md flex flex-col justify-between space-y-2 hover:border-amber-400/60 transition">
              <div class="flex items-center justify-between">
                <span class="text-amber-300 text-xs font-semibold">每 3 出局估計得分指數</span>
              </div>
              <!-- WO-28 G3 (D-09, NUMBER_INVENTORY 84, PO-124): one number; the outs open in the tap layer.
                   WO-31 R-M13 (PO-161 h): the number is the index (100 = team average); no absolute runs anywhere. -->
              <div class="bg-slate-900/80 p-2 rounded-xl border border-slate-800/80 text-center cursor-pointer" role="button" tabindex="0" data-touch-detail="每 3 出局估計得分指數 ${statMissing(p.rc3_idx) ? '無資料' : Math.round(p.rc3_idx)}（100＝隊平均）：用 ${Number(p.rc_outs) || 0} 個出局換算，跟全隊同一個公式比" data-touch-detail-label="關閉細項" data-rc3-detail>
                <span class="font-mono text-slate-100 font-black text-xs sm:text-sm xl:text-base tabular-nums block">${rc3Text(p)}</span>${flVsTeamBar(statMissing(p.rc3_idx) ? null : Math.round(p.rc3_idx), 100, v => String(Math.round(v)), '每 3 出局估計得分指數', {bare: true})}
              </div>
              <div class="text-[10px] text-slate-500 text-center px-1"><span class="block" data-rc3-base>100＝隊平均</span>點開看出局數 ›</div>
            </div>
          </div>

          <!-- 擊球型態與方向面板（人工場記；WO-28 B21 改名） -->
          ${p.tracked ? `
          <div class="bg-slate-950/80 p-4 sm:p-5 rounded-2xl border border-sky-900/40 space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div class="flex items-center space-x-2">
                <span class="bg-sky-500/20 text-sky-300 border border-sky-500/40 text-xs px-2.5 py-0.5 rounded-full font-bold">擊球型態</span>
                <h4 class="text-sm sm:text-base font-bold text-white tracking-tight">擊球型態與方向（人工場記）</h4>
              </div>
              <span class="text-xs font-mono text-slate-400">有記型態的擊球: <b class="text-sky-400">${p.typeBip}</b> 顆</span>
            </div>

            ${typeShort(p) ? `<div class="text-xs text-slate-400 bg-slate-900/70 p-3 rounded-xl border border-slate-800" data-accum="type">擊球型態次數：平飛 ${p.typeLd}、滾地 ${p.typeGb}、高飛 ${p.typeFb}、內野高飛 ${p.typePu} 球。<span class="block text-slate-500">要滿 ${batterBipNeed('type')} 顆才換算成比例（目前 ${Math.max(0, Number(p.typeBip) || 0)} 顆）</span></div>` : `
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
                <span class="text-[11px] text-slate-400 block font-sans">平飛球比例</span>
                <span class="text-slate-100 font-black text-base sm:text-lg block tabular-nums">${(p.ld_pct * 100).toFixed(1)}%</span>
              </div>
              <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
                <span class="text-[11px] text-slate-400 block font-sans">滾地球比例</span>
                <span class="text-slate-100 font-black text-base sm:text-lg block tabular-nums">${(p.gb_pct * 100).toFixed(1)}%</span>
              </div>
              <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
                <span class="text-[11px] text-slate-400 block font-sans">高飛球比例</span>
                <span class="text-slate-100 font-black text-base sm:text-lg block tabular-nums">${(p.fb_pct * 100).toFixed(1)}%</span>
                <span class="text-[10px] text-slate-500 font-sans" data-fb-note>含全壘打</span>
              </div>
              <div class="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
                <span class="text-[11px] text-slate-400 block font-sans">內野高飛比例</span>
                <span class="text-slate-100 font-black text-base sm:text-lg block tabular-nums">${(p.pu_pct * 100).toFixed(1)}%</span>
              </div>
            </div>`}

            <!-- 廣角噴流（WO-24：預期打擊數據下架） -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-slate-800/80 font-mono text-xs">
              <div class="bg-slate-900/60 p-3.5 rounded-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span class="text-[11px] text-slate-400 block font-sans font-semibold mb-0.5">擊球方向</span><span class="text-[10px] text-slate-400 block">有方向 ${p.direction_n} 球${p.direction_unknown ? `；${p.direction_unknown} 球還沒記方向` : ''}</span>
                  <span class="text-slate-200">
                    ${p.directionTracked && rateShort(p) ? `<span class="text-slate-400 font-sans" data-accum="direction">方向 ${rateAccum(p)}</span>` : `拉打: <b class="text-amber-400">${p.directionTracked ? (p.pull_pct * 100).toFixed(0) + '%' : NO_DATA}</b> | 中線: <b class="text-sky-400">${p.directionTracked ? (p.cent_pct * 100).toFixed(0) + '%' : NO_DATA}</b> | 推打: <b class="text-emerald-400">${p.directionTracked ? (p.oppo_pct * 100).toFixed(0) + '%' : NO_DATA}</b>`}
                  </span>
                </div>
                <span class="text-xs px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 font-sans font-bold self-start sm:self-auto">
                  ${!p.directionTracked ? '打擊側或方向還沒記，先不判斷' : rateShort(p) ? '樣本還不夠，先不判斷' : ({ pull: '本期拉打較多', oppo: '本期推打較多', balanced: '拉、中、推分布平均' })[sprayTendency(p.pull_pct, p.oppo_pct)]}
                </span>
              </div>
            </div>
          </div>` : `
          <div class="bg-slate-950/80 p-4 sm:p-5 rounded-2xl border border-slate-800 text-xs text-slate-400">
            <span class="font-bold text-slate-300">擊球型態：還沒有資料</span>　此球員在目前日期範圍內沒有場記擊球型態紀錄（只有手動補登日誌），平飛／滾地／拉打比例與預期數據不予推估。
          </div>`}
        `;
      }
      
      const radarCanvas = document.getElementById('radarChart'); if (!radarCanvas || !radarCanvas.getContext) return; const radarCtx = radarCanvas.getContext('2d');
      const radarEmpty = radarR.every(v => v === null);
      radarLead('radarChart', [radarR]);
      radarSampleNote(radarCanvas, radarEmpty ? `${radarEmptyText(p)}。四項數值點下方看。`
        : radarR.some(v => v === null) ? `${unrankedText(p)}：空白的軸還沒有數字，數值點下方看。` : '', [{p}], radarEmpty);
      radarScaleBox(radarCanvas, radarEmpty ? '' : radarScaleHtml(radarModel));
      const dvR = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', avg: '#8e98a6', ink2: '#b4bcc8'};
      radarChartInst = upsertChart(radarChartInst, radarCtx, {
        type: 'radar',
        data: {
          labels: radarAxisLabels([{valueTexts: radarModel.texts(p)}]), // name + the number (G3 round 2)
          datasets: [{
            label: `${p.name} 實際數字`,
            data: radarR,
            valueTexts: radarModel.texts(p),
            backgroundColor: 'rgba(201, 209, 220, 0.10)',
            borderColor: dvR.neutral,
            pointBackgroundColor: dvR.neutral,
            borderWidth: 2
          }, radarAvgRing(dvR)]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { r: radarScaleOpts(dvR, radarR) },
          layout: { padding: { bottom: 26, left: 6, right: 6 } },
          plugins: { legend: { display: false }, title: radarTitle(), tooltip: { enabled: false } }
        },
        plugins: [radarPrLabelPlugin]
      });


      const donutCanvas = document.getElementById('donutChart'); if (!donutCanvas || !donutCanvas.getContext) return; const donutCtx = donutCanvas.getContext('2d');
      // WO-20 圖表段 DVZ-01/29/76/89 (P-3: no doughnut): the hit types are counts, so a bar from 0 per type, one neutral
      // colour, the count at the bar end and no legend. The title says what the extra-base hits lean on.
      const dv = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', ink2: '#b4bcc8'};
      const hitCounts = [p.h1, p.h2, p.h3, p.hr].map(v => Number(v) || 0);
      const hitTitle = document.getElementById('profileHitTypeTitle');
      if (hitTitle) {
        // G3 round 2 (G3_VERIFY 11): 「長打多靠二壘安打」 read as the biggest bar while 一壘安打 was; the title names the biggest
        const most = [['一壘安打', hitCounts[0]], ['二壘安打', hitCounts[1]], ['三壘安打', hitCounts[2]], ['全壘打', hitCounts[3]]].sort((a, b) => b[1] - a[1]);
        const total = hitCounts.reduce((a, b) => a + b, 0);
        hitTitle.textContent = !total ? '區間內還沒有安打' : most[0][1] === total ? `安打 ${total} 支，都是${most[0][0]}` : `安打 ${total} 支，${most[0][0]}最多`;
      }
      donutCanvas.dataset.flSummary = `安打類型：${hitTypeLabels(p).join('、')}`;
      donutChartInst = upsertChart(donutChartInst, donutCtx, {
        type: 'bar',
        data: {
          labels: ['一壘安打', '二壘安打', '三壘安打', '全壘打'],
          datasets: [{ data: hitCounts, backgroundColor: dv.neutral, borderWidth: 0, borderRadius: 4, barThickness: 16 }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { right: 28 } },
          scales: {
            x: { beginAtZero: true, display: false, suggestedMax: Math.max(1, ...hitCounts) },
            y: { grid: { display: false }, border: { display: false }, ticks: { color: dv.ink2, font: { size: 12 } } }
          },
          plugins: { legend: { display: false }, flBarEnd: { format: v => `${v}` } }
        }
      });
      // ★★★ 1. 擊球型態品質對比圖 (Batted Ball Profile vs Team Average) ★★★
      const bbCanvas = document.getElementById('profileBattedBallChart');
      if (bbCanvas && bbCanvas.getContext) {
        const bbCtx = bbCanvas.getContext('2d');
        // WO-31 R-M08: the team bars read the same type counts as the player (default games left out).
        const teamBipTotal = agg.players.reduce((sum, pl) => sum + (pl.typeBip || 0), 0) || 1;
        const teamLdRate = agg.players.reduce((sum, pl) => sum + (pl.typeLd || 0), 0) / teamBipTotal;
        const teamGbRate = agg.players.reduce((sum, pl) => sum + (pl.typeGb || 0), 0) / teamBipTotal;
        const teamFbRate = agg.players.reduce((sum, pl) => sum + (pl.typeFb || 0), 0) / teamBipTotal;
        const teamPuRate = agg.players.reduce((sum, pl) => sum + (pl.typePu || 0), 0) / teamBipTotal;

        // WO-20 圖表段 DVZ-02/03/30/64 (D-DATAVIZ 3, P-3): one horizontal bar per type in one colour, the share at the
        // bar end, and the team average as a grey dashed tick (no purple line across category axes, no legend).
        const bbOk = p.tracked && !typeShort(p);
        const bbPlayer = bbOk ? [p.ld_pct, p.gb_pct, p.fb_pct, p.pu_pct].map(v => v * 100) : [null, null, null, null];
        const teamTyped = agg.players.some(pl => (pl.typeBip || 0) > 0); // no typed balls anywhere → no 0 % ticks
        const bbTeam = [teamLdRate, teamGbRate, teamFbRate, teamPuRate].map(v => teamTyped ? v * 100 : null);
        bbCanvas.dataset.flSummary = bbOk ? `擊球型態：平飛 ${bbPlayer[0].toFixed(1)}%、滾地 ${bbPlayer[1].toFixed(1)}%、高飛 ${bbPlayer[2].toFixed(1)}%、內野高飛 ${bbPlayer[3].toFixed(1)}%；隊平均 ${bbTeam.map(v => v === null ? '無資料' : v.toFixed(1) + '%').join('、')}` : '擊球型態：有型態的擊球還不夠多';
        profileBattedBallChartInst = upsertChart(profileBattedBallChartInst, bbCtx, {
          type: 'bar',
          data: {
            labels: ['平飛', '滾地', '高飛', '內野高飛'],
            datasets: [{ label: p.name, data: bbPlayer, backgroundColor: dv.neutral, borderWidth: 0, borderRadius: 4, barThickness: 16 }]
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { right: 48, top: 14 } },
            scales: {
              x: { beginAtZero: true, max: Math.min(100, Math.max(50, ...bbPlayer.filter(v => v !== null), ...bbTeam.filter(v => v !== null)) + 10), display: false },
              y: { grid: { display: false }, border: { display: false }, ticks: { color: dv.ink2, font: { size: 12 } } }
            },
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: { label: c => `${p.name} ${Number(c.raw).toFixed(1)}%｜隊平均 ${bbTeam[c.dataIndex] === null ? '無資料' : bbTeam[c.dataIndex].toFixed(1) + '%'}` } },
              flBarEnd: { format: v => `${v.toFixed(1)}%` },
              flAvgTick: { values: bbTeam, label: teamTyped ? '隊平均' : '' }
            }
          }
        });
      }

      // WO-20 圖表段 DVZ-04/31/67 (P-3: no polar area, its radius misreads shares): the three directions add to 100 %,
      // so one stacked bar from 拉打 to 推打 in three greys/blues with the share written inside each part.
      const polarCanvas = document.getElementById('profileSprayPolarChart');
      if (polarCanvas && polarCanvas.getContext) {
        const polarCtx = polarCanvas.getContext('2d');
        const dirOk = p.directionTracked && !rateShort(p);
        const dirVals = dirOk ? [p.pull_pct, p.cent_pct, p.oppo_pct].map(v => v * 100) : [null, null, null];
        const dirNames = ['拉打', '中間', '推打'];
        const dirCols = [dv.s2, dv.neutral, dv.s4];
        polarCanvas.dataset.flSummary = dirOk ? `擊球方向：${dirNames.map((n, i) => `${n} ${dirVals[i].toFixed(1)}%`).join('、')}` : '擊球方向：有方向的擊球還不夠多';
        profileSprayPolarChartInst = upsertChart(profileSprayPolarChartInst, polarCtx, {
          type: 'bar',
          data: {
            labels: [''],
            datasets: dirNames.map((n, i) => ({ label: n, data: [dirVals[i]], backgroundColor: dirCols[i], borderWidth: 0, barThickness: 34 }))
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              x: { stacked: true, beginAtZero: true, max: 100, display: false },
              y: { stacked: true, display: false }
            },
            plugins: {
              legend: { display: true, position: 'bottom', labels: { color: dv.ink2, font: { size: 12 }, boxWidth: 10, boxHeight: 10 } },
              tooltip: { callbacks: { label: c => `${c.dataset.label} ${Number(c.raw).toFixed(1)}%` } },
              flSegLabel: { format: v => `${Math.round(v)}%`, color: () => '#0b0f16' }
            }
          }
        });
      }

      // WO-28 G3 (D-03, NUMBER_INVENTORY 90/91): below the data-layer flags the type and direction charts are collapsed
      // to the same sentence as the cards (「資料累積中（目前 n／需要 m）」); the counts stay in the card above.
      const typedNeed = batterBipNeed('type') - Math.max(0, Number(p.typeBip) || 0), dirNeed = batterBipNeed('rate') - Math.max(0, Number(p.direction_n) || 0);
      chartAccumNote(bbCanvas, !p.tracked || typeShort(p) ? `再記 ${Math.max(1, typedNeed)} 顆就會有圖。` : '');
      chartAccumNote(polarCanvas, !p.directionTracked ? '還沒設定左右打，不能分拉打、推打。' : rateShort(p) ? `再記 ${Math.max(1, dirNeed)} 顆就會有圖。` : '');

      // ★★★ 4. 渲染個人專屬球場落點噴流圖 (Interactive Spray Chart) ★★★
      renderPlayerStudioSprayChart(p.name);
    
      } finally { siteHooks.run('renderPlayerProfile', arguments); }
    }


    // 打擊弱點診斷由 player-diagnostics.js（診斷 3.0）提供並取代此占位函式；模組載入前的第一次繪製不顯示內容。
    function renderDiagnostics(agg) {}


    function renderQuadrantChart(agg) {
      const pList = agg.players;
      let points = pList;
      // Batted-ball presets use only players with scorebook batted-ball types; averages come from the same sample.
      const tracked = pList.filter(p => p.tracked);
      const trackedAb = tracked.reduce((s, p) => s + p.t_ab, 0) || 1;
      const qCanvas = document.getElementById('quadrantChart');
      if (!qCanvas || !qCanvas.getContext) return;
      const ctx = qCanvas.getContext('2d');

      const preset = document.getElementById('quadrantPresetSelect')?.value || 'obp_slg';
      const descEl = document.getElementById('quadrantDescText');

      let xKey = 'obp', yKey = 'slg';
      let xLabel = '上壘率', yLabel = '長打率';
      let xAvg = agg.teamObp, yAvg = agg.teamSlg;
      let quadrantDesc = '越靠右上越好；虛線是隊平均。點圓點看那位球員。'; // G3 round 2 (AUDIT_1215 11): one short line
      let zones = ['長打多、上壘少', '會上壘也會長打', '兩項都低於平均', '會上壘、長打少']; // PO-330: the four corners in words (top left, top right, bottom left, bottom right)

      if (preset === 'wrc_iso') {
        xKey = 'iso'; yKey = 'ops_plus';
        xLabel = 'ISO'; yLabel = 'OPS+'; // G3 round 2 (總監 on PO-292): advanced numbers show their codes
        xAvg = agg.teamSlg - agg.teamAvg;
        yAvg = 100.0;
        quadrantDesc = '越靠右上越好；虛線是隊平均。點圓點看那位球員。';
        zones = ['攻擊好、長打少', '攻擊好、長打多', '兩項都低於平均', '長打多、攻擊低'];
      }

      if (descEl) descEl.textContent = quadrantDesc;

      // WO-20 圖表段 DVZ-48 (A6): rates without the leading zero, the index as a whole number.
      const formatVal = (v, k) => {
        if (k.endsWith('_pct')) return (v * 100).toFixed(1) + '%';
        if (['ops_plus'].includes(k)) return String(Math.round(Number(v)));
        return window.flDataViz ? flDataViz.rate(v) : Number(v).toFixed(3);
      };
      const dvq = window.flDataViz ? flDataViz.colors() : {above: '#ff8a7a', neutral: '#c9d1dc', avg: '#8e98a6', ink3: '#8e98a6', font: 'system-ui'};
      const phone = window.matchMedia('(max-width: 767px)').matches;
      const topRight = d => d[yKey] >= yAvg && d[xKey] >= xAvg;

      points = points.filter(d => !statMissing(d[xKey]) && !statMissing(d[yKey])); // WO-22: no sample, no dot (not a dot at 0)
      qCanvas.dataset.flSummary = `${xLabel}對${yLabel}，${points.length} 位球員；兩項都高於隊平均的有 ${points.filter(topRight).length} 位：${points.filter(topRight).map(d => d.name).join('、') || '無'}`;
      // PO-330: the axes fit the players (0 to 1 left most of the plot empty and piled the dots up), the average always inside.
      const span = (key, avg) => { const v = points.map(d => Number(d[key])).concat(Number(avg)), lo = Math.min(...v), hi = Math.max(...v), pad = (hi - lo || 0.1) * (key === yKey ? 0.2 : 0.1); return {min: lo - pad, max: hi + pad}; }; // room for the corner words above and below the dots
      // DVZ-96: the top-right dots are solid in the above colour, the rest hollow neutral rings (shape and colour, not
      // colour alone). DVZ-85: the y title sits flat above the axis. DVZ-75: on a phone only the crosshair, no grid.
      quadrantChartInst = upsertChart(quadrantChartInst, ctx, {
        type: 'scatter',
        data: {
          datasets: [{
            data: points.map(d => ({ x: d[xKey], y: d[yKey], name: d.name, rawObj: d })),
            backgroundColor: points.map(d => topRight(d) ? dvq.above : 'rgba(0, 0, 0, 0)'),
            borderColor: points.map(d => topRight(d) ? dvq.above : dvq.neutral),
            borderWidth: 1.5,
            pointRadius: 6,
            hoverRadius: 9
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { top: 26 } },
          plugins: {
            tooltip: {
              callbacks: {
                label: c => `${c.raw.name}：${xLabel} ${formatVal(c.raw.x, xKey)}、${yLabel} ${formatVal(c.raw.y, yKey)}`
              }
            },
            legend: { display: false }
          },
          scales: {
            x: {
              ...span(xKey, xAvg),
              title: { display: true, text: xLabel, color: dvq.ink3 },
              grid: { display: false },
              ticks: { maxTicksLimit: 4, includeBounds: false, callback: v => v < 0 ? '' : formatVal(v, xKey) }
            },
            y: {
              ...span(yKey, yAvg),
              title: { display: false },
              grid: { display: false },
              ticks: { maxTicksLimit: 4, includeBounds: false, callback: v => v < 0 ? '' : formatVal(v, yKey) }
            }
          },
          onClick: (evt, elements) => {
            if (elements && elements.length > 0) {
              const el = elements[0];
              const pData = quadrantChartInst.data.datasets[el.datasetIndex].data[el.index];
              if (pData && pData.name) {
                selectedPlayerName = pData.name;
                switchMainTab('tabProfile');
              }
            }
          }
        },
        plugins: [{
          id: 'quadrantCrosshair',
          beforeDatasetsDraw(chart) { // PO-330: the good corner is lightly lit and every corner says what it means
            const { ctx, chartArea: a, scales } = chart; if (!a) return;
            const px = scales.x.getPixelForValue(xAvg), py = scales.y.getPixelForValue(yAvg);
            ctx.save(); ctx.fillStyle = 'rgba(255, 138, 122, .07)'; ctx.fillRect(px, a.top, a.right - px, py - a.top);
            ctx.font = `500 12px ${dvq.font}`; ctx.fillStyle = 'rgba(170, 180, 195, .8)';
            ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillText(zones[0], a.left + 6, a.top + 6);
            ctx.textAlign = 'right'; ctx.fillText(zones[1], a.right - 6, a.top + 6);
            ctx.textBaseline = 'bottom'; ctx.fillText(zones[3], a.right - 6, a.bottom - 6);
            ctx.textAlign = 'left'; ctx.fillText(zones[2], a.left + 6, a.bottom - 6); ctx.restore();
          },
          afterDraw(chart) {
            const { ctx, chartArea, scales } = chart;
            if (!chartArea || !scales.x || !scales.y) return;
            const xPixel = scales.x.getPixelForValue(xAvg);
            const yPixel = scales.y.getPixelForValue(yAvg);
            ctx.save();
            ctx.font = `500 12px ${dvq.font}`;
            ctx.fillStyle = dvq.ink3;
            ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
            ctx.fillText(yLabel, chartArea.left, chartArea.top - 6); // DVZ-85: flat title above the y axis
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = dvq.avg;
            ctx.setLineDash([3, 3]);
            if (xPixel >= chartArea.left && xPixel <= chartArea.right) {
              ctx.beginPath();
              ctx.moveTo(xPixel, chartArea.top);
              ctx.lineTo(xPixel, chartArea.bottom);
              ctx.stroke();
            }
            if (yPixel >= chartArea.top && yPixel <= chartArea.bottom) {
              ctx.beginPath();
              ctx.moveTo(chartArea.left, yPixel);
              ctx.lineTo(chartArea.right, yPixel);
              ctx.stroke();
            }
            // G3 round 2 (G3_VERIFY 4): the 「隊平均」 labels sat under the dots. Each goes to the first of its candidate spots
            // that no dot covers (the x one may also sit above the plot, beside the y title), written over a stroke of the
            // page colour so a line under it does not cut the letters.
            const dots = (chart.getDatasetMeta(0).data || []).map(el => ({x: el.x, y: el.y}));
            const free = (x, y, w, h) => dots.every(d => d.x < x - 8 || d.x > x + w + 8 || d.y < y - 8 || d.y > y + h + 8);
            const put = (text, spots) => {
              const w = ctx.measureText(text).width, h = 13;
              const at = spots.find(([x, y]) => free(x, y, w, h)) || spots[0];
              ctx.textAlign = 'left'; ctx.textBaseline = 'top';
              ctx.setLineDash([]); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)';
              ctx.strokeText(text, at[0], at[1]); ctx.fillText(text, at[0], at[1]);
            };
            if (xPixel >= chartArea.left && xPixel <= chartArea.right) {
              const text = `隊平均 ${formatVal(xAvg, xKey)}`, w = ctx.measureText(text).width;
              const yTitleEnd = chartArea.left + ctx.measureText(yLabel).width + 10;
              put(text, [[Math.max(yTitleEnd, Math.min(chartArea.right - w, xPixel - w / 2)), chartArea.top - 19],
                [Math.min(chartArea.right - w - 2, xPixel + 4), chartArea.top + 2], [Math.max(chartArea.left + 2, xPixel - w - 4), chartArea.top + 2],
                [Math.min(chartArea.right - w - 2, xPixel + 4), chartArea.bottom - 16], [Math.max(chartArea.left + 2, xPixel - w - 4), chartArea.bottom - 16]]);
            }
            if (yPixel >= chartArea.top && yPixel <= chartArea.bottom) {
              const text = `隊平均 ${formatVal(yAvg, yKey)}`, w = ctx.measureText(text).width;
              put(text, [[chartArea.right - w - 2, yPixel - 16], [chartArea.right - w - 2, yPixel + 3], [chartArea.left + 4, yPixel - 16], [chartArea.left + 4, yPixel + 3]]);
            }
            // PO-330: each dot carries the player's name where it fits without touching another name, dot or corner word.
            const zw = zones.map(z => ctx.measureText(z).width), A = chartArea;
            const taken = [[A.left + 6, A.top + 6, zw[0], 13], [A.right - 6 - zw[1], A.top + 6, zw[1], 13], [A.left + 6, A.bottom - 19, zw[2], 13], [A.right - 6 - zw[3], A.bottom - 19, zw[3], 13], [A.right - 80, yPixel - 16, 80, 13]];
            const clear = (x, y, w, h, self) => x >= A.left && x + w <= A.right + 4 && y >= A.top - 4 && y + h <= A.bottom && taken.every(r => x + w < r[0] || x > r[0] + r[2] || y + h < r[1] || y > r[1] + r[3]) && dots.every((d, i) => i === self || d.x + 7 < x || d.x - 7 > x + w || d.y + 7 < y || d.y - 7 > y + h);
            ctx.setLineDash([]); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            points.map((d, i) => i).sort((a, b) => topRight(points[b]) - topRight(points[a]) || (Number(points[b].pa) || 0) - (Number(points[a].pa) || 0)).forEach(i => {
              const d = dots[i], text = points[i].name; if (!d) return;
              const w = ctx.measureText(text).width, h = 13;
              const at = [[d.x + 10, d.y - 7], [d.x - w - 10, d.y - 7], [d.x - w / 2, d.y - 23], [d.x - w / 2, d.y + 10], [d.x + 8, d.y - 20], [d.x + 8, d.y + 7], [d.x - w - 8, d.y - 20], [d.x - w - 8, d.y + 7]].find(([x, y]) => clear(x, y, w, h, i));
              if (!at) return;
              taken.push([at[0], at[1], w, h]);
              ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(12, 13, 16, .85)'; ctx.strokeText(text, at[0], at[1]);
              ctx.fillStyle = topRight(points[i]) ? '#f4f6fb' : '#c3cad6'; ctx.fillText(text, at[0], at[1]);
            });
            ctx.restore();
          }
        }]
      });
    }

    
    
    // WO-24: 運氣迴歸散佈圖下架（R51 #37）；保留函式名只為了讓登記在它後面的繪製（siteHooks）照常執行。
    function renderLuckRegressionChart(agg) {
      siteHooks.run('renderLuckRegressionChart', arguments);
    }
function renderTeamSpatialLab(agg) {
      const pList = agg.players;
      const playerFilter = document.getElementById('teamSprayPlayerFilter');
      const typeFilter = document.getElementById('teamSprayTypeFilter')?.value || 'all';
      const ptsContainer = document.getElementById('teamSpatialPointsContainer');
      const countEl = document.getElementById('teamSpatialSampleCount');
      const advisoryCard = document.getElementById('teamSpatialShiftAdvisoryCard');
      const tooltip = document.getElementById('teamSpatialPointTooltip');

      if (!ptsContainer || !advisoryCard) return;

      // 球員選單每次依目前名單重建（日期範圍或名單變了也跟著更新），保留原本選的人；那人不在名單時回到全隊。
      if (playerFilter) {
        const keep = playerFilter.value || 'all';
        playerFilter.innerHTML = '<option value="all">全隊</option>'
          + pList.map(p => `<option value="${escHtml(p.name)}">#${escHtml(NAME_TO_JERSEY[p.name] ?? '')} ${escHtml(p.name)}</option>`).join('');
        playerFilter.value = pList.some(p => p.name === keep) ? keep : 'all';
      }

      const chosenPlayer = playerFilter ? playerFilter.value : 'all';

      const points = [];
      (allGames || []).forEach(g => {
        if (isSprayChartArchived(g)) return;
        if (isStatsExcludedGame(g)) return; // WO-31 R-M11
        if (!isGameInDateRange(g)) return;
        (g.innings || []).forEach(inn => {
          (inn.plateAppearances || []).forEach(pa => {
            if (chosenPlayer !== 'all' && pa.batterName !== chosenPlayer) return;
            if (!Number.isFinite(pa.x) || !Number.isFinite(pa.y) || pa.trajectory === 'none' || isRunnerOutPlay(pa)) return;

            const isHit = ['1H', '2H', '3H', 'HR'].includes(pa.result);
            const isExtra = ['2H', '3H', 'HR'].includes(pa.result);
            const isOut = !isHit && pa.result !== 'BB';

            if (typeFilter === 'hits' && !isHit) return;
            if (typeFilter === 'extra' && !isExtra) return;
            if (typeFilter === 'outs' && !isOut) return;

            points.push({ ...pa, gameDate: g.date, opponent: g.opponent, inningNum: inn.inningNum });
          });
        });
      });

      if (countEl) countEl.textContent = `當前樣本: ${points.length} 顆擊球`;

      if (points.length === 0) {
        ptsContainer.innerHTML = '<text x="200" y="40" text-anchor="middle" fill="#94a3b8" font-size="12" stroke="#0d1712" stroke-width="4" paint-order="stroke">尚無符合篩選之擊球落點</text>';
        advisoryCard.innerHTML = `
          <div class="bg-slate-950 p-6 rounded-2xl border border-slate-800 text-center space-y-2">
            <span class="text-amber-400 font-bold block text-sm">此維度尚無落點數據</span>
            <p class="text-xs text-slate-500 font-mono">在「實況即時記分」完成比賽後，空間落點將自動即時匯入實驗室推演！</p>
          </div>
        `;
        if (tooltip) tooltip.textContent = '';
        return;
      }

      ptsContainer.innerHTML = sprayDotsSvg(points, { scale: 0.92, opacity: 0.85, outOpacity: 0.35, tooltipId: 'teamSpatialPointTooltip' });

      const directionStats = PlayerHealth.summarize(points,PlayerHealthStore.data());
      let {pull,cent,oppo} = directionStats;
      let ld = 0, gb = 0, fb = 0, pu = 0;
      points.forEach(p => {

        if (p.trajectory === 'line') ld++;
        else if (p.trajectory === 'grounder') gb++;
        else if (p.trajectory === 'fly') fb++;
        else if (p.trajectory === 'popup') pu++;
      });

      const total = points.length;
      const pullPct = (pull / (directionStats.known || 1) * 100).toFixed(1);
      const centPct = (cent / (directionStats.known || 1) * 100).toFixed(1);
      const oppoPct = (oppo / (directionStats.known || 1) * 100).toFixed(1);
      // WO-28 G3 (D-10, NUMBER_INVENTORY 260): the team panel uses the same thresholds (the threshold for the team level
      // is still to be confirmed by the director; it rarely bites with the whole team's balls). LD% says its denominator.
      const teamDirShort = directionStats.known > 0 && directionStats.known < batterBipNeed('rate');
      const teamTypeShort = total < batterBipNeed('type');
      const teamDirCell = (n, pct) => !directionStats.known ? NO_DATA : teamDirShort ? `${n} 球` : pct + '%';
      // WO-28 B02-2: the P/O ratio left; the header lists the counts (拉／中／推 各 n 球).
      const dirCounts = directionStats.known ? `拉 ${pull}／中 ${cent}／推 ${oppo} 球` : '';

      const shiftAdvice = PlayerHealth.fieldAdvice(directionStats);
      const shiftClass = 'bg-sky-950/40 border-sky-700/60 text-sky-300';

      advisoryCard.innerHTML = `
        <div class="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-4">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-emerald-300">擊球方向</span>
            <span class="text-[11px] font-mono text-slate-400">${dirCounts}</span>
          </div>
          ${directionStats.known ? '' : `<p class="text-[11px] text-slate-400" data-team-dir-why>拉打／推打要先知道打者是左打還是右打才能算；目前${directionStats.unknown ? `有落點的 ${directionStats.unknown} 球` : '的擊球'}都還沒記打擊側，所以先不算（落點圖上的左／中／右照常顯示）。</p>`}

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
            ${directionStats.known ? `
            <div class="bg-slate-900 p-2.5 rounded-xl border border-slate-800 text-center">
              <span class="text-slate-400 block text-[10px] font-sans">拉打比例</span>
              <span class="text-amber-400 font-black text-sm block">${teamDirCell(pull, pullPct)}</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-xl border border-slate-800 text-center">
              <span class="text-slate-400 block text-[10px] font-sans">中線比例</span>
              <span class="text-sky-400 font-black text-sm block">${teamDirCell(cent, centPct)}</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-xl border border-slate-800 text-center">
              <span class="text-slate-400 block text-[10px] font-sans">推打方向比例</span>
              <span class="text-emerald-400 font-black text-sm block">${teamDirCell(oppo, oppoPct)}</span>
            </div>
            ` : ''}
            <div class="bg-slate-900 p-2.5 rounded-xl border border-slate-800 text-center">
              <span class="text-slate-400 block text-[10px] font-sans">平飛球比例</span>
              <span class="text-purple-300 font-black text-sm block" data-team-ld>${teamTypeShort ? `${ld} 球` : `${(ld / total * 100).toFixed(1)}%`}</span>
              <span class="text-[9px] text-slate-500 font-sans block" data-team-ld-note>${teamTypeShort ? accumText(total, batterBipNeed('type'), ' 顆') : `${total} 顆中有 ${ld} 顆是平飛`}</span>
            </div>
          </div>
          ${teamDirShort ? `<div class="text-[11px] text-slate-400" data-accum="team-direction">方向比例 ${accumText(directionStats.known, batterBipNeed('rate'), ' 顆擊球')}</div>` : ''}

          <!-- WO-28 B17: counts only, no defence-shift advice -->
          <div class="p-3.5 rounded-xl border ${shiftClass} space-y-1.5">
            <span class="font-bold text-xs">擊球落點</span>
            <p class="text-[11px] leading-relaxed">${shiftAdvice}</p><p class="text-[11px]">${PlayerHealth.sampleText(directionStats)}</p>
          </div>
        </div>
      `;
    }

// WO-31 R-M21: [x, y] pairs for the custom chart's r (pure; tests read it through the page context).
function customChartPairs(players, xKey, yKey, minPa) {
  const val = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  return (players || []).filter(p => (Number(p.pa) || 0) >= (Number(minPa) || 0))
    .map(p => [val(p[xKey]), val(p[yKey])]).filter(([x, y]) => x !== null && y !== null);
}
if (typeof window !== 'undefined') window.customChartPairs = customChartPairs;

const shapeEsc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
// PO-330 (12/24): charts read at a glance. HTML rows, so every name and number is real text.
const flShapeMore = (rows, keep, unit) => rows.length <= keep ? rows.join('') : `${rows.slice(0, keep).join('')}<details class="fl-shape-more"><summary>看全部 ${rows.length} ${unit}</summary>${rows.slice(keep).join('')}</details>`;
function flShapeCard(id, title, note, body) {
  const box = document.getElementById(id); if (!box) return;
  box.innerHTML = `<h3 class="text-sm font-bold text-slate-200">${title}</h3><p class="fl-shape-note">${note}</p>${body}`;
}
// Two numbers side by side for every player, sorted by the first: when the right bars shrink with the left ones, the two go together.
function renderCustomPairs(host, rows, a, b) {
  const max = k => Math.max(...rows.map(r => r[k]), 0) || 1, ma = max('a'), mb = max('b');
  const cell = (r, k, m) => `<span class="fl-pair-cell is-${k}"><i class="fl-pair-bar" style="width:${(Math.max(0, r[k]) / m * 100).toFixed(1)}%"></i><b>${r[k + 'Text']}</b></span>`;
  const list = rows.map(r => `<div class="fl-shape-row"><span class="fl-shape-name">${shapeEsc(r.name)}</span>${cell(r, 'a', ma)}${cell(r, 'b', mb)}</div>`);
  host.innerHTML = rows.length ? `<p class="fl-shape-note">照${a}由高到低排。右邊也跟著一路變短，兩項才有關係。</p><div class="fl-shape fl-pair"><div class="fl-shape-row fl-shape-head"><span class="fl-shape-name">球員</span><span>${a}</span><span>${b}</span></div>${flShapeMore(list, 8, '人')}</div>` : '<p class="fl-shape-note">目前沒有兩項都有數字的球員。</p>';
}
// How each player's hits split, longest first; then hits game by game.
function renderTeamShapes(agg, logs) {
  const kinds = [['h1', '1H'], ['h2', '2H'], ['h3', '3H'], ['hr', 'HR']].map(([k, r]) => ({k, ...SPRAY_DOT_STYLE[r]}));
  const mix = agg.players.filter(p => p.h > 0 && !p.typesUnknown).sort((a, b) => b.h - a.h), top = mix.length ? mix[0].h : 1;
  const sum = k => mix.reduce((n, p) => n + p[k], 0), total = kinds.reduce((n, x) => n + sum(x.k), 0);
  const long = total ? Math.round((total - sum('h1')) / total * 100) : 0;
  const mixRows = mix.map(p => `<div class="fl-shape-row" role="img" aria-label="${shapeEsc(p.name)}：${kinds.map(x => `${x.label} ${p[x.k]}`).join('、')}"><span class="fl-shape-name">${shapeEsc(p.name)}</span><span class="fl-mix-bar">${kinds.filter(x => p[x.k]).map(x => `<i style="width:${(p[x.k] / top * 100).toFixed(1)}%;background:${x.ink}"></i>`).join('')}</span><span class="fl-mix-row-n">${p.h}</span></div>`);
  flShapeCard('teamHitMixCard', '安打組成', total ? `全隊 ${total} 支安打，${long}% 是長打。長條越長，安打越多。` : '這段期間還沒有安打。',
    total ? `<p class="fl-shape-key">${kinds.map(x => `<span><i style="background:${x.ink}"></i>${x.label}</span>`).join('')}</p><div class="fl-shape fl-mix">${flShapeMore(mixRows, 8, '人')}</div>` : '');
  const days = [...new Set(logs.filter(l => l.date && Number(l.pa) > 0).map(l => l.date))].sort().slice(-6);
  const by = {}; logs.forEach(l => { if (!days.includes(l.date)) return; const c = (by[l.name] = by[l.name] || {})[l.date] = (by[l.name][l.date] || {h: 0, pa: 0}); c.h += Number(l.h) || 0; c.pa += Number(l.pa) || 0; });
  const names = Object.keys(by).map(n => ({n, h: Object.values(by[n]).reduce((a, c) => a + c.h, 0)})).sort((a, b) => b.h - a.h);
  const formRows = names.map(({n}) => `<div class="fl-shape-row"><span class="fl-shape-name">${shapeEsc(n)}</span>${days.map(d => { const c = by[n][d]; return c && c.pa ? `<span class="fl-form-cell${c.h ? ` h${Math.min(3, c.h)}` : ''}" title="${c.pa} 打席 ${c.h} 安打">${c.h}</span>` : '<span class="fl-form-cell none" title="沒上場">–</span>'; }).join('')}</div>`);
  flShapeCard('teamFormGridCard', '最近誰在打', days.length ? `最近 ${days.length} 個比賽日的安打數，顏色越亮打得越多；「–」是沒上場。` : '這段期間還沒有比賽。',
    days.length ? `<div class="fl-shape fl-form" style="--n:${days.length}"><div class="fl-shape-row fl-shape-head"><span class="fl-shape-name">球員</span>${days.map(d => `<span>${d.slice(5).replace('-', '/')}</span>`).join('')}</div>${flShapeMore(formRows, 8, '人')}</div>` : '');
}
if (typeof window !== 'undefined') window.renderTeamShapes = renderTeamShapes;

function renderCustomChart(agg) {
      const type = document.getElementById('customChartType').value;
      const xKey = metricSelectKey(document.getElementById('customXVar').value);
      const yKey = metricSelectKey(document.getElementById('customYVar').value);
      const zKey = metricSelectKey(document.getElementById('customZVar').value);
      // Batted-ball variables exist only for players with scorebook batted-ball types.
      const BATTED_BALL_KEYS = ['ld_pct', 'gb_pct', 'fb_pct', 'pu_pct', 'pull_pct', 'oppo_pct'];
      const zSelect = document.getElementById('customZVar');
      zSelect.disabled = type !== 'bubble';
      zSelect.title = type === 'bubble' ? '第三項畫成點的大小' : '僅「散布圖＋第三項」使用';
      const zLabel = document.querySelector('label[for="customZVar"]') || zSelect.previousElementSibling;
      if (zLabel) {
        if (!zLabel.dataset.originalText) zLabel.dataset.originalText = zLabel.textContent;
        zLabel.textContent = type === 'bubble' ? zLabel.dataset.originalText : `${zLabel.dataset.originalText}（只在「散布圖＋第三項」）`;
      }
      const axisKeys = type === 'bubble' ? [xKey, yKey, zKey] : [xKey, yKey];
      const pList = agg.players.filter(p => (!axisKeys.some(k => BATTED_BALL_KEYS.includes(k)) || p.tracked) && (!axisKeys.some(k => ['pull_pct','cent_pct','oppo_pct'].includes(k)) || p.directionTracked));
      const cCanvas = document.getElementById('customChart'); if (!cCanvas || !cCanvas.getContext) return; const ctx = cCanvas.getContext('2d');
      if (cCanvas.parentElement) cCanvas.parentElement.style.removeProperty('height'); // the bar form sets its own height per row
      // 軸與圖例用選單上的中文名稱（例如「攻擊指數 (OPS+)」），不再顯示 OPS_PLUS 這類內部代號。
      const labelOf = key => ((document.querySelector(`#customXVar option[value="${key}"], #customYVar option[value="${key}"], #customZVar option[value="${key}"]`)?.textContent || key).trim().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s*（[^）]*）\s*$/, '')).replace(/^.*$/, t => (window.g3Codes ? window.g3Codes(t) : t)); // WO-20 圖表段: no English code in brackets on the canvas; G3 round 2: the advanced numbers by their codes (OPS+), as on the page
      const point = c => `${c.raw.name}：${labelOf(xKey)} ${customChartText(xKey, c.raw.x, c.raw.pa)}、${labelOf(yKey)} ${customChartText(yKey, c.raw.y, c.raw.pa)}`;




      // WO-31 R-M21: r reads only players at the ranking threshold (batter.rankPa, 20 PA) with both values present; a
      // missing value is left out, never read as 0. The points drawn are unchanged.
      const rPairs = customChartPairs(pList, xKey, yKey, STATS_THRESHOLDS.batter.rankPa);
      const xVals = rPairs.map(q => q[0]);
      const yVals = rPairs.map(q => q[1]);
      const n = xVals.length;


      // G3 round 2 (AUDIT_1215 74): the chart draws every batter but r counts only those at the ranking threshold, so the
      // short case names that threshold (「7 人」 beside 15 bubbles read as a contradiction).
      let rText = n < 10 ? `滿 ${STATS_THRESHOLDS.batter.rankPa} 打席的只有 ${n} 人，還看不出關係` : '算不出關係（數值都一樣）';
      if (n >= 10) {
        const meanX = xVals.reduce((a, b) => a + b, 0) / n;
        const meanY = yVals.reduce((a, b) => a + b, 0) / n;
        let num = 0, denX = 0, denY = 0;
        for (let i = 0; i < n; i++) {
          const dx = xVals[i] - meanX;
          const dy = yVals[i] - meanY;
          num += dx * dy;
          denX += dx * dx;
          denY += dy * dy;
        }
        const den = Math.sqrt(denX * denY);
        if (den > 0) {
          const r = num / den;
          rText = correlationText(r, n);
        }
      }
      // 總監 12/24 (REVIEW 18): one line says how clear the relation is and from how many people; r and its range open with a tap.
      const corrEl = document.getElementById('correlationIndicator');
      const said = String(rText).match(/^r＝[^，]*，([^（]*)（只有 (\d+) 人/);
      const corrShort = said ? `${/看不出有沒有關係$/.test(rText) ? '看不出有沒有關係' : said[1]}（${said[2]} 人）` : rText;
      corrEl.textContent = corrShort;
      if (said) { corrEl.dataset.touchDetail = rText; corrEl.dataset.touchDetailLabel = '關閉相關說明'; corrEl.setAttribute('role', 'button'); corrEl.tabIndex = 0; }
      else { delete corrEl.dataset.touchDetail; corrEl.removeAttribute('role'); corrEl.removeAttribute('tabindex'); }


      const pairHost = document.getElementById('customPairs');
      if (pairHost) { pairHost.hidden = type !== 'pair'; cCanvas.parentElement.style.display = type === 'pair' ? 'none' : ''; }
      if (type === 'pair') {
        const rows = pList.filter(d => (Number(d.pa) || 0) > 0).map(d => ({name: d.name, a: customChartValue(d, xKey), b: customChartValue(d, yKey), aText: customChartText(xKey, customChartValue(d, xKey), d.pa), bText: customChartText(yKey, customChartValue(d, yKey), d.pa)}))
          .filter(r => r.a !== null && r.a !== undefined && r.b !== null && r.b !== undefined).sort((p, q) => q.a - p.a);
        if (pairHost) renderCustomPairs(pairHost, rows, labelOf(xKey), labelOf(yKey));
        return;
      }

      // G3 round 2 (G3_VERIFY 4): the y axis is named too — written flat above the axis like the quadrant chart (DVZ-85: no
      // turned title), in the same brighter grey as the x title (AUDIT_1215 75).
      const yTitleFlat = text => ({ id: 'yTitleFlat', afterDraw(chart) {
        const { ctx: c, chartArea } = chart; if (!chartArea) return;
        c.save(); c.font = `500 12px ${window.flDataViz ? flDataViz.colors().font : 'sans-serif'}`; c.fillStyle = '#cbd5e1';
        c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText(text, chartArea.left, chartArea.top - 6); c.restore(); } });
      if (type === 'bubble') {
        document.getElementById('correlationIndicator').textContent = `${corrShort}・點越大＝${labelOf(zKey)}越多`;
        const zValue = d => { const v = customChartValue(d, zKey); return v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null; };


        // WO-20 圖表段 DVZ-13/24: a player under 40 plate appearances is faded. G3 round 2 (G3_VERIFY 4): the third item could
        // not be seen at all, so it sizes the dot again — the AREA follows the value (radius by square root, 4 to 13 px), which
        // is the reading DVZ-13 worried about; the line under the chart says 「點越大＝…越多」 and a tap gives the number.
        const dvc = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc'};
        const small = d => (Number(d.pa) || 0) < 40;
        const zs = pList.map(zValue).filter(v => v !== null && v >= 0), zMax = zs.length ? Math.max(...zs) : 0;
        const zRadius = d => { const v = zValue(d); return v === null || v < 0 || !zMax ? 4 : 4 + 9 * Math.sqrt(v / zMax); };
        customChartInst = upsertChart(customChartInst, ctx, {
          type: 'scatter',
          data: {
            datasets: [{
              label: '全隊球員分佈',
              data: pList.map(d => ({ x: customChartValue(d, xKey), y: customChartValue(d, yKey), r: zRadius(d), name: d.name, pa: d.pa, rawZ: zValue(d) })),
              backgroundColor: pList.map(d => small(d) ? 'rgba(201, 209, 220, .3)' : 'rgba(201, 209, 220, .55)'),
              borderColor: pList.map(d => small(d) ? 'rgba(201, 209, 220, .5)' : dvc.neutral),
              borderWidth: 1,
              pointRadius: pList.map(zRadius),
              pointHoverRadius: pList.map(d => zRadius(d) + 2)
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              tooltip: {
                callbacks: {
                  label: c => `${point(c)}、${labelOf(zKey)} ${customChartText(zKey, c.raw.rawZ, c.raw.pa)}`,
                  afterLabel: c => small(c.raw) ? `樣本少（${c.raw.pa} 打席）` : ''
                }
              },
              legend: { display: false }
            },
            scales: {
              x: { title: { display: true, text: labelOf(xKey), color: '#cbd5e1' }, grid: { color: 'rgba(255,255,255,0.05)' } },
              y: { title: { display: false, text: labelOf(yKey) }, grid: { color: 'rgba(255,255,255,0.05)' } }
            },
            layout: { padding: { top: 22 } }
          },
          plugins: [yTitleFlat(labelOf(yKey))]
        });
      }
      else if (type === 'scatter') {
        customChartInst = upsertChart(customChartInst, ctx, {
          type: 'scatter',
          data: {
            datasets: [{
              data: pList.map(d => ({ x: customChartValue(d, xKey), y: customChartValue(d, yKey), name: d.name, pa: d.pa })),
              backgroundColor: '#a78bfa',
              pointRadius: 6
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              tooltip: { callbacks: { label: point } },
              legend: { display: false }
            },
            scales: {
              x: { title: { display: true, text: labelOf(xKey), color: '#cbd5e1' }, grid: { color: 'rgba(255,255,255,0.05)' } },
              y: { title: { display: false, text: labelOf(yKey) }, grid: { color: 'rgba(255,255,255,0.05)' } }
            },
            layout: { padding: { top: 22 } }
          },
          plugins: [yTitleFlat(labelOf(yKey))]
        });
      }
      else {
        // WO-20 圖表段 DVZ-24 (C9/C10): one bar per player, longest first, the value written at the bar end, one neutral colour.
        const dvb = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', ink2: '#b4bcc8'};
        const rows = pList.map(d => ({d, v: customChartValue(d, yKey)})).sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity));
        const box = cCanvas.parentElement;
        if (box) box.style.setProperty('height', `${Math.max(240, rows.length * 24 + 30)}px`, 'important');
        customChartInst = upsertChart(customChartInst, ctx, {
          type: 'bar',
          data: {
            labels: rows.map(r => customChartName(r.d, [yKey])),
            datasets: [{
              label: labelOf(yKey),
              data: rows.map(r => r.v),
              backgroundColor: dvb.neutral,
              borderWidth: 0,
              borderRadius: 3,
              barThickness: 14
            }]
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { right: 56 } },
            scales: {
              x: { beginAtZero: true, display: false },
              y: { grid: { display: false }, border: { display: false }, ticks: { color: dvb.ink2, autoSkip: false, font: { size: 12 } } }
            },
            plugins: {
              legend: { display: false },
              flBarEnd: { format: (v, i) => customChartText(yKey, v, rows[i].d.pa) }
            }
          }
        });
      }
    }


    const SUMMARY_SORT_KEYS = ['name', 'pa', 'ab', 'h', 'h1', 'h2', 'h3', 'hr', 'bb', 'sf', 'k', 'avg', 'obp', 'slg', 'ops', 'ops_plus', 'woba_idx', 'iso', 'babip', 'rc', 'rc3_idx'];
    let summarySort = {key: 'ops_plus', dir: -1};
    function renderSummaryTable(agg) {
      try { // 結束後執行各模組登記的後續繪製（siteHooks）
      const tbody = document.getElementById('summaryTableBody');
      tbody.innerHTML = '';
      // 總監 12/24 (REVIEW 15): best first by OPS+; a tap on a column name sorts by it, a second tap turns it round. No value goes last.
      const {key: sortKey, dir} = summarySort;
      const sortValue = p => { const v = sortKey === 'name' ? null : Number(p[sortKey]); return p[sortKey] === null || p[sortKey] === undefined || !Number.isFinite(v) ? null : v; };
      const rows = agg.players.slice().sort((a, b) => {
        if (sortKey === 'name') return dir * ((Number(NAME_TO_JERSEY[a.name]) || 999) - (Number(NAME_TO_JERSEY[b.name]) || 999));
        const x = sortValue(a), y = sortValue(b);
        return x === null || y === null ? (x === null) - (y === null) : dir * (x - y);
      });
      [...(tbody.closest('table')?.tHead?.rows[0]?.cells || [])].forEach((th, i) => {
        if (!SUMMARY_SORT_KEYS[i]) return;
        th.tabIndex = 0;
        th.setAttribute('aria-sort', SUMMARY_SORT_KEYS[i] !== sortKey ? 'none' : dir < 0 ? 'descending' : 'ascending');
        if (th.dataset.sortReady) return;
        th.dataset.sortReady = '';
        const sort = () => { summarySort = {key: SUMMARY_SORT_KEYS[i], dir: summarySort.key === SUMMARY_SORT_KEYS[i] ? -summarySort.dir : SUMMARY_SORT_KEYS[i] === 'name' ? 1 : -1}; renderSummaryTable(getAnalysisAgg()); };
        th.addEventListener('click', event => { if (!event.target.closest('[data-touch-detail]')) sort(); });
        th.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); sort(); } });
      });
      rows.forEach(p => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-800/60 transition cursor-pointer';
        tr.onclick = () => {
          selectedPlayerName = p.name;
          switchMainTab('tabProfile');
        };


        tr.innerHTML = `
          <td class="p-3 font-bold text-white flex items-center space-x-3">
            ${renderAvatarElement(p.name, 'w-10 h-10 sm:w-11 sm:h-11 text-sm ring-2 ring-sky-500/40')}
            <span>${NAME_TO_JERSEY[p.name] !== undefined ? `<span class="text-slate-400 font-mono text-xs mr-1">#${NAME_TO_JERSEY[p.name]}</span>` : ''}${p.name}</span>
          </td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.pa}</td>
          <td class="p-3 text-center font-mono font-bold text-slate-200 tabular-nums">${p.ab}</td>
          <td class="p-3 text-center font-mono font-bold text-emerald-400 tabular-nums">${p.h}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.h1}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.h2}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.h3}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.hr}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.bb}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.sf}</td>
          <td class="p-3 text-center font-mono text-slate-300 tabular-nums">${p.k}</td>
          <td class="p-3 font-mono text-emerald-400 font-bold tabular-nums">${statFix(p.avg, 3)}</td>
          <td class="p-3 font-mono text-slate-300 tabular-nums">${statFix(p.obp, 3)}</td>
          <td class="p-3 font-mono text-slate-300 tabular-nums">${statFix(p.slg, 3)}</td>
          <td class="p-3 font-mono text-sky-400 font-bold tabular-nums">${statFix(p.ops, 3)}</td>
          <td class="p-3 font-mono tabular-nums">${statFix(p.ops_plus, 1)}</td>
          <td class="p-3 font-mono text-purple-300 tabular-nums" data-woba-plus title="wOBA ${p.pa > 0 ? statFix(p.woba, 3) : NO_DATA}">${wobaPlusText(p)}</td>
          <td class="p-3 font-mono tabular-nums">${statFix(p.iso, 3)}</td>
          <td class="p-3 font-mono text-slate-400 tabular-nums">${rateFixCell(p, 'babip')}</td>
          <td class="p-3 font-mono text-sky-300 font-bold tabular-nums">${statFix(p.rc, 1)}</td>
          <td class="p-3 font-mono text-amber-300 font-bold tabular-nums">${rc3Text(p)}</td>
        `;
        tbody.appendChild(tr);
      });
      } finally { siteHooks.run('renderSummaryTable', arguments); }
    }


    window.changeLogsPage = function(targetPage) {
      currentLogsPage = targetPage;
      renderLogsTable(getAnalysisLogs());
    };


    function renderLogsTable(filteredLogs) {
      const tbody = document.getElementById('logsTableBody');
      const paginationEl = document.getElementById('logsPagination');
      tbody.innerHTML = '';


      const sortedLogs = [...filteredLogs].slice().reverse().sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return 0;
      });


      const totalLogs = sortedLogs.length;
      const totalPages = Math.max(1, Math.ceil(totalLogs / LOGS_PER_PAGE));
      if (currentLogsPage > totalPages) currentLogsPage = totalPages;
      if (currentLogsPage < 1) currentLogsPage = 1;


      const startIndex = (currentLogsPage - 1) * LOGS_PER_PAGE;
      const pageLogs = sortedLogs.slice(startIndex, startIndex + LOGS_PER_PAGE);


      if (pageLogs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="13" class="p-6 text-center text-slate-500 font-mono">此統計區間內尚無賽事紀錄</td></tr>`;
        if (paginationEl) paginationEl.innerHTML = '';
        return;
      }


      pageLogs.forEach(l => {
        // A85: same rules as the totals (AB = PA - BB - SF, hits from hitParts); a row with only an H total
        // has no SLG/OPS, and a missing field shows '—' instead of NaN.
        const lParts = StatsCore.hitParts(l);
        const lPa = Number(l.pa) || 0, lBb = Number(l.bb) || 0, lSf = Number(l.sf) || 0;
        const lAb = Math.max(0, lPa - lBb - lSf);
        const avg = statFix(StatsCore.rate(lParts.h, lAb), 3);
        const slgRaw = lParts.known ? StatsCore.rate(lParts.h1 + 2 * lParts.h2 + 3 * lParts.h3 + 4 * lParts.hr, lAb) : null;
        const obpRaw = StatsCore.rate(lParts.h + lBb, lAb + lBb + lSf);
        const ops = statFix(slgRaw === null || obpRaw === null ? null : obpRaw + slgRaw, 3);


        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-800/60 transition';
        const displayTag = (l.tag && l.tag.startsWith('場記賽事:'))
          ? `<span class="px-2 py-0.5 rounded text-[11px] bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold whitespace-nowrap inline-flex items-center gap-1"><span>⚾</span><span>${l.tag.replace('場記賽事: ', '')}</span></span>`
          : `<span class="text-slate-300">${l.tag}</span>`;
        tr.innerHTML = `
          <td class="p-3 font-mono text-sky-400 tabular-nums">${l.date}</td>
          <td class="p-3">${displayTag}</td>
          <td class="p-3 font-bold text-white flex items-center space-x-3">
            ${renderAvatarElement(l.name, 'w-10 h-10 text-sm ring-1 ring-slate-700')}
            <span>${NAME_TO_JERSEY[l.name] !== undefined ? `<span class="text-slate-400 font-mono text-xs mr-1">#${NAME_TO_JERSEY[l.name]}</span>` : ''}${l.name}<span class="fl-log-date">${String(l.date).slice(5).replace('-', '/')}</span></span>
          </td>
          <td class="p-3 text-center font-mono tabular-nums">${l.pa}</td>
          <td class="p-3 text-center font-mono font-bold text-slate-200 tabular-nums">${l.ab}</td>
          <td class="p-3 text-center font-mono tabular-nums">${l.h}</td>
          <td class="p-3 text-center font-mono tabular-nums">${l.hr}</td>
          <td class="p-3 text-center font-mono tabular-nums">${l.bb}</td>
          <td class="p-3 text-center font-mono tabular-nums">${l.sf ?? 0}</td>
          <td class="p-3 text-center font-mono tabular-nums">${l.k}</td>
          <td class="p-3 font-mono text-emerald-400 tabular-nums">${avg}</td>
          <td class="p-3 font-mono text-sky-400 tabular-nums">${ops}</td>
          <td class="p-3 text-center">
            <button onclick="deleteSingleLog('${l.id}')" class="text-rose-400 hover:text-rose-200 text-xs px-2.5 py-1 rounded-md bg-rose-950/30 border border-rose-900/50 transition">刪除</button>
          </td>
        `;
        tbody.appendChild(tr);
      });


      if (paginationEl) {
        const startNum = startIndex + 1;
        const endNum = Math.min(startIndex + LOGS_PER_PAGE, totalLogs);


        paginationEl.innerHTML = `
          <div class="text-slate-400 font-mono">
            顯示第 <span class="text-slate-200 font-bold tabular-nums">${startNum}</span> - <span class="text-slate-200 font-bold tabular-nums">${endNum}</span> 筆 / 共 <span class="text-sky-400 font-bold tabular-nums">${totalLogs}</span> 筆
          </div>
          <div class="flex items-center space-x-1.5 font-mono">
            <button onclick="changeLogsPage(${currentLogsPage - 1})" ${currentLogsPage === 1 ? 'disabled class="opacity-40 cursor-not-allowed bg-slate-950 border border-slate-800 text-slate-500 px-2.5 py-1 rounded-md"' : 'class="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1 rounded-md transition"'}>
              上一頁
            </button>
            <span class="px-2.5 py-1 bg-slate-950 border border-slate-800 rounded-md text-sky-400 font-bold tabular-nums">
              ${currentLogsPage} / ${totalPages}
            </span>
            <button onclick="changeLogsPage(${currentLogsPage + 1})" ${currentLogsPage === totalPages ? 'disabled class="opacity-40 cursor-not-allowed bg-slate-950 border border-slate-800 text-slate-500 px-2.5 py-1 rounded-md"' : 'class="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1 rounded-md transition"'}>
              下一頁
            </button>
          </div>
        `;
      }
    }


    window.deleteSingleLog = async (id) => {
      const targetLog = allLogs.find(l => l.id === id);
      if (!targetLog) return;

      if (id.startsWith('log_game_')) {
        const gameId = targetLog.gameId || id.replace('log_game_', '').split('_')[0];
        const matchGame = allGames.find(g => g.id === gameId);
        const gameDesc = matchGame ? `${matchGame.date} vs ${matchGame.opponent}` : '此場比賽';
        if (!confirm(`此筆日誌源自【場記賽事 (${gameDesc})】。\n確認要徹底刪除該場比賽及其所有球員日誌？\n（刪除後賽事庫與全隊日誌將同步清除並推播至雲端）`)) return;

        // 1. 自 allGames 中移除該比賽
        allGames = allGames.filter(g => g.id !== gameId);
        localCache.set('rebas_all_games', JSON.stringify(allGames));

        // 2. 自 allLogs 中清除該場比賽所有球員日誌
        allLogs = allLogs.filter(l => !(l.id.startsWith(`log_game_${gameId}_`) || l.gameId === gameId));
        localCache.set('rebas_logs', JSON.stringify(allLogs));

        // 3. 雙向同步推播至 GitHub。賽事上傳失敗就不送日誌（雲端會留下和賽事對不上的日誌），日誌改存成本機草稿。
        const gamesSynced = await commitGamesToGitHub(allGames, `刪除賽事: ${gameDesc}`);
        const logsSynced = gamesSynced ? await commitLogsToGitHub(allLogs, `連動清除賽事日誌: ${gameDesc}`) : (stagePendingChanges(DATA_FILE_PATH, allLogs), false);

        renderAll();
        showSyncResult(gamesSynced && logsSynced, `已徹底刪除【${gameDesc}】比賽紀錄與全隊對應日誌！`, gamesSynced ? undefined : '刪除尚未同步：賽事上傳失敗，日誌也先不送出；已保留本機刪除，請點「重新同步」重試。');
      } else {
        if (!confirm(`確認自雲端資料庫永久刪除此筆日誌（#${targetLog.jersey} ${targetLog.name} - ${targetLog.date}）？`)) return;
        const updated = allLogs.filter(l => l.id !== id);
        const success = await commitLogsToGitHub(updated, `delete: remove manual log ${id}`);
        showSyncResult(success, '已自雲端資料庫刪除該筆日誌', '雲端刪除失敗，該筆日誌尚未刪除，請重試。');
      }
    };

    document.getElementById('toggleAddLogBtn').addEventListener('click', () => {
      document.getElementById('addLogForm').classList.toggle('hidden');
      document.getElementById('addPlayerForm').classList.add('hidden');
      const today = getTaipeiDateString();
      if (!document.getElementById('new_date').value) document.getElementById('new_date').value = today;
    });


    document.getElementById('cancelAddLogBtn').addEventListener('click', () => {
      document.getElementById('addLogForm').classList.add('hidden');
      const hint = document.getElementById('jerseyMatchHint');
      if (hint) hint.textContent = '';
      const previewAbEl = document.getElementById('preview_ab');
      if (previewAbEl) previewAbEl.value = '0';
      const previewHEl = document.getElementById('preview_h');
      if (previewHEl) previewHEl.value = '0';
    });


    document.getElementById('toggleAddPlayerBtn').addEventListener('click', () => {
      document.getElementById('addPlayerForm').classList.toggle('hidden');
      document.getElementById('addLogForm').classList.add('hidden');
      const today = getTaipeiDateString();
      if (!document.getElementById('reg_date').value) document.getElementById('reg_date').value = today;
    });


    document.getElementById('cancelAddPlayerBtn').addEventListener('click', () => {
      document.getElementById('addPlayerForm').classList.add('hidden');
    });


    document.getElementById('new_jersey').addEventListener('input', (e) => {
      const num = Number(e.target.value.trim());
      const hint = document.getElementById('jerseyMatchHint');
      if (!hint) return;
      if (JERSEY_TO_NAME[num]) {
        const pName = JERSEY_TO_NAME[num];
        hint.innerHTML = `<span class="inline-flex items-center gap-1.5">${renderAvatarElement(pName, 'w-6 h-6 text-xs')}<span>鎖定：#${num} ${pName}</span></span>`;
        hint.className = 'block text-xs text-emerald-400 mt-1 min-h-[20px] font-medium';
      } else if (e.target.value.trim() !== '') {
        hint.textContent = '查無此背號，若為新隊員請先新增球員';
        hint.className = 'block text-[10px] text-rose-400 mt-0.5 min-h-[16px] font-medium';
      } else {
        hint.textContent = '';
      }
    });


    function updateCalculatedPreviews() {
      const pa = Number(document.getElementById('new_pa').value) || 0;
      const bb = Number(document.getElementById('new_bb').value) || 0;
      const sf = Number(document.getElementById('new_sf').value) || 0;
      const previewAbEl = document.getElementById('preview_ab');
      if (previewAbEl) previewAbEl.value = Math.max(0, pa - bb - sf);


      const h1 = Number(document.getElementById('new_h1').value) || 0;
      const h2 = Number(document.getElementById('new_h2').value) || 0;
      const h3 = Number(document.getElementById('new_h3').value) || 0;
      const hr = Number(document.getElementById('new_hr').value) || 0;
      const previewHEl = document.getElementById('preview_h');
      if (previewHEl) previewHEl.value = h1 + h2 + h3 + hr;
    }


    ['new_pa', 'new_bb', 'new_sf', 'new_h1', 'new_h2', 'new_h3', 'new_hr'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', updateCalculatedPreviews);
        el.addEventListener('change', updateCalculatedPreviews);
      }
    });


    // A jersey is a whole number 0–999; an empty field is no jersey, not #0 (V-41).
    function parseJersey(text) {
      const value = String(text ?? '').trim();
      return /^\d{1,3}$/.test(value) ? Number(value) : null;
    }

    document.getElementById('addLogForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const date = document.getElementById('new_date').value;
      if (!date) {
        showToast('請填寫比賽/記錄日期！', 'error');
        return;
      }


      const jerseyNum = parseJersey(document.getElementById('new_jersey').value);
      if (jerseyNum === null) {
        showToast('請輸入背號：0–999 的整數。', 'error');
        return;
      }
      const playerName = JERSEY_TO_NAME[jerseyNum];
      if (!playerName) {
        showToast(`查無背號 #${jerseyNum} 之球員！\n請先點擊「+ 新增球隊球員」建立檔案。`, 'error');
        return;
      }


      const paVal = document.getElementById('new_pa').value;
      if (!paVal) {
        showToast('請選取打席數 (PA)！', 'error');
        return;
      }
      const pa = Number(paVal);
      const tag = document.getElementById('new_tag').value.trim() || '聯賽';
      if (rejectUnsafeText(tag)) return;
      const bb = Number(document.getElementById('new_bb').value);
      const sf = Number(document.getElementById('new_sf').value);
      const ab = Math.max(0, pa - bb - sf);


      const h1 = Number(document.getElementById('new_h1').value);
      const h2 = Number(document.getElementById('new_h2').value);
      const h3 = Number(document.getElementById('new_h3').value);
      const hr = Number(document.getElementById('new_hr').value);
      const h = h1 + h2 + h3 + hr;
      const k = Number(document.getElementById('new_k').value);
      let inputError = '';
      if (![pa, bb, sf, h1, h2, h3, hr, k].every(n => Number.isInteger(n) && n >= 0)) inputError = '所有數據必須是大於或等於 0 的整數。';
      else if (bb + sf > pa) inputError = '保送與高飛犧牲打的合計不能超過打席。';
      else if (h > ab) inputError = '安打合計不能超過打數。';
      else if (k > ab - h) inputError = '三振不能超過打數扣除安打的次數。';
      if (inputError) { showToast(inputError, 'error'); return; }


      const newEntry = {
        id: 'log_' + Date.now(),
        date, tag, name: playerName, jersey: jerseyNum,
        pa, ab, h, h1, h2, h3, hr, bb, sf, k
      };


      const updated = [...allLogs, newEntry];
      selectedPlayerName = newEntry.name;
      currentLogsPage = 1;


      const success = await commitLogsToGitHub(updated, `feat: add match record for #${jerseyNum} ${newEntry.name} on ${newEntry.date}`);
      if (success) {
        document.getElementById('addLogForm').reset();
        const hint = document.getElementById('jerseyMatchHint');
        if (hint) hint.textContent = '';
        const previewAbEl = document.getElementById('preview_ab');
        if (previewAbEl) previewAbEl.value = '0';
        const previewHEl = document.getElementById('preview_h');
        if (previewHEl) previewHEl.value = '0';
        document.getElementById('addLogForm').classList.add('hidden');
      }
    });


    document.getElementById('addPlayerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const num = parseJersey(document.getElementById('reg_jersey').value);
      const name = document.getElementById('reg_name').value.trim();
      const date = document.getElementById('reg_date').value;
      const tag = document.getElementById('reg_tag').value.trim() || '選手建檔';
      if (rejectUnsafeText(name, tag)) return;


      if (!name) {
        showToast('請輸入球員姓名！', 'error');
        return;
      }
      if (num === null) {
        showToast('請輸入有效背號：0–999 的整數！', 'error');
        return;
      }
      if (!date) {
        showToast('請填寫建檔日期！', 'error');
        return;
      }
      if (JERSEY_TO_NAME[num]) {
        showToast(`背號 #${num} 已由「${JERSEY_TO_NAME[num]}」登記使用，無法重複指派！`, 'error');
        return;
      }
      if (NAME_TO_JERSEY[name] !== undefined) {
        showToast(`球員「${name}」已建檔過，目前背號為 #${NAME_TO_JERSEY[name]}！`, 'error');
        return;
      }




      const regLog = {
        id: 'reg_' + Date.now(),
        date, tag, name, jersey: num,
        pa: 0, ab: 0, h: 0, h1: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0
      };


      const updated = [...allLogs, regLog];
      selectedPlayerName = name;


      const success = await commitLogsToGitHub(updated, `feat: register player #${num} ${name}`);
      syncJerseyMaps();
      if (success) {
        document.getElementById('addPlayerForm').reset();
        document.getElementById('addPlayerForm').classList.add('hidden');
      }
    });


    function populatePlayerSelect(players) {
      const sel = document.getElementById('playerSelect');
      const officialPlayers = (players || []).filter(d => isOfficialTeamPlayer(d.name));
      sel.innerHTML = officialPlayers.map(d => {
        const j = NAME_TO_JERSEY[d.name] !== undefined ? `#${NAME_TO_JERSEY[d.name]} ` : '';
        return `<option value="${d.name}" ${d.name === selectedPlayerName ? 'selected' : ''}>${j}${d.name}</option>`;
      }).join('');
      const badgeEl = document.getElementById('playerSelectAvatarBadge');
      if (badgeEl && selectedPlayerName) {
        badgeEl.innerHTML = renderAvatarElement(selectedPlayerName, 'w-9 h-9 sm:w-10 sm:h-10 text-sm ring-2 ring-sky-400/80 shadow');
      }
    }


    // 簡承均超標數據納入/排除開關 (預設納入，儲存於 localStorage)
    let includeChien = window.includeChien = readStoredJson('rebas_include_chien', true) !== false;

    window.toggleChienFilter = function() {
      includeChien = !includeChien;
      window.includeChien = includeChien;
      storeLocal('rebas_include_chien', JSON.stringify(includeChien));
      updateChienFilterButton();
      renderAll();
      showToast(includeChien ? '⚡ 已將簡承均數據重新納入常模分析！' : '🚫 已成功將簡承均超標數據排除於分析之外！');
    };

    function updateChienFilterButton() {
      const btn = document.getElementById('btnToggleChien');
      if (!btn) return;
      if (includeChien) {
        btn.className = 'bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 border border-emerald-600/70 text-[11px] sm:text-xs px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg transition font-medium whitespace-nowrap flex items-center gap-1 shadow-sm';
        btn.innerHTML = '<span>⚡</span><span class="hidden sm:inline">簡承均：納入常模</span><span class="sm:hidden">簡承均</span>';
        btn.title = '目前：已納入簡承均數據。點擊切換為【排除超標數值】（僅對全隊戰況、個人檔案、排行榜、實驗室生效）';
      } else {
        btn.className = 'bg-rose-950/70 hover:bg-rose-900/90 text-rose-300 border border-rose-600 text-[11px] sm:text-xs px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg transition font-bold whitespace-nowrap flex items-center gap-1 shadow-sm';
        btn.innerHTML = '<span>🚫</span><span class="hidden sm:inline">簡承均：已排除</span><span class="sm:hidden">排除簡</span>';
        btn.title = '目前：已排除簡承均數據。點擊切換為【重新納入】';
      }
    }

