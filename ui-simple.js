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
  window.flSimpleProfile = (p, agg) => {
    const info = document.querySelector('#playerProfileBio .pf-info'), card = document.getElementById('playerProfileCard');
    if (info && !info.querySelector('.ua-manage')) {
      const manage = document.createElement('details');
      manage.className = 'ua-manage';
      manage.innerHTML = '<summary>管理</summary><div class="ua-manage-body"><button type="button" data-ua-photo>換照片</button></div>';
      const body = manage.lastElementChild;
      for (const el of [...info.children]) if (!el.matches('.fl-pf-main')) body.append(el);
      manage.querySelector('[data-ua-photo]').addEventListener('click', () => document.querySelector('#playerProfileBio .pf-camera')?.click());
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
      const d = (v - t) * good / far * 50, w = Math.abs(d).toFixed(1);
      return `<div class="ua-row"><span>${label}</span><span class="ua-bar" role="img" aria-label="${label} ${show(v, digits)}，隊平均 ${show(t, digits)}"><i class="${d < 0 ? 'is-low' : ''}" style="${d < 0 ? 'right' : 'left'}:50%;width:${w}%"></i></span><b>${show(v, digits)}<small>隊 ${show(t, digits)}</small></b></div>`;
    }).join('');
    box.innerHTML = `<p class="ua-key"><span>中線是隊平均</span><span>往右比較好</span></p>${rows}`;
  };
})();
