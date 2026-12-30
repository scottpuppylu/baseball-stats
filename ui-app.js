// ui-app.js — app shell: the home page (the landing page), the 版本紀錄 page, the team logo as a home button,
// back-button navigation between pages, and touch-friendly chart points. Presentation only: it reads the site's
// statistics through the same functions the pages use and never writes data or replaces a handler.
(function () {
  'use strict';
  const nav = document.getElementById('mainNavigation');
  const main = document.querySelector('#appWorkspace main');
  if (!nav || !main || !window.siteHooks || typeof window.switchMainTab !== 'function') return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  // The classes the site's own switch gives its buttons (team-records.js uses the same pair).
  const ACTIVE = 'tab-active text-xs px-3 py-1.5 rounded-lg border font-bold transition flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0';
  const INACTIVE = 'text-slate-400 hover:text-slate-200 text-xs px-3 py-1.5 rounded-lg border border-transparent font-medium transition flex items-center gap-1.5 whitespace-nowrap shrink-0';

  // A page this layer owns: its own button and panel. The site's switch hides every page for an id it does not know;
  // the hook then shows this one. Hidden, a page keeps no markup (the page HTML has a size budget), and re-renders when shown.
  function addPage(key, label, icon, render) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `btnTab${key}`;
    button.className = INACTIVE;
    button.innerHTML = `${icon}<span>${label}</span>`;
    button.addEventListener('click', () => switchMainTab(`tab${key}`));
    nav.append(button); // ui-comfort.js puts it in its group
    const panel = document.createElement('div');
    panel.id = `panel${key}`;
    panel.className = 'hidden space-y-6';
    main.append(panel);
    window.siteHooks.after('switchMainTab', 'ui-app', tabId => {
      const on = tabId === `tab${key}`;
      panel.classList.toggle('hidden', !on);
      button.className = on ? ACTIVE : INACTIVE;
      if (on) render(panel); else if (panel.firstChild) panel.innerHTML = '';
    });
    window.siteHooks.after('renderAll', 'ui-app', () => { if (!panel.classList.contains('hidden')) render(panel); });
    return {button, panel};
  }
  const svg = path => `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

  // ---------- Home ----------
  const fmt3 = v => (Number.isFinite(v) ? v.toFixed(3).replace(/^0(?=\.)/, '') : '—');
  function dateRangeText() {
    const start = document.getElementById('filterStartDate')?.value, end = document.getElementById('filterEndDate')?.value;
    return start || end ? `${start || '不限'} ～ ${end || '不限'}` : '全部日期';
  }
  const shortDate = d => esc(String(d || '').slice(5).replace('-', '/'));
  function gameCard(game) {
    // C14: a runner out is not a plate appearance (same count as the stats pages).
    const isRunnerOut = pa => (typeof isRunnerOutPlay === 'function' ? isRunnerOutPlay(pa) : !!(pa && (pa.isRunnerOut === true || pa.result === 'OUT' || pa.result === 'RUNNER_OUT')));
    const pa = (game.innings || []).reduce((n, inn) => n + (inn.plateAppearances || []).filter(x => !isRunnerOut(x)).length, 0);
    const recorded = typeof isGameScoreRecorded === 'function' ? isGameScoreRecorded(game) : !!game.finalScore;
    const us = Number(game.finalScore?.us) || 0, opp = Number(game.finalScore?.opp) || 0; // stored text "10" still compares as 10 (V-40)
    const result = !recorded ? '<span class="fl-tag">未記比分</span>'
      : `<span class="fl-score ${us > opp ? 'is-win' : us < opp ? 'is-loss' : ''}">${us}<i>:</i>${opp}</span>`;
    return `<button type="button" class="fl-card" data-game="${esc(game.id)}"><span class="fl-card-date">${[shortDate(game.date), window.teamInsights?.dayNumber?.(game)].filter(Boolean).join('・')}</span>
      <span class="fl-card-title">vs ${esc(game.opponent || '對手')}</span>${result}<span class="fl-card-meta">${pa} 打席・查看覆盤 ›</span></button>`;
  }
  function leaderCard(label, leaders, value) {
    // C15/G15: players tied on the shown value share the title; nobody leads with 0 HR.
    const player = leaders && leaders[0];
    if (player && leaders.length > 1) return `<div class="fl-card fl-leader"><span class="fl-card-date">${label}</span>
      <span class="fl-card-value">${esc(value)}</span><span class="fl-card-meta">${leaders.length} 人並列</span></div>`;
    if (!player) return `<div class="fl-card is-empty"><span class="fl-card-date">${label}</span><span class="fl-card-meta">尚無符合條件的球員</span></div>`;
    const jersey = typeof NAME_TO_JERSEY !== 'undefined' && NAME_TO_JERSEY[player.name] != null ? `#${NAME_TO_JERSEY[player.name]} ` : '';
    const avatar = typeof renderAvatarElement === 'function' ? renderAvatarElement(player.name, 'fl-card-avatar text-2xl') : '';
    return `<button type="button" class="fl-card fl-leader" data-player="${esc(player.name)}">${avatar}<span class="fl-card-date">${label}</span>
      <span class="fl-card-value">${esc(value)}</span><span class="fl-card-meta">${esc(jersey + player.name)}・個人檔案 ›</span></button>`;
  }
  function homeTrend(games, key, label) {
    if (!games || games.length < 2) return '';
    let total = 0;
    const vals = games.map(g => key === 'pa' ? (total += Number(g.stats.pa) || 0) : Number(g.toDate[key]) || 0);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1, W = 100, H = 22;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1) * W).toFixed(1)},${(H - 3 - (v - lo) / span * (H - 6)).toFixed(1)}`);
    const last = pts[pts.length - 1].split(',');
    const f = v => key === 'pa' ? String(v) : fmt3(v);
    return `<svg class="fl-home-trend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label}逐場累計走勢，共 ${games.length} 場，第一場後 ${f(vals[0])}"><polyline points="${pts.join(' ')}" fill="none" stroke="var(--fl-d-neutral, #c9d1dc)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.4" fill="var(--fl-d-neutral, #c9d1dc)" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function renderHome(panel) {
    let agg = null;
    try { agg = getAnalysisAgg(); } catch (error) { agg = null; }
    const players = agg ? agg.players : [];
    const minPa = typeof rateQualifyingPa === 'function' ? rateQualifyingPa(players) : 0;
    const anyFull = players.some(p => p.pa >= minPa), qualified = players.filter(p => p.pa >= (anyFull ? minPa : 1)); // WO-47 (PO-383): nobody at the bar -> the best of everyone
    const top = (list, key) => [...list].sort((a, b) => (b[key] || 0) - (a[key] || 0))[0];
    // Same-day games by start time, the same order as 覆盤's game list.
    const games = [...(window.allGames || [])].sort((a, b) => -StatsCore.compareGames(a, b));
    const live = window.activeGame && window.activeGame.status !== 'finished';
    const latest = games[0];
    const version = (window.CHANGELOG && window.CHANGELOG[0]) || null;
    // WO-20 圖表段 DVZ-15 (PO-267 keeps home's layout; PO-270/274): a quiet line under each team number — the running
    // value game by game (打席: the running total), oldest to newest, no axis. The game-log sum can differ a little from
    // the season number above it (rows without a game id), so the label names only the first point, never a second total.
    let teamRun = [];
    try { teamRun = agg && window.teamInsights ? window.teamInsights.teamGames(new Set(agg.players.map(p => p.name))) : []; } catch (error) { teamRun = []; }
    // Only when the game-by-game rows cover the season numbers (≥ 90% of the plate appearances): season-summary rows have
    // no games, and a line drawn from a small part of the data would not be the number above it.
    const runPa = teamRun.reduce((a, g) => a + (Number(g.stats.pa) || 0), 0);
    if (!agg || !(runPa >= 0.9 * agg.totalPa)) teamRun = [];
    const telemetry = agg ? [
      // PO-264: words only on screen, no English abbreviations (WO-20 G3).
      ['打擊率', fmt3(agg.teamAvg), homeTrend(teamRun, 'avg', '打擊率')], ['上壘率', fmt3(agg.teamObp), homeTrend(teamRun, 'obp', '上壘率')],
      ['整體攻擊', fmt3(agg.teamOps), homeTrend(teamRun, 'ops', '整體攻擊')], ['打席', String(agg.totalPa), homeTrend(teamRun, 'pa', '打席')]
    ] : [];
    const lead = (list, key, digits, positiveOnly) => (typeof summaryLeaders === 'function' ? summaryLeaders(list, p => p[key], digits, positiveOnly) : [top(list, key)].filter(Boolean));
    const avgL = lead(qualified, 'avg', 3), hrL = lead(players, 'hr', 0, true), wrcL = lead(qualified, 'ops_plus', 0);
    const avg = avgL[0], hr = hrL[0], wrc = wrcL[0];
    panel.innerHTML = `<div class="fl-home">
      <div class="fl-hero">
        <div class="fl-hero-inner">
          <p class="fl-eyebrow">淡江大學航太系・壘球隊</p>
          <h1 class="fl-hero-title">淡江航太系壘</h1>
          <p class="fl-hero-sub">${games.length ? `${latest ? `最近一場 <button type="button" class="fl-hero-latest" data-game="${esc(latest.id)}">${shortDate(latest.date)} vs ${esc(latest.opponent || '對手')}</button>` : ''}` : '從第一場比賽開始記錄。'}</p>
          <div class="fl-hero-cta">
            <button type="button" class="fl-cta" data-go="Scorebook">${live ? '繼續進行中的比賽' : '開始比賽場記'}</button>
            <button type="button" class="fl-more-link" data-go="player">查個人成績 ›</button>
          </div>
        </div>
        ${telemetry.length ? `<dl class="fl-telemetry" aria-label="全隊成績（${esc(dateRangeText())}）">${telemetry.map(([zh, v, line]) => `<div><dt>${zh}</dt><dd>${esc(v)}</dd>${line || ''}</div>`).join('')}</dl>` : ''}
      </div>
      <div class="fl-band">
        <div class="fl-band-head"><h2>近期比賽</h2><p>每一場的逐打席紀錄、<span class="fl-nb">比分（我隊：對手）與擊球落點。</span></p><button type="button" class="fl-more-link" data-go="Scorebook" data-sub="review">查看全部賽事 ›</button></div>
        <div class="fl-rail">${games.slice(0, 6).map(gameCard).join('') || `<p class="fl-empty">${window.flFirstLoad ? '資料載入中…' : '還沒有比賽紀錄，從「比賽場記」開始第一場。'}</p>`}</div>
      </div>
      <div class="fl-band">
        <div class="fl-band-head"><h2>區間焦點</h2><p>${esc(dateRangeText())}・${anyFull ? `<span class="fl-nb">打擊率與攻擊指數要滿 ${minPa} 打席才列入，</span>` : ''}<span class="fl-nb">攻擊指數隊平均為 100。</span></p><button type="button" class="fl-more-link" data-go="Leaderboard">完整排行榜 ›</button></div>
        <div class="fl-rail fl-rail-3">
          ${leaderCard('打擊王', avgL, avg ? fmt3(avg.avg) : '')}
          ${leaderCard('全壘打王', hrL, hr ? `${hr.hr} 支` : '')}
          ${leaderCard('攻擊指數最高', wrcL, wrc ? Number(wrc.ops_plus).toFixed(0) : '')}
        </div>
      </div>
      <div class="fl-band fl-band-all">
        <div class="fl-band-head"><h2>所有功能</h2><p>每一頁都依球隊、球員、比賽分組，<span class="fl-nb">連同說明收在選單裡。</span></p><button type="button" class="fl-more-link" data-open-nav>打開「更多」 ›</button></div>
      </div>
      <div class="fl-home-foot">
        ${version ? `<button type="button" class="fl-more-link" data-go="Changelog">目前版本 ${esc(version.v)}・看看更新了什麼 ›</button>` : ''}
        <p>淡江航太系壘・系統建構：盧宣嘉</p>
      </div>
    </div>`;
  }
  const home = addPage('Home', '主頁', svg('<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>'), renderHome);
  home.panel.addEventListener('click', event => {
    const target = event.target.closest('[data-go], [data-game], [data-player], [data-open-nav]');
    if (!target) return;
    // 所有功能 (WO-03 B2, U-10): the grid moved into 更多 (phone) and the drawer (tablet); desktops have it as the sidebar.
    if (target.hasAttribute('data-open-nav')) {
      const opener = [document.getElementById('uiMoreNavigation'), document.getElementById('uiDrawerToggle')].find(b => b && b.getClientRects().length);
      if (opener) opener.click(); else document.querySelector('#mainNavigation > [id^="btnTab"]')?.focus();
      return;
    }
    if (target.dataset.player) { selectedPlayerName = target.dataset.player; switchMainTab('tabProfile'); return; }
    if (target.dataset.game) {
      switchMainTab('tabScorebook');
      if (typeof switchScorebookSubTab === 'function') switchScorebookSubTab('review');
      if (typeof renderSelectedGameReview === 'function') renderSelectedGameReview(target.dataset.game);
      return;
    }
    // 查個人成績 (PO-68①): the profile's player list.
    if (target.dataset.go === 'player') { if (window.wo20) window.wo20.pickPlayer(); else switchMainTab('tabProfile'); return; }
    window.uiNavigation.openPage(target.dataset.go);
    if (target.dataset.go === 'Changelog') window.uiSections?.show?.(document.querySelector('#panelChangelog [data-versions]')); // 「看看更新了什麼」 means the list
    if (target.dataset.sub && typeof switchScorebookSubTab === 'function') switchScorebookSubTab(target.dataset.sub);
  });

  // ---------- 版本紀錄 ----------
  // 開發里程碑 (milestones.js, ui-milestones.js / .css) loads the first time this page opens, so it costs the start nothing.
  let milestones = null;
  const loadMilestones = () => milestones || (milestones = Promise.all(['ui-milestones.css', 'milestones.js', 'ui-milestones.js'].map(file => new Promise((done, fail) => {
    const css = file.endsWith('.css'), el = document.createElement(css ? 'link' : 'script');
    if (css) { el.rel = 'stylesheet'; el.href = file; } else { el.src = file; el.async = false; }
    el.onload = done; el.onerror = () => { milestones = null; el.remove(); fail(new Error(file)); };
    document.head.append(el);
  }))));
  addPage('Changelog', '版本紀錄', svg('<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>'), panel => {
    if (panel.querySelector('[data-changelog-list]')) return;
    // 接下來要做的事 (changelog.js ROADMAP): a plain list of what is being built now and what comes next, above the history.
    const roadmap = (window.ROADMAP || []).filter(item => item && item.text);
    const plan = roadmap.length ? `<section class="fl-roadmap" aria-labelledby="flRoadmapTitle">
        <h2 id="flRoadmapTitle" class="fl-roadmap-title">接下來要做的事</h2>
        <ul class="fl-roadmap-list">${roadmap.map(item => `<li class="fl-roadmap-item"><span class="fl-roadmap-tag${item.status === '進行中' ? ' is-now' : ''}">${esc(item.status)}</span><span class="fl-roadmap-text">${esc(item.text)}</span></li>`).join('')}</ul>
      </section>` : '';
    panel.innerHTML = `<section class="ms-host" data-milestones aria-labelledby="msTitle" style="min-height:900px"><h2 class="ms-title" id="msTitle">一個記成績的網站，為什麼改了三個月？</h2></section>${plan}<section class="fl-panel" data-versions aria-labelledby="flVersionsTitle"><h2 id="flVersionsTitle" class="fl-roadmap-title">每一版改了什麼</h2><p class="fl-panel-note">共 ${(window.CHANGELOG || []).length} 個版本，較早的依月份收起。</p><div data-changelog-list></div></section>`;
    if (typeof window.renderChangelog === 'function') window.renderChangelog(panel.querySelector('[data-changelog-list]'));
    const host = panel.querySelector('[data-milestones]');
    loadMilestones().then(() => { if (!host.isConnected) return; host.style.minHeight = ''; window.renderMilestones(host); }, () => host.remove());
  });

  // ---------- Top bar: one slim glass bar; every tool lives in one panel ----------
  // The old two-row header (date inputs, four action buttons, status, version) becomes a single bar:
  //   phone   logo · page title (appears once the large title scrolls away) · cloud light · tools
  //   tablet  ☰ pages · logo · title · date · cloud light · tools
  //   desktop page title · date · cloud light · tools (the sidebar carries the logo and pages)
  // The existing controls are moved into the tools panel, so their IDs and handlers are unchanged.
  const goHome = () => switchMainTab('tabHome');
  const header = document.getElementById('appHeader');
  const dateControls = document.getElementById('uiDateControls');
  const dateToggle = document.getElementById('uiDateToggle');
  const drawerToggle = document.getElementById('uiDrawerToggle');
  const statusBadge = document.getElementById('syncStatusBadge');
  const statusLight = header && header.querySelector('button[onclick="showCloudStatusToast()"]');
  const brandRow = header && header.querySelector('.ui-header-brand');
  if (header && dateControls && dateToggle && statusBadge) {
    const oldRows = [...header.children];
    const actionRow = statusBadge.parentElement;
    const version = brandRow && [...brandRow.children].find(el => /^v\d{6}\.\d{4}/.test(el.textContent.trim()));
    const credit = brandRow && [...brandRow.children].find(el => el.textContent.trim().startsWith('系統建構'));
    const bar = document.createElement('div');
    bar.id = 'flTopbar';
    bar.innerHTML = '<button type="button" class="fl-top-logo" aria-label="回到主頁"><img src="assets/logo-128.webp" alt="" width="34" height="34"></button>'
      + '<span class="fl-top-title" aria-hidden="true"></span><span class="fl-top-space"></span>'
      + '<button type="button" id="flToolsButton" class="fl-top-icon" aria-controls="flTools" aria-expanded="false" aria-label="工具與篩選">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>';
    const logoButton = bar.querySelector('.fl-top-logo');
    const toolsButton = bar.querySelector('#flToolsButton');
    if (drawerToggle) bar.prepend(drawerToggle);
    toolsButton.before(dateToggle);
    if (statusLight) {
      statusLight.classList.add('fl-status-light');
      statusLight.classList.remove('flex', 'sm:hidden');
      toolsButton.before(statusLight);
      // N17 (WO-19 D-07): the cloud light says what it is, and shows only when syncing needs attention (warning / error);
      // the tools panel always lists the state. It follows the badge's colour class, which window.setStatusBadge sets.
      const dot = statusLight.querySelector('span');
      const syncLight = () => {
        const c = statusBadge.className, state = /text-rose/.test(c) ? 'error' : /text-amber-300/.test(c) ? 'warning' : 'ok';
        if (statusLight.dataset.sync !== state) {
          statusLight.dataset.sync = state;
          if (dot) dot.className = `w-1.5 h-1.5 rounded-full ${state === 'error' ? 'bg-rose-400' : state === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'}`;
        }
        statusLight.setAttribute('aria-label', `雲端同步狀態：${statusBadge.textContent.trim()}`);
      };
      new MutationObserver(syncLight).observe(statusBadge, {attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true});
      syncLight();
    }
    logoButton.addEventListener('click', goHome);
    const tools = document.createElement('div');
    tools.id = 'flTools';
    tools.setAttribute('role', 'dialog');
    tools.setAttribute('aria-label', '工具與篩選');
    tools.innerHTML = '<div class="fl-tools-head"><h2>工具與篩選</h2><button type="button" class="fl-tools-done" aria-label="關閉"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'
      + '<div class="fl-tools-group" data-k="date"><h3>日期範圍</h3></div><div class="fl-tools-group" data-k="actions"><h3>操作</h3><div class="fl-tools-actions"></div></div>'
      + '<div class="fl-tools-group" data-k="status"><h3>雲端與版本</h3><div class="fl-tools-status"></div></div>';
    tools.querySelector('[data-k="date"]').append(dateControls);
    tools.querySelector('.fl-tools-actions').append(...[...actionRow.children].filter(el => el !== statusBadge));
    tools.querySelector('.fl-tools-status').append(...[statusBadge, version, credit].filter(Boolean));
    // KI-AUD1215-45: the cloud line reads 「● 雲端已同步・58 筆」, not 「[連線正常] 雲端已同步 (58 筆)」. setStatusBadge writes the
    // whole sentence; it is split into parts so its text (read elsewhere) stays the same and CSS hides the tag and brackets.
    const tidyBadge = () => {
      if (statusBadge.querySelector('.fl-sync-main')) return;
      const m = /^\s*(\[[^\]]*\]\s*)?(.*?)(\s*[(（]\s*(\d+)\s*筆\s*[)）])?\s*$/.exec(statusBadge.textContent);
      if (!m || (!m[1] && !m[3])) return;
      const part = (cls, text) => { const el = document.createElement('span'); el.className = cls; el.textContent = text; return el; };
      const parts = [part('fl-sync-tag', m[1] || ''), part('fl-sync-main', m[2])];
      if (m[3]) { const n = part('fl-sync-n', m[3]); n.dataset.n = `・${m[4]} 筆`; parts.push(n); }
      statusBadge.replaceChildren(...parts);
    };
    new MutationObserver(tidyBadge).observe(statusBadge, {childList: true, characterData: true, subtree: true});
    tidyBadge();
    // C15 ④: Safari's 「Apple 安裝方式」 link (pwa.js puts it at the top of the page) sat under the logo on the phone home
    // and behind the hero on the desktop home. It lives in the tools panel instead, in its own group; pwa.js adds it on
    // DOMContentLoaded, after this script has run, so it is moved then.
    const adoptAppleInstall = () => {
      const link = document.querySelector('#appWorkspace > .ui-apple-install');
      if (!link) return;
      const group = document.createElement('div');
      group.className = 'fl-tools-group';
      group.dataset.k = 'install';
      group.innerHTML = '<h3>加到主畫面</h3>';
      group.append(link);
      tools.querySelector('[data-k="status"]').before(group);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', adoptAppleInstall); else adoptAppleInstall();
    header.prepend(bar);
    // At page level, not inside the bar: a glass element inside another glass element only sees its parent behind it.
    document.body.append(tools);
    if (window.flRefract) window.flRefract(tools); // refraction lens (ui-theme.js)
    oldRows.forEach(row => row.classList.add('fl-old-header'));
    const backdrop = document.createElement('div');
    backdrop.className = 'fl-tools-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.append(backdrop);
    // ui-comfort.js already keeps the open/closed state on <body> (ui-date-collapsed) for the date toggle; the panel
    // follows the same state, so the date chip, the tools button, 「完成」 and the backdrop all agree.
    const isOpen = () => !document.body.classList.contains('ui-date-collapsed');
    const setOpen = open => { if (open !== isOpen()) dateToggle.click(); };
    // The panel sits just below the header. Its height is tracked as it changes (ResizeObserver reads layout when it is
    // already up to date), so opening never forces a layout in the middle of the tap.
    let headerBottom = Math.round(header.getBoundingClientRect().bottom);
    if ('ResizeObserver' in window) new ResizeObserver(() => { headerBottom = Math.round(header.getBoundingClientRect().bottom); if (isOpen()) tools.style.top = `${headerBottom + 8}px`; }).observe(header);
    const sync = () => {
      if (isOpen()) tools.style.top = `${headerBottom + 8}px`;
      toolsButton.setAttribute('aria-expanded', String(isOpen()));
      document.body.classList.toggle('fl-tools-open', isOpen());
    };
    new MutationObserver(sync).observe(document.body, {attributes: true, attributeFilter: ['class']});
    toolsButton.addEventListener('click', () => setOpen(!isOpen()));
    tools.querySelector('.fl-tools-done').addEventListener('click', () => setOpen(false));
    backdrop.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && isOpen()) setOpen(false); });
    window.siteHooks.after('switchMainTab', 'ui-app-tools', () => setOpen(false));
    sync();
    // Large title, iOS style: the bar shows the page title only after the page's own big title has scrolled away.
    const title = bar.querySelector('.fl-top-title');
    const pageTitle = document.getElementById('uiPageTitle');
    const heading = document.querySelector('.ui-page-heading');
    // Only write when the text changes: scroll handlers call this, and any DOM change costs work on phones.
    const copyTitle = () => { const text = document.body.dataset.page === 'Home' ? '淡江航太系壘' : (pageTitle ? pageTitle.textContent : ''); if (title.textContent !== text) title.textContent = text; };
    if (pageTitle) new MutationObserver(copyTitle).observe(pageTitle, {childList: true, characterData: true, subtree: true});
    copyTitle();
    let headingVisible = true;
    if (heading && 'IntersectionObserver' in window) {
      new IntersectionObserver(entries => { headingVisible = entries[0].isIntersecting; markBar(); }, {rootMargin: '-60px 0px 0px 0px'}).observe(heading);
    }
    // On Home the bar floats clear over the hero and turns to glass once the page scrolls.
    const markBar = () => {
      const home = document.body.dataset.page === 'Home';
      header.classList.toggle('fl-bar-clear', home && window.scrollY < 24);
      // G3 self-check: the observer only fires on a change, so after a page switch it kept the last page's answer and
      // the bar title showed on some pages at the top and not on others. Read the heading's place once per frame instead.
      if (!home && heading) { const r = heading.getBoundingClientRect(); headingVisible = r.height > 0 && r.bottom > 60; }
      header.classList.toggle('fl-title-on', home ? window.scrollY > window.innerHeight * 0.5 : !headingVisible);
      copyTitle();
    };
    let barQueued = false;
    const queueBar = () => { if (barQueued) return; barQueued = true; requestAnimationFrame(() => { barQueued = false; markBar(); }); };
    window.addEventListener('scroll', queueBar, {passive: true});
    new MutationObserver(queueBar).observe(document.body, {attributes: true, attributeFilter: ['data-page']}); // still before the new page's first frame, but after its layout is final (WO-18)
    markBar();
  }
  // Desktop sidebar: the logo and team name at the top are a home button too.
  const brand = document.createElement('button');
  brand.type = 'button';
  brand.className = 'fl-side-brand';
  brand.setAttribute('aria-label', '淡江航太系壘・回到主頁');
  brand.innerHTML = '<img src="assets/logo-256.webp" alt="" width="68" height="68"><span>淡江航太系壘</span>';
  brand.addEventListener('click', goHome);
  nav.prepend(brand);

  // ---------- Pages drawn ahead in idle time, so opening one is instant ----------
  // The site redraws a page when it is opened if its data changed since it was last drawn (renderPage skips it otherwise).
  // Doing that early, one page at a time while nobody is touching the screen, takes the wait out of the tap. Never during
  // 比賽場記 (scoring), never in a hidden tab; a data change (renderAll) starts it again.
  const AHEAD = ['tabOverview', 'tabProfile', 'tabLeaderboard', 'tabAnalytics', 'tabCompare'];
  let aheadTimer = 0, lastInput = 0;
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(type => window.addEventListener(type, () => { lastInput = performance.now(); }, {capture: true, passive: true}));
  const whenIdle = fn => (window.requestIdleCallback ? window.requestIdleCallback(fn, {timeout: 5000}) : setTimeout(fn, 300));
  const stale = tab => {
    try { return pageDrawnAt[tab] !== `${dataVersion}|${pageStateKey(tab)}`; } catch (error) { return false; } // the site's own globals
  };
  function drawAhead() {
    clearTimeout(aheadTimer);
    aheadTimer = setTimeout(() => whenIdle(function next() {
      if (typeof window.renderPage !== 'function' || document.visibilityState !== 'visible' || document.body.dataset.page === 'Scorebook') return;
      if (performance.now() - lastInput < 800) { aheadTimer = setTimeout(() => whenIdle(next), 800); return; }
      const tab = AHEAD.find(t => t !== currentTabId && stale(t));
      if (!tab) return;
      try { window.renderPage(tab); } catch (error) { console.error('[ui-app] draw ahead', tab, error); }
      whenIdle(next);
    }), 1500);
  }
  window.siteHooks.after('renderAll', 'ui-app-ahead', drawAhead);
  if (window.teamRecords || (typeof allLogs !== 'undefined' && allLogs.length)) drawAhead();

  // Back button / swipe back and the page addresses: see 「WO-20 G2 網址與返回鍵」 at the end of this file.

  // ---------- Chart points on touch screens: the first tap shows the point, a second action opens the player ----------
  // With a mouse, hovering shows the tooltip and a click opens the player (unchanged). On touch there is no hover, so a
  // tap used to jump straight to the profile; now it shows the tooltip and a small card with an explicit button.
  let pointer = 'mouse';
  document.addEventListener('pointerdown', event => { pointer = event.pointerType || 'mouse'; }, {capture: true, passive: true});
  let chip = null, chipY = 0, chipChart = null;
  function hideChip() {
    if (chip) { chip.remove(); chip = null; }
    if (chipChart) { try { chipChart.setActiveElements([]); chipChart.tooltip?.setActiveElements([], {x: 0, y: 0}); chipChart.update('none'); } catch (error) { /* chart was replaced */ } chipChart = null; }
  }
  function showChip(x, y, title, open, note = '', foot = null) { // foot: the chart's lower edge — the card goes under the chart, never over its names
    hideChip();
    chipY = window.scrollY;
    chip = document.createElement('div');
    chip.className = 'fl-point-chip';
    chip.setAttribute('role', 'dialog');
    chip.setAttribute('aria-label', title);
    chip.innerHTML = `<span>${esc(title)}${note ? `<small>${esc(note)}</small>` : ''}</span><button type="button" class="fl-point-open">查看檔案 ›</button><button type="button" class="fl-point-close" aria-label="關閉">×</button>`;
    document.body.append(chip);
    if (window.flRefract) window.flRefract(chip);
    chip.querySelector('.fl-point-open').addEventListener('click', () => { hideChip(); open(); });
    chip.querySelector('.fl-point-close').addEventListener('click', hideChip);
    const w = chip.offsetWidth, h = chip.offsetHeight;
    const left = Math.max(10, Math.min(window.innerWidth - w - 10, x - w / 2));
    const barTop = document.querySelector('.ui-mobile-nav')?.getBoundingClientRect().top || 0, low = (barTop > window.innerHeight / 2 ? Math.min(window.innerHeight, barTop) : window.innerHeight) - h - 10; // on a wide screen the bar is not at the bottom
    const top = foot !== null && foot + 6 <= low ? foot + 6 : y - h - 18 > 70 ? y - h - 18 : y + 18;
    chip.style.left = `${left}px`;
    chip.style.top = `${Math.min(window.innerHeight - h - 10, top)}px`;
  }
  window.addEventListener('scroll', () => { if (chip && Math.abs(window.scrollY - chipY) > 40) hideChip(); }, {passive: true}); // a real scroll, not the nudge of opening
  // No body class around a page switch (WO-03 B4): toggling one restyles the whole document twice per switch, which cost
  // more than the transitions it stopped; .transition is already limited to opacity and transform in ui-theme.css.
  window.siteHooks.after('switchMainTab', 'ui-app-chip', hideChip);
  document.addEventListener('pointerdown', event => { if (chip && !chip.contains(event.target) && !(event.target instanceof HTMLCanvasElement)) hideChip(); }, {passive: true});
  if (window.Chart && typeof Chart.register === 'function') {
    Chart.register({
      id: 'flTouchPreview',
      beforeEvent(chart, args) {
        const event = args.event;
        // While a touch preview is open, the browser's follow-up mouse events must not move or clear the pinned tooltip.
        if (chip && chipChart === chart && pointer !== 'mouse' && (event.type === 'mousemove' || event.type === 'mouseout')) return false;
        if (event.type !== 'click' || pointer === 'mouse' || typeof chart.options.onClick !== 'function') return;
        const elements = chart.getElementsAtEventForMode(event, 'nearest', {intersect: true}, false);
        if (!elements.length) { hideChip(); return; }
        const datum = chart.data.datasets[elements[0].datasetIndex]?.data?.[elements[0].index];
        if (!datum || !datum.name) return; // not a player point: the chart's own handler decides
        // One box only: the card says the numbers, the point is lit, and the chart's own tooltip stays shut.
        chart.setActiveElements(elements);
        chart.tooltip?.setActiveElements([], {x: 0, y: 0});
        chart.draw();
        const say = chart.options.plugins?.tooltip?.callbacks?.label, note = typeof say === 'function' ? String(say({raw: datum, dataset: chart.data.datasets[elements[0].datasetIndex], dataIndex: elements[0].index, chart}) || '').replace(`${datum.name}：`, '') : '';
        const rect = chart.canvas.getBoundingClientRect();
        const jersey = typeof NAME_TO_JERSEY !== 'undefined' && NAME_TO_JERSEY[datum.name] != null ? `#${NAME_TO_JERSEY[datum.name]} ` : '';
        showChip(rect.left + elements[0].element.x, rect.top + elements[0].element.y, jersey + datum.name, () => chart.options.onClick(event, elements, chart), note, rect.bottom);
        chipChart = chart;
        return false; // keep the tap from opening the profile directly
      }
    });
    // WO-03 B3 (X-04): every chart canvas is an image with a spoken summary of what it shows, rebuilt on each update.
    const fmt = v => typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : v && typeof v === 'object' && 'y' in v ? `${fmt(v.x)}／${fmt(v.y)}` : String(v ?? '');
    const KIND = {radar: '雷達圖', doughnut: '圓環圖', pie: '圓餅圖', bar: '長條圖', line: '折線圖', scatter: '散布圖', bubble: '氣泡圖', polarArea: '極座標圖'};
    const describe = chart => {
      const canvas = chart.canvas, labels = (chart.data.labels || []).map(String);
      if (canvas.dataset.flSummary) return (window.g3Words && typeof g3Words.zh === 'function' ? g3Words.zh(canvas.dataset.flSummary) : canvas.dataset.flSummary).slice(0, 320); // WO-20 圖表段: the chart wrote its own sentence (values, team average)
      // The chart's name: the fallback label written in the page (「能力雷達圖（尚無資料）」), else the nearest card heading.
      if (canvas.dataset.flTitle == null) {
        let heading = null;
        for (let el = canvas.parentElement, i = 0; el && !heading && i < 4 && !/^panel/.test(el.id); el = el.parentElement, i++) heading = el.querySelector('h2, h3, h4');
        canvas.dataset.flTitle = ((canvas.getAttribute('aria-label') || '').replace(/（尚無資料）$/, '') || (heading ? heading.textContent : '')).replace(/\s+/g, ' ').trim().slice(0, 30);
      }
      const title = canvas.dataset.flTitle;
      const sets = (chart.data.datasets || []).filter(d => !d.hidden).slice(0, 4).map(d => {
        const data = (d.data || []).slice(0, 8);
        if (d.avgRing) return ''; // the team average is written on the page; its ring is always 50
        const pairs = Array.isArray(d.valueTexts) ? d.valueTexts.map((t, i) => `${[].concat(chart.data.labels[i])[0]} ${t}`) : labels.length && data.every(x => typeof x !== 'object') ? data.map((x, i) => `${labels[i] ?? ''} ${fmt(x)}`) : [`${(d.data || []).length} 個點`];
        return `${d.label ? d.label + '：' : ''}${pairs.join('、')}`;
      });
      const text = `${title || KIND[chart.config.type] || '圖表'}。${sets.filter(Boolean).join('；') || '目前沒有資料'}`;
      // WO-20 批 6 (DVZ-57): the spoken label has no English abbreviations either (the same words as the screen, ui-night.js).
      return (window.g3Words && typeof g3Words.zh === 'function' ? g3Words.zh(text) : text).slice(0, 320);
    };
    const label = chart => { const c = chart.canvas; if (!c) return; c.setAttribute('role', 'img'); const s = describe(chart); if (c.getAttribute('aria-label') !== s) c.setAttribute('aria-label', s); };
    Chart.register({id: 'flA11yLabel', afterUpdate: label});
    Object.values(Chart.instances || {}).forEach(label); // charts drawn before this file loaded
  }
  // Spray-chart dots: on touch, a tap fills the chart's detail line the way hovering does with a mouse.
  document.addEventListener('click', event => {
    if (pointer === 'mouse') return;
    const dot = event.target.closest && event.target.closest('svg circle[onmouseenter]');
    if (dot) dot.dispatchEvent(new MouseEvent('mouseenter'));
  });

  // Content panels on scene pages refract the scene (ui-theme.js lenses). Summary cards are re-rendered, so re-register.
  const registerPanels = () => {
    if (!window.flRefract) return;
    document.querySelectorAll('main section:not(.grid), main section.grid > div, #teamSummaryCards > div').forEach(el => {
      if (!el.parentElement.closest('main section:not(.grid)')) window.flRefract(el, true);
    });
  };
  window.siteHooks.after('switchMainTab', 'ui-app-lens', () => requestAnimationFrame(registerPanels));
  window.siteHooks.after('renderAll', 'ui-app-lens', () => requestAnimationFrame(registerPanels));
  registerPanels();

  // ---------- Data-safety notices: values not yet saved on this device, and edits not yet uploaded ----------
  // A small stack at the top of the page content (in the flow, so it never covers a control). Each notice stays until
  // its condition clears (no dismiss button: it means data could be lost), and offers the action that resolves it.
  const notices = document.createElement('div');
  notices.className = 'fl-notices';
  notices.setAttribute('aria-live', 'polite');
  (document.getElementById('appWorkspace') || document.body).prepend(notices);
  function setNotice(id, text, actions) {
    let notice = notices.querySelector(`[data-notice="${id}"]`);
    if (!text) { notice?.remove(); return; }
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'fl-notice';
      notice.dataset.notice = id;
      notice.setAttribute('role', 'status');
      notice.append(document.createElement('span'));
      for (const [label, run] of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', async () => {
          button.disabled = true;
          try { await run(); } finally { button.disabled = false; }
        });
        notice.append(button);
      }
      notices.append(notice);
    }
    notice.querySelector('span').textContent = text;
  }
  const backup = () => document.getElementById('downloadBackupBtn')?.click();
  const showStorageState = () => {
    const state = window.LocalCache?.status?.();
    setNotice('storage', state && state.failed ? '這台裝置的儲存空間不足，部分資料尚未存進本機（重新整理可能遺失）。請先下載完整備份。' : '',
      [['下載完整備份', backup], ['再試一次', () => window.LocalCache.retry()]]);
  };
  const showPendingState = () => {
    const count = typeof window.pendingSyncCount === 'function' ? window.pendingSyncCount() : 0;
    setNotice('pending', count ? `有 ${count} 筆修改尚未同步到雲端，已保留在這台裝置。` : '',
      [['重新同步', () => window.retryPendingSync()], ['下載完整備份', backup]]);
  };
  window.addEventListener('localcache:status', showStorageState);
  window.addEventListener('pendingsync:change', showPendingState);
  window.LocalCache?.ready.then(() => { showStorageState(); showPendingState(); });

  // The app opens on the home page.
  switchMainTab('tabHome');
  // Reveal the page now that the shell is arranged (boot.js hid it to avoid a flash of the old layout).
  // WO-03 G3 v3 (CI): the header's transition-all also eased its visibility back from the boot hiding, so its buttons (the
  // drawer toggle on tablets) stayed hidden and untappable for a moment after the page showed. Visibility now arrives at
  // once; nothing else about the header changes.
  requestAnimationFrame(() => {
    document.documentElement.classList.remove('fl-booting');
    if (document.getAnimations) document.getAnimations().forEach(a => { if (a.transitionProperty === 'visibility') a.finish(); });
  });
})();

// ---------- WO-20 G2 batch 1: navigation and menus (structure and positions only; looks reuse the existing tokens) ----------
// SITEMAP §2 (G1, 總監 rulings Q1–Q5 = A). Every new control is plain DOM placed by this file; index.html and app-*.js unchanged.
(() => {
  const nav = document.getElementById('mainNavigation');
  const labels = (window.uiNavigation && window.uiNavigation.labels) || {};
  // R9: the drawer, the sidebar and 「更多」 list each page by its short name; the group title above gives the context.
  // The full name stays the button's last span (search reads it there, ui-delight.js), only hidden from view.
  const HEALTH_ICON = '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>';
  const shortNames = () => {
    if (!nav) return;
    nav.querySelectorAll(':scope > button[id^="btnTab"]').forEach(button => {
      const key = button.id.slice(6), short = labels[key];
      const full = button.querySelector(':scope > span:last-child');
      if (!short || !full || button.querySelector(':scope > .ui-nav-short')) return;
      const heart = button.querySelector(':scope > span[aria-hidden="true"]'); // 名冊's ♡ (HL-03): the same kind of line icon as every other page
      if (heart && heart.textContent.trim() === '♡') heart.outerHTML = HEALTH_ICON;
      full.classList.add('ui-nav-full');
      const span = document.createElement('span');
      span.className = 'ui-nav-short';
      span.textContent = short;
      full.before(span);
    });
  };
  shortNames();
  if (nav) new MutationObserver(shortNames).observe(nav, {childList: true}); // 覆盤 and 隊史 add their buttons later
})();

// ---------- WO-20 G2 batch 1: tools (⚙) and the range chip ----------
(() => {
  const tools = document.getElementById('flTools');
  const toolsButton = document.getElementById('flToolsButton');
  const dateToggle = document.getElementById('uiDateToggle');
  if (!tools || !toolsButton || !dateToggle) return;
  // The panel opens in one of two modes: 工具 (the ⚙ button) or 日期範圍 (the range chip). Same panel, same open/close
  // state (body.ui-date-collapsed), so 完成, Escape and the backdrop work as before; CSS hides the other mode's groups.
  const head = tools.querySelector('.fl-tools-head h2');
  const setMode = mode => {
    tools.dataset.mode = mode;
    const name = mode === 'date' ? '日期範圍' : '工具';
    if (head) head.textContent = name;
    tools.setAttribute('aria-label', name);
  };
  toolsButton.setAttribute('aria-label', '工具');
  toolsButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  toolsButton.addEventListener('click', () => setMode('tools'), {capture: true});
  setMode('tools');
  const isOpen = () => !document.body.classList.contains('ui-date-collapsed');
  window.flOpenRange = () => { setMode('date'); if (!isOpen()) dateToggle.click(); };
  // 守位設定 has one home now: the top of 自訂打線 (R12). The tools panel keeps a link there.
  const defense = tools.querySelector('button[onclick="openDefenseModal()"]');
  if (defense) {
    defense.hidden = true;
    const link = document.createElement('button');
    link.type = 'button';
    link.className = defense.className;
    link.id = 'flToolsDefenseLink';
    link.textContent = '守位設定在打線頁 ›';
    link.addEventListener('click', () => {
      if (isOpen()) dateToggle.click();
      switchMainTab('tabLineup');
      requestAnimationFrame(() => document.getElementById('uiLineupDefense')?.scrollIntoView({block: 'center'}));
    });
    defense.after(link);
  }
  // The range chip (G-05): 「全部日期 ▾」 by default; with a range it reads 「115 學年」 or 「9/1～9/30」 and gains a ×
  // that goes back to all dates. The range is kept in the address (?range=) so going back or sharing keeps it.
  // WO-40 (MOT-21): the newest data could not be read: say so in words, with a button; the small dot alone said nothing.
  window.flStale = on => {
    let bar = document.getElementById('flStale');
    if (!on) { bar?.remove(); return; }
    if (bar) return;
    bar = document.createElement('p');
    bar.id = 'flStale'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>讀不到最新資料，現在看到的是之前存的。</span><button type="button">再試一次</button>';
    bar.querySelector('button').addEventListener('click', () => { bar.remove(); window.manualRefresh(); });
    document.querySelector('main')?.before(bar);
  };
  const pill = document.getElementById('uiDatePill');
  const start = document.getElementById('filterStartDate'), end = document.getElementById('filterEndDate');
  if (pill && start && end) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.id = 'uiDateClear';
    clear.className = 'ui-date-pill ui-date-clear';
    clear.setAttribute('aria-label', '清除日期範圍，回到全部日期');
    clear.textContent = '清除篩選'; // 審查 02: a word, not a bare ×
    clear.hidden = true;
    pill.after(clear);
    clear.addEventListener('click', () => window.setDateRange('all'));
    // WO-40 (UXF-18): a range with no games says so once, instead of empty headings, .000 and cut-off pickers.
    const emptyRange = () => {
      let none = false;
      try { none = Boolean(start.value || end.value) && !window.flFirstLoad && getAnalysisAgg().players.length === 0; } catch (e) { /* data not here yet */ }
      document.documentElement.classList.toggle('fl-empty-range', none);
    };
    window.siteHooks.after('renderAll', 'ui-empty-range', emptyRange);
    pill.parentElement.append(pill, clear); // WO-37: the title is on the page at every width, and so is the range beside it
    const rangeKey = () => {
      const s = start.value, e = end.value;
      if (!s && !e) return '';
      const m = /^(\d{4})-09-16$/.exec(s);
      if (m && e === `${Number(m[1]) + 1}-09-15`) return String(Number(m[1]) - 1911);
      return `${s}~${e}`;
    };
    const syncUrl = key => {
      const url = new URL(location.href);
      if ((url.searchParams.get('range') || '') === key) return;
      if (key) url.searchParams.set('range', key); else url.searchParams.delete('range');
      history.replaceState(history.state, '', url.toString());
    };
    // KI-AUD1215-46: the year buttons show the range that is on (a solid capsule, in step with the chip), read 「114 學年」
    // like the chip, and list only the school years that have games (and the one chosen).
    const years = [...tools.querySelectorAll('button[onclick^="setDateRange("]')].map(b => ({b, k: (/setDateRange\('(\w+)'\)/.exec(b.getAttribute('onclick')) || [])[1]}));
    years.forEach(({b, k}) => {
      b.classList.remove('text-amber-300', 'font-bold');
      b.classList.add('fl-range-year');
      if (/^\d{3}$/.test(k)) b.textContent = `${k} 學年`;
    });
    const schoolYear = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? String((`${m[2]}${m[3]}` >= '0916' ? +m[1] : +m[1] - 1) - 1911) : ''; };
    const paintYears = key => {
      const have = new Set((Array.isArray(window.allLogs) ? window.allLogs : []).map(l => schoolYear(l.date)));
      years.forEach(({b, k}) => {
        const on = k === 'all' ? !key : k === key;
        b.setAttribute('aria-pressed', String(on));
        if (/^\d{3}$/.test(k)) b.hidden = !on && have.size > 0 && !have.has(k);
      });
    };
    dateToggle.addEventListener('click', () => paintYears(rangeKey()));
    // updateDateLabel (ui-comfort.js) writes the chip's text; this adds the × and keeps the address in step.
    const paint = () => {
      const key = rangeKey();
      paintYears(key);
      if (clear.hidden !== !key) clear.hidden = !key;
      pill.classList.toggle('is-set', Boolean(key));
      syncUrl(key);
    };
    new MutationObserver(paint).observe(pill, {childList: true, characterData: true, subtree: true});
    document.getElementById('uiDateControls')?.addEventListener('change', () => queueMicrotask(paint));
    // WO-20 G2 (route): read the address's range before the first paint, which writes the current (empty) range over it.
    const wanted = new URL(location.href).searchParams.get('range');
    paint();
    if (wanted && /^\d{3}$/.test(wanted)) window.setDateRange(wanted);
    else if (wanted && /^(\d{4}-\d{2}-\d{2})?~(\d{4}-\d{2}-\d{2})?$/.test(wanted)) {
      const [s, e] = wanted.split('~');
      start.value = s || ''; end.value = e || '';
      start.dispatchEvent(new Event('change', {bubbles: true}));
    }
  }
})();

// ---------- WO-20 G2: 比賽 lands on 覆盤; a game being recorded shows a 「繼續記錄」 capsule in the top bar (R7, D2) ----------
// 總監 ruling D2: the capsule sits in the site-wide top bar, only while a game is in progress and only away from 場記;
// one tap from any page goes back to 場記. The scorer's own path (主頁 →「繼續進行中的比賽」) is unchanged (PO-29).
(() => {
  const bar = document.createElement('button');
  bar.type = 'button';
  bar.id = 'flLiveGameBar';
  bar.className = 'fl-live-capsule';
  bar.hidden = true;
  bar.setAttribute('aria-label', '有一場比賽正在記錄，回到場記繼續記錄');
  // Under 360 wide the top bar has no room for four letters next to search and tools; 「記錄」 with the red dot stays.
  bar.innerHTML = '<span class="fl-live-dot" aria-hidden="true"></span><span><span class="fl-live-pre">繼續</span>記錄</span>';
  bar.addEventListener('click', () => switchMainTab('tabScorebook'));
  const live = () => { const g = window.activeGame; return Boolean(g && g.status === 'in_progress'); };
  const place = () => {
    const tools = document.getElementById('flToolsButton');
    if (tools && bar.parentElement !== tools.parentElement) tools.before(bar);
    const hide = !live() || document.body.dataset.page === 'Scorebook';
    if (bar.hidden !== hide) bar.hidden = hide;
  };
  window.siteHooks.after('switchMainTab', 'wo20-live-bar', () => place());
  // A game starts or ends on 場記 without a page change; the capsule follows within a second once the user leaves.
  setInterval(place, 1000);
  place();
})();

// ---------- WO-20 G2 flow: controls in their G1 places, the first number on the first screen ----------
// G1 R5–R15 and the UX flow audit (L-02, L-20, L-25). One hook owner per drawing function ('wo20-flow'). Nothing here
// adds a scorer input (PO-29) or a routing state: pages open through switchMainTab only (the routing line adds history).
(() => {
  const OWNER = 'wo20-flow';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const pct = v => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(1)}%`);
  const page = () => document.body.dataset.page || '';
  const shown = id => { const el = document.getElementById(id); return Boolean(el && !el.classList.contains('hidden')); };
  const toast = text => { if (typeof showToast === 'function') showToast(text); };
  // A two-way switch drawn with the site's segmented control (.fl-seg: the chosen button carries bg-sky-600).
  const seg = (name, options, current) => `<div class="fl-seg fl-g2-seg" role="group" aria-label="${esc(name)}">${options.map(([v, t]) =>
    `<button type="button" data-seg="${esc(name)}" data-v="${esc(v)}" aria-pressed="${v === current}" class="${v === current ? 'bg-sky-600 text-white' : 'text-slate-300'} text-xs font-bold">${esc(t)}</button>`).join('')}</div>`;
  const roster = () => [...(document.getElementById('playerSelect')?.options || [])].map(o => o.value).filter(Boolean);
  const pitchers = () => (typeof getAggregatedPitcherStats === 'function' ? getAggregatedPitcherStats() : []).filter(p => !p.unknown);
  const hasPitching = name => pitchers().some(p => p.name === name && p.tbf > 0);
  const currentPlayer = () => (typeof selectedPlayerName !== 'undefined' ? selectedPlayerName : '');

  try { localStorage.removeItem('fl_me_player'); } catch (error) { /* private mode */ } // PO-320: the feature is gone; its one key goes too
  const openProfileOf = name => {
    if (!name) return;
    selectedPlayerName = name; // eslint-disable-line no-undef
    switchMainTab('tabProfile');
  };
  // 主頁「查個人成績」: the profile, with its player list open.
  const pickPlayer = () => {
    switchMainTab('tabProfile');
    const pick = document.getElementById('playerSelect');
    if (!pick) return;
    pick.focus({preventScroll: true});
    try { if (typeof pick.showPicker === 'function') pick.showPicker(); } catch (error) { /* needs a tap: the list stays one tap away */ }
  };
  const compareWith = name => {
    const other = [currentPlayer(), ...roster()].find(n => n && n !== name) || '';
    comparePlayerAName = other; // eslint-disable-line no-undef
    comparePlayerBName = name; // eslint-disable-line no-undef
    switchMainTab('tabCompare');
  };
  // 檔案 →「比較 ›」: this player on the left; on the right whoever was there, or the next player.
  const compareFrom = name => {
    const keep = typeof comparePlayerBName !== 'undefined' ? comparePlayerBName : ''; // eslint-disable-line no-undef
    comparePlayerAName = name; // eslint-disable-line no-undef
    comparePlayerBName = [keep, ...roster()].find(n => n && n !== name) || ''; // eslint-disable-line no-undef
    switchMainTab('tabCompare');
  };

  // ---------- 球員檔案 (R5, R14): link row (比較 ›、投球 ›), main number, totals, 擊球分布 ----------
  const profilePanel = document.getElementById('panelProfile');
  const identity = document.getElementById('profileIdentity');
  const pitchPanel = document.getElementById('panelPitching');
  const pitchFirst = pitchPanel?.querySelector(':scope > section');
  const pitchSection = document.createElement('section');
  pitchSection.id = 'pitcherPersonal';
  pitchSection.className = 'bg-slate-900/80 border border-slate-800/90 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4 backdrop-blur-sm';
  pitchSection.innerHTML = '<div class="border-b border-slate-800 pb-3"><h3 class="text-lg font-black text-teal-300">投手個人</h3><p class="text-xs text-slate-400 mt-1">選一位投手，看他的保送、三振、穩定性與出局方式。</p></div>';
  if (pitchFirst) {
    // PO-318 (12/24, replaces R14): everything about pitching lives in 投手. One pitcher's own block is a section of its own
    // there (with its picker), right after the team overview; app-pitching.js draws it by id, for the selected pitcher.
    const pickRow = document.getElementById('pitchingPlayerSelect')?.parentElement;
    if (pickRow) pitchSection.append(pickRow);
    // PO-371 (12/25): the radar row comes right under the picker, before the cards
    const charts = document.getElementById('pitcherOutProfileChart')?.closest('.grid');
    if (charts && pitchFirst.contains(charts)) pitchSection.append(charts);
    ['pitchingHeroCards', 'pitcherAbilityCard'].forEach(id => { const el = document.getElementById(id); if (el) pitchSection.append(el); });
    // WO-20 逐場保送 (12/19) follows the cards
    const walkGames = document.getElementById('pitcherWalkGamesCard');
    if (walkGames) pitchSection.append(walkGames.closest('.pit-duo') || walkGames);
    pitchFirst.after(pitchSection);
  }
  // 總監 12/24 (PO-318): 排行 and 比較 of pitchers live here too. 排行 = the switch and rank list above the full table.
  const card = 'bg-slate-900/80 border border-slate-800/90 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4 backdrop-blur-sm';
  const pitchRank = document.getElementById('pitchingTableBody')?.closest('section') || document.createElement('section');
  pitchRank.id = 'pitcherRank';
  const pitchCompare = document.createElement('section');
  pitchCompare.id = 'pitcherCompare';
  pitchCompare.className = card;
  pitchCompare.innerHTML = '<div class="border-b border-slate-800 pb-3"><h3 class="text-lg font-black text-teal-300">投手比較</h3></div>';
  if (pitchFirst) pitchRank.after(pitchCompare);
  const PITCH_VIEWS = [['', pitchFirst], ['player', pitchSection], ['rank', pitchRank], ['compare', pitchCompare]];
  let pitchView = ''; // the section someone chose (the address names it)
  document.addEventListener('ui-section', event => { // ui-comfort.js: a tab was tapped or swiped to
    const hit = PITCH_VIEWS.find(([, section]) => section === event.detail);
    if (hit) pitchView = hit[0];
  });
  const showPitch = view => {
    pitchView = view;
    if (page() !== 'Pitching') switchMainTab('tabPitching');
    const section = (PITCH_VIEWS.find(([v]) => v === view) || PITCH_VIEWS[0])[1];
    if (section === pitchRank) renderPitchRank(); else if (section === pitchCompare) paintPitchCompare(true);
    if (window.uiSections) window.uiSections.show(section); else section.scrollIntoView({block: 'start'});
  };
  // R5 (PF-08): 擊球落點 and 擊球方向 are one section, 擊球分布 (the spray section keeps its filter; the batted-ball charts join it).
  const spray = document.getElementById('profileSprayPointsContainer')?.closest('section');
  const batted = document.getElementById('profileBattedBallChart')?.closest('section');
  if (spray && batted && spray !== batted) {
    const title = spray.querySelector('h3');
    if (title) title.textContent = '擊球分布';
    const note = spray.querySelector('h3')?.closest('div')?.parentElement?.querySelector('p');
    if (note) note.textContent = '落點、擊球型態和方向；只描述打法。';
    [...batted.children].slice(1).forEach(el => spray.append(el));
    batted.hidden = true;
    batted.classList.add('fl-merged');
  }
  const modeRow = document.createElement('div');
  modeRow.className = 'fl-profile-modes';
  modeRow.innerHTML = '<button type="button" class="fl-more-link fl-g2-link" data-go-compare>比較 ›</button><button type="button" class="fl-more-link fl-g2-link" data-go-pitch hidden>投球 ›</button>';
  // PO-318: the profile keeps one way in to his pitching, for anyone who has pitched at all (no minimum).
  const paintPitchLink = () => { const name = currentPlayer(); modeRow.querySelector('[data-go-pitch]').hidden = !(name && hasPitching(name)); };
  modeRow.addEventListener('click', event => {
    if (event.target.closest('[data-go-compare]')) { compareFrom(currentPlayer()); return; }
    if (event.target.closest('[data-go-pitch]')) openPitcher(currentPlayer());
  });
  const ability = document.getElementById('playerAbilityCard');
  const drawProfile = agg => {
    const bio = document.getElementById('playerProfileBio');
    const info = bio?.querySelector('.pf-info');
    if (info && modeRow.parentElement !== info) info.prepend(modeRow);
    else if (!info && identity && !modeRow.isConnected) identity.append(modeRow);
    // PF-03 (PO-124/156): one main number beside the photo, with its one baseline line (PO-153).
    const name = currentPlayer();
    const p = agg && agg.players ? agg.players.find(x => x.name === name) : null;
    if (info && !info.querySelector('.fl-pf-main')) {
      const v = Number(p && p.ops_plus);
      const main = document.createElement('div');
      main.className = 'fl-pf-main';
      main.innerHTML = p && p.pa > 0 && Number.isFinite(v)
        ? `<span class="fl-pf-main-label">攻擊指數</span><b class="font-mono">${Math.round(v)}</b><span class="fl-pf-main-base">100＝隊平均</span>`
        : '<span class="fl-pf-main-label">攻擊指數</span><b class="font-mono">—</b>';
      modeRow.after(main);
    }
    // PF-10: the four totals sit under 能力 (they are details, not the page's first number).
    const totals = bio?.querySelector('[data-ab-box]')?.closest('.p-3');
    if (totals && ability) {
      profilePanel.querySelectorAll('.fl-pf-totals').forEach(el => { if (el !== totals) el.remove(); });
      totals.classList.add('fl-pf-totals');
      (document.querySelector('#playerProfileCard [data-pf-totals-slot]') || ability).after(totals);
    }
    paintPitchLink();
    window.flSimpleProfile?.(p, agg); // ui-simple.js (PO-341)
  };
  let pitcherAsked = ''; // the pitcher someone chose (the address names him); '' = the page's own first pitcher
  const openPitcher = name => {
    if (!name) return;
    pitcherAsked = (typeof getAggregatedPitcherStats === 'function' ? getAggregatedPitcherStats() : []).some(p => p.name === name) ? name : '';
    if (page() !== 'Pitching') switchMainTab('tabPitching');
    if (typeof window.selectPitcherRow === 'function') window.selectPitcherRow(name);
    showPersonal();
  };
  const showPersonal = () => showPitch('player');
  // The picker and a table row name the pitcher too; a row then shows his section (on a phone the row's detail has the button).
  document.getElementById('pitchingPlayerSelect')?.addEventListener('change', event => { pitcherAsked = event.target.value; });
  document.getElementById('pitchingTableBody')?.addEventListener('click', event => {
    if (event.target.closest('button, a') || !event.target.closest('tr')?.onclick) return;
    pitcherAsked = selectedPitcherName; // eslint-disable-line no-undef
    showPersonal();
  });

  // ---------- 投手 (R14; PO-318: the team, then one pitcher); 投手方針 becomes one line; 「投手排行 ›」 ----------
  const team = document.createElement('div');
  team.id = 'flPitchTeam';
  team.className = 'space-y-4';
  if (pitchFirst) {
    pitchFirst.firstElementChild.after(team);
    const advice = document.getElementById('pitchingTacticalAdvisoryCard')?.closest('section');
    if (advice) { advice.hidden = true; advice.classList.add('fl-merged'); }
    const lead = pitchFirst.querySelector('h2')?.closest('div')?.parentElement?.querySelector('p');
    if (lead) lead.textContent = '全隊投手先看保送和三振；點名字看那一位的投球。';
  }
  const renderTeam = () => {
    if (!team.isConnected || !shown('panelPitching')) return;
    renderPitchRank(); paintPitchCompare();
    // No pitcher in this range: every view keeps its tab and its title and says so in one line (shared addresses still open).
    const none = !(typeof getAggregatedPitcherStats === 'function' && getAggregatedPitcherStats().length);
    [pitchSection, pitchRank, pitchCompare].forEach(el => {
      if (none && !el.querySelector(':scope > .fl-pitch-none')) el.firstElementChild?.insertAdjacentHTML('afterend', '<p class="fl-pitch-none text-sm text-slate-300" data-pitch-empty></p>');
      const line = none && el.querySelector(':scope > .fl-pitch-none');
      if (line) line.textContent = window.flFirstLoad ? '資料載入中…' : '這段期間還沒有投手的守備紀錄。';
      el.classList.toggle('is-empty', none);
    });
    const list = pitchers().filter(p => p.tbf > 0);
    const sum = k => list.reduce((a, p) => a + (Number(p[k]) || 0), 0);
    const bf = sum('tbf'), bb = sum('bb'), k = list.reduce((a, p) => a + (Number(p.rankInputs?.k) || 0), 0);
    const tile = (label, value) => `<div class="fl-g2-tile"><div class="fl-g2-tile-label">${label}</div><div class="fl-g2-tile-num font-mono">${value}</div></div>`;
    const rateOf = p => p.rankInputs?.rankBy?.bbRate;
    const ranked = list.filter(p => p.rankInputs?.eligible && rateOf(p) !== null && rateOf(p) !== undefined).sort((a, b) => rateOf(a) - rateOf(b));
    // The grey line behind each bar is the whole 100 %, so a bar is drawn on that scale.
    const bars = list.slice().sort((a, b) => (rateOf(a) ?? 9) - (rateOf(b) ?? 9)).map(p => {
      const r = rateOf(p);
      return `<button type="button" class="fl-pitch-bar" data-pitcher="${esc(p.name)}"><span class="fl-pitch-bar-row"><span class="fl-pitch-bar-name">${esc(p.name)}</span><span class="font-mono">${pct(r)}<span class="fl-pitch-bar-n">・${p.tbf} 打者</span></span></span>`
        + `<span class="fl-pitch-bar-track"><span style="width:${r === null || r === undefined ? 0 : Math.max(2, r * 100)}%"></span></span></button>`;
    }).join('');
    const kRate = p => p.rankInputs?.rankBy?.kRate;
    const kBest = ranked.slice().sort((a, b) => (kRate(b) || 0) - (kRate(a) || 0))[0];
    // G3 round 2 (AUDIT_1215 76): no pitcher in this range -> one plain empty line, not four 「—／0」 tiles and a
    // sentence about a threshold nobody has reached.
    if (!list.length) {
      const empty = '<div class="fl-pitch-head"><p data-pitch-line data-pitch-empty>' + (window.flFirstLoad ? '資料載入中…' : '這段期間還沒有投手的守備紀錄。') + '</p></div>';
      if (team.innerHTML !== empty) team.innerHTML = empty;
      return;
    }
    const line = ranked.length ? `保送率最低的是 ${esc(ranked[0].name)}（${pct(rateOf(ranked[0]))}）${kBest ? `，三振率最高的是 ${esc(kBest.name)}（${pct(kRate(kBest))}）` : ''}。`
      : (l => l ? `保送率最低的是 ${esc(l.name)}（${pct(rateOf(l))}，面對 ${l.tbf} 位打者）。` : '')(list.filter(p => rateOf(p) !== null && Number.isFinite(rateOf(p))).sort((a, b) => rateOf(a) - rateOf(b))[0]);
    const html = `<div class="fl-pitch-head"><p data-pitch-line>${line}</p><button type="button" class="fl-more-link fl-g2-link" data-go="pitch-rank">投手排行 ›</button></div>`
      + `<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${tile('全隊保送率', pct(bf ? bb / bf : null))}${tile('全隊三振率', pct(bf ? k / bf : null))}${tile('面對打者', bf)}${tile('登板投手', list.length)}</div>`
      + (list.length ? `<div class="fl-pitch-bars"><h3>每位投手的保送率 <span>越短越好・點名字看他的投球</span></h3>${bars}</div>` : '');
    if (team.innerHTML !== html) team.innerHTML = html;
  };
  team.addEventListener('click', event => {
    if (event.target.closest('[data-go="pitch-rank"]')) { showPitch('rank'); return; }
    const bar = event.target.closest('[data-pitcher]');
    if (bar) openPitcher(bar.dataset.pitcher);
  });

  // ---------- 排行 (R6; PO-318: batters only, pitchers rank in 投手): one row 本季／生涯＋指標; the first number in the top 25% ----------
  const lbSection = document.querySelector('#panelLeaderboard > section');
  const lbControls = lbSection?.querySelector('.lb-controls');
  const lbMetric = document.getElementById('leaderboardMetricSelect')?.parentElement;
  const lbBar = document.createElement('div');
  lbBar.id = 'flLbBar';
  lbBar.className = 'fl-lb-bar';
  // G3 round 2 (AUDIT_1215 54): 本季／生涯 is a segmented switch (was one chip that flipped on tap).
  lbBar.innerHTML = '<span class="fl-lb-span" data-lb-span></span>';
  const lbPitch = document.createElement('div');
  lbPitch.id = 'leaderboardPitching';
  const lbCareer = document.createElement('div');
  lbCareer.id = 'leaderboardCareer';
  lbCareer.hidden = true;
  const lbAfter = document.createElement('div');
  lbAfter.className = 'fl-lb-after';
  let lbSpan = 'season', lbPitchKey = 'bbRate';
  if (lbSection && lbControls && lbMetric) {
    lbControls.before(lbBar);
    lbBar.append(lbMetric);
    // KI-AUD1215-55: on a phone the closed metric box is narrow, so an option shows its name without the bracketed note
    // (「每 3 出局估計得分指數（100＝隊平均）」→「每 3 出局估計得分指數」); the full words come back on wider screens.
    const lbSel = lbMetric.querySelector('select'), lbPhone = matchMedia('(max-width: 767.98px)');
    const lbShort = () => lbSel && [...lbSel.options].forEach(o => {
      const short = o.textContent.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim();
      if (lbPhone.matches && short && short !== o.textContent.trim()) o.label = short; else if (o.hasAttribute('label')) o.removeAttribute('label');
    });
    lbShort(); lbPhone.addEventListener('change', lbShort);
    if (lbSel) new MutationObserver(lbShort).observe(lbSel, {childList: true, subtree: true, characterData: true});
    // LB-03/04: the threshold and the metric's explanation come after the podium (details after the answer).
    const podium = document.getElementById('leaderboardPodium');
    podium.after(lbAfter);
    lbAfter.append(lbControls, document.getElementById('leaderboardMetricCard'));
    lbSection.append(lbCareer);
    // WO-21 (blank-user test): people look for pitchers here first (PO-318 keeps their ranking in 投手), so the way there is on the page.
    const toPitch = document.createElement('button');
    toPitch.type = 'button'; toPitch.id = 'flLbToPitch'; toPitch.dataset.go = 'pitch-rank'; toPitch.textContent = '投手排行 ›';
    toPitch.addEventListener('click', () => window.wo20.openPitchView('rank', {key: 'bbRate'}));
    (document.querySelector('.ui-page-heading') || lbSection).append(toPitch); // on the date's line, so the table does not move down
    lbCareer.addEventListener('click', event => {
      const b = event.target.closest('[data-record-player]');
      if (b) openProfileOf(b.dataset.recordPlayer);
    });
  }
  const pkeyBox = document.createElement('div');
  pkeyBox.className = 'fl-lb-pkey';
  if (pitchFirst) {
    const head = pitchRank.firstElementChild, title = head.querySelector('h3'), note = head.querySelector('p');
    if (title) title.textContent = '投手排行';
    head.after(pkeyBox, lbPitch);
    // KI-G4-PITCH-RANK-MESSY: the ranking answers first; the full table follows, with its own two notes.
    const all = document.createElement('div');
    all.className = 'fl-all fl-prank-all';
    all.innerHTML = '<h3>全部數字</h3>';
    if (note) all.append(note);
    const base = head.querySelector(':scope > span');
    if (base) all.append(base);
    const full = document.getElementById('pitchingTableBody');
    if (full) all.append(full.closest('.overflow-x-auto'));
    lbPitch.after(all);
  }
  const batOnly = () => (lbSection ? [lbMetric, lbAfter, document.getElementById('leaderboardPodium'),
    document.getElementById('leaderboardTableBody')?.closest('table')?.parentElement, lbSection.querySelector('[data-leaderboard-footnote]')].filter(Boolean) : []);
  // PO-258 補2 (asked 12/15, missed until 12/24): five ways to rank, not two. The two rates keep the error-range ranks of
  // StatsCore.pitcherRankIntervals; the other three are ordered by value among pitchers with enough batters faced.
  const PITCH_KEYS = [
    {key: 'bbRate', label: '保送率', chip: '保送', low: true, team: p => [p.bb, p.tbf]}, {key: 'kRate', label: '三振率', chip: '三振', low: false, team: p => [p.k_total, p.tbf]},
    {key: 'hitRate', label: '場內被安打率', chip: '被安打', low: true, team: p => [p.hits, p.bip], field: true, of: p => p.bipHitPct},
    {key: 'onRate', label: '被上壘率', chip: '被上壘', low: true, team: p => [p.hits + p.bb, p.tbf], field: true, of: p => p.tbf ? (p.hits + p.bb) / p.tbf : null},
    {key: 'free', label: '無保送半局', chip: '無保送局', low: false, team: p => (p.walkFree && p.walkFree.halves ? [p.walkFree.walkFree, p.walkFree.halves] : [0, 0]), of: p => p.walkFree && p.walkFree.halves ? p.walkFree.rate : null}];
  const renderPitchRank = () => {
    const pkey = seg('投球指標', PITCH_KEYS.map(k => [k.key, k.chip]), lbPitchKey);
    if (pkeyBox.innerHTML !== pkey) pkeyBox.innerHTML = pkey;
    const rows = pitchers().filter(p => p.tbf > 0).map(p => ({...p.rankInputs, name: p.name, free: p.walkFree && p.walkFree.halves ? p.walkFree.rate : null}));
    const def = PITCH_KEYS.find(k => k.key === lbPitchKey) || PITCH_KEYS[0], lower = def.low;
    if (def.of) for (const p of pitchers()) { const r = rows.find(x => x.name === p.name); if (r) r.rankBy = {...r.rankBy, [def.key]: def.of(p)}; }
    const valued = def.of ? rows.filter(r => r.eligible && r.rankBy[def.key] !== null && Number.isFinite(Number(r.rankBy[def.key]))) : [];
    const ranks = def.of ? valued.map(r => { const v = r.rankBy[def.key], n = 1 + valued.filter(x => lower ? x.rankBy[def.key] < v : x.rankBy[def.key] > v).length; return {name: r.name, value: v, place: n}; })
      : window.StatsCore && typeof StatsCore.pitcherRankIntervals === 'function' ? StatsCore.pitcherRankIntervals(rows, lbPitchKey, lower) : [];
    const byName = new Map(ranks.map(r => [r.name, r]));
    const sorted = rows.slice().sort((a, b) => {
      const ra = byName.get(a.name), rb = byName.get(b.name);
      if (ra && rb) return lower ? ra.value - rb.value : rb.value - ra.value;
      if (ra || rb) return ra ? -1 : 1;
      const va = a.rankBy ? a.rankBy[lbPitchKey] : null, vb = b.rankBy ? b.rankBy[lbPitchKey] : null; // PO-367: the others keep the same order, unplaced
      return va === null || va === undefined ? 1 : vb === null || vb === undefined ? -1 : lower ? va - vb : vb - va;
    });
    // WO-47 (PO-383): the pitchers with fewer batters faced are placed too, counted on from the ones above them.
    const rest = sorted.filter(r => !byName.has(r.name) && r.rankBy && r.rankBy[def.key] !== null && Number.isFinite(Number(r.rankBy[def.key])));
    const placed = byName.size, fewPlace = new Map(rest.map(r => [r.name, placed + 1 + rest.filter(x => (lower ? x.rankBy[def.key] < r.rankBy[def.key] : x.rankBy[def.key] > r.rankBy[def.key])).length]));
    const first = sorted[0] && (byName.get(sorted[0].name) || (fewPlace.has(sorted[0].name) ? {value: sorted[0].rankBy[def.key]} : null));
    // G3 round 2 (AUDIT_1215 76): no pitcher rows -> one empty line instead of a header-only table.
    if (!rows.length) {
      const empty = '<p class="fl-pitch-empty" data-pitch-empty>' + (window.flFirstLoad ? '資料載入中…' : '這段期間還沒有投手的守備紀錄，排行先空著。') + '</p>';
      if (lbPitch.innerHTML !== empty) lbPitch.innerHTML = empty;
      return;
    }
    // WO-47: the headline says whose best it is when someone with fewer batters faced has a better number below.
    const T47 = STATS_THRESHOLDS.pitcher.rankTbf, beaten = first && byName.has(sorted[0].name) && rest.some(r => (lower ? r.rankBy[def.key] < first.value : r.rankBy[def.key] > first.value));
    const val = r => (r.rankBy ? r.rankBy[def.key] : null), num = v => v !== null && v !== undefined && Number.isFinite(Number(v));
    const sums = pitchers().filter(p => p.tbf > 0).map(def.team).reduce((s, x) => [s[0] + (x[0] || 0), s[1] + (x[1] || 0)], [0, 0]);
    const team = sums[1] ? sums[0] / sums[1] : null, max = Math.max(...sorted.map(r => (num(val(r)) ? Number(val(r)) : 0)), team || 0) || 1;
    const at = v => `${(Math.max(0, Math.min(1, v / max)) * 100).toFixed(1)}%`;
    const html = (first ? `<h4 class="fl-prank-title">${esc(sorted[0].name)}${def.label} ${pct(first.value)}，${beaten ? `滿 ${T47} 打者裡` : '全隊'}最${lower ? '低' : '高'}</h4>` : '')
      + `<div class="fl-prank" role="list">${team === null ? '' : `<div class="fl-prank-row fl-prank-team" aria-hidden="true"><span></span><span></span><span class="fl-prank-bar"><i style="left:${at(team)}"${team / max > .5 ? ' data-end' : ''}>隊平均 ${pct(team)}</i></span><span></span></div>`}`
      + sorted.map((r, i) => {
        const k = byName.get(r.name), v = val(r);
        const rank = k ? `${k.place}` : String(fewPlace.get(r.name) || '');
        return `<div role="listitem"><button type="button" class="fl-prank-row${k ? '' : ' is-few'}" data-pitcher="${esc(r.name)}"><span class="fl-prank-no">${rank}</span><span class="fl-prank-who"><b>${esc(r.name)}</b><small>${r.bf} 打者</small></span><span class="fl-prank-bar"><u style="width:${num(v) ? at(v) : '0'}"${i === 0 && k ? ' data-key' : ''}></u>${team === null ? '' : `<em style="left:${at(team)}"></em>`}</span><b class="fl-prank-val">${pct(v)}</b></button></div>`;
      }).join('') + '</div>'
      // R6: the range rank is explained once, in one sentence (G3 round 2, AUDIT_1215 11: no formula for the two rates).
      + `<p class="fl-lb-note">${def.field ? '這個數字也受守備影響' : def.of ? '一個半局都沒有保送的比例' : `越${lower ? '短' : '長'}越好`}${rows.some(r => !r.eligible) ? '；面對打者少的接著往下排' : ''}。</p>`;
    if (lbPitch.innerHTML !== html) lbPitch.innerHTML = html;
  };
  const renderCareerRank = () => {
    const html = window.teamRecords && typeof teamRecords.careerHtml === 'function' ? teamRecords.careerHtml() : '';
    if (lbCareer.innerHTML !== html) lbCareer.innerHTML = html;
  };
  const applyLb = () => {
    if (!lbSection) return;
    const spanBox = lbBar.querySelector('[data-lb-span]');
    const span = seg('排行範圍', [['season', '本季'], ['career', '生涯']], lbSpan);
    if (spanBox.innerHTML !== span) spanBox.innerHTML = span;
    const showBat = lbSpan === 'season';
    batOnly().forEach(el => el.classList.toggle('fl-mode-off', !showBat));
    lbCareer.hidden = lbSpan !== 'career';
    if (!lbCareer.hidden) renderCareerRank();
  };
  lbBar.addEventListener('click', event => {
    const s = event.target.closest('[data-seg="排行範圍"]');
    if (s) { lbSpan = s.dataset.v; applyLb(); }
  });
  pkeyBox.addEventListener('click', event => {
    const k = event.target.closest('[data-seg="投球指標"]');
    if (k) { lbPitchKey = k.dataset.v; renderPitchRank(); }
  });
  lbPitch.addEventListener('click', event => {
    const p = event.target.closest('[data-pitcher]');
    if (p) openPitcher(p.dataset.pitcher);
  });
  const setLeaderboard = (what, span) => { if (what === 'pitch') { showPitch('rank'); return; } lbSpan = span || lbSpan; applyLb(); };
  function openLeaderboard(what, span) { if (what === 'pitch') { showPitch('rank'); return; } lbSpan = span || 'season'; switchMainTab('tabLeaderboard'); applyLb(); }

  // ---------- 比較 (R7, D3/D4 B 版): 「A ▾ 對 B ▾」 on one row with their first numbers (batters; pitchers compare in 投手) ----------
  const cmpPanel = document.getElementById('panelCompare');
  const selA = document.getElementById('comparePlayerA'), selB = document.getElementById('comparePlayerB');
  const cmpGrid = document.getElementById('compareCardA')?.closest('.grid');
  const cmpHead = document.createElement('div');
  cmpHead.id = 'flCompareHead';
  cmpHead.className = 'fl-cmp-head';
  cmpHead.dataset.flBarAfter = '';
  // KI-PO1215-COMPARE-NUM: each big number carries its own name right after it (it sat unnamed under the player).
  cmpHead.innerHTML = '<div class="fl-cmp-pair"><div class="fl-cmp-tile fl-cmp-a"><button type="button" class="fl-cmp-face"></button><span class="fl-cmp-val"><b class="fl-cmp-num font-mono">—</b><span class="fl-cmp-unit"></span></span></div><span class="fl-cmp-vs">vs</span>'
    + '<div class="fl-cmp-tile fl-cmp-b"><button type="button" class="fl-cmp-face"></button><span class="fl-cmp-val"><b class="fl-cmp-num font-mono">—</b><span class="fl-cmp-unit"></span></span></div></div><div class="fl-cmp-foot"><span class="fl-cmp-base"></span><span class="fl-cmp-base"></span></div>';
  // PO-372 (12/25): who is compared comes first: photo, name and number of both, then the radar. Same head for two pitchers.
  const paintFace = (tile, name, open) => {
    const btn = tile.querySelector('.fl-cmp-face'), html = name ? renderAvatarElement(name, 'w-full h-full text-4xl') : '';
    if (btn._html !== html) { btn._html = html; btn.innerHTML = html; btn.setAttribute('aria-label', `看${name}的檔案`); }
    btn.hidden = !name;
    btn.onclick = () => open(name);
  };
  if (cmpPanel && selA && selB && cmpGrid) {
    cmpHead.querySelector('.fl-cmp-a .fl-cmp-face').after(selA);
    cmpHead.querySelector('.fl-cmp-b .fl-cmp-face').after(selB);
    cmpPanel.prepend(cmpHead);
    // The old 「選手 A（藍方）」 rows only held the pickers; the cards keep their details under them.
    cmpGrid.querySelectorAll(':scope > div > .flex.items-center.justify-between').forEach(row => row.classList.add('fl-cmp-oldrow'));
  }
  const paintCompare = agg => {
    if (!cmpPanel || !selA.isConnected) return;
    const nums = cmpHead.querySelectorAll('.fl-cmp-num');
    const unit = '攻擊指數';
    cmpHead.querySelectorAll('.fl-cmp-unit').forEach(u => { if (u.dataset.unit !== unit) { u.dataset.unit = unit; u.textContent = unit; } });
    {
      const players = (agg && agg.players) || (typeof getAnalysisAgg === 'function' ? getAnalysisAgg().players : []) || [];
      [selA.value, selB.value].forEach((n, i) => {
        const p = players.find(x => x.name === n), v = Number(p && p.ops_plus);
        nums[i].textContent = p && p.pa > 0 && Number.isFinite(v) ? String(Math.round(v)) : '—';
        paintFace(cmpHead.querySelectorAll('.fl-cmp-tile')[i], n, openProfileOf);
      });
      cmpHead.querySelectorAll('.fl-cmp-base').forEach(base => { base.textContent = '100＝隊平均'; }); // under each number
    }
  };
  [selA, selB].forEach(s => s && s.addEventListener('change', () => requestAnimationFrame(() => paintCompare())));

  // ---------- 投手 → 比較 (WO-58, PO-443): the batters' order: who, the radar, ten batters, every number, game by game (app-pitching.js) ----------
  const cmpBox = document.createElement('div');
  cmpBox.className = 'fl-pcmp';
  cmpBox.innerHTML = `<div class="fl-cmp-pair">${['第一位投手', '第二位投手'].map((t, i) => `<div class="fl-cmp-tile fl-cmp-${'ab'[i]}"><button type="button" class="fl-cmp-face"></button><select aria-label="${t}" data-pcmp="${i}"></select><span class="fl-cmp-val"><b class="fl-cmp-num font-mono">—</b><span class="fl-cmp-unit">保送率</span><span class="fl-cmp-base"></span></span></div>`).join('<span class="fl-cmp-vs">vs</span>')}</div>
    <p class="fl-lb-note" data-pcmp-alone hidden>這段期間要有兩位投手才能比較。</p>
    <div class="rad-top" data-pcmp-part><div class="fl-cmp-radar"><h3 class="rad-title" data-radar-lead="pitcherCompareChart">四項能力</h3><div class="g3-radar-box"><canvas id="pitcherCompareChart"></canvas></div></div><div class="rad-side"></div></div>
    <div class="fl-all" data-pcmp-part><h3>全部數字</h3><div data-pcmp-bars></div><p class="fl-lb-note" data-pcmp-count></p><p class="fl-lb-note" data-compare-note>有顏色的數字，是比較好的那位。</p><div class="overflow-x-auto"><table class="w-full text-left text-xs whitespace-nowrap" data-pcmp-table></table></div></div>
    <div class="fl-all" data-pcmp-part data-pcmp-walks></div>`;
  pitchCompare.append(cmpBox);
  const pair = ['', ''];
  // The radar and the table sit at the end of a long page: they are drawn when the section comes near the screen, so opening 投手
  // does not wait for them (0.12 s on a slow phone).
  let pcmpDue = null, pcmpNear = !('IntersectionObserver' in window);
  const drawPitchCompare = () => { const go = pcmpDue; pcmpDue = null; if (go) go(); };
  if (!pcmpNear) new IntersectionObserver(entries => { pcmpNear = entries[entries.length - 1].isIntersecting; if (pcmpNear) drawPitchCompare(); }, {rootMargin: '700px 0px'}).observe(pitchCompare);
  function paintPitchCompare(now = false) { // now: this view was asked for, so it is drawn before the page moves to it
    const all = pitchers().filter(p => p.tbf > 0).sort((a, b) => b.tbf - a.tbf);
    if (!all.some(p => p.name === pair[0])) pair[0] = all[0]?.name || '';
    if (!all.some(p => p.name === pair[1]) || pair[1] === pair[0]) pair[1] = (all.find(p => p.name !== pair[0]) || {}).name || '';
    const options = all.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
    cmpBox.querySelectorAll('select').forEach((s, i) => { if (s.dataset.key !== options) { s.dataset.key = options; s.innerHTML = options; } s.value = pair[i]; });
    const [a, b] = pair.map(n => all.find(p => p.name === n));
    cmpBox.querySelectorAll('.fl-cmp-tile').forEach((tile, i) => {
      const p = [a, b][i];
      paintFace(tile, p ? p.name : '', n => window.wo20.openPitcher(n));
      tile.querySelector('.fl-cmp-num').textContent = p && p.tbf ? pct(p.bb / p.tbf) : '—';
      tile.querySelector('.fl-cmp-base').textContent = `隊平均 ${pct(all.reduce((t, x) => t + (x.bb || 0), 0) / all.reduce((t, x) => t + x.tbf, 0))}`;
    });
    cmpBox.querySelector('[data-pcmp-alone]').hidden = Boolean(a && b);
    cmpBox.querySelectorAll('[data-pcmp-part]').forEach(el => { el.hidden = !(a && b); });
    pcmpDue = a && b ? () => window.renderPitcherCompare(cmpBox, a, b, all) : null;
    if (pcmpNear || now) drawPitchCompare();
  }
  cmpBox.addEventListener('change', event => {
    const i = Number(event.target.dataset.pcmp);
    if (event.target.value === pair[1 - i]) pair[1 - i] = pair[i]; // choosing the other one swaps them
    pair[i] = event.target.value;
    paintPitchCompare();
  });
  const pitchState = () => ({view: pitchView, key: lbPitchKey, a: pair[0], b: pair[1]});
  const openPitchView = (view, o = {}) => {
    if (o.key) lbPitchKey = PITCH_KEYS.some(k => k.key === o.key) ? o.key : 'bbRate';
    if (o.a) pair[0] = o.a;
    if (o.b) pair[1] = o.b;
    showPitch(view);
  };

  // ---------- 分析 (R13): the chart's four pickers fold under 「設定」; one summary line stays on the surface ----------
  const ccGrid = document.getElementById('customChartType')?.closest('.grid');
  let paintCcSum = () => {};
  if (ccGrid) {
    const head = ccGrid.previousElementSibling;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'fl-fold-toggle fl-cc-toggle';
    toggle.textContent = '設定';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'flCustomChartSettings');
    ccGrid.id = 'flCustomChartSettings';
    ccGrid.classList.add('fl-mode-off');
    const sum = document.createElement('p');
    sum.className = 'fl-cc-sum';
    const label = id => { const s = document.getElementById(id); return s && s.selectedOptions[0] ? s.selectedOptions[0].textContent.replace(/\s*[（(][^）)]*[）)]\s*/g, '').trim() : ''; };
    const paintSum = () => {
      const pair = document.getElementById('customChartType')?.value === 'pair';
      const parts = [[pair ? '左' : '橫軸', 'customXVar'], [pair ? '右' : '縱軸', 'customYVar']];
      if (document.getElementById('customChartType')?.value === 'bubble') parts.push(['第三項', 'customZVar']);
      const text = `${label('customChartType')}：` + parts.map(([t, id]) => `${t} ${label(id)}`).join('・');
      if (sum.dataset.text === text) return;
      sum.dataset.text = text;
      // G3 round 2 (G3_VERIFY 7): each 「軸 名稱」 pair stays on one line (no 「第三項／打席數」 break).
      sum.replaceChildren(`${label('customChartType')}：`, ...parts.flatMap(([t, id], i) => {
        const pair = document.createElement('span'); pair.className = 'ui-nobr'; pair.textContent = `${t} ${label(id)}`;
        return i ? ['・', pair] : [pair];
      }));
    };
    head?.append(toggle);
    head?.classList.add('fl-cc-head');
    ccGrid.before(sum);
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      ccGrid.classList.toggle('fl-mode-off', !open);
    });
    ccGrid.addEventListener('change', paintSum);
    paintSum();
    paintCcSum = paintSum;
  }

  // ---------- 總覽 (R12): the backup button says what it does ----------
  const backup = document.getElementById('downloadBackupBtn');
  if (backup) backup.textContent = '下載備份';

  // ---------- L-20: pages the date range does not change do not show the range chip ----------
  const NO_DATE = new Set(['Scorebook', 'Games', 'Records', 'Health', 'Glossary', 'Changelog']);
  const paintDateChip = key => {
    const off = NO_DATE.has(key || page());
    ['uiDatePill', 'uiDateClear'].forEach(id => {
      const el = document.getElementById(id);
      if (el && el.hasAttribute('data-fl-off') !== off) el.toggleAttribute('data-fl-off', off);
    });
  };

  // ---------- Hooks: one owner per drawing function ----------
  window.siteHooks.after('renderPlayerProfile', OWNER, drawProfile);
  window.siteHooks.after('renderComparison', OWNER, agg => paintCompare(agg));
  window.siteHooks.after('switchMainTab', OWNER, tabId => {
    paintDateChip(String(tabId || '').replace(/^tab/, ''));
    if (tabId === 'tabPitching') renderTeam();
    else if (tabId === 'tabLeaderboard') applyLb();
    else if (tabId === 'tabCompare') paintCompare();
  });
  window.siteHooks.after('renderAll', OWNER, () => {
    if (shown('panelPitching')) renderTeam();
    if (shown('panelLeaderboard')) applyLb();
    paintCcSum();
  });
  paintDateChip();

  window.wo20 = Object.assign(window.wo20 || {}, {pickPlayer, openPlayer: openProfileOf, openPitcher, hasPitching, pitcherAsked: () => pitcherAsked, openLeaderboard, setLeaderboard, compareWith, pitchState, openPitchView});
})();

// ---------- WO-20 G2 網址與返回鍵 (總監裁定 1–4; UX_FLOW_AUDIT NAV-4/NAV-5; docs/DESIGN.md §4.7 L-07～L-10) ----------
// Every page has an address in the hash, with what it shows: #/player/<名字>, #/pitching/<投手>, #/pitching/rank?k=kRate, #/pitching/compare/<A>/<B>, #/game/<比賽 id>,
// #/glossary/<條目>, #/compare/<A>/<B>, #/leaderboard?span=career&m=<指標>, #/overview … (主頁: no hash).
// A reload, a shared link or a bookmark opens the same screen. The date range stays in ?range= (the range chip writes it).
// History: one user action is one entry. Work the site does on the way (主頁「近期比賽」 opens 場記 and then 覆盤 in one tap)
// is settled once, after the new page has painted (pushState talks to the browser process and would delay the switch), so
// the pages passed through leave nothing behind. Another player, game or entry on the same page replaces the entry.
// An open layer (更多 sheet / tablet drawer, 工具, 搜尋, 覆盤 ⋯ sheets, a tap-open explanation) gets its own entry: Back
// closes it and leaves the page and its scroll where they were; closing it any other way takes that entry back out.
// Leaving a page keeps its scroll position in its entry; Back returns to it.
(() => {
  if (!window.siteHooks || typeof window.switchMainTab !== 'function' || !window.history || typeof history.pushState !== 'function') return;
  const OWNER = 'wo20-route';
  const SLUG = {tabOverview: 'overview', tabProfile: 'player', tabLeaderboard: 'leaderboard', tabAnalytics: 'analytics', tabCompare: 'compare',
    tabLineup: 'lineup', tabScorebook: 'scorebook', tabGames: 'game', tabPitching: 'pitching', tabRecords: 'records', tabGlossary: 'glossary',
    tabHealth: 'health', tabChangelog: 'changelog'};
  const TAB = Object.fromEntries(Object.entries(SLUG).map(([tab, slug]) => [slug, tab]));
  const $ = id => document.getElementById(id);
  const enc = encodeURIComponent;
  const dec = s => { try { return decodeURIComponent(s); } catch (error) { return s; } };
  const norm = route => dec(String(route || '').replace(/^#/, ''));
  // The site's own selections are top-level `let`s in app-shell.js; read through a guard so a missing one never throws.
  const site = (read, fallback) => { try { return read(); } catch (error) { return fallback; } };
  const tabNow = () => site(() => currentTabId, 'tabHome'); // eslint-disable-line no-undef
  const pressed = (root, name) => (root && root.querySelector(`[data-seg="${name}"][aria-pressed="true"]`)?.dataset.v) || '';
  const tapSeg = (root, name, value) => { const b = root && root.querySelector(`[data-seg="${name}"][data-v="${value}"]`); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); };
  const metricSelect = $('leaderboardMetricSelect');
  const defaultMetric = metricSelect ? metricSelect.value : '';
  let glossKey = '';

  // ---------- Where the site is now, as an address ----------
  function routeNow() {
    const tab = tabNow(), slug = SLUG[tab];
    if (!slug) return '';
    let path = `/${slug}`;
    const q = [];
    if (tab === 'tabProfile') {
      const name = site(() => selectedPlayerName, ''); // eslint-disable-line no-undef
      if (name) path += `/${enc(name)}`;
    } else if (tab === 'tabPitching') {
      const st = window.wo20?.pitchState?.() || {}, name = window.wo20?.pitcherAsked?.() || '';
      if (st.view === 'rank') { path += '/rank'; if (st.key !== 'bbRate') q.push(`k=${enc(st.key)}`); }
      else if (st.view === 'compare') path += `/compare${st.a && st.b ? `/${enc(st.a)}/${enc(st.b)}` : ''}`;
      else if (name && st.view) path += `/${enc(name)}`;
    } else if (tab === 'tabGames') {
      const id = window.gameAnalysis && typeof gameAnalysis.current === 'function' ? gameAnalysis.current() : '';
      if (id) path += `/${enc(id)}`;
    } else if (tab === 'tabGlossary') {
      if (glossKey) path += `/${enc(glossKey)}`;
    } else if (tab === 'tabCompare') {
      const a = site(() => comparePlayerAName, ''), b = site(() => comparePlayerBName, ''); // eslint-disable-line no-undef
      if (a && b) path += `/${enc(a)}/${enc(b)}`;
    } else if (tab === 'tabLeaderboard') {
      const bar = $('flLbBar');
      if (pressed(bar, '排行範圍') === 'career') q.push('span=career');
      else if (metricSelect && metricSelect.value && metricSelect.value !== defaultMetric) q.push(`m=${enc(metricSelect.value)}`);
    }
    return path + (q.length ? `?${q.join('&')}` : '');
  }
  function parse(route) {
    const [path, query = ''] = String(route || '').replace(/^#/, '').split('?');
    const parts = path.split('/').filter(Boolean).map(dec);
    return {tab: parts.length ? TAB[parts[0]] || 'tabHome' : 'tabHome', a: parts[1] || '', b: parts[2] || '', c: parts[3] || '', q: new URLSearchParams(query)};
  }
  // ---------- Open an address (Back / Forward, a reload, a shared link) ----------
  function applyRoute(route) {
    const r = parse(route), view = r.q.get('view') || 'bat';
    // PO-318: the old 投球 addresses of 排行, 比較 and 檔案 open the same thing in 投手.
    if (window.wo20 && (r.tab === 'tabPitching' && r.a === 'rank' || r.tab === 'tabLeaderboard' && r.q.get('what') === 'pitch')) {
      wo20.openPitchView('rank', {key: r.q.get('k') || 'bbRate'});
    } else if (window.wo20 && (r.tab === 'tabPitching' && r.a === 'compare' || r.tab === 'tabCompare' && view === 'pitch')) {
      wo20.openPitchView('compare', r.tab === 'tabPitching' ? {a: r.b, b: r.c} : {a: r.a, b: r.b});
    } else if (window.wo20 && r.tab === 'tabPitching' && !r.a) {
      wo20.openPitchView('');
    } else if (r.a && window.wo20 && (r.tab === 'tabPitching' || r.tab === 'tabProfile' && view === 'pitch' && wo20.hasPitching(r.a))) {
      wo20.openPitcher(r.a);
    } else if (r.tab === 'tabProfile') {
      if (r.a) selectedPlayerName = r.a; // eslint-disable-line no-undef
      switchMainTab('tabProfile');
    } else if (r.tab === 'tabGames') {
      if (window.gameAnalysis && typeof gameAnalysis.open === 'function') gameAnalysis.open(r.a || null); else switchMainTab('tabGames');
    } else if (r.tab === 'tabGlossary') {
      if (r.a && typeof window.openGlossaryCard === 'function') window.openGlossaryCard(r.a); else { glossKey = ''; switchMainTab('tabGlossary'); }
    } else if (r.tab === 'tabCompare') {
      if (r.a && r.b) { comparePlayerAName = r.a; comparePlayerBName = r.b; } // eslint-disable-line no-undef
      switchMainTab('tabCompare');
    } else if (r.tab === 'tabLeaderboard') {
      switchMainTab('tabLeaderboard');
      if (window.wo20 && typeof wo20.setLeaderboard === 'function') wo20.setLeaderboard('bat', r.q.get('span') === 'career' ? 'career' : 'season');
      const m = r.q.get('m') || defaultMetric;
      if (metricSelect && metricSelect.value !== m && [...metricSelect.options].some(o => o.value === m)) {
        metricSelect.value = m;
        metricSelect.dispatchEvent(new Event('change', {bubbles: true}));
      }
    } else switchMainTab(r.tab);
  }
  document.addEventListener('ui-section', () => { if (tabNow() === 'tabPitching') schedule(); }); // its four tabs have addresses
  // 「完整說明 ›」, the leaderboard's ⓘ and the search all open an entry through openGlossaryCard: remember which one.
  const openCard = window.openGlossaryCard;
  if (typeof openCard === 'function') {
    window.openGlossaryCard = function (key) {
      const shown = openCard.apply(this, arguments);
      glossKey = shown === false ? '' : String(key || '');
      schedule();
      return shown;
    };
  }

  // ---------- Layers Back closes first (總監裁定 3) ----------
  const overlayNow = () => {
    const c = document.body.classList;
    if (document.querySelector('body > .ui-touch-detail')) return 'detail';
    if ($('flSearch')) return 'search';
    if (c.contains('v2r-sheet-on')) return 'sheet';
    if (c.contains('fl-tools-open')) return 'tools';
    if (c.contains('ui-nav-open')) return 'nav';
    return '';
  };
  function closeOverlays() {
    if (window.uiTouchDetail && typeof uiTouchDetail.close === 'function') uiTouchDetail.close();
    document.querySelector('#flSearch .fl-search-close')?.click();
    if (document.body.classList.contains('v2r-sheet-on')) window.reviewV2?.sheet?.close?.();
    if (document.body.classList.contains('fl-tools-open')) document.querySelector('#flTools .fl-tools-done')?.click();
    if (document.body.classList.contains('ui-nav-open')) document.querySelector('.ui-nav-backdrop')?.click();
  }

  // ---------- Writing history ----------
  // The date range the site shows, as the range chip writes it (ui-app.js, 「區間」 chip): kept in every entry's address.
  const rangeKey = () => {
    const s = $('filterStartDate')?.value || '', e = $('filterEndDate')?.value || '';
    if (!s && !e) return '';
    const m = /^(\d{4})-09-16$/.exec(s);
    if (m && e === `${Number(m[1]) + 1}-09-15`) return String(Number(m[1]) - 1911);
    return `${s}~${e}`;
  };
  const searchNow = () => {
    const params = new URLSearchParams(location.search), key = rangeKey();
    if ((params.get('range') || '') === key) return location.search;
    if (key) params.set('range', key); else params.delete('range');
    const text = params.toString();
    return text ? `?${text}` : '';
  };
  const urlFor = route => location.pathname + searchNow() + (route ? `#${route}` : '');
  const write = (kind, state) => {
    try { history[`${kind}State`]({fl: 1, route: state.route, tab: state.tab, overlay: state.overlay || '', y: Math.round(state.y || 0)}, '', urlFor(state.route)); } catch (error) { /* sandboxed */ }
  };
  const yByTab = {};
  window.addEventListener('scroll', () => { yByTab[tabNow()] = window.scrollY; }, {passive: true});
  let expectPop = 0, popTimer = 0, quiet = false, queued = false, pendingStart = '';
  const back = () => {
    expectPop++;
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { expectPop = 0; schedule(); }, 1000); // a Back that never arrived must not stop the router
    history.back();
  };
  // Compare what is on screen with the current entry and make them agree: one entry per action, never more.
  function settle() {
    if (expectPop > 0) return; // our own Back is on its way; its popstate settles again
    const calm = quiet;
    quiet = false;
    const st = history.state && history.state.fl ? history.state : null;
    const route = routeNow(), tab = tabNow(), overlay = overlayNow();
    if (!st) {
      write('replace', {route, tab, y: window.scrollY});
      if (overlay) write('push', {route, tab, overlay, y: window.scrollY});
      return;
    }
    const same = norm(route) === norm(st.route);
    if (st.overlay) {
      if (overlay) { if (!same || overlay !== st.overlay) write('replace', {route, tab, overlay, y: st.y}); return; }
      // The layer led somewhere (a search result, a drawer page): its entry becomes that page.
      if (!same) { write('replace', {route, tab, y: 0}); return; }
      back(); // closed in place (×, 完成, the backdrop, Esc): take its entry back out
      return;
    }
    if (!same) {
      if (tab !== st.tab && !calm) {
        write('replace', {...st, y: yByTab[st.tab] ?? st.y});
        write('push', {route, tab, y: 0});
        pendingStart = '';
      } else write('replace', {...st, route, tab});
    } else if (location.search !== searchNow()) write('replace', st);
    if (overlay) write('push', {route, tab, overlay, y: window.scrollY});
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => setTimeout(() => { queued = false; settle(); }, 0));
  }
  // What can change the address: a tap, a key, a pick in a list, a page switch, a layer opening or closing.
  // Only real input counts as the user's action: the router's own clicks (closing a layer, a segment) are not trusted events.
  ['click', 'change', 'keydown', 'touchend'].forEach(type => window.addEventListener(type, event => {
    if (!event.isTrusted) return;
    quiet = false;
    schedule();
  }, {capture: true, passive: true}));
  window.siteHooks.after('switchMainTab', OWNER, tabId => {
    if (tabId !== 'tabGlossary') glossKey = '';
    schedule();
  });
  // New data (the first load, a sync) can settle a selection the address asked for before the data was there.
  window.siteHooks.after('renderAll', OWNER, () => {
    if (pendingStart && site(() => allLogs.length, 0)) { // eslint-disable-line no-undef
      const want = pendingStart;
      pendingStart = '';
      if (parse(want).tab === tabNow() && norm(want) !== norm(routeNow())) { quiet = true; applyRoute(want); }
    }
    if (!queued) quiet = true;
    schedule();
  });
  let lastOverlay = overlayNow();
  new MutationObserver(() => {
    const now = overlayNow();
    if (now === lastOverlay) return;
    lastOverlay = now;
    // A layer closing is settled at once, so its entry is gone before the next Back can reach it.
    if (now) schedule(); else settle();
  }).observe(document.body, {attributes: true, attributeFilter: ['class'], childList: true});

  window.addEventListener('popstate', event => {
    const st = event.state;
    if (expectPop > 0 && st && st.fl) { expectPop--; clearTimeout(popTimer); schedule(); return; }
    quiet = true;
    closeOverlays();
    lastOverlay = overlayNow();
    // An entry from before this version kept only the tab; an address typed by hand has no state at all.
    const target = st && st.fl ? st.route : st && st.flTab ? (SLUG[st.flTab] ? `/${SLUG[st.flTab]}` : '') : location.hash.replace(/^#/, '');
    if (norm(target) !== norm(routeNow())) {
      applyRoute(target);
      const y = st && st.fl ? st.y : 0;
      if (y > 0) {
        // After the page's own scroll to the top (ui-comfort.js) and its first frame; once more if charts were still growing.
        const there = routeNow();
        requestAnimationFrame(() => {
          if (norm(routeNow()) !== norm(there)) return;
          window.scrollTo({top: y, left: 0, behavior: 'instant'});
          setTimeout(() => { if (norm(routeNow()) === norm(there) && Math.abs(window.scrollY - y) > 2 && Math.abs(window.scrollY) < 2) window.scrollTo({top: y, left: 0, behavior: 'instant'}); }, 300);
        });
      }
    }
    // Forward onto a layer's entry: the layer is not reopened, so the entry becomes the page's.
    if (!st || !st.fl || st.overlay) write('replace', {route: routeNow(), tab: tabNow(), y: st && st.y});
    schedule();
  });

  // ---------- Opening the site at an address ----------
  try { history.scrollRestoration = 'manual'; } catch (error) { /* older browsers: the browser restores the scroll itself */ }
  const start = location.hash.replace(/^#/, '');
  if (parse(start).tab !== 'tabHome') {
    applyRoute(start);
    pendingStart = start;
  }
  // The first entry is this page (Home or the address); an entry left from before a reload never keeps an open layer.
  write('replace', {route: routeNow(), tab: tabNow(), y: 0});
  window.flRoute = {now: routeNow, open: applyRoute};
})();
