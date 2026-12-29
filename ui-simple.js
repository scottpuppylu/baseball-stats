// ui-simple.js — PO-341: every page shows one thing, as in the drawings the PO chose. Nothing is removed: what leaves the
// first screen moves into 更多 (search, tools and dates) or into 管理 on the player's page (photo, tags, details, links).
(() => {
  const esc = window.escHtml || (s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])));
  const nav = document.getElementById('mainNavigation');

  // 更多 (PO-351 / 356): search on top, the tools right under it (one tap, no second panel), then every page with a few words
  // on what it shows. The tools are the panel's own buttons: this row only presses them.
  const SAYS = {Profile: '一個人的成績', Leaderboard: '誰打得最好', Compare: '兩個人並排看', Health: '全隊名單', Scorebook: '比賽時記錄，也能練習', Games: '回看每一場',
    Lineup: '排棒次和守位', Overview: '全隊成績', Analytics: '找出強項弱項', Pitching: '投手成績', Records: '紀錄和里程碑', Glossary: '數據怎麼算', Changelog: '網站改了什麼'};
  if (nav && !nav.querySelector('.ua-nav-tools')) {
    const icon = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const box = document.createElement('div');
    box.className = 'ua-nav-tools';
    box.innerHTML = `<button type="button" class="ua-nav-find" data-open="flSearchButton">${icon('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>')}<span>搜尋球員、比賽或功能</span></button>
      <div class="ua-nav-row" role="group" aria-label="工具">
        <button type="button" data-tool="date">${icon('<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>')}<span>選日期</span></button>
        <button type="button" data-tool="reload">${icon('<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path d="M19.5 3.5v4h-4"/>')}<span>更新資料</span></button>
        <button type="button" data-tool="export">${icon('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>')}<span>匯出表格</span></button>
        <button type="button" data-tool="look">${icon('<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="m4.5 16.5 4.5-4.5 3.5 3.5 2.5-2.5 4.5 4"/>')}<span>換背景</span></button>
        <button type="button" data-open="flToolsButton">${icon('<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>')}<span>其他設定</span></button>
      </div>`;
    const RUN = {
      date: () => window.flOpenRange && window.flOpenRange(),
      reload: () => [...document.querySelectorAll('.fl-tools-actions button')].find(b => b.textContent.includes('重整'))?.click(),
      export: () => document.getElementById('exportCsvBtn')?.click(),
      look: () => document.querySelector(`#flTools [data-look="${document.documentElement.classList.contains('art-sky') ? 'star' : 'sky'}"]`)?.click()
    };
    box.addEventListener('click', event => {
      const b = event.target.closest('button'); if (!b) return;
      if (document.body.classList.contains('ui-nav-open')) document.getElementById('uiMoreNavigation')?.click();
      setTimeout(() => (b.dataset.tool ? RUN[b.dataset.tool]() : document.getElementById(b.dataset.open)?.click()), 60);
    });
    nav.prepend(box);
    const shut = nav.querySelector('.ui-drawer-close');
    if (shut) { shut.textContent = '✕'; shut.setAttribute('aria-label', '收起選單'); }
    for (const [key, says] of Object.entries(SAYS)) { const b = document.getElementById('btnTab' + key); if (b) b.dataset.says = says; }
  }

  // The player's page: five numbers against the team, one line each (centre = team average, right = better).
  const LINES = [['打擊率', p => p.avg, a => a.teamAvg, 3, 1], ['上壘率', p => p.obp, a => a.teamObp, 3, 1], ['長打率', p => p.slg, a => a.teamSlg, 3, 1],
    ['三振率', p => p.pa ? p.k / p.pa : null, a => sum(a, 'k') / sum(a, 'pa'), '%', -1], ['保送率', p => p.pa ? p.bb / p.pa : null, a => sum(a, 'bb') / sum(a, 'pa'), '%', 1]];
  const sum = (agg, key) => agg.players.reduce((n, p) => n + (Number(p[key]) || 0), 0);
  const show = (v, digits) => digits === '%' ? `${(v * 100).toFixed(1).replace(/\.0$/, '')}%` : Number(v).toFixed(digits).replace(/^0\./, '.');
  // One row beside the team average, shared by the player page, the batting order and the team page. off: -1 … 1, right = better.
  const row = (label, v, t, digits, off) => `<div class="ua-row"><span>${label}</span><span class="ua-bar" role="img" aria-label="${String(label).replace(/<[^>]*>/g, '')} ${show(v, digits)}，隊平均 ${show(t, digits)}"><i class="${off < 0 ? 'is-low' : ''}" style="${off < 0 ? 'right' : 'left'}:50%;width:${(Math.min(1, Math.abs(off)) * 50).toFixed(1)}%"></i></span><b>${show(v, digits)}<small>隊 ${show(t, digits)}</small></b></div>`;
  const KEY = '<p class="ua-key"><span>中線是隊平均</span><span>往右比較好</span></p>';
  window.flTeamRows = (list, t, digits) => { // list: [label, value]
    const far = Math.max(...list.map(x => Math.abs(x[1] - t)), 0) || 1;
    return KEY + list.map(([label, v]) => row(label, v, t, digits, (v - t) / far)).join('');
  };
  // PO-272 (missed until 12/24): every batter's average beside the team's on the team page; a name opens that player.
  window.flSimpleTeam = agg => {
    const cards = document.getElementById('teamSummaryCards'); if (!cards) return;
    let box = document.getElementById('uaTeam');
    if (!box) {
      box = document.createElement('aside'); box.id = 'uaTeam'; // inside the cards' grid: it belongs to 成績, not a tab of its own
      box.addEventListener('click', e => { const b = e.target.closest('[data-ua-player]'); if (b) { selectedPlayerName = b.dataset.uaPlayer; switchMainTab('tabProfile'); } }); // eslint-disable-line no-undef
    }
    const list = agg && agg.players ? agg.players.filter(p => p.pa > 0 && Number.isFinite(p.avg)).sort((a, b) => b.avg - a.avg) : [];
    const safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const html = list.length > 1 ? `<p class="ua-title" role="heading" aria-level="3">每個人的打擊率</p>${window.flTeamRows(list.map(p => [`<button type="button" data-ua-player="${safe(p.name)}">${safe(p.name)}</button><small>${p.pa} 打席</small>`, p.avg]), Number(agg.teamAvg), 3)}` : '';
    if (box.innerHTML !== html) box.innerHTML = html;
    if (box.parentElement !== cards) cards.append(box);
  };
  window.flSimpleProfile = (p, agg) => {
    const info = document.querySelector('#playerProfileBio .pf-info'), card = document.getElementById('playerProfileCard');
    if (info && !info.querySelector('.ua-manage')) {
      const manage = document.createElement('details');
      manage.className = 'ua-manage';
      manage.innerHTML = '<summary>管理</summary><div class="ua-manage-body"><button type="button" data-ua-photo>換照片</button></div>';
      const body = manage.lastElementChild;
      for (const el of [...info.children]) if (!el.matches('.fl-pf-main, .fl-profile-modes, .pf-basics')) body.append(el);
      // PO-360/361: who the player is (nicknames, body), how he hits, then what you can do. 管理 only holds the editing.
      const nicks = [...body.querySelectorAll('.pf-tags > span > span:first-child')].map(x => x.textContent.trim().replace(/^#/, '')).filter(Boolean);
      if (nicks.length) {
        const line = document.createElement('p'); line.className = 'ua-nicks'; line.textContent = nicks.join('・');
        info.prepend(line);
      }
      body.querySelectorAll('.pf-tags .fl-bare-x').forEach((b, i) => { b.className = 'pf-tag-x'; b.textContent = '移除'; b.removeAttribute('title'); b.setAttribute('aria-label', `移除標籤 ${nicks[i] || ''}`); });
      // the ‹ › arrows stay on the action row while 管理 is open
      manage.addEventListener('toggle', () => document.getElementById('profileIdentity')?.style.setProperty('--ua-more', manage.open ? `${body.offsetHeight}px` : '0px'));
      document.getElementById('profileIdentity')?.style.setProperty('--ua-more', '0px');
      manage.querySelector('[data-ua-photo]').addEventListener('click', event => {
        document.querySelector('#playerProfileBio .pf-camera')?.click();
        const menu = document.querySelector('.pf-avatar-menu'); if (!menu) return;
        const r = event.currentTarget.getBoundingClientRect(), m = menu.getBoundingClientRect(); // the camera is hidden now: open beside 換照片
        menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.width - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - m.height - 8))}px`;
      });
      info.append(manage);
    }
    const section = card?.closest('section'); if (!section) return;
    let box = document.getElementById('uaCore');
    if (!box) { box = document.createElement('div'); box.id = 'uaCore'; section.prepend(box); }
    if (!p || !agg || !agg.players) { box.innerHTML = ''; return; }
    const pool = agg.players.filter(x => x.pa >= 20);
    const rows = LINES.map(([label, get, teamOf, digits, good]) => {
      const v = Number(get(p)), t = Number(teamOf(agg));
      if (get(p) == null || !Number.isFinite(v) || !Number.isFinite(t)) return '';
      const far = Math.max(...pool.map(x => Math.abs(Number(get(x)) - t)).filter(Number.isFinite), Math.abs(v - t)) || 1;
      return row(label, v, t, digits, (v - t) * good / far);
    }).join('');
    box.innerHTML = KEY + rows;
  };
  // This file comes last: a page opened by its address from saved data is already drawn by now, and offline nothing draws it
  // again. Fill in what that first drawing could not ask for.
  const open = document.body.dataset.page;
  if ((open === 'Profile' || open === 'Overview') && typeof getAggregatedStats === 'function' && typeof getFilteredLogs === 'function') {
    const agg = getAggregatedStats(getFilteredLogs()); // eslint-disable-line no-undef
    if (agg && agg.players && agg.players.length) {
      if (open === 'Overview') window.flSimpleTeam(agg);
      else if (document.querySelector('#playerProfileBio .pf-info')) window.flSimpleProfile(agg.players.find(x => x.name === selectedPlayerName), agg); // eslint-disable-line no-undef
    }
  }
})();

// PO-113 (missed until 12/24): the full pitcher table sorts by any heading. First tap: high to low; again: low to high.
(() => {
  const body = document.getElementById('pitchingTableBody');
  const heads = body ? [...body.closest('table').querySelectorAll('thead th')] : [];
  if (!heads.length) return;
  let col = -1, dir = -1;
  const num = text => { const m = String(text).replace(/,/g, '').match(/-?\d*\.?\d+/); return m ? Number(m[0]) : null; };
  const watch = new MutationObserver(() => apply());
  const listen = () => watch.observe(body, {childList: true});
  function apply() {
    heads.forEach((h, i) => { if (i === col) h.setAttribute('aria-sort', dir < 0 ? 'descending' : 'ascending'); else h.removeAttribute('aria-sort'); });
    if (col < 0) return;
    const rows = [...body.rows], full = rows.filter(r => r.cells.length === heads.length), rest = rows.filter(r => r.cells.length !== heads.length);
    if (full.length < 2) return;
    const val = r => col === 0 ? r.cells[0].textContent.trim() : num(r.cells[col].textContent);
    full.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === null || y === null) return (x === null) - (y === null); // no number: always last
      return col === 0 ? -dir * x.localeCompare(y, 'zh-Hant') : dir * (x - y);
    });
    watch.disconnect(); body.append(...full, ...rest); listen();
  }
  heads.forEach((h, i) => {
    h.tabIndex = 0; h.classList.add('fl-sortable'); h.title = '點一下排序';
    const go = () => { if (col === i) dir = -dir; else { col = i; dir = -1; } apply(); };
    h.addEventListener('click', go);
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  listen();
})();
