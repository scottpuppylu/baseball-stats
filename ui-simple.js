// ui-simple.js — PO-341: every page shows one thing, as in the drawings the PO chose. Nothing is removed: what leaves the
// first screen moves into 更多 (search, tools and dates) or into 管理 on the player's page (photo, tags, details, links).
(() => {
  const esc = window.escHtml || (s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])));
  const nav = document.getElementById('mainNavigation');

  // 更多: search and tools first, then every page.
  if (nav && !nav.querySelector('.ua-nav-tools')) {
    const box = document.createElement('div');
    box.className = 'ua-nav-tools';
    box.innerHTML = '<button type="button" data-open="flSearchButton">搜尋</button><button type="button" data-open="flToolsButton">日期、背景與工具</button>';
    box.addEventListener('click', event => {
      const id = event.target.closest('[data-open]')?.dataset.open; if (!id) return;
      if (document.body.classList.contains('ui-nav-open')) document.getElementById('uiMoreNavigation')?.click();
      setTimeout(() => document.getElementById(id)?.click(), 60);
    });
    nav.prepend(box);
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
    const list = agg && agg.players ? agg.players.filter(p => p.pa >= 20 && Number.isFinite(p.avg)).sort((a, b) => b.avg - a.avg) : [];
    const safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const html = list.length > 1 ? `<p class="ua-title" role="heading" aria-level="3">每個人的打擊率</p>${window.flTeamRows(list.map(p => [`<button type="button" data-ua-player="${safe(p.name)}">${safe(p.name)}</button>`, p.avg]), Number(agg.teamAvg), 3)}<p class="ua-note">滿 20 打席才列入</p>` : '';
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
      for (const el of [...info.children]) if (!el.matches('.fl-pf-main, .fl-profile-modes')) body.append(el);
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
