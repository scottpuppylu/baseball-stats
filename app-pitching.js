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

    // ---------- WO-28 G2 pitcher card (items 10-13, B40, PO-114/115/116/122/123/125) ----------
    // Display only (PO-111a): every number comes from getAggregatedPitcherStats, StatsCore.pitcherFixedScale and
    // pitcherControllable; nothing here changes a calculation. Thresholds come from stats-thresholds.js.
    function pitcherThresholds() {
      const T = typeof STATS_THRESHOLDS !== 'undefined' ? STATS_THRESHOLDS : null;
      const P = (T && T.pitcher) || {};
      return {rankTbf: P.rankTbf ?? 20, drawTbf: P.drawTbf ?? 15, solidBf: P.sampleSolidBf ?? 40, rateOuts: P.rateOuts ?? 6,
        errorGames: (T && T.gates && T.gates.errorGames) ?? 5};
    }

    // Item 13 (PO-122, D8): the page counts the games with at least one E event itself, with the rule of
    // scripts/data-gate.cjs (B14 / DEF-E / E-RUNS: not excluded, not simulated, no 模擬/練習 game type). The gate is unchanged.
    function pitcherErrorGate(games) {
      const ERROR_KEY_SINCE = '2026-12-07'; // the E (失誤) key went live on this date: WO-25 launch date (G1_VERDICT D8)
      const need = pitcherThresholds().errorGames;
      const n = (games || []).filter(g => g && !g.excludedFromLogs && !g.isSimulated && !/模擬|練習/.test(String(g.gameType || ''))
        && (g.innings || []).some(inn => (inn.defensiveEvents || []).some(e => e && e.type === 'E'))).length;
      const [, mm, dd] = ERROR_KEY_SINCE.split('-').map(Number);
      return {ready: n >= need, n, need, since: ERROR_KEY_SINCE,
        waitText: `從 ${mm} 月 ${dd} 日加了失誤鍵才開始記，${n ? `目前有 ${n} 場` : '目前還沒有紀錄'}`};
    }

    // PO-122 display: hits / walks / our errors, the error-run bounds and team defence, from the first game
    // with an error recorded (PO-367); while the gate is not READY the line says since when errors are recorded.
    function pitcherErrorSplitHtml(p, gate, team) {
      const since = !gate || !gate.ready ? `<p class="wo28p-note" data-gate-wait>我方失誤：${gate ? gate.waitText : '還沒有紀錄'}。</p>` : '';
      if (!gate || (!gate.ready && !gate.n)) return since;
      const pct = v => (v === null || v === undefined ? '無資料' : (v * 100).toFixed(1) + '%');
      const s = p.onBaseSplit;
      const part = (label, x) => `<li>${label} ${x.count} 次（${pct(x.rate)}${x.ci95 ? `，大約 ${pct(x.ci95[0])}～${pct(x.ci95[1])}` : ''}）</li>`;
      const er = p.errorRuns || {min: 0, max: 0};
      const der = team && team.der !== null && team.der !== undefined
        ? `<li>全隊守備：打進場的球有 ${pct(team.der)} 變成出局${team.derCI95 ? `（大約 ${pct(team.derCI95[0])}～${pct(team.derCI95[1])}）` : ''}</li>` : '';
      return `<div data-gate-ready>${since}<p class="wo28p-sub">被上壘拆開看（含守備）</p><ul class="wo28p-list">
        ${s ? part('被安打', s.hits) + part('保送', s.walks) + part('我方失誤', s.errors) : ''}
        <li>失誤造成的失分：至少 ${er.min} 分、最多 ${er.max} 分</li>${der}</ul></div>`;
    }

    // PO 12/24 (「這種表有更簡單易懂的方法嗎」): the same bar as the batter card (AbilityCard.vsAvgBarHtml): from the team average
    // in the middle to the pitcher, better to the right. The range and the rank open in 細項 (they always did).
    // r.better: 'high' (default), 'low', or 'none' for a style that is neither good nor bad (滾地／高飛): grey bar.
    function pitcherBarHtml(r) {
      const has = v => v !== null && v !== undefined && Number.isFinite(v);
      if (!has(r.value) || !has(r.teamAvg)) return '';
      const half = Math.max(r.hi - r.teamAvg, r.teamAvg - r.lo) || 1, sign = r.better === 'low' ? -1 : 1;
      const own = Math.max(0, Math.min(100, 50 + sign * (r.value - r.teamAvg) / half * 50));
      const side = r.better === 'none' || own === 50 ? '' : own > 50 ? 'is-above' : 'is-below';
      const aria = `${r.title} ${r.fmt(r.value)}${r.range ? `，大約 ${r.fmt(r.range[0])}～${r.fmt(r.range[1])}` : ''}，隊平均 ${r.fmt(r.teamAvg)}`;
      return `<div class="wo28p-bar" role="img" aria-label="${escHtml(aria)}" data-range="${r.range ? r.range.map(v => +v.toFixed(4)).join(',') : ''}">${AbilityCard.vsAvgBarHtml(own, 50, side, String(+r.teamAvg.toFixed(4)))}</div>`;
    }

    // PO-383 (12/25): the place by the number itself, however few the batters; the range chance alone could move it to (PO-123) is
    // in the tap layer (pitcherRankPlain).
    function pitcherRankText(rank) {
      if (!rank) return '';
      if (rank.n <= 1) return '主力只有 1 人，沒有人可比';
      return `主力 ${rank.n} 人中第 ${rank.place} 名`;
    }

    function pitcherMetricRowHtml(r) {
      const has = v => v !== null && v !== undefined && Number.isFinite(v);
      // shortText = nothing to compute a rate from: one line of words, no big number.
      // WO-20 G3 (D-DATAVIZ DVZ-70, PO-270): under each bar one line only (本隊平均); the 95% range, the rank and the note
      // open in the tap layer ([data-touch-detail], ui-comfort.js) - the same words as before, moved, not changed.
      const rangeText = r.range ? (r.big ? `真正的數字大概在 ${r.fmt(r.range[0])}～${r.fmt(r.range[1])} 之間（有 95% 把握；面對的打者少，範圍就寬）` : `大約 ${r.fmt(r.range[0])}～${r.fmt(r.range[1])}（有 95% 把握）`) : '';
      const body = r.shortText ? `<p class="wo28p-note">${r.shortText}</p>` : pitcherBarHtml(r);
      const avg = has(r.teamAvg) && !r.shortText ? `隊平均 ${r.fmt(r.teamAvg)}` : '';
      const tap = r.shortText || r.noTap ? '' : [rangeText, r.rankLine || '', has(r.others) ? `不含他的隊友平均 ${r.fmt(r.others)}` : '', r.note || ''].filter(Boolean).join('。');
      const line = avg;
      const attrs = tap ? ` data-touch-detail="${escHtml(`${r.title}：${tap}`)}" tabindex="0" role="button" aria-label="${escHtml(`${r.title}，點開看範圍與名次`)}"` : '';
      return `<div class="wo28p-row${r.big ? ' wo28p-row-main' : ''}" data-pitcher-row="${r.key}"${attrs}>
          <div class="wo28p-head"><span class="wo28p-title">${r.title}${r.hint ? `<small>${r.hint}</small>` : ''}</span>${r.shortText ? '' : `<b class="wo28p-val">${has(r.value) ? r.fmt(r.value) : '無資料'}${has(r.value) && r.valSuffix ? `<small class="wo28p-val-note">${r.valSuffix}</small>` : ''}</b>`}</div>
          ${body}${line || tap ? `<p class="wo28p-meta">${line}${tap ? `<span class="wo28p-more-ico" aria-hidden="true">${line ? ' ' : ''}細項 ⓘ</span>` : ''}</p>` : ''}
        </div>`;
    }

    // Earlier vs later needs drawTbf batters in each half (StatsCore.pitcherFixedScale, D10: 15 stays). This only counts
    // the batters per half with the same game order and cut, so the waiting line can say how far each half is.
    function pitcherHalfCounts(p) {
      const lines = (p.gameLines || []).slice().sort(StatsCore.compareGameOrder);
      const cut = Math.floor(lines.length / 2);
      const sum = list => list.reduce((a, l) => a + (Number(l.bf) || 0), 0);
      const of = (list, key) => list.reduce((a, l) => a + (Number(l[key]) || 0), 0), a = lines.slice(0, cut), b = lines.slice(cut);
      return {early: sum(a), late: sum(b), games: lines.length, nEarly: a.length, nLate: b.length, bbRate: [of(a, 'bb'), of(b, 'bb')], kRate: [of(a, 'k'), of(b, 'k')]};
    }

    // PO-383: fewer batters than the main pitchers still gets a place, among everyone who has pitched.
    function pitcherPlaceOfAll(key, p, list) {
      const of = x => (x.tbf > 0 && x.fixedScale ? x.fixedScale.metrics[key] : null), mine = of(p), all = (list || []).map(of).filter(m => m && Number.isFinite(m.value));
      if (!mine || !Number.isFinite(mine.value) || all.length < 2) return '';
      // WO-47: the same order as the ranking page: the pitchers who faced enough batters first, the others counted on from them.
      const need = pitcherThresholds().rankTbf, full = x => x.tbf >= need, ahead = x => { const m = of(x); return !!m && Number.isFinite(m.value) && (full(x) !== full(p) ? full(x) : mine.lowerIsBetter ? m.value < mine.value : m.value > mine.value); };
      return `全部 ${all.length} 位投手中第 ${1 + (list || []).filter(ahead).length} 名（他面對 ${p.tbf} 位打者）`;
    }
    function pitcherRankPlain(rank) { const t = pitcherRankText(rank); return rank && rank.rankLo < rank.rankHi ? `${t}（把運氣算進去，大約第 ${rank.rankLo}～${rank.rankHi} 名）` : t; }

    // ctx: {list (all pitcher rows), gate (pitcherErrorGate), team (StatsCore.defenseEfficiency)}.
    function pitcherCardHtml(p, ctx) {
      const T = pitcherThresholds();
      // WO-28 G3 fix1 (LAYMAN_R1 §8-2): a range that is not one place also says the pitchers cannot be told apart yet
      // (display only; pitcherRankText and the ranks are unchanged).
      const fs = p && p.fixedScale;
      const list = (ctx && ctx.list) || [];
      const pct = v => (v * 100).toFixed(1) + '%';
      const per3 = v => v.toFixed(2) + ' 次';
      const runs3 = v => v.toFixed(2) + ' 分';
      const rankable = list.filter(x => x.tracked && !x.unknown);
      // 總監 12/24: the head is the title only; how many main pitchers there are and what 15 and 20 decide open in 細項.
      const head = '<div class="wo28p-cardhead"><h3>投手卡</h3></div>';
      // PO-367: bars from the first batter faced; only a pitcher with nothing recorded gets the counts line.
      if (!fs || !(p.tbf > 0)) {
        return `<div class="wo28p-card" data-pitcher-card data-tier="counts">${head}
          <p class="wo28p-note" data-pitcher-short>出賽 ${p.games || 0}、出局 ${p.outs || 0}、保送 ${p.bb || 0}、三振 ${p.k_total || 0}。</p></div>`;
      }
      const M = fs.metrics;
      const ranked = p.tbf >= T.rankTbf;
      const rankLine = key => (ranked ? pitcherRankPlain(M[key].rank) : pitcherPlaceOfAll(key, p, list));
      const per3Short = (key, label, count) => (Number.isFinite(M[key].value) ? '' : `還沒有出局數可算：${label} ${count} 次`);
      const sumOf = (rows, f) => rows.reduce((a, x) => a + (Number(f(x)) || 0), 0);
      const bipIn = x => (x.go || 0) + (x.fo || 0) + (x.dp || 0);
      const bipN = x => bipIn(x) + (x.hits || 0);
      const teamBipN = sumOf(rankable, bipN), teamGoFo = sumOf(rankable, x => (x.go || 0) + (x.fo || 0));
      const goFo = (p.go || 0) + (p.fo || 0);
      const goStyle = p.goPct === null ? '' : p.goPct >= 0.60 ? '本期滾地出局較多' : p.goPct > 0.47 ? '滾地飛球差不多' : '本期飛球出局較多';
      const rows = [
        // WO-20 G3 (D-DATAVIZ DVZ-71): 保送率 is shown once, as the overview's main number; its rank and range open in
        // that tile's tap layer (D-4 ①: still written once). 平均每局保送 is the same thing per inning: it opens the 看更多 list.
        {key: 'kRate', title: '三振率', hint: '三振 ÷ 面對打者', fmt: pct, lo: M.kRate.scaleLo, hi: M.kRate.scaleHi,
          value: M.kRate.value, range: M.kRate.range, teamAvg: M.kRate.teamAll, others: M.kRate.teamAvg, rankLine: rankLine('kRate'),
          note: `三振 ${StatsCore.kSplitText(p.k_total, p.k_foul, p.k_swing)}`}
      ];
      const more = [
        {key: 'bbPer3', better: 'low', title: '平均每局保送', hint: '每 3 個出局', fmt: per3, lo: M.bbPer3.scaleLo, hi: M.bbPer3.scaleHi,
          value: M.bbPer3.value, range: M.bbPer3.range, teamAvg: M.bbPer3.teamAll, others: M.bbPer3.teamAvg, shortText: per3Short('bbPer3', '保送', p.bb || 0)},
        {key: 'onBase', better: 'low', title: '被上壘率', hint: '含守備', fmt: pct, lo: M.onBase.scaleLo, hi: M.onBase.scaleHi,
          value: M.onBase.value, range: M.onBase.range, teamAvg: M.onBase.teamAll, others: M.onBase.teamAvg},
        {key: 'bipOut', title: '打進場的球至少換到 1 個出局', hint: '雙殺只算 1 次・主要看守備', fmt: pct, lo: 0, hi: 1,
          value: p.bipOneOutPct, range: StatsCore.wilson(bipIn(p), bipN(p), 0.95),
          teamAvg: teamBipN > 0 ? sumOf(rankable, bipIn) / teamBipN : null, note: `打進場的球 ${bipN(p)} 顆，其中 ${bipIn(p)} 顆至少換到 1 個出局；雙殺 ${p.dp || 0} 次`},
        // PO-367: the plain number (the same one the head of the card writes); the estimate that allows for few outs opens in the
        // tap layer (WO-33 ALGO-C16, data layer unchanged).
        {key: 'rPer3', better: 'low', title: '登板期間每三出局失分', hint: '結果，含守備與運氣', fmt: runs3, lo: M.rPer3.scaleLo, hi: M.rPer3.scaleHi,
          value: M.rPer3.value, range: M.rPer3.range, teamAvg: M.rPer3.teamAll, others: M.rPer3.teamAvg,
          note: M.rPer3.shrunk && Number.isFinite(M.rPer3.shrunk.value) ? `把出局數多寡算進去，估計約 ${runs3(M.rPer3.shrunk.value)}` : '', shortText: per3Short('rPer3', '失分', p.runs || 0)},
        {key: 'goFo', better: 'none', title: '滾地／高飛', hint: `滾地出局 ${p.go || 0}、高飛出局 ${p.fo || 0}・只描述風格，不分好壞`, fmt: v => Math.round(v * 100) + '%', lo: 0, hi: 1,
          value: p.goPct, range: StatsCore.wilson(p.go || 0, goFo, 0.95),
          teamAvg: teamGoFo > 0 ? sumOf(rankable, x => x.go) / teamGoFo : null, note: goStyle ? `本期滾地出局 ${Math.round(p.goPct * 100)}%（${p.go || 0}／${goFo}）：${goStyle}` : ''}
      ];
      const half = pitcherHalfCounts(p);
      const trendLine = (key, label, fmt) => {
        const t = M[key].trend;
        const move = (a, b) => fmt(a) === fmt(b) ? '，前後一樣' : `，${b > a ? '多' : '少'}了 ${fmt(Math.abs(b - a))}`; // PO-383: always says which way it went
        if (!t || t.insufficient) return half.early > 0 && half.late > 0 ? `<li>${label}：前期 ${fmt(half[key][0] / half.early)}（${half.nEarly} 場、${half.early} 位打者）→ 後期 ${fmt(half[key][1] / half.late)}（${half.nLate} 場、${half.late} 位打者）${move(half[key][0] / half.early, half[key][1] / half.late)}</li>` : `<li>${label}：只出賽 ${half.games} 場，還沒有前後期可比</li>`;
        return `<li>${label}：前期 ${fmt(t.early.value)}（${t.early.games} 場）→ 後期 ${fmt(t.late.value)}（${t.late.games} 場）${move(t.early.value, t.late.value)}</li>`;
      };
      return `<div class="wo28p-card" data-pitcher-card data-tier="${ranked ? 'ranked' : 'bars'}">${head}
          <dl class="wo28p-nums" data-pitcher-basic>${[['局數', p.ipDisplay], ['失分', p.runs || 0], ['保送', p.bb || 0], ['三振', p.k_total || 0],
            ['每三出局失分', Number.isFinite(p.rPer3) ? p.rPer3.toFixed(2) : '無資料'], ['被上壘率', Number.isFinite(p.onBase) ? (p.onBase * 100).toFixed(1) + '%' : '無資料']]
            .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
          ${Number(p.rateRuns) !== Number(p.runs || 0) || Number(p.rateOuts) !== Number(p.outs || 0) ? `<p class="wo28p-note" data-per3-basis>每三出局失分只算記錄對得上的半局：失 ${p.rateRuns} 分、${p.rateOuts} 個出局。</p>` : ''}
          ${AbilityCard.VS_AVG_KEY}
          ${rows.map(pitcherMetricRowHtml).join('')}
          <details class="wo28p-more-box" data-pitcher-more><summary>看更多</summary>
            ${more.map(pitcherMetricRowHtml).join('')}
            ${pitcherErrorSplitHtml(p, ctx && ctx.gate, ctx && ctx.team)}
          </details>
          <details class="wo28p-more-box" data-pitcher-work><summary>工作量</summary>
            <ul class="wo28p-list"><li>出賽 ${p.games || 0} 場</li><li>投 ${p.ipDisplay} 局（${p.outs || 0} 出局）</li><li>面對 ${p.tbf || 0} 位打者</li>
            ${p.untrackedHalves ? `<li>另有 ${p.untrackedHalves} 局防守沒有逐筆紀錄，沒算進來</li>` : ''}</ul>
          </details>
          <details class="wo28p-more-box" data-pitcher-trend><summary>跟自己比（前期／後期）</summary>
            <p class="wo28p-note">只跟自己比：把出賽照日期分成前後兩半，面對的打者越多越準。</p>
            <ul class="wo28p-list">${trendLine('bbRate', '保送率', pct)}${trendLine('kRate', '三振率', pct)}</ul>
          </details>
        </div>`;
    }

    function renderPitcherAbilityCard(p, ctx) {
      const el = document.getElementById('pitcherAbilityCard');
      if (!el) return;
      if (typeof StatsCore === 'undefined' || !p || !p.tracked) { el.innerHTML = ''; return; }
      el.innerHTML = pitcherCardHtml(p, ctx);
    }

    // B40 (PO-125): the overview shows one main number; everything else opens in the .ui-touch-detail layer (PO-124).
    // WO-31 R-M04 (PO-161 c): the main number is the walk rate (BB ÷ BF, the same fixed-scale metric as the card). The walk
    // conversion (rate × the borrowed weight bb ÷ scale, 0.575 unchanged) moved to the detail layer, labelled 借用、相對出局:
    // its size and baseline are disputed (R3 BL I-2 over-states, B4 under-states, A⑪ keep) and it is not real runs (N-10).
    function pitcherOverviewHtml(p, ctl, ctx) {
      const T = pitcherThresholds();
      const fs = p.fixedScale;
      const bb = fs && fs.metrics.bbRate;
      const pct = v => (v === null || v === undefined ? '無資料' : (v * 100).toFixed(1) + '%');
      const about = r => (r ? `，大約 ${pct(r[0])}～${pct(r[1])}` : '');
      // WO-28 G3 (D-4 ①): the rank is written once, on the card's 保送率 bar (the same order); the main number has none.
      // D-4 ④ (scale end in runs) left with the conversion in WO-31 R-M04: the bar is the walk rate on its fixed scale.
      const r = {key: 'bbRate', big: true, title: '保送率', hint: '保送 ÷ 面對打者', fmt: v => (v * 100).toFixed(1) + '%',
        better: 'low', lo: 0, hi: bb ? bb.scaleHi : 1, value: bb ? bb.value : ctl.bbRate, range: bb ? bb.range : ctl.bbRange,
        teamAvg: bb && bb.teamAll !== null ? bb.teamAll : null, noTap: true};
      // WO-20 G3 (DVZ-71): the card no longer repeats 保送率, so its rank (D-4 ①: written once) and the small-sample
      // note (PO-123a: 20-39 BF) sit in this tile's detail layer, never on the surface.
      const rankLi = fs && bb && p.tbf > 0 ? `<li data-pitcher-bb-rank>保送率名次：${(p.tbf || 0) >= T.rankTbf ? pitcherRankPlain(bb.rank) : pitcherPlaceOfAll('bbRate', p, ctx && ctx.list)}</li>` : '';
      // The conversion, detail layer only: 借用 (MLB weights version) and 相對出局 (a walk compared with an out), not runs.
      const walkConv = ctl.walkRunsPerBf !== null && ctl.walkRunsPerBf !== undefined && ctl.bbRun !== null
        ? `<li data-walk-conv>保送換算值（借用、相對出局）：每位打者 ${ctl.walkRunsPerBf.toFixed(3)}（保送率 × ${ctl.bbRun.toFixed(3)}；借用大聯盟權重，是跟出局比的相對值，不是實際失分）</li>` : '';
      if (!fs || !(p.tbf > 0)) r.shortText = '還沒有面對打者的紀錄。';
      // PO-367: the foul share is written with its counts from the first strikeout.
      const fkrLine = p.k_total > 0 ? `界外K占比 ${pct(p.fkr)}（${p.k_total} 次三振裡 ${p.k_foul || 0} 次，只描述，不排名）` : '界外K占比：還沒有三振';
      const mates = ((ctx && ctx.list) || []).filter(x => x.tracked && !x.unknown), mainN = mates.filter(x => x.tbf >= T.rankTbf).length;
      const detail = `<ul class="wo28p-list">
          <li>面對 ${p.tbf || 0} 位打者</li>
          <li>保送率 ${pct(ctl.bbRate)}${about(ctl.bbRange)}</li>${rankLi}${walkConv}
          <li>三振率 ${pct(ctl.kRate)}${about(ctl.kRange)}</li>
          <li>三振 ${StatsCore.kSplitText(p.k_total, p.k_foul, p.k_swing)}</li>
          <li data-fkr-line>${fkrLine}</li>
          <li>被上壘率（含守備）${pct(p.onBase)}</li>
          <li>打進場的球換到的出局數（雙殺算 2 個出局）÷ 打進場的球：${p.bipOutPct === null ? '無資料' : (p.bipOutPct * 100).toFixed(1) + '%'}；打進場的球至少換到 1 個出局的比例（雙殺只算 1 次）：${pct(p.bipOneOutPct)}${p.bipOutPct !== null && p.bipOneOutPct !== null && !(p.dp > 0) ? '（本期沒有雙殺，所以兩個一樣）' : ''}；雙殺 ${p.dp || 0} 次</li>
          <li>平均每局保送 ${p.bbPer3 === null ? '無資料' : p.bbPer3.toFixed(2) + ' 次'}</li>
          ${bb && bb.teamAvg !== null ? `<li>保送率，不含他的隊友平均 ${pct(bb.teamAvg)}</li>` : ''}
          <li>主力投手 ${mainN} 人（面對滿 ${T.rankTbf} 位打者）${mates.length > mainN ? `，另有 ${mates.length - mainN} 位面對的打者較少` : ''}</li>
          <li data-pitcher-thresholds>名次先排面對滿 ${T.rankTbf} 位打者的投手，面對較少的接著往下排。</li>
          ${p.untrackedHalves ? `<li data-pitching-untracked>另有 ${p.untrackedHalves} 局防守沒有逐筆紀錄（出局、保送、三振），沒算進來。</li>` : ''}
        </ul>${pitcherErrorSplitHtml(p, ctx && ctx.gate, ctx && ctx.team)}
        <p class="wo28p-note">${ctl.weights ? escHtml(ctl.weights) : ''}</p>`;
      return `<div class="col-span-full wo28p-tile" data-pitcher-main>
          <div class="wo28p-tilehead"><span>${escHtml(p.name)}</span>
            <button type="button" class="wo28p-open" aria-haspopup="dialog" aria-label="看 ${escHtml(p.name)} 的細項" onclick="openPitcherDetail(this)">細項 <span aria-hidden="true">ⓘ</span></button></div>
          ${pitcherMetricRowHtml(r)}
          <template data-pitcher-detail>${detail}</template>
        </div>`;
    }

    // PO-124b: the tap / keyboard detail layer (.ui-touch-detail, fixed, so it never pushes the page). Escape or × closes it.
    window.openPitcherDetail = openPitcherDetail;
    function openPitcherDetail(btn) {
      document.querySelectorAll('.ui-touch-detail.wo28p-detail').forEach(d => d.remove());
      const tpl = btn && btn.closest('[data-pitcher-main]') && btn.closest('[data-pitcher-main]').querySelector('template[data-pitcher-detail]');
      if (!tpl) return;
      const box = document.createElement('div');
      box.className = 'ui-touch-detail wo28p-detail';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', '投手細項');
      box.innerHTML = tpl.innerHTML;
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '×';
      close.setAttribute('aria-label', '關閉投手細項');
      const done = () => { box.remove(); document.removeEventListener('keydown', onKey); btn.setAttribute('aria-expanded', 'false'); btn.focus(); };
      const onKey = e => { if (e.key === 'Escape') done(); };
      close.addEventListener('click', done);
      document.addEventListener('keydown', onKey);
      box.append(close);
      document.body.append(box);
      btn.setAttribute('aria-expanded', 'true');
      close.focus();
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
        bbRun, // WO-28 B40: the same factor, so the overview bar can place the team average (display only)
        // PO-125 (ALGO-C12): extra-base hits allowed are not tracked; the field is gone.
        // PO-120 / PO-122: our fielding errors come from the one-tap E key (from its first game on; older games have none).
        // Data-gated (B14, scripts/data-gate.cjs): the split stays hidden until the gate is READY (pitcherErrorGate).
        // A count of 0 cannot be told apart from a game before the E key, so 0 stays null (same as before WO-25).
        ourErrors: p.errors > 0 ? p.errors : null,
        onBaseSplit: typeof StatsCore !== 'undefined' ? StatsCore.onBaseSplit({bf, h: p.hits || 0, bb: p.bb || 0, e: p.errors || 0}) : null,
        weights: W ? StatsWeights.versionText(W) : ''
      };
    }

    // opts.range {s, e}: a date window instead of the header filter; opts.noBaseline: leave out the paper season totals
    // (WO-20 批 2: the pitcher radar's player × season history pool; the default call is unchanged).
    function getAggregatedPitcherStats(opts) {
      const UNKNOWN_PITCHER = '未知投手';
      // The recorded outs of one defensive event, else the type default (V-42: 0..3 only).
      const eventOutsOf = evt => {
        const v = evt.outsAdded;
        return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 3 ? Number(v) : defaultOutsForDefenseEvent(evt.type);
      };
      // 1. 初始化聚合字典 (以基準數據打底)
      const pMap = {};
      if (!(opts && opts.noBaseline)) baselinePitchingStats.forEach(bp => {
        pMap[bp.name] = { ...bp, gameIds: new Set() };
      });

      // 2. 遍歷所有歷史賽事中的我方守備半局與防守事件
      const targetGames = (typeof window !== 'undefined' && Array.isArray(window.allGames)) ? window.allGames : (Array.isArray(allGames) ? allGames : []);
      const s = opts && opts.range ? opts.range.s : (document.getElementById('filterStartDate')?.value || '');
      const e = opts && opts.range ? opts.range.e : (document.getElementById('filterEndDate')?.value || '');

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
          k_swing: 0, k_foul: 0, go: 0, fo: 0, dp: 0, runner_out: 0, hits: 0, errors: 0, runs: 0, rateRuns: 0, rateOuts: 0, untrackedHalves: 0,
          fullHalves: 0, walkFreeHalves: 0, errorRuns: {min: 0, max: 0, runs: 0, errors: 0}, unknown: name === UNKNOWN_PITCHER
        });
        (g.innings || []).forEach(inn => {
          const isOurDefense = !isInningOurBat(g.ourRole, inn.topBottom);
          if (!isOurDefense) return;

          const defEvents = inn.defensiveEvents || [];
          // WO-31 R-M18 (PO-159): a defensive half whose events cannot add up (StatsCore.halfPlayTrust, e.g. 10/31 1上:
          // 7 events, 4 runs, 0 outs) keeps its counts everywhere, but its per-event runs and outs stay out of R/3.
          const rateOk = !(typeof StatsCore.playRunsTrusted === 'function') || StatsCore.playRunsTrusted(g, inn, isInningOurBat);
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
              // WO-31 R-M11: start (StatsCore.gameStartMs) so two games on one day sort in play order (12/06).
              const gl = (p.gameLines || (p.gameLines = {}))[g.id] || (p.gameLines[g.id] = {date: g.date || '', key: String(g.id || ''), start: StatsCore.gameStartMs(g), bf: 0, bb: 0, k: 0, h: 0, outs: 0, runs: 0, rateOuts: 0, rateRuns: 0});
              const evOuts = eventOutsOf(evt), evRuns = Number(evt.runs);
              gl.outs += evOuts;
              if (Number.isFinite(evRuns) && evRuns > 0) gl.runs += evRuns;
              if (rateOk) {
                gl.rateOuts += evOuts; p.rateOuts += evOuts;
                if (Number.isFinite(evRuns) && evRuns > 0) { gl.rateRuns += evRuns; p.rateRuns += evRuns; }
              }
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
        const ipDisplay = tracked ? Math.floor(p.outs / 3) + '.' + (p.outs % 3) : '無資料'; // D6: missing value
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
        // D3. 場內被安打率: hits / BIP (WO-57, PO-442). Over every batter faced, a pitcher who walked more looked harder to hit.
        const bipHitPct = totalBip > 0 ? p.hits / totalBip : null;
        // E. 每局四壞保送數 (BB/3出局): (BB * 3) / Outs — 計時賽沒有固定局數，以 3 個出局（一局）為基準
        // G112 D4: per-3-outs rates from the first out; under 6 outs the page adds 「樣本少」 and the raw counts.
        const bbPer3 = StatsCore.pitcherRate(p.bb, p.outs);
        // F. 登板期間每三出局失分 (R/3出局): (Runs * 3) / Outs; includes the fielders' work and luck (A05, item 33)
        // WO-31 R-M18: same formula, read over the trusted halves only (rateRuns / rateOuts).
        const rPer3 = StatsCore.pitcherRate(p.rateRuns, p.rateOuts);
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
          bip: totalBip,
          bipHitPct,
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
          defenseDependent: ['runs', 'rPer3', 'hits', 'onBase', 'bipOutPct', 'bipOneOutPct', 'bipHitPct', 'errorRuns']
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
    // WO-20 pitcher stability (coordinator additions 12/19, PITCHER_STABILITY.md §6): the games getAggregatedPitcherStats
    // reads (same date window, practice and simulated games left out), as play-order sequences of the batters faced.
    // Pitching changes come from the per-batter pitcher field (StatsCore.defensePaSequence), never from positionChanges.
    function pitcherSeqGames(opts) {
      const games = Array.isArray(window.allGames) ? window.allGames : [];
      const s = opts && opts.range ? opts.range.s : (document.getElementById('filterStartDate')?.value || '');
      const e = opts && opts.range ? opts.range.e : (document.getElementById('filterEndDate')?.value || '');
      return games.filter(g => g && !(s && g.date < s) && !(e && g.date > e) && !g.excludedFromLogs && !(typeof isSimulatedGame === 'function' && isSimulatedGame(g)))
        .map(g => ({seq: StatsCore.defensePaSequence(g, isInningOurBat), id: g.id, date: g.date || '', start: StatsCore.gameStartMs(g), opponent: g.opponent || ''}))
        .filter(x => x.seq.length)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.start || 0) - (b.start || 0));
    }
    // Every named pitcher (guests and 未知投手 left out, as in the pitcher table) plus the team totals: 穩定性 weighted
    // by the counted walks, 失控局 per 12 half-innings over all halves pitched (both include the pitcher himself, R4).
    function pitcherStabilityAll(opts) {
      const games = pitcherSeqGames(opts);
      const by = {};
      new Set(games.flatMap(g => g.seq.map(pa => pa.pitcher))).forEach(n => {
        if (n === '未知投手' || isGuestPlayerName(n)) return;
        by[n] = StatsCore.pitcherSequenceStats(games, n);
      });
      const all = Object.values(by), sum = f => all.reduce((t, x) => t + f(x), 0);
      const wild = sum(x => x.wild.length), halves = sum(x => x.halves);
      const drawn = all.filter(x => x.walks >= WALK_RUN_MIN);
      const runW = drawn.reduce((t, x) => t + x.walks, 0);
      return {games, by, team: {wild, halves, wildPer12: halves ? wild / halves * 12 : null,
        runValue: runW ? drawn.reduce((t, x) => t + x.runValue * x.walks, 0) / runW : null}};
    }
    const WALK_RUN_MIN = 5; // PO (12/19): the team average and the scale of 穩定性 use pitchers with 5 counted walks
    // WO-20 批 2 (R2) + 12/19: four radar axes. 保送率 at 12 o'clock (emphasised), 穩定性 (PO-313, was 連續保送; same
    // number: walks right after a walk minus his usual walk rate, lower is better), 每局失分, 場內被安打率.
    // WO-57 (PO-442): 三振率 gave way to 每局失分 (3 strikeouts more or less filled the whole axis) and the hit rate is over batted
    // balls, so a bigger radar means a better pitcher. That both include the fielders' work is said in the tap layer.
    const PITCHER_RADAR_AXES = Object.freeze([
      {key: 'bb', label: '保送率', value: x => x.tbf > 0 ? (x.bb || 0) / x.tbf : null, lowerIsBetter: true},
      {key: 'run', label: '穩定性', value: x => x.walkRun && x.walkRun.walks >= WALK_RUN_MIN ? x.walkRun.runValue : null,
        own: x => x.walkRun && x.walkRun.walks > 0 ? x.walkRun.runValue : null, // PO-367: his own point from the first counted walk
        weight: x => (x.walkRun && x.walkRun.walks) || 0, lowerIsBetter: true, points: true},
      {key: 'r', label: '每局失分', value: x => Number.isFinite(x.rPer3) ? x.rPer3 : null, weight: x => x.rateOuts || 0, lowerIsBetter: true, runs: true},
      {key: 'h', label: '場內被安打率', value: x => Number.isFinite(x.bipHitPct) ? x.bipHitPct : null, weight: x => x.bip || 0, lowerIsBetter: true}
    ]);
    const pctText = v => v === null || v === undefined || !Number.isFinite(v) ? '無資料' : `${(v * 100).toFixed(1)}%`;
    const runsText = v => v === null || v === undefined || !Number.isFinite(v) ? '無資料' : `${v.toFixed(1)} 分`;
    const ppText = v => `${v < 0 ? '−' : '＋'}${Math.abs(v * 100).toFixed(0)} 個百分點`;
    // R3: fewer than 5 main pitchers → every pitcher × season (games only, no paper totals) who reached the threshold.
    function pitcherSeasonPool(minTbf) {
      const A = typeof AbilityCard !== 'undefined' ? AbilityCard : null;
      const games = Array.isArray(window.allGames) ? window.allGames : [];
      if (!A) return [];
      const seasons = {};
      games.forEach(g => { const k = g && g.date && A.seasonOf(g.date); if (!k) return; const r = seasons[k] || (seasons[k] = {s: g.date, e: g.date}); if (g.date < r.s) r.s = g.date; if (g.date > r.e) r.e = g.date; });
      return Object.values(seasons).flatMap(range => {
        const stab = pitcherStabilityAll({range});
        return getAggregatedPitcherStats({range, noBaseline: true}).map(x => Object.assign(x, {walkRun: stab.by[x.name] || null}));
      }).filter(x => x.tracked && !x.unknown && (x.tbf || 0) >= minTbf);
    }
    function pitcherRadarModel(pList, stab) {
      const R = window.flRadarScale, T = pitcherThresholds();
      const live = pList.filter(x => x.tracked && !x.unknown && (x.tbf || 0) > 0);
      live.forEach(x => { x.walkRun = (stab && stab.by[x.name]) || null; });
      const main = live.filter(x => x.tbf >= T.rankTbf);
      let hist = null;
      const axes = PITCHER_RADAR_AXES.map(axis => {
        const vals = list => list.map(axis.value).filter(v => v !== null && Number.isFinite(v));
        const avg = R.weightedAvg(live.map(x => ({v: axis.value(x), w: axis.weight ? axis.weight(x) : x.tbf})));
        const P = vals(main);
        if (P.length < 5 && !hist) hist = pitcherSeasonPool(T.rankTbf);
        const H = P.length < 5 ? vals(hist) : [];
        // WO-57: with too few main pitchers for percentiles, the ends still come from the main ones: a guest who walked 6 of 11 stretched
        // the walk axis until 8.9% and 24.1% looked alike.
        const own = P.length > 1, sc = R.axisScale(avg, P, H, own ? P : vals(live));
        return {axis, own, sc};
      });
      return {axes, main, T};
    }
    function pitcherRadarScaleHtml(model) {
      const pct = v => `${(Math.max(0, v) * 100).toFixed(1)}%`;
      const src = (sc, own) => sc.source.startsWith('pool') ? `面對滿 ${model.T.rankTbf} 位打者的 ${sc.n} 位投手（第 5 和第 95 百分位）`
        : sc.source.startsWith('history') ? `主力投手不到 5 位，改用歷年每人每季 ${sc.n} 筆`
        : own ? `面對滿 ${model.T.rankTbf} 位打者的 ${sc.n} 位投手裡離隊平均最遠的那位` : `所有投手裡離隊平均最遠的那位（${sc.n} 位）`;
      const rows = model.axes.map(({axis, sc, own}) => {
        const val = axis.runs ? runsText : pct, zero = axis.runs ? '0 分' : '0%';
        const name = [].concat(axis.label)[0];
        if (!sc) return `<li>${name}：隊平均無資料</li>`;
        const out = axis.lowerIsBetter ? sc.lo : sc.hi, inner = axis.lowerIsBetter ? sc.hi : sc.lo;
        if (axis.points) return `<li>${name}：中間虛線圈＝隊平均 ${ppText(sc.avg)}，最外圈 ${ppText(out)}，圓心 ${ppText(inner)}（越低越往外）；兩端取自${src(sc, own)}；兩端和隊平均只用保送滿 ${WALK_RUN_MIN} 次的投手</li>`;
        // a symmetric end below 0 is not a real rate: say so instead of printing a negative percentage
        const end = (v, what) => v < 0 ? `${what}在 ${zero} 以外（不會低於 0，沒有人到得了${what}）` : `${what} ${val(v)}`;
        return `<li>${name}：中間虛線圈＝隊平均 ${val(sc.avg)}，${end(out, '最外圈')}，${end(inner, '圓心')}${axis.lowerIsBetter ? '（越低越往外）' : ''}；兩端取自${src(sc, own)}</li>`;
      }).join('');
      return `<p class="mt-1 text-slate-400">每一軸都以隊平均為中間圈（含本人；保送率依面對打者加權，穩定性依保送次數，每局失分依出局數，場內被安打率依打進場的球數），往外、往內每一格一樣寬。每局失分＝每三個出局丟幾分，只算紀錄完整的半局；場內被安打率只算打進場的球。這兩項也包含隊友守備。</p><ul class="mt-1 space-y-0.5 text-slate-300" data-radar-scale>${rows}</ul>`;
    }
    // 穩定性 in the radar's tap layer: the count over the walks, the walk rate within 3 batters after a walk, and the
    // per-batter strips with the consecutive walks boxed.
    function walkRunDetailHtml(st) {
      if (!st || !st.bb) return '<p class="mt-2 text-slate-400" data-walk-run>穩定性：這段期間沒有保送。</p>';
      const near = st.nearN ? `${st.nearBb}／${st.nearN}＝${Math.round(st.nearBb / st.nearN * 100)}%` : '無資料';
      return `<div class="mt-2 space-y-1" data-walk-run>
          <p class="text-slate-200 font-bold">穩定性：保送後又接連保送 ${st.consec}／${st.walks} 次${st.walks ? `（${Math.round(st.runRate * 100)}%，平常保送率 ${Math.round(st.usual * 100)}%）` : ''}</p>
          <p class="text-slate-400">保送後 3 位打者內再保送：${near}</p>
          <p class="text-slate-400">保送後下一位就換投也算一次（沒止住）；保送後半局或比賽結束的那次不列入。</p>
          ${walkStripsHtml(st)}</div>`;
    }
    // One per-batter strip per appearance: walks orange, hits and our errors dark grey, outs light grey; consecutive
    // walks boxed; 「換下」 where another pitcher took over (from the per-batter pitcher field).
    function walkStripsHtml(st) {
      const md = d => String(d || '').slice(5).replace('-', '/');
      const sameDay = {};
      st.apps.forEach(a => { sameDay[a.date] = (sameDay[a.date] || 0) + 1; });
      const nth = {};
      const rows = st.apps.map(a => {
        const n = sameDay[a.date] > 1 ? `第${(nth[a.date] = (nth[a.date] || 0) + 1)}場` : '';
        const cells = a.cells.map((c, k) => {
          const kind = c.type === 'BB' ? 'is-bb' : (c.type === 'HIT' || c.type === 'E') ? 'is-on' : 'is-out';
          const gap = k > 0 && a.cells[k - 1].inning !== c.inning ? ' is-new-inning' : '';
          const what = c.type === 'BB' ? '保送' : c.type === 'HIT' ? '安打' : c.type === 'E' ? '失誤上壘' : '出局';
          return `<i class="fl-pa ${kind}${c.boxed ? ' is-run' : ''}${gap}" title="${c.inning} 局${c.half === 'top' ? '上' : '下'}：${what}"></i>${c.pulledAfter ? '<b class="fl-pa-pull">換下</b>' : ''}`;
        }).join('');
        return `<div class="fl-strip-row"><span class="fl-strip-label">${md(a.date)}${n ? ` ${n}` : ''}・${a.bb}／${a.bf}</span><span class="fl-strip">${cells}</span></div>`;
      }).join('');
      return `<div class="fl-strips" data-walk-strips>${rows}</div>
        <p class="fl-strip-key"><i class="fl-pa is-bb"></i>保送 <i class="fl-pa is-on"></i>安打／失誤上壘 <i class="fl-pa is-out"></i>出局 <i class="fl-pa is-bb is-run"></i>接連保送</p>`;
    }
    // WO-20 「逐場保送」 card (PITCHER_STABILITY.md §6 推薦一; redrawn 12/24): one bar per game against the team average; the
    // number is his walk rate, 失控局 is in the tap layer; one fixed line chosen by sample size (never 「很穩」). The existing 無保送半局比例 and 前後期比較 stay where they are.
    function walkSpreadLine(st, stab) {
      const apps = st.apps, k = apps.length;
      if (k < 4 || st.bf < 60) return `${k} 場、${st.bf} 位打者，共保送 ${st.bb} 個`;
      const disp = list => { const df = list.reduce((t, x) => t + x.apps.length - 1, 0);
        return df > 0 ? list.reduce((t, x) => t + StatsCore.walkChi2(x.apps.map(a => a.bb), x.apps.map(a => a.bf)), 0) / df : null; };
      const own = disp([st]), others = Object.values(stab.by).filter(x => x.name !== st.name && x.apps.length >= 2);
      const team = disp(others);
      const bigger = own !== null && own > (team === null ? 1 : Math.max(team, 1));
      if (k >= 8) {
        const chance = StatsCore.pullAwareChance(apps.map(a => a.plan), apps.map(a => a.bb), apps.map(a => a.bf));
        if (chance !== null && chance < 0.05) return '有幾場保送特別多';
        return bigger ? '每場的高低差比隊上其他人大' : '每場的高低差和隊上其他人差不多';
      }
      return bigger ? '每場的高低差比隊上其他人大' : '每場的高低差和隊上其他人差不多';
    }
    // PO 12/21 「看不懂」 → one bar per game: how high = that game's walk rate, under it the walks, the batters and the date
    // in words, and one dashed line for the team average. No 95% range, no line of his own.
    function walkGamesChart(st, teamRate, scaleTop) { // scaleTop: two pitchers side by side share one scale
      const apps = st.apps, md = d => String(d || '').slice(5).replace('-', '/');
      const pc = v => `${Math.round(v * 100)}%`;
      const top = scaleTop || Math.max(0.2, teamRate || 0, ...apps.map(a => a.bb / a.bf)) * 1.02;
      const h = v => `${(v / top * 100).toFixed(1)}%`;
      const sameDay = {}, nth = {}; apps.forEach(a => { sameDay[a.date] = (sameDay[a.date] || 0) + 1; });
      const days = apps.map(a => md(a.date) + (sameDay[a.date] > 1 ? '①②③④'.charAt((nth[a.date] = (nth[a.date] || 0) + 1) - 1) : ''));
      const cols = apps.map((a, i) => { const v = a.bb / a.bf;
        return `<div class="fl-wg-col" title="${days[i]}：面對 ${a.bf} 人、保送 ${a.bb} 個（${pc(v)}）"><div class="fl-wg-plot"><div class="fl-wg-bar${teamRate !== null && v > teamRate ? ' is-over' : ''}" style="height:${h(v)}"><b>${pc(v)}</b></div></div><b>${a.bb} 個</b><span>${a.bf} 人</span><span>${days[i]}</span></div>`; }).join('');
      return `<div class="fl-wg-scroll"><div class="fl-wg" role="img" aria-label="逐場保送：${apps.map((a, i) => `${days[i]} 面對 ${a.bf} 人、保送 ${a.bb} 個`).join('；')}${teamRate === null ? '' : `；隊平均保送率 ${pc(teamRate)}`}">
        <div class="fl-wg-col fl-wg-side"><div class="fl-wg-plot">${teamRate === null ? '' : `<span class="fl-wg-avg" style="bottom:${h(teamRate)}">隊平均<br>${pc(teamRate)}</span>`}</div><span>保送</span><span>面對</span><span>日期</span></div>
        <div class="fl-wg-games">${teamRate === null ? '' : `<div class="fl-wg-plot fl-wg-over"><i style="bottom:${h(teamRate)}"></i></div>`}${cols}</div></div></div>`;
    }
    function renderPitcherWalkGames(p, stab) {
      const host = document.getElementById('pitcherWalkGamesCard');
      if (!host) return;
      const st = p && stab && stab.by[p.name];
      if (!st || !st.apps.length) { host.hidden = true; host.innerHTML = ''; return; }
      host.hidden = false;
      const all = Object.values(stab.by), tb = all.reduce((t, x) => t + x.bb, 0), tf = all.reduce((t, x) => t + x.bf, 0);
      const per12 = st.halves ? st.wild.length / st.halves * 12 : null;
      const f1 = v => v === null || !Number.isFinite(v) ? '無資料' : v.toFixed(1);
      const md = d => String(d || '').slice(5).replace('-', '/');
      const wildList = st.wild.length ? `<ul class="mt-1 space-y-0.5 text-slate-300">${st.wild.map(w => `<li>${md(w.date)} ${w.inning} 局${w.half === 'top' ? '上' : '下'}：保送 ${w.bb} 次</li>`).join('')}</ul>`
        : '<p class="mt-1 text-slate-400">這段期間沒有失控局。</p>';
      host.innerHTML = `<div class="fl-wg-card" data-walk-games>
          <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-amber-300">逐場保送</span>
            <span class="fl-wg-num">保送 <b>${st.bb}</b> 個<span class="fl-wg-vs">${st.apps.length} 場</span></span>
          </div>
          ${walkGamesChart(st, tf ? tb / tf : null)}
          <p class="fl-wg-line" data-walk-line>${walkSpreadLine(st, stab)}</p>
          <details class="radar-raw text-[11px] text-slate-400 leading-relaxed" data-walk-more><summary class="cursor-pointer text-sky-300 font-bold">看每一場逐打者</summary>
            ${walkStripsHtml(st)}
            <p class="mt-2 text-slate-200 font-bold" data-wild-per12>失控局 ${st.wild.length} 次（投了 ${st.halves} 個半局；換算每 12 個半局 ${f1(per12)} 次，隊平均 ${f1(stab.team.wildPer12)} 次）</p>${wildList}
            <p class="mt-1 text-slate-400">失控局＝同一個半局裡，這位投手送出 3 個以上保送。</p>
            <p class="mt-1 text-slate-400">保送後又接連保送 ${st.consec}／${st.walks} 次（下一位又保送或直接換投；保送後半局或比賽結束的那次不列入）</p>
            <p class="mt-1 text-slate-400">直條越高＝那場保送率越高；虛線是隊平均。面對的打者少的那幾場，高低差很多是正常的。</p>
          </details></div>`;
    }
    function drawPitcherRadar(p, pList, stab) {
      const canvas = document.getElementById('pitcherRadarChart');
      const card = canvas && canvas.closest('.lg\\:col-span-6');
      const R = window.flRadarScale;
      if (pitcherRadarChartInst) { pitcherRadarChartInst.destroy(); pitcherRadarChartInst = null; }
      const T = pitcherThresholds();
      const show = !!(canvas && card && R && p && p.tracked && !p.unknown && (p.tbf || 0) > 0);
      if (card) { card.classList.toggle('wo28p-radar-off', !show); card.parentElement?.classList.toggle('wo28p-no-radar', !show); }
      if (!show) return;
      const model = pitcherRadarModel(pList, stab);
      const mine = axis => (axis.own || axis.value)(p);
      const data = model.axes.map(({axis, sc}) => R.radius(mine(axis), sc, axis.lowerIsBetter));
      radarLead('pitcherRadarChart', [data], [], null, model.axes.map(({axis}) => axis.label));
      const st = p.walkRun;
      // 穩定性 vertex: 「連著保送 X%」 (his usual rate is in the tap layer); under 5 counted walks the counts are written instead
      const text = axis => axis.points ? (mine(axis) === null ? '' : st.walks < WALK_RUN_MIN ? `${st.walks} 次裡 ${st.consec} 次` : `連著保送 ${Math.round(st.runRate * 100)}%`) : axis.runs ? runsText(mine(axis)) : pctText(mine(axis));
      const c = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', avg: '#8e98a6', ink: '#e8ebf0', ink2: '#b4bcc8', ink3: '#8e98a6'};
      const note = document.getElementById('pitcherRadarNote');
      if (note) note.textContent = pList.filter(x => x.tracked && !x.unknown && (x.tbf || 0) > 0).length <= 1 ? '目前只有一位投手，虛線圈＝隊平均' : '虛線圈＝隊平均，越外圈越好';
      // The chart's own sentence (ui-app.js flA11yLabel reads it): an aria-label set here was kept as the title, so the next pitcher was read out with the first one's numbers.
      canvas.dataset.flSummary = `${p.name} 投手四項雷達：${model.axes.map(({axis}) => `${[].concat(axis.label)[0]} ${text(axis) || '沒有保送'}`).join('、')}；虛線圈是隊平均`;
      radarScaleBox(canvas, pitcherRadarScaleHtml(model) + walkRunDetailHtml(st));
      const texts = model.axes.map(({axis}) => text(axis) || '沒有保送');
      pitcherRadarChartInst = upsertChart(pitcherRadarChartInst, canvas.getContext('2d'), {
        type: 'radar',
        data: {
          labels: PITCHER_RADAR_AXES.map((a, i) => [a.label, texts[i]]), // name + number, written once by radarPrLabelPlugin
          datasets: [{
            label: `${p.name} 實際數字`, data,
            valueTexts: texts,
            backgroundColor: 'rgba(255, 255, 255, 0.22)', borderColor: '#fff', pointBackgroundColor: '#fff',
            pointRadius: ctx2 => ctx2.dataIndex === 0 ? 6 : 3, borderWidth: 3, spanGaps: true
          }, radarAvgRing(c)].map((d, i) => i === 1 ? Object.assign(d, {data: PITCHER_RADAR_AXES.map(() => 50)}) : d)
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          radarStrong: 0,
          scales: { r: radarScaleOpts(c, data) },
          layout: { padding: 4 },
          plugins: { legend: { display: false }, tooltip: { enabled: false } }
        },
        plugins: [radarPrLabelPlugin]
      });
    }

    // ---------- WO-58 (PO-443): two pitchers side by side, in the order of the batters' page ----------
    let pitcherCompareChartInst = null;
    // One list for the table: who is better and by how much. Totals and the ground-ball share have no good side (neutral).
    function pitcherCompareRows(a, b, stab) {
      const pct = v => `${(v * 100).toFixed(1)}%`, whole = v => `${Math.round(v * 100)}%`, per = v => v.toFixed(2), runs = v => `${v.toFixed(1)} 分`, n = u => v => `${Math.round(v)} ${u}`;
      const S = p => (stab && stab.by[p.name]) || null, steady = p => { const s = S(p); return s && s.walks > 0 ? s.runValue : null; };
      const total = (label, get, fmt, text) => ({label, get, fmt, text, neutral: true});
      const meta = [
        {group: '控球'},
        {label: '保送率', get: p => p.tbf > 0 ? (p.bb || 0) / p.tbf : null, fmt: pct, lowerBetter: true},
        // The gap to his own usual rate is what counts (as on the radar), so the usual rate is written beside it.
        {label: '穩定性', sub: '保送後又保送，和平常比', get: steady, fmt: whole, lowerBetter: true, none: p => p.tracked && S(p) ? '沒有保送' : '無資料', text: p => { const s = S(p); return `${whole(s.runRate)}<small>平常 ${whole(s.usual)}</small>`; }},
        {label: '每局保送', get: p => p.bbPer3, fmt: per, lowerBetter: true},
        {label: '無保送半局', get: p => p.walkFree ? p.walkFree.rate : null, fmt: pct},
        {group: '失分和被打'},
        {label: '每局失分', sub: '每三個出局', get: p => p.rPer3, fmt: runs, lowerBetter: true},
        {label: '場內被安打率', get: p => p.bipHitPct, fmt: pct, lowerBetter: true},
        {label: '被上壘率', get: p => p.onBase, fmt: pct, lowerBetter: true},
        {group: '解決打者'},
        {label: '三振率', get: p => p.kPct, fmt: pct},
        {label: '滾地出局比例', sub: '滾地和高飛裡的滾地', get: p => p.goPct, fmt: pct, neutral: true},
        {group: '投了多少'},
        total('登板場數', p => p.games, n('場')), total('投球局數', p => p.outs, v => `${Math.floor(v / 3)}.${v % 3} 局`, p => `${p.ipDisplay} 局`), total('面對打者', p => p.tbf, n('位')),
        total('保送', p => p.bb, n('個')), total('被安打', p => p.hits, n('支')), total('三振', p => p.k_total, n('個')), total('失分', p => p.runs, n('分'))
      ];
      return meta.map(m => {
        if (m.group) return m;
        const va = m.get(a), vb = m.get(b), ok = v => v !== null && v !== undefined && Number.isFinite(Number(v));
        const text = (p, v) => !ok(v) ? (m.none ? m.none(p) : '無資料') : m.text ? m.text(p) : m.fmt(Number(v));
        const v = ok(va) && ok(vb) ? compareLead(m, Number(va), Number(vb)) : {lead: '', text: ok(va) || ok(vb) ? '有一人沒紀錄' : '兩人都沒紀錄'};
        return {label: m.label, sub: m.sub || '', neutral: !!m.neutral, textA: text(a, va), textB: text(b, vb), lead: v.lead, leadText: m.neutral && !m.sub ? v.text.replace('高', '多') : v.text};
      });
    }
    // Both on one radar: the four axes and the scale of the single radar. 穩定性 is written as the gap the axis measures
    // (57% against 67% named the wrong one: their usual rates differ), so the bigger-is-better picture and the numbers agree.
    function drawPitcherCompareRadar(a, b, model) {
      const canvas = document.getElementById('pitcherCompareChart');
      if (!canvas || !canvas.getContext) return;
      const mine = (axis, p) => (axis.own || axis.value)(p);
      const text = (axis, p) => { const v = mine(axis, p); if (v === null) return axis.points && p.tracked ? '沒有保送' : '無資料';
        return axis.points ? (Math.round(v * 100) === 0 ? '和平常一樣' : `比平常${v > 0 ? '多' : '少'} ${Math.abs(Math.round(v * 100))}%`) : axis.runs ? runsText(v) : pctText(v); };
      const two = [a, b], names = two.map(p => p.name), labels = model.axes.map(({axis}) => axis.label);
      const sets = two.map(p => model.axes.map(({axis, sc}) => flRadarScale.radius(mine(axis, p), sc, axis.lowerIsBetter)));
      const texts = two.map(p => model.axes.map(({axis}) => text(axis, p)));
      // The title counts by the numbers: two points that both reach the rim can still differ.
      radarLead('pitcherCompareChart', two.map(p => model.axes.map(({axis}) => { const v = mine(axis, p); return v === null ? null : axis.lowerIsBetter ? -v : v; })), names, texts, labels);
      canvas.dataset.flSummary = `投手四項雷達：${labels.map((l, i) => `${l} ${names[0]} ${texts[0][i]}、${names[1]} ${texts[1][i]}`).join('；')}；虛線圈是隊平均，越外圈越好`;
      radarScaleBox(canvas, `<p class="mt-1 text-slate-400">穩定性＝保送後下一位又保送的比例，和自己平常的保送率比。</p>${pitcherRadarScaleHtml(model)}`);
      const c = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', avg: '#8e98a6', ink2: '#b4bcc8'};
      const line = (i, color, extra) => ({label: names[i], data: sets[i], valueTexts: texts[i], fill: false, borderColor: color, pointBackgroundColor: color, borderWidth: 3, spanGaps: true, ...extra});
      pitcherCompareChartInst = upsertChart(pitcherCompareChartInst, canvas.getContext('2d'), {
        type: 'radar',
        data: {labels: labels.map((l, i) => [l, texts[0][i], texts[1][i]]), datasets: [line(0, '#38bdf8'), line(1, '#fbbf24', {pointStyle: 'rectRot'}), radarAvgRing(c)]},
        options: {
          responsive: true, maintainAspectRatio: false,
          scales: {r: (r => ({...r, pointLabels: {...r.pointLabels, padding: 12}}))(radarScaleOpts(c, sets[0], sets[1]))}, // a point on the rim stays clear of its words
          plugins: {
            legend: {display: true, position: 'top', onClick: null, labels: {filter: i => i.text !== '隊平均', color: '#cbd5e1', usePointStyle: true, pointStyle: 'line', boxWidth: 22, font: {size: 12, weight: '600'}, padding: 12}},
            title: radarTitle(), tooltip: {enabled: false}
          },
          layout: {padding: {bottom: 8, left: 4, right: 4}}
        },
        plugins: [radarPrLabelPlugin]
      });
    }
    // host = the comparison view (ui-app.js); all = every pitcher with a batter faced, a and b two of them.
    function renderPitcherCompare(host, a, b, all) {
      const stab = pitcherStabilityAll(), model = pitcherRadarModel(all, stab), sum = f => all.reduce((t, p) => t + (Number(f(p)) || 0), 0);
      const put = (sel, html) => { const el = host.querySelector(sel); if (el._html !== html) { el._html = html; el.innerHTML = html; } };
      const share = (x, y) => y ? x / y : null, pct = v => pctText(v);
      const teamWalk = share(sum(p => p.bb), sum(p => p.tbf));
      const head = p => `${NAME_TO_JERSEY[p.name] === undefined ? '' : `#${NAME_TO_JERSEY[p.name]} `}${escHtml(p.name)}`; // a phone keeps the columns headed by a number and a name (ui-comfort.js foldTables)
      drawPitcherCompareRadar(a, b, model);
      put('[data-pcmp-bars]', flDumbbell([
        {label: '保送率', a: a.bb / a.tbf, b: b.bb / b.tbf, team: teamWalk, fmt: pct, low: true},
        {label: '每局失分', a: a.rPer3, b: b.rPer3, team: share(sum(p => p.rateRuns) * 3, sum(p => p.rateOuts)), fmt: runsText, low: true},
        {label: '場內被安打率', a: a.bipHitPct, b: b.bipHitPct, team: share(sum(p => p.hits), sum(p => p.bip)), fmt: pct, low: true},
        {label: '三振率', a: a.kPct, b: b.kPct, team: share(sum(p => p.k_total), sum(p => p.tbf)), fmt: pct},
        {label: '無保送半局', a: a.walkFree?.rate ?? null, b: b.walkFree?.rate ?? null, team: share(sum(p => p.walkFree?.walkFree), sum(p => p.walkFree?.halves)), fmt: pct}
      ], escHtml(a.name), escHtml(b.name)));
      put('[data-pcmp-table]', `<thead class="bg-slate-950 text-slate-400"><tr><th class="p-3">評比指標</th><th class="p-3 text-center text-sky-400">${head(a)}</th><th class="p-3 text-center">領先優勢</th><th class="p-3 text-center text-amber-400">${head(b)}</th></tr></thead>
        <tbody id="pitcherCompareBody" class="divide-y divide-slate-800/80">${pitcherCompareRows(a, b, stab).map(r => {
          if (r.group) return `<tr class="ui-group-row"><td colspan="4" class="px-3 pt-3 pb-1 text-[11px] font-bold text-sky-300">${r.group}</td></tr>`;
          const cell = side => `<td class="p-3 text-center font-mono tabular-nums ${r.lead === side && !r.neutral ? `${side === 'a' ? 'text-sky-400' : 'text-amber-400'} font-bold` : 'text-slate-300'}">${side === 'a' ? r.textA : r.textB}</td>`;
          const who = r.lead === 'a' ? a.name : r.lead === 'b' ? b.name : '';
          return `<tr><td class="p-3 font-medium text-slate-200">${r.label}${r.sub ? `<span class="block text-[10px] text-slate-500 font-normal">${r.sub}</span>` : ''}</td>${cell('a')}<td class="p-3 text-center"><span class="text-[10px] ${who && !r.neutral ? `${r.lead === 'a' ? 'text-sky-400' : 'text-amber-400'} font-bold` : 'text-slate-400'}" data-compare-verdict="${r.lead}">${who ? `${escHtml(who)} ` : ''}${r.leadText}</span></td>${cell('b')}</tr>`;
        }).join('')}</tbody>`);
      put('[data-pcmp-count]', `${escHtml(a.name)} 面對 ${a.tbf} 位打者、${escHtml(b.name)} ${b.tbf} 位；打者少時差距不一定可靠。`);
      // Game by game on one shared scale, so the same height is the same walk rate on both sides.
      const st = [a, b].map(p => stab.by[p.name]).filter(s => s && s.apps.length), rates = st.map(s => Math.max(...s.apps.map(g => g.bb / g.bf)));
      const top = Math.max(0.2, teamWalk || 0, ...rates) * 1.02;
      put('[data-pcmp-walks]', !st.length ? '' : `<h3>逐場保送</h3><div class="fl-pcmp-games">${st.map(s => `<div><p class="fc-lab">${escHtml(s.name)}：${s.apps.length} 場保送 ${s.bb} 個</p>${walkGamesChart(s, teamWalk, top)}</div>`).join('')}</div>`);
      const side = host.querySelector('.rad-side');
      side.dataset.a = a.name; side.dataset.b = b.name;
      if (window.flPitchPair) window.flPitchPair(); // ui-charts.js: 每 10 個打者, 怎麼解決打者
    }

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
          advCard.innerHTML = '<div class="p-4 text-center text-slate-500 font-mono">尚無投手出賽紀錄</div>';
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
      const fmt = (value, format) => (value === null || value === undefined || !Number.isFinite(value) ? '無資料' : format(value));
      // G112 D4: per-3-outs rates are always computed once there is an out; under 6 outs the rate carries
      // the raw counts (n 出局、保送／失分 N).
      const PER3 = { bbPer3: ['bb', '保送'], rPer3: ['runs', '失分'] };
      // WO-28 G3 fix2 (LAYMAN_R2 §8-5): the mark sits on its own two lines under the value, so the table column stays narrow.
      const per3Mark = (p, key) => `${p.outs || 0} 出局<br>${PER3[key][1]} ${p[PER3[key][0]] || 0}`;
      const per3Html = (p, key, unit = '') => (p[key] === null || p[key] === undefined ? '無資料'
        : p[key].toFixed(2) + unit + (StatsCore.smallSample(p.outs) ? `<span class="block text-[10px] leading-tight text-amber-300/80 font-normal whitespace-nowrap" data-per3-small>${per3Mark(p, key)}</span>` : ''));

      // 檢查當前選取的投手是否存在
      let currentP = pList.find(p => p.name === selectedPitcherName);
      if (!currentP) {
        currentP = pList[0];
        selectedPitcherName = currentP.name;
      }
      // 投手可控表現 (WO-24 items 8 / 15, G112 §6): walks and strikeouts per batter faced with 95% ranges, and walks in runs
      // with the weights version in force. Extra-base hits allowed are not tracked (PO-125).
      const ctl = pitcherControllable(currentP);

      // 1. 填充投手選單
      const sel = document.getElementById('pitchingPlayerSelect');
      const badge = document.getElementById('pitcherSelectAvatarBadge');
      if (sel) {
        sel.innerHTML = pList.map(p => `
          <option value="${p.name}" ${p.name === selectedPitcherName ? 'selected' : ''}>
            #${NAME_TO_JERSEY[p.name] ?? ''} ${p.name} ${p.tracked ? '' : '（沒有逐筆紀錄）'}
          </option>
        `).join('');
      }
      if (badge && selectedPitcherName) {
        badge.innerHTML = renderAvatarElement(selectedPitcherName, 'w-9 h-9 sm:w-10 sm:h-10 text-sm ring-2 ring-teal-400 shadow');
      }

      // WO-28 item 13 (PO-122, D8): the error-key gate, counted on all games like scripts/data-gate.cjs; team defence from the
      // filtered games' defensive halves (shown only when READY).
      const gate = pitcherErrorGate(typeof window !== 'undefined' && Array.isArray(window.allGames) ? window.allGames : []);
      const fStart = document.getElementById('filterStartDate')?.value || '', fEnd = document.getElementById('filterEndDate')?.value || '';
      const team = gate.n > 0 ? StatsCore.defenseEfficiency((window.allGames || [])
        .filter(g => !(fStart && g.date < fStart) && !(fEnd && g.date > fEnd) && !g.excludedFromLogs && !(typeof isSimulatedGame === 'function' && isSimulatedGame(g)))
        .flatMap(g => (g.innings || []).filter(inn => !isInningOurBat(g.ourRole, inn.topBottom)).flatMap(inn => inn.defensiveEvents || []))) : null;
      const cardCtx = {list: pList, gate, team};
      renderPitcherAbilityCard(currentP, cardCtx); // WO-28 item 10: the fixed-scale pitcher card (bars, ranges, rank ranges)
      // 2. 投手總覽（B40）：一個主數字；其他數字在點開層（沒有逐筆守備事件時改為「資料不足」說明）
      if (heroCardsContainer && !currentP.tracked) {
        heroCardsContainer.innerHTML = `
          <div class="col-span-full p-6 text-center bg-slate-950/60 rounded-2xl border border-amber-800/50 space-y-2" data-pitching-no-data>
            <div class="text-base font-bold text-amber-300">${currentP.name} 沒有逐筆紀錄</div>
            <div class="text-xs text-slate-400">本期出賽 ${currentP.games} 場，但 ${currentP.untrackedHalves} 局防守都沒有記錄出局、保送或三振，還算不出保送率、三振率、被上壘率。可在「實況即時記分」記錄守備事件，或於「歷史賽事覆盤」編輯補登。</div>
          </div>
        `;
      } else if (heroCardsContainer) {
        heroCardsContainer.innerHTML = pitcherOverviewHtml(currentP, ctl, cardCtx);
      }

      // 3. 繪製出局型態分析圖 (Pitching Out Profile Chart)
      if (countEl) countEl.textContent = currentP.tracked
        ? `面對 ${currentP.tbf} 位打者｜投 ${currentP.ipDisplay} 局（${currentP.outs} 出局）`
        : `出賽 ${currentP.games} 場 ｜沒有逐筆紀錄`;
      if (goAoEl) {
        // G112 A13a/A13b: GO% = GO / (GO + FO) (StatsCore.goShare; DP not added). 60% and 47% match the old GO/AO
        // cut-offs of 1.5 and 0.9. WO-28 item 8 (RENAME_TABLE, D10): the labels only describe this period's outs.
        const styleText = currentP.goPct === null ? '還沒有紀錄' : currentP.goPct >= 0.60 ? '本期滾地出局較多' : currentP.goPct > 0.47 ? '滾地飛球差不多' : '本期飛球出局較多';
        goAoEl.innerHTML = `
          <span>出局型態：<b class="text-slate-100">${styleText}</b></span>
          <span>滾地加高飛出局 ${(currentP.go || 0) + (currentP.fo || 0)} 個，滾地占 <b class="text-slate-100">${fmt(currentP.goPct, v => (v * 100).toFixed(0) + '%')}</b></span>
        `;
      }

      const outCanvas = document.getElementById('pitcherOutProfileChart');
      if (!currentP.tracked && pitcherOutProfileChartInst) { pitcherOutProfileChartInst.destroy(); pitcherOutProfileChartInst = null; }
      if (currentP.tracked && outCanvas && outCanvas.getContext) {
        const ctx = outCanvas.getContext('2d');
        // WO-20 圖表段 DVZ-05/32/77 (P-3: no doughnut; style, not good or bad, so one neutral colour): one bar per way the
        // outs were made, the count and share at the bar end; a double play counts 2 outs (B29) and says so.
        const dvp = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', ink2: '#b4bcc8'};
        const outNames = ['內野滾地刺殺', '外野高飛接殺', '兩好球後界外三振', '揮空三振', '雙殺', '跑壘出局'];
        const outVals = [currentP.go, currentP.fo, currentP.k_foul, currentP.k_swing, currentP.dp * 2, currentP.runner_out].map(v => Number(v) || 0);
        const outTotal = outVals.reduce((t, v) => t + v, 0);
        const outPct = v => outTotal > 0 ? `${Math.round(v / outTotal * 100)}%` : '';
        outCanvas.dataset.flSummary = `共 ${outTotal} 個出局（雙殺算 2）：${outNames.map((n, i) => `${n} ${outVals[i]}`).join('、')}`;
        const outNote = document.getElementById('pitcherOutTotalNote') || (() => {
          const el = document.createElement('p'); el.id = 'pitcherOutTotalNote'; el.className = 'text-xs text-slate-400 mt-1';
          outCanvas.parentElement.after(el); return el;
        })();
        outNote.textContent = `共 ${outTotal} 個出局（雙殺算 2 個）`;
        const outTop = outVals.indexOf(Math.max(...outVals)), outTitle = document.getElementById('pitcherOutTitle');
        if (outTitle) outTitle.textContent = outTotal ? `${outTotal} 個出局，${outVals[outTop]} 個是${outNames[outTop]}` : '出局怎麼來的';
        pitcherOutProfileChartInst = upsertChart(pitcherOutProfileChartInst, ctx, {
          type: 'bar',
          data: {
            labels: outNames,
            datasets: [{ data: outVals, backgroundColor: dvp.neutral, borderWidth: 0, borderRadius: 4, barThickness: 8 }]
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { right: 64 } },
            scales: {
              x: { beginAtZero: true, display: false, suggestedMax: Math.max(1, ...outVals) },
              y: { grid: { display: false }, border: { display: false }, ticks: { color: dvp.ink2, font: { size: 12 } } }
            },
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: { label: c => c.dataIndex === 4 ? `${currentP.dp} 次、${c.raw} 個出局（${outPct(c.raw)}）` : `${c.raw} 個出局（${outPct(c.raw)}）` } },
              flBarEnd: { format: v => `${v}（${outPct(v)}）` }
            }
          }
        });
      }

      // 4. WO-28 item 10 (PO-115) removed the pitcher PR radar; WO-20 批 2 (R2 second correction, PO-117/116, R1/R3/R4)
      //    brings back a radar of actual values (four axes now) against the team average: 保送率 at 12 o'clock (emphasised),
      //    每局失分 and 場內被安打率 (both 「含守備」 in the tap layer, WO-57). PO-367: drawn from the first batter faced; one main pitcher alone is still drawn with 「目前只有一位投手」.
      const stab = pitcherStabilityAll();
      drawPitcherRadar(currentP, pList, stab);
      renderPitcherWalkGames(currentP, stab);
      // 5. 渲染全隊投手數據總表（item 11：預設依保送率由低到高；未滿門檻的投手排在後面、不寫名次）
      if (tbody) {
        const T = pitcherThresholds();
        const isRanked = p => p.tracked && !p.unknown && p.tbf >= T.rankTbf && !!p.fixedScale && p.fixedScale.metrics.bbRate.value !== null;
        const rankedRows = pList.filter(isRanked).sort((a, b) => a.fixedScale.metrics.bbRate.value - b.fixedScale.metrics.bbRate.value); // default sort: bbRate low to high
        const tableRows = [...rankedRows, ...pList.filter(p => !isRanked(p))];
        const DEF = '含守備';
        tbody.innerHTML = tableRows.map(p => {
          const isSelected = p.name === selectedPitcherName;
          return `
            <tr tabindex="0" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();const box=this.parentElement,i=[...box.children].indexOf(this);this.click();box.children[i]?.focus();}" class="hover:bg-slate-800/60 transition cursor-pointer ${isSelected ? 'bg-teal-950/20 border-l-4 border-teal-400' : ''} ${isRanked(p) ? '' : 'wo28p-unranked'}" onclick="selectPitcherRow(${jsArg(p.name)})" data-ranked="${isRanked(p) ? 1 : 0}">
              <td class="px-2 py-3 font-bold text-white flex items-center space-x-2.5">
                ${renderAvatarElement(p.name, 'w-9 h-9 text-xs ring-1 ring-teal-400/80')}
                <span>#${NAME_TO_JERSEY[p.name] ?? ''} ${p.name}</span>
              </td>
              <td class="px-2 py-3 text-center">${p.games}</td>
              <td class="px-2 py-3 text-center text-teal-300 font-bold" data-ip-cell>${p.tracked ? p.ipDisplay : '<span class="text-amber-300 text-xs" title="沒有逐筆守備事件">沒有逐筆紀錄</span>'}</td>
              <td class="px-2 py-3 text-center text-slate-400">${p.outs}</td>
              <td class="px-2 py-3 text-center text-slate-300">${p.tbf}</td>
              <td class="px-2 py-3 text-center font-bold text-emerald-400" title="保送率">${fmt(p.bbRate, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="px-2 py-3 text-center font-bold text-purple-300" title="被上壘率（${DEF}）" data-defense>${fmt(p.onBase, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="px-2 py-3 text-center text-amber-300 font-bold" title="平均每局保送">${per3Html(p, 'bbPer3')}</td>
              <td class="px-2 py-3 text-center text-sky-400 font-bold" title="場內出局比（${DEF}）" data-defense>${fmt(p.bipOutPct, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="px-2 py-3 text-center text-amber-400 font-bold" title="界外K占比（${DEF}）" data-defense data-fkr-cell>${p.k_total > 0 ? fmt(p.fkr, v => (v * 100).toFixed(1) + '%') : '<span class="text-slate-500 text-xs" title="還沒有三振">—</span>'}</td>
              <td class="px-2 py-3 text-center text-slate-300" title="三振">${p.k_total}</td>
              <td class="px-2 py-3 text-center text-slate-300" title="滾地出局占比（${DEF}）" data-defense>${fmt(p.goPct, v => (v * 100).toFixed(0) + '%')}</td>
              <td class="px-2 py-3 text-center text-slate-300" title="雙殺（${DEF}）" data-defense>${p.dp}</td>
              <td class="px-2 py-3 text-center text-rose-400 font-bold" title="登板期間每三出局失分（${DEF}與運氣）" data-defense>${per3Html(p, 'rPer3')}</td>
            </tr>
          `;
        }).join('');
      }

      // 6. 投手方針（item 8 / 12）：只描述數字的「觀察」句，帶投手代號與數字；不下判斷、不給守備建議。
      if (advCard && !currentP.tracked) {
        advCard.innerHTML = `<div class="p-3.5 rounded-xl border bg-slate-950/80 border-amber-800/50 text-amber-200 text-[11px] leading-relaxed" data-pitching-no-data>${currentP.name} 在此期間沒有逐筆紀錄。記錄守備事件（出局、保送、三振、失分）後會自動產生。</div>`;
      } else if (advCard) {
        const notes = [];
        if (currentP.untrackedHalves) notes.push({title: '部分場次未記錄守備事件', desc: `另有 ${currentP.untrackedHalves} 局防守沒有逐筆紀錄（出局、保送、三振），沒算進來。`});
        const bb3 = currentP.fixedScale && currentP.fixedScale.metrics.bbPer3;
        if (bb3 && bb3.value !== null) {
          const gap = bb3.teamAvg === null ? 0 : bb3.value - bb3.teamAvg; // PO-383: more or fewer, said from the numbers
          notes.push({
            title: `觀察：${currentP.name} 每 3 出局保送 ${bb3.value.toFixed(2)} 次，全隊投手平均 ${bb3.teamAvg === null ? '無資料' : bb3.teamAvg.toFixed(2) + ' 次'}${Math.abs(gap) >= 0.005 ? `；保送比全隊${gap > 0 ? '多' : '少'}` : ''}`,
            desc: bb3.insufficient ? `保送 ${currentP.bb} 次、${currentP.outs} 個出局。` : `保送 ${currentP.bb} 次、${currentP.outs} 個出局${bb3.range ? `；大約 ${bb3.range[0].toFixed(2)}～${bb3.range[1].toFixed(2)} 次` : ''}。`
          });
        } else {
          notes.push({title: `觀察：${currentP.name} 還沒有出局數可算`, desc: `保送 ${currentP.bb} 次、三振 ${currentP.k_total} 次。`});
        }

        // WO-23 item 2: no verdict is built on FKR (界外K占比 is description only).

        if (currentP.goPct !== null) {
          notes.push({
            title: `觀察：${currentP.name} 本期滾地出局 ${Math.round(currentP.goPct * 100)}%（${currentP.go}／${currentP.go + currentP.fo}）`,
            desc: `滾地出局 ${currentP.go} 次、高飛出局 ${currentP.fo} 次（雙殺另計 ${currentP.dp} 次）。只描述這段期間的出局。${(rest => rest > 0 ? `全部 ${currentP.outs} 個出局中，另外 ${rest} 個是三振、雙殺、跑壘出局等，不算在這個比例。` : '')((Number(currentP.outs) || 0) - (Number(currentP.go) || 0) - (Number(currentP.fo) || 0))}`
          });
        }

        advCard.innerHTML = notes.map(n => `
          <div class="p-3.5 rounded-xl border bg-slate-950/80 border-slate-800 text-slate-300" data-pitcher-note>
            <h4 class="text-xs font-black mb-1 text-teal-300">${n.title}</h4>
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


    // PO-340: 成績 and 賽事日誌 are sections of the page now; these two ids stay for code and links that open one of them.
    document.getElementById('tabSummaryBtn').addEventListener('click', () => window.uiSections?.show(document.getElementById('viewSummary').closest('section')));
    document.getElementById('tabLogsBtn').addEventListener('click', () => window.uiSections?.show(document.getElementById('overviewLogs')));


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
      ['bb', '保送'], ['sf', '高飛犧牲打'], ['k', '三振'], ['avg', '打擊率'], ['obp', '上壘率'], ['slg', '長打率'], ['ops', 'OPS'], ['ops_plus', '攻擊指數'],
      ['woba', 'wOBA'], ['iso', 'ISO'], ['babip', 'BABIP'], ['rc', 'RC'], ['rc3_idx', 'RC/3 指數（100＝隊平均）']
    ];
    function csvCell(p, key) {
      // A name starting with = + - @ would be read as a formula by Excel or Sheets; a leading ' keeps it text (V-59).
      if (key === 'name') return `"${String(p.name).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
      if (p[key] === null || p[key] === undefined || p[key] === '') return ''; // WO-22: no sample stays blank, not 0
      const v = Number(p[key]);
      if (!Number.isFinite(v)) return '';
      if (RATE_KEYS.includes(key)) return v.toFixed(3);
      if (key === 'rc') return v.toFixed(1);
      if (key === 'rc3_idx' || key === 'ops_plus') return String(Math.round(v)); // WO-31 R-M13: index only
      return String(v);
    }
    document.getElementById('exportCsvBtn').addEventListener('click', () => {
      const agg = getAggregatedStats(getFilteredLogs());
      const rows = [CSV_COLUMNS.map(([, label]) => label).join(',')]
        .concat(agg.players.map(p => CSV_COLUMNS.map(([key]) => csvCell(p, key)).join(',')));
      downloadFile('\uFEFF' + rows.join('\n') + '\n', 'text/csv;charset=utf-8;', `淡江航太系壘成績匯總_${getTaipeiDateString()}.csv`);
      showToast('已下載');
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


    
