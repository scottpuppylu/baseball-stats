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
        waitText: `資料累積中（從 ${mm} 月 ${dd} 日加了失誤鍵後開始算，目前 ${n} 場／需要 ${need} 場）`};
    }

    // PO-122 display: hits / walks / our errors, the error-run bounds and team defence, only when the gate is READY.
    // WAIT shows the one waiting line and no numbers (the same line everywhere on the page).
    function pitcherErrorSplitHtml(p, gate, team) {
      if (!gate || !gate.ready) return `<p class="wo28p-note" data-gate-wait>我方失誤：${gate ? gate.waitText : '資料累積中'}</p>`;
      const pct = v => (v === null || v === undefined ? '無資料' : (v * 100).toFixed(1) + '%');
      const s = p.onBaseSplit;
      const part = (label, x) => `<li>${label} ${x.count} 次（${pct(x.rate)}${x.ci95 ? `，大約 ${pct(x.ci95[0])}～${pct(x.ci95[1])}` : ''}）</li>`;
      const er = p.errorRuns || {min: 0, max: 0};
      const der = team && team.der !== null && team.der !== undefined
        ? `<li>全隊守備：打進場的球有 ${pct(team.der)} 變成出局${team.derCI95 ? `（大約 ${pct(team.derCI95[0])}～${pct(team.derCI95[1])}）` : ''}</li>` : '';
      return `<div data-gate-ready><p class="wo28p-sub">被上壘拆開看（含守備）</p><ul class="wo28p-list">
        ${s ? part('被安打', s.hits) + part('保送', s.walks) + part('我方失誤', s.errors) : ''}
        <li>失誤造成的失分：至少 ${er.min} 分、最多 ${er.max} 分</li>${der}</ul></div>`;
    }

    // Item 10 (PO-114/115, D4): one fixed-scale bar. WO-28 G3 (D-4 ⑤): one light band = the 95 % 「可能範圍」, the same
    // single band as the batter ability card (the 68 % band is gone); dashed line = the team average at its real position
    // (not an outside standard), dot = the pitcher. The band draws first, the dot last (CSS, 420 ms ÷ 1.75).
    // r.scaleText (D-4 ④): optional plain words for the two scale ends; default = the formatted end values.
    function pitcherBarHtml(r) {
      const pos = v => Math.max(0, Math.min(100, (v - r.lo) / (r.hi - r.lo) * 100));
      const band = (x, cls) => (x ? `<span class="${cls}" style="left:${pos(x[0]).toFixed(1)}%;width:${Math.max(0.8, pos(x[1]) - pos(x[0])).toFixed(1)}%"></span>` : '');
      const has = v => v !== null && v !== undefined && Number.isFinite(v);
      const aria = `${r.title} ${has(r.value) ? r.fmt(r.value) : '無資料'}${r.range ? `，大約 ${r.fmt(r.range[0])}～${r.fmt(r.range[1])}` : ''}${has(r.teamAvg) ? `，本隊平均 ${r.fmt(r.teamAvg)}` : ''}`;
      return `<div class="wo28p-bar" role="img" aria-label="${escHtml(aria)}" data-range="${r.range ? r.range.map(v => +v.toFixed(4)).join(',') : ''}">
          <span class="wo28p-track"></span>${band(r.range, 'wo28p-r95')}
          ${has(r.teamAvg) ? `<span class="wo28p-avg" style="left:${pos(r.teamAvg).toFixed(1)}%" data-team-avg="${+r.teamAvg.toFixed(4)}" title="本隊平均，非外部標準"></span>` : ''}
          ${has(r.value) ? `<span class="wo28p-dot" style="left:${pos(r.value).toFixed(1)}%"></span>` : ''}
        </div>
        <div class="wo28p-scale" aria-hidden="true"><span>${r.scaleText ? r.scaleText[0] : r.fmt(r.lo)}</span><span>${r.scaleText ? r.scaleText[1] : r.fmt(r.hi)}</span></div>`;
    }

    // PO-123: a rank is always a range 「第 a～b 名」; when it spans everyone the pitchers cannot be told apart yet.
    // WO-28 G3 (D-4 ②): when both ends are the same the range is one place, written 「第 a 名」 (not 「第 a～a 名」).
    function pitcherRankText(rank) {
      if (!rank) return '';
      const all = rank.rankLo <= 1 && rank.rankHi >= rank.n;
      const place = rank.rankLo === rank.rankHi ? `第 ${rank.rankLo} 名` : `第 ${rank.rankLo}～${rank.rankHi} 名`;
      // WO-28 G3 fix2 (LAYMAN_R2 §8-2/§9-2/門檻-2): 「9.1% 和 24.1% 都是第 1～2 名」 was not understood; a range that covers
      // every pitcher now says 先不排名 and why (the ranks themselves are unchanged).
      if (all && rank.n <= 1) return '主力只有 1 人，沒有人可比，先不排名';
      if (all) return `主力 ${rank.n} 人：先不排名（${rank.n === 2 ? '兩人' : '大家'}面對的打者還太少，名次範圍都是第 1～${rank.n} 名，分不出誰好）`;
      return `主力 ${rank.n} 人中 ${place}`;
    }

    function pitcherMetricRowHtml(r) {
      const has = v => v !== null && v !== undefined && Number.isFinite(v);
      // shortText = too few to show the rate (PO-114): only the counts line, no big number.
      // WO-20 G3 (D-DATAVIZ DVZ-70, PO-270): under each bar one line only (本隊平均); the 95% range, the rank and the note
      // open in the tap layer ([data-touch-detail], ui-comfort.js) - the same words as before, moved, not changed.
      const rangeText = r.range ? (r.big ? `真正的數字大概在 ${r.fmt(r.range[0])}～${r.fmt(r.range[1])} 之間（有 95% 把握；樣本少所以範圍寬）` : `大約 ${r.fmt(r.range[0])}～${r.fmt(r.range[1])}（有 95% 把握）`) : '';
      const body = r.shortText ? `<p class="wo28p-note">${r.shortText}</p>` : pitcherBarHtml(r);
      const avg = has(r.teamAvg) && !r.shortText ? `本隊平均 ${r.fmt(r.teamAvg)}` : '';
      const tap = r.shortText || r.noTap ? '' : [rangeText, r.rankLine || '', r.note || ''].filter(Boolean).join('。');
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
      return {early: sum(lines.slice(0, cut)), late: sum(lines.slice(cut)), games: lines.length};
    }

    function pitcherRankPlain(rank) { const t = pitcherRankText(rank); return rank && rank.rankLo < rank.rankHi && !/分不出先後|先不排名/.test(t) ? `${t}，和同範圍的人還分不出先後` : t; }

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
      const mainN = rankable.filter(x => x.tbf >= T.rankTbf).length;
      const shortN = rankable.filter(x => x.tbf < T.rankTbf).length;
      // WO-28 G3 (D-4 ③): the two thresholds stay (D10: 15 and 20); one line says what each one decides.
      const head = `<div class="wo28p-cardhead"><h3>${escHtml(p.name)} 投手卡</h3>
          <p>面對 ${p.tbf || 0} 位打者<span>主力投手 ${mainN} 人（面對滿 ${T.rankTbf} 位打者）${shortN ? `，另有 ${shortN} 位投手樣本不足` : ''}</span></p>
          <p class="wo28p-rule" data-pitcher-thresholds>面對滿 ${T.drawTbf} 位打者：畫長條、跟自己前後期比；滿 ${T.rankTbf} 位：才和隊友排名次。</p></div>`;
      // Under drawTbf: one line of counts, no bars (PO-114).
      if (!fs || fs.insufficient) {
        return `<div class="wo28p-card" data-pitcher-card data-tier="counts">${head}
          <p class="wo28p-note" data-pitcher-short>面對打者 ${p.tbf || 0} 人（未滿 ${T.drawTbf} 人，先不畫長條）：出賽 ${p.games || 0}、出局 ${p.outs || 0}、保送 ${p.bb || 0}、三振 ${p.k_total || 0}。</p></div>`;
      }
      const M = fs.metrics;
      const ranked = p.tbf >= T.rankTbf;
      const rankLine = key => (ranked ? pitcherRankPlain(M[key].rank) : `未滿 ${T.rankTbf} 位打者，先不排名`);
      const per3Short = (key, label, count) => (M[key].insufficient ? `出局數 ${p.outs || 0}（未滿 ${T.rateOuts} 個，先不畫長條）：${label} ${count} 次` : '');
      const sumOf = (rows, f) => rows.reduce((a, x) => a + (Number(f(x)) || 0), 0);
      const bipIn = x => (x.go || 0) + (x.fo || 0) + (x.dp || 0);
      const bipN = x => bipIn(x) + (x.hits || 0);
      const teamBipN = sumOf(rankable, bipN), teamGoFo = sumOf(rankable, x => (x.go || 0) + (x.fo || 0));
      const goFo = (p.go || 0) + (p.fo || 0);
      const goStyle = p.goPct === null ? '' : p.goPct >= 0.60 ? '本期滾地出局較多' : p.goPct > 0.47 ? '滾地飛球差不多' : '本期飛球出局較多';
      const rows = [
        // WO-20 G3 (D-DATAVIZ DVZ-71): 保送率 is shown once, as the overview's main number; its rank and range open in
        // that tile's tap layer (D-4 ①: still written once).
        {key: 'bbPer3', title: '平均每局保送', hint: '每 3 個出局', fmt: per3, lo: M.bbPer3.scaleLo, hi: M.bbPer3.scaleHi,
          value: M.bbPer3.value, range: M.bbPer3.range, teamAvg: M.bbPer3.teamAvg, shortText: per3Short('bbPer3', '保送', p.bb || 0)},
        {key: 'kRate', title: '三振率', hint: '三振 ÷ 面對打者', fmt: pct, lo: M.kRate.scaleLo, hi: M.kRate.scaleHi,
          value: M.kRate.value, range: M.kRate.range, teamAvg: M.kRate.teamAvg, rankLine: rankLine('kRate'),
          note: `三振 ${StatsCore.kSplitText(p.k_total, p.k_foul, p.k_swing)}`}
      ];
      const more = [
        {key: 'onBase', title: '被上壘率', hint: '含守備', fmt: pct, lo: M.onBase.scaleLo, hi: M.onBase.scaleHi,
          value: M.onBase.value, range: M.onBase.range, teamAvg: M.onBase.teamAvg},
        {key: 'bipOut', title: '打進場的球至少換到 1 個出局', hint: '雙殺只算 1 次・主要看守備', fmt: pct, lo: 0, hi: 1,
          value: p.bipOneOutPct, range: StatsCore.wilson(bipIn(p), bipN(p), 0.95),
          teamAvg: teamBipN > 0 ? sumOf(rankable, bipIn) / teamBipN : null, note: `打進場的球 ${bipN(p)} 顆，其中 ${bipIn(p)} 顆至少換到 1 個出局；雙殺 ${p.dp || 0} 次`},
        // WO-20 圖表段 批 7 (WO-33 ALGO-C16, CHART_PLAN): the dot is the shrunk value (pulled toward the team average,
        // StatsCore rPer3Shrunk; data layer unchanged); the card says so, and the raw value stays written beside it.
        (() => { const sh = M.rPer3.shrunk && Number.isFinite(M.rPer3.shrunk.value) ? M.rPer3.shrunk : null;
          return {key: 'rPer3', title: '登板期間每三出局失分', hint: '結果，含守備與運氣', fmt: runs3, lo: M.rPer3.scaleLo, hi: M.rPer3.scaleHi,
            value: sh ? sh.value : M.rPer3.value, valSuffix: sh ? '（拉向隊平均後）' : '', range: sh ? sh.range : M.rPer3.range, teamAvg: M.rPer3.teamAvg,
            note: sh && Number.isFinite(M.rPer3.value) ? `實際 ${runs3(M.rPer3.value)}` : '', shortText: per3Short('rPer3', '失分', p.runs || 0)}; })(),
        {key: 'goFo', title: '滾地／高飛', hint: `滾地出局 ${p.go || 0}、高飛出局 ${p.fo || 0}・只描述風格，不分好壞`, fmt: v => Math.round(v * 100) + '%', lo: 0, hi: 1,
          value: p.goPct, range: StatsCore.wilson(p.go || 0, goFo, 0.95),
          teamAvg: teamGoFo > 0 ? sumOf(rankable, x => x.go) / teamGoFo : null, note: goStyle ? `本期滾地出局 ${Math.round(p.goPct * 100)}%（${p.go || 0}／${goFo}）：${goStyle}` : ''}
      ];
      const half = pitcherHalfCounts(p);
      const trendLine = (key, label, fmt) => {
        const t = M[key].trend;
        if (!t || t.insufficient) return `<li>${label}：前期、後期各要面對滿 ${T.drawTbf} 位打者才比，目前 ${half.early}／${half.late} 位</li>`;
        return `<li>${label}：前期 ${fmt(t.early.value)}（${t.early.games} 場）→ 後期 ${fmt(t.late.value)}（${t.late.games} 場）${t.separated ? '；前後期範圍沒有重疊' : '；範圍重疊，還看不出變化'}</li>`;
      };
      return `<div class="wo28p-card" data-pitcher-card data-tier="${ranked ? 'ranked' : 'bars'}">${head}
          <dl class="wo28p-nums" data-pitcher-basic>${[['局數', p.ipDisplay], ['失分', p.runs || 0], ['保送', p.bb || 0], ['三振', p.k_total || 0],
            ['每三出局失分', Number.isFinite(p.rPer3) ? p.rPer3.toFixed(2) : '無資料'], ['被上壘率', Number.isFinite(p.onBase) ? (p.onBase * 100).toFixed(1) + '%' : '無資料']]
            .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
          <p class="wo28p-legend"><span class="wo28p-lg-dot"></span>本人 <span class="wo28p-lg-band"></span>淡色帶＝可能範圍 <span class="wo28p-lg-avg"></span>本隊平均，非外部標準</p>
          ${rows.map(pitcherMetricRowHtml).join('')}
          <details class="wo28p-more-box" data-pitcher-more><summary>看更多（多半受守備影響，不排名）<span aria-hidden="true">›</span></summary>
            ${more.map(pitcherMetricRowHtml).join('')}
            ${pitcherErrorSplitHtml(p, ctx && ctx.gate, ctx && ctx.team)}
          </details>
          <details class="wo28p-more-box" data-pitcher-work><summary>工作量<span aria-hidden="true">›</span></summary>
            <ul class="wo28p-list"><li>出賽 ${p.games || 0} 場</li><li>投 ${p.ipDisplay} 局（${p.outs || 0} 出局）</li><li>面對 ${p.tbf || 0} 位打者</li>
            ${p.untrackedHalves ? `<li>另有 ${p.untrackedHalves} 局防守沒有逐筆紀錄，沒算進來</li>` : ''}</ul>
          </details>
          <details class="wo28p-more-box" data-pitcher-trend><summary>跟自己比（前期／後期）<span aria-hidden="true">›</span></summary>
            <p class="wo28p-note">只跟自己比：把出賽照日期分成前後兩半，每半面對滿 ${T.drawTbf} 位打者就能比（和隊友排名次是另一個門檻：滿 ${T.rankTbf} 位）。</p>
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
        lo: 0, hi: bb ? bb.scaleHi : 1, value: bb ? bb.value : ctl.bbRate, range: bb ? bb.range : ctl.bbRange,
        teamAvg: bb && bb.teamAvg !== null ? bb.teamAvg : null, noTap: true};
      // WO-20 G3 (DVZ-71): the card no longer repeats 保送率, so its rank (D-4 ①: written once) and the small-sample
      // note (PO-123a: 20-39 BF) sit in this tile's detail layer, never on the surface.
      const rankLi = fs && !fs.insufficient && bb ? `<li data-pitcher-bb-rank>保送率名次：${(p.tbf || 0) >= T.rankTbf ? pitcherRankPlain(bb.rank) : `未滿 ${T.rankTbf} 位打者，先不排名`}${(p.tbf || 0) >= T.rankTbf && (p.tbf || 0) < T.solidBf ? `（樣本還不多：${p.tbf} 位打者）` : ''}</li>` : '';
      // The conversion, detail layer only: 借用 (MLB weights version) and 相對出局 (a walk compared with an out), not runs.
      const walkConv = ctl.walkRunsPerBf !== null && ctl.walkRunsPerBf !== undefined && ctl.bbRun !== null
        ? `<li data-walk-conv>保送換算值（借用、相對出局）：每位打者 ${ctl.walkRunsPerBf.toFixed(3)}（保送率 × ${ctl.bbRun.toFixed(3)}；借用大聯盟權重，是跟出局比的相對值，不是實際失分）</li>` : '';
      if (!fs || fs.insufficient) r.shortText = `面對打者 ${p.tbf || 0} 人（未滿 ${T.drawTbf} 人，先不畫長條）：保送 ${p.bb || 0}、三振 ${p.k_total || 0}。`;
      // WO-28 G3 (D-11, NUMBER_INVENTORY 183/200): the foul-strikeout share only from kSplitK strikeouts (StatsCore.kSplit
      // ratioEligible, data layer); below that only the counts are listed. Display only.
      const kNeed = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter && STATS_THRESHOLDS.batter.kSplitK) || 10;
      const fkrLine = p.kSplit && p.kSplit.ratioEligible ? `界外K占比 ${pct(p.fkr)}（只描述，不排名）`
        : `界外K占比：資料累積中（目前 ${p.k_total || 0}／需要 ${kNeed} 次三振），先只列次數`;
      const detail = `<ul class="wo28p-list">
          <li>保送率 ${pct(ctl.bbRate)}${about(ctl.bbRange)}</li>${rankLi}${walkConv}
          <li>三振率 ${pct(ctl.kRate)}${about(ctl.kRange)}</li>
          <li>三振 ${StatsCore.kSplitText(p.k_total, p.k_foul, p.k_swing)}</li>
          <li data-fkr-line>${fkrLine}</li>
          <li>被上壘率（含守備）${pct(p.onBase)}</li>
          <li>打進場的球換到的出局數（雙殺算 2 個出局）÷ 打進場的球：${p.bipOutPct === null ? '無資料' : (p.bipOutPct * 100).toFixed(1) + '%'}；打進場的球至少換到 1 個出局的比例（雙殺只算 1 次）：${pct(p.bipOneOutPct)}${p.bipOutPct !== null && p.bipOneOutPct !== null && !(p.dp > 0) ? '（本期沒有雙殺，所以兩個一樣）' : ''}；雙殺 ${p.dp || 0} 次</li>
          <li>平均每局保送 ${p.bbPer3 === null ? '無資料' : p.bbPer3.toFixed(2) + ' 次'}</li>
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
    // Every named pitcher (guests and 未知投手 left out, as in the pitcher table) plus the team totals: 連續保送 weighted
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
    const WALK_RUN_MIN = 5; // PO (12/19): the 連續保送 axis is drawn from 5 counted walks, with no 「樣本少」 mark; under 5 it stays empty
    // WO-20 批 2 (R2) + 12/19: four radar axes. 保送率 at 12 o'clock (emphasised), 連續保送 (lower is better: walks right
    // after a walk minus his usual walk rate, in percentage points), 三振率 (樣本少), 被安打率 (含守備, light).
    const PITCHER_RADAR_AXES = Object.freeze([
      {key: 'bb', label: '保送率', value: x => x.tbf > 0 ? (x.bb || 0) / x.tbf : null, lowerIsBetter: true, strong: true},
      {key: 'run', label: '連續保送', value: x => x.walkRun && x.walkRun.walks >= WALK_RUN_MIN ? x.walkRun.runValue : null,
        weight: x => (x.walkRun && x.walkRun.walks) || 0, lowerIsBetter: true, points: true},
      {key: 'k', label: ['三振率', '樣本少'], value: x => x.tbf > 0 ? (x.k_total || 0) / x.tbf : null, lowerIsBetter: false},
      {key: 'h', label: ['被安打率', '含守備'], value: x => x.tbf > 0 ? (x.hits || 0) / x.tbf : null, lowerIsBetter: true, light: true}
    ]);
    const pctText = v => v === null || v === undefined || !Number.isFinite(v) ? '無資料' : `${(v * 100).toFixed(1)}%`;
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
        return {axis, sc: R.axisScale(avg, P, H, vals(live))};
      });
      return {axes, main, T};
    }
    function pitcherRadarScaleHtml(model) {
      const pct = v => `${(Math.max(0, v) * 100).toFixed(1)}%`;
      const src = sc => sc.source.startsWith('pool') ? `面對滿 ${model.T.rankTbf} 位打者的 ${sc.n} 位投手`
        : sc.source.startsWith('history') ? `主力投手不到 5 位，改用歷年每人每季 ${sc.n} 筆`
        : `人數太少，改用目前最低到最高（${sc.n} 位）`;
      const rows = model.axes.map(({axis, sc}) => {
        const name = [].concat(axis.label)[0];
        if (!sc) return `<li>${name}：隊平均無資料</li>`;
        const out = axis.lowerIsBetter ? sc.lo : sc.hi, inner = axis.lowerIsBetter ? sc.hi : sc.lo;
        if (axis.points) return `<li>${name}：中間虛線圈＝隊平均 ${ppText(sc.avg)}，最外圈 ${ppText(out)}，圓心 ${ppText(inner)}（越低越往外）；兩端取自${src(sc)}；保送滿 ${WALK_RUN_MIN} 次才畫</li>`;
        // a symmetric end below 0 is not a real rate: say so instead of printing a negative percentage
        const end = (v, what) => v < 0 ? `${what}在 0% 以外（比率不會低於 0，沒有人到得了${what}）` : `${what} ${pct(v)}`;
        return `<li>${name}：中間虛線圈＝隊平均 ${pct(sc.avg)}，${end(out, '最外圈')}，${end(inner, '圓心')}${axis.lowerIsBetter ? '（越低越往外）' : ''}；兩端取自${src(sc)}</li>`;
      }).join('');
      return `<p class="mt-1 text-slate-400">每一軸都以隊平均為中間圈（含本人；保送率、三振率、被安打率依面對打者加權，連續保送依保送次數加權），往外、往內每一格一樣寬。</p><ul class="mt-1 space-y-0.5 text-slate-300" data-radar-scale>${rows}</ul>`;
    }
    // 連續保送 in the radar's tap layer: the count over the walks, the walk rate within 3 batters after a walk, and the
    // per-batter strips with the consecutive walks boxed.
    function walkRunDetailHtml(st) {
      if (!st || !st.bb) return '<p class="mt-2 text-slate-400" data-walk-run>連續保送：這段期間沒有保送。</p>';
      const near = st.nearN ? `${st.nearBb}／${st.nearN}＝${Math.round(st.nearBb / st.nearN * 100)}%` : '無資料';
      return `<div class="mt-2 space-y-1" data-walk-run>
          <p class="text-slate-200 font-bold">連續保送 ${st.consec}／${st.walks} 次${st.walks ? `（保送後再保送 ${Math.round(st.runRate * 100)}%，平常 ${Math.round(st.usual * 100)}%）` : ''}</p>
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
        <p class="fl-strip-key"><i class="fl-pa is-bb"></i>保送 <i class="fl-pa is-on"></i>安打／失誤上壘 <i class="fl-pa is-out"></i>出局 <i class="fl-pa is-bb is-run"></i>連續保送</p>`;
    }
    // WO-20 「逐場保送」 card (PITCHER_STABILITY.md §6 推薦一): one dot per game (walks ÷ batters, 95% range, size =
    // batters), his own and the team average lines; the number is 失控局 per 12 half-innings against the team; one fixed
    // line chosen by sample size (never 「很穩」). The existing 無保送半局比例 and 前後期比較 stay where they are.
    function walkSpreadLine(st, stab) {
      const apps = st.apps, k = apps.length;
      if (k < 4 || st.bf < 60) return '場數還少，起伏是手感還是運氣還分不出來';
      const disp = list => { const df = list.reduce((t, x) => t + x.apps.length - 1, 0);
        return df > 0 ? list.reduce((t, x) => t + StatsCore.walkChi2(x.apps.map(a => a.bb), x.apps.map(a => a.bf)), 0) / df : null; };
      const own = disp([st]), others = Object.values(stab.by).filter(x => x.name !== st.name && x.apps.length >= 2);
      const team = disp(others);
      const bigger = own !== null && own > (team === null ? 1 : Math.max(team, 1));
      if (k >= 8) {
        const chance = StatsCore.pullAwareChance(apps.map(a => a.plan), apps.map(a => a.bb), apps.map(a => a.bf));
        if (chance !== null && chance < 0.05) return '有幾場明顯失控';
        return bigger ? '起伏比隊上其他人大' : '起伏和隊上其他人差不多';
      }
      return bigger ? '起伏比隊上其他人大（還在累積）' : '起伏和隊上其他人差不多（還在累積）';
    }
    function walkGamesSvg(st, teamRate) {
      const apps = st.apps, W = 360, H = 196, L = 34, Rt = 14, T = 12, B = 150;
      const md = d => String(d || '').slice(5).replace('-', '/');
      const wil = a => (StatsCore.wilson ? StatsCore.wilson(a.bb, a.bf) : null);
      const tops = apps.map(a => { const w = wil(a); return w ? w[1] : a.bb / a.bf; });
      const yMax = Math.min(1, Math.max(0.5, Math.ceil(Math.max(...tops, teamRate || 0) * 4) / 4));
      const y = v => B - (v / yMax) * (B - T);
      const x0 = L + 18, x1 = W - Rt - 18;
      const x = i => apps.length > 1 ? x0 + i * (x1 - x0) / (apps.length - 1) : (L + W - Rt) / 2;
      const maxBf = Math.max(...apps.map(a => a.bf));
      const grid = [0, yMax / 2, yMax].map(v => `<line class="fl-wg-grid" x1="${L}" x2="${W - Rt}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="fl-wg-tick" x="${L - 4}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${Math.round(v * 100)}%</text>`).join('');
      const own = st.bf ? st.bb / st.bf : null;
      const line = (v, cls, label, anchor) => v === null ? '' : `<line class="${cls}" x1="${L}" x2="${W - Rt}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="${cls}-t" x="${anchor === 'start' ? L + 2 : W - Rt}" y="${(y(v) - 4).toFixed(1)}" text-anchor="${anchor}">${label} ${Math.round(v * 100)}%</text>`;
      const sameDay = {}; apps.forEach(a => { sameDay[a.date] = (sameDay[a.date] || 0) + 1; });
      const nth = {};
      const dots = apps.map((a, i) => {
        const v = a.bb / a.bf, w = wil(a), r = 3.5 + 6.5 * Math.sqrt(a.bf / maxBf), cx = x(i).toFixed(1);
        const n = sameDay[a.date] > 1 ? '①②③④'.charAt((nth[a.date] = (nth[a.date] || 0) + 1) - 1) : '';
        return `${w ? `<line class="fl-wg-range" x1="${cx}" x2="${cx}" y1="${y(Math.min(yMax, w[1])).toFixed(1)}" y2="${y(Math.max(0, w[0])).toFixed(1)}"/>` : ''}
          <circle class="fl-wg-dot" cx="${cx}" cy="${y(v).toFixed(1)}" r="${r.toFixed(1)}"><title>${md(a.date)} 保送 ${a.bb}／打者 ${a.bf}</title></circle>
          <text class="fl-wg-val" x="${cx}" y="${B + 16}" text-anchor="middle">${a.bb}／${a.bf}</text>
          <text class="fl-wg-date" x="${cx}" y="${B + 31}" text-anchor="middle">${md(a.date)}${n}</text>`;
      }).join('');
      const ownHigher = own !== null && teamRate !== null && own >= teamRate;
      return `<svg class="fl-wg" viewBox="0 0 ${W} ${H}" role="img" aria-label="逐場保送率：${apps.map(a => `${md(a.date)} ${a.bb}／${a.bf}`).join('、')}；自己平均 ${own === null ? '無資料' : Math.round(own * 100) + '%'}，隊平均 ${teamRate === null ? '無資料' : Math.round(teamRate * 100) + '%'}">
        ${grid}${line(teamRate, 'fl-wg-team', '隊平均', ownHigher ? 'end' : 'start')}${line(own, 'fl-wg-own', '自己', ownHigher ? 'start' : 'end')}${dots}</svg>`;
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
            <span class="fl-wg-num" data-wild-per12><b>${f1(per12)}</b> 失控局／每 12 個半局<span class="fl-wg-vs">隊平均 ${f1(stab.team.wildPer12)}</span></span>
          </div>
          ${walkGamesSvg(st, tf ? tb / tf : null)}
          <p class="fl-wg-line" data-walk-line>${walkSpreadLine(st, stab)}</p>
          <details class="radar-raw text-[11px] text-slate-400 leading-relaxed" data-walk-more><summary class="cursor-pointer text-sky-300 font-bold">看每一場逐打者 ›</summary>
            ${walkStripsHtml(st)}
            <p class="mt-2 text-slate-200 font-bold">失控局 ${st.wild.length} 次（投了 ${st.halves} 個半局）</p>${wildList}
            <p class="mt-1 text-slate-400">失控局＝同一個半局裡，這位投手送出 3 個以上保送。</p>
            <p class="mt-1 text-slate-400">連續保送 ${st.consec}／${st.walks} 次（保送後下一位又保送或直接換投；保送後半局或比賽結束的那次不列入）</p>
            <p class="mt-1 text-slate-400">點上下的細線是 95% 可能範圍：面對的打者越少，線越長。</p>
          </details></div>`;
    }
    function drawPitcherRadar(p, pList, stab) {
      const canvas = document.getElementById('pitcherRadarChart');
      const card = canvas && canvas.closest('.lg\\:col-span-6');
      const R = window.flRadarScale;
      if (pitcherRadarChartInst) { pitcherRadarChartInst.destroy(); pitcherRadarChartInst = null; }
      const T = pitcherThresholds();
      const show = !!(canvas && card && R && p && p.tracked && !p.unknown && (p.tbf || 0) >= T.rankTbf);
      if (card) { card.classList.toggle('wo28p-radar-off', !show); card.parentElement?.classList.toggle('wo28p-no-radar', !show); }
      if (!show) return;
      const model = pitcherRadarModel(pList, stab);
      const data = model.axes.map(({axis, sc}) => R.radius(axis.value(p), sc, axis.lowerIsBetter));
      const st = p.walkRun;
      // 連續保送 vertex: 「保送後再保送 X%（平常 Y%）」; under 5 counted walks the axis stays empty (no point, no text)
      const text = axis => axis.points ? (axis.value(p) === null ? '' : `保送後再保送 ${Math.round(st.runRate * 100)}%\n（平常 ${Math.round(st.usual * 100)}%）`) : pctText(axis.value(p));
      const c = window.flDataViz ? flDataViz.colors() : {neutral: '#c9d1dc', avg: '#8e98a6', ink: '#e8ebf0', ink2: '#b4bcc8', ink3: '#8e98a6'};
      const note = document.getElementById('pitcherRadarNote');
      if (note) note.textContent = model.main.length <= 1 ? '目前只有一位投手，虛線圈＝隊平均' : '虛線圈＝隊平均，越外圈越好';
      canvas.setAttribute('aria-label', `${p.name} 投手四項雷達：${model.axes.map(({axis}) => `${[].concat(axis.label)[0]} ${text(axis) || `保送未滿 ${WALK_RUN_MIN} 次，不畫`}`).join('、')}；虛線圈是隊平均`);
      radarScaleBox(canvas, pitcherRadarScaleHtml(model) + walkRunDetailHtml(st));
      const idx = k => PITCHER_RADAR_AXES.findIndex(a => a[k]);
      pitcherRadarChartInst = upsertChart(pitcherRadarChartInst, canvas.getContext('2d'), {
        type: 'radar',
        data: {
          labels: PITCHER_RADAR_AXES.map(a => a.label),
          datasets: [{
            label: `${p.name} 實際數字`, data,
            valueTexts: model.axes.map(({axis}) => text(axis)),
            backgroundColor: 'rgba(201, 209, 220, 0.10)', borderColor: c.neutral, pointBackgroundColor: c.neutral,
            pointRadius: ctx2 => ctx2.dataIndex === 0 ? 6 : 3, borderWidth: 2, spanGaps: true
          }, radarAvgRing(c)].map((d, i) => i === 1 ? Object.assign(d, {data: PITCHER_RADAR_AXES.map(() => 50)}) : d)
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          scales: { r: Object.assign(radarScaleOpts(c, data), { pointLabels: {
            color: ctx2 => ctx2.index === idx('strong') ? (c.ink || '#e8ebf0') : ctx2.index === idx('light') ? (c.ink3 || '#8e98a6') : (c.ink2 || '#b4bcc8'),
            font: ctx2 => ({size: ctx2.index === 0 ? 13 : 11, weight: ctx2.index === 0 ? '800' : '600'}) } }) },
          layout: { padding: { bottom: 20 } },
          plugins: { legend: { display: false }, tooltip: { enabled: false } }
        },
        plugins: [radarPrLabelPlugin]
      });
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
      // G112 D4: per-3-outs rates are always computed once there is an out; under 6 outs the rate keeps a
      // 「樣本少」 mark with the raw counts (n 出局、保送／失分 N).
      const PER3 = { bbPer3: ['bb', '保送'], rPer3: ['runs', '失分'] };
      // WO-28 G3 fix2 (LAYMAN_R2 §8-5): the mark sits on its own two lines under the value, so the table column stays narrow.
      const per3Mark = (p, key) => `樣本少<br>${p.outs || 0} 出局<br>${PER3[key][1]} ${p[PER3[key][0]] || 0}`;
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
            #${NAME_TO_JERSEY[p.name] ?? ''} ${p.name} ${p.tracked ? `（面對 ${p.tbf} 位打者）` : '(資料不足)'}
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
      const team = gate.ready ? StatsCore.defenseEfficiency((window.allGames || [])
        .filter(g => !(fStart && g.date < fStart) && !(fEnd && g.date > fEnd) && !g.excludedFromLogs && !(typeof isSimulatedGame === 'function' && isSimulatedGame(g)))
        .flatMap(g => (g.innings || []).filter(inn => !isInningOurBat(g.ourRole, inn.topBottom)).flatMap(inn => inn.defensiveEvents || []))) : null;
      const cardCtx = {list: pList, gate, team};
      renderPitcherAbilityCard(currentP, cardCtx); // WO-28 item 10: the fixed-scale pitcher card (bars, ranges, rank ranges)
      // 2. 投手總覽（B40）：一個主數字；其他數字在點開層（沒有逐筆守備事件時改為「資料不足」說明）
      const untrackedNote = currentP.untrackedHalves
        ? `另有 ${currentP.untrackedHalves} 局防守沒有逐筆紀錄（出局、保送、三振），沒算進來。` : '';
      if (heroCardsContainer && !currentP.tracked) {
        heroCardsContainer.innerHTML = `
          <div class="col-span-full p-6 text-center bg-slate-950/60 rounded-2xl border border-amber-800/50 space-y-2" data-pitching-no-data>
            <div class="text-base font-bold text-amber-300">資料不足：${currentP.name} 沒有逐筆守備事件</div>
            <div class="text-xs text-slate-400">本期出賽 ${currentP.games} 場，但 ${currentP.untrackedHalves} 局防守都沒有記錄出局、保送或三振，還算不出保送率、三振率、被上壘率。可在「實況即時記分」記錄守備事件，或於「歷史賽事覆盤」編輯補登。</div>
          </div>
        `;
      } else if (heroCardsContainer) {
        heroCardsContainer.innerHTML = pitcherOverviewHtml(currentP, ctl, cardCtx)
          + (untrackedNote ? `<p class="col-span-full text-[11px] text-amber-300/90" data-pitching-untracked>${untrackedNote}</p>` : '');
      }

      // 3. 繪製出局型態分析圖 (Pitching Out Profile Chart)
      if (countEl) countEl.textContent = currentP.tracked
        ? `面對 ${currentP.tbf} 位打者｜投 ${currentP.ipDisplay} 局（${currentP.outs} 出局）`
        : `出賽 ${currentP.games} 場 | 資料不足（未記錄守備事件）`;
      if (goAoEl) {
        // G112 A13a/A13b: GO% = GO / (GO + FO) (StatsCore.goShare; DP not added). 60% and 47% match the old GO/AO
        // cut-offs of 1.5 and 0.9. WO-28 item 8 (RENAME_TABLE, D10): the labels only describe this period's outs.
        const styleText = currentP.goPct === null ? '資料不足' : currentP.goPct >= 0.60 ? '本期滾地出局較多' : currentP.goPct > 0.47 ? '滾地飛球差不多' : '本期飛球出局較多';
        goAoEl.innerHTML = `
          <span>出局型態：<b class="text-slate-100">${styleText}</b></span>
          <span>滾地出局占比：<b class="text-slate-100">${fmt(currentP.goPct, v => (v * 100).toFixed(0) + '%')}</b>（只描述風格，不分好壞）</span>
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
        pitcherOutProfileChartInst = upsertChart(pitcherOutProfileChartInst, ctx, {
          type: 'bar',
          data: {
            labels: outNames,
            datasets: [{ data: outVals, backgroundColor: dvp.neutral, borderWidth: 0, borderRadius: 4, barThickness: 14 }]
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
      //    brings back a 3-axis radar of actual values against the team average: 保送率 at 12 o'clock (emphasised),
      //    三振率 (「樣本少」: 4–6 strikeouts each), 被安打率 (「含守備」, light). A pitcher under the ranking batters-faced
      //    threshold gets no radar; one main pitcher alone is still drawn with 「目前只有一位投手」.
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
          const rank = isRanked(p) ? p.fixedScale.metrics.bbRate.rank : null;
          return `
            <tr class="hover:bg-slate-800/60 transition cursor-pointer ${isSelected ? 'bg-teal-950/20 border-l-4 border-teal-400' : ''} ${isRanked(p) ? '' : 'wo28p-unranked'}" onclick="selectPitcherRow(${jsArg(p.name)})" data-ranked="${isRanked(p) ? 1 : 0}">
              <td class="px-2 py-3 font-bold text-white flex items-center space-x-2.5">
                ${renderAvatarElement(p.name, 'w-9 h-9 text-xs ring-1 ring-teal-400/80')}
                <span>#${NAME_TO_JERSEY[p.name] ?? ''} ${p.name}${rank ? `<small class="block text-[10px] font-normal text-slate-400" data-rank-text>保送率 <span class="wo28p-nowrap">${rank.rankLo === rank.rankHi ? `第 ${rank.rankLo} 名` : rank.rankLo <= 1 && rank.rankHi >= rank.n ? '先不排名</span><span class="wo28p-nowrap">（還分不出誰好）' : `第 ${rank.rankLo}～${rank.rankHi} 名</span><span class="wo28p-nowrap">（還分不出先後）`}</span></small>` : ''}</span>
              </td>
              <td class="px-2 py-3 text-center">${p.games}</td>
              <td class="px-2 py-3 text-center text-teal-300 font-bold" data-ip-cell>${p.tracked ? p.ipDisplay : '<span class="text-amber-300 text-xs" title="沒有逐筆守備事件">資料不足</span>'}</td>
              <td class="px-2 py-3 text-center text-slate-400">${p.outs}</td>
              <td class="px-2 py-3 text-center text-slate-300">${p.tbf}</td>
              <td class="px-2 py-3 text-center font-bold text-emerald-400" title="保送率">${fmt(p.bbRate, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="px-2 py-3 text-center font-bold text-purple-300" title="被上壘率（${DEF}）" data-defense>${fmt(p.onBase, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="px-2 py-3 text-center text-amber-300 font-bold" title="平均每局保送">${per3Html(p, 'bbPer3')}</td>
              <td class="px-2 py-3 text-center text-sky-400 font-bold" title="場內出局比（${DEF}）" data-defense>${fmt(p.bipOutPct, v => (v * 100).toFixed(1) + '%')}</td>
              <td class="px-2 py-3 text-center text-amber-400 font-bold" title="界外K占比（${DEF}）" data-defense data-fkr-cell>${p.kSplit && p.kSplit.ratioEligible ? fmt(p.fkr, v => (v * 100).toFixed(1) + '%') : '<span class="text-slate-500 text-xs" title="三振次數還不夠，先只列次數（三振欄）">—</span>'}</td>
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
        advCard.innerHTML = `<div class="p-3.5 rounded-xl border bg-slate-950/80 border-amber-800/50 text-amber-200 text-[11px] leading-relaxed" data-pitching-no-data>資料不足：${currentP.name} 在此期間沒有逐筆守備事件，還沒有可以描述的數字。記錄守備事件（出局、保送、三振、失分）後會自動產生。</div>`;
      } else if (advCard) {
        const notes = [];
        if (untrackedNote) notes.push({title: '部分場次未記錄守備事件', desc: untrackedNote});
        const bb3 = currentP.fixedScale && currentP.fixedScale.metrics.bbPer3;
        if (bb3 && !bb3.insufficient && bb3.value !== null) {
          // FIXED_COMMENTS B: 「保送比全隊多」 only when the whole range lies above the team average.
          const above = !!bb3.range && bb3.teamAvg !== null && bb3.range[0] > bb3.teamAvg;
          notes.push({
            title: `觀察：${currentP.name} 每 3 出局保送 ${bb3.value.toFixed(2)} 次，全隊投手平均 ${bb3.teamAvg === null ? '無資料' : bb3.teamAvg.toFixed(2) + ' 次'}${above ? '；保送比全隊多' : ''}`,
            desc: `保送 ${currentP.bb} 次、${currentP.outs} 個出局${bb3.range ? `；大約 ${bb3.range[0].toFixed(2)}～${bb3.range[1].toFixed(2)} 次` : ''}。${above ? '' : '範圍和全隊平均重疊，還看不出比全隊多或少。'}`
          });
        } else {
          notes.push({title: `觀察：${currentP.name} 出局數 ${currentP.outs}，未滿 ${pitcherThresholds().rateOuts} 個`, desc: `先只列次數：保送 ${currentP.bb} 次、三振 ${currentP.k_total} 次。`});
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
      if (['ops_plus', 'rc'].includes(key)) return v.toFixed(1);
      if (key === 'rc3_idx') return String(Math.round(v)); // WO-31 R-M13: index only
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


    
