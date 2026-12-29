// First script on the page: hides the half-built layout until the app shell (ui-app.js) has arranged it, so a reload
// never flashes the old page. A splash (ui-theme.css) shows meanwhile; a timer guarantees the page always appears.
document.documentElement.classList.add('fl-booting');
setTimeout(() => document.documentElement.classList.remove('fl-booting'), 6000);
// PO-336: two complete looks, no default. Each open draws one at random; it stays for that visit (reloads and page changes
// included). ?look=star or ?look=sky picks one for a check.
(() => {
  const LOOKS = ['star', 'sky'], asked = new URLSearchParams(location.search).get('look');
  let look = LOOKS.includes(asked) ? asked : '';
  try { look = look || sessionStorage.getItem('fl_look') || ''; } catch (error) { /* private mode */ }
  if (!LOOKS.includes(look)) look = LOOKS[Math.floor(Math.random() * LOOKS.length)];
  try { sessionStorage.setItem('fl_look', look); } catch (error) { /* private mode */ }
  document.documentElement.classList.add('art-' + look);
  // PO-438: each look has three sets of pictures (ui-scenes.css); a visit draws one too. ?look=... without &art=N means set 0, the original pictures.
  const SETS = ['0', '1', '2'], ask = new URLSearchParams(location.search).get('art');
  let art = SETS.includes(ask) ? ask : asked ? '0' : '';
  try { art = art || sessionStorage.getItem('fl_art') || ''; } catch (error) { /* private mode */ }
  if (!SETS.includes(art)) art = SETS[Math.floor(Math.random() * SETS.length)];
  try { sessionStorage.setItem('fl_art', art); } catch (error) { /* private mode */ }
  document.documentElement.dataset.art = art;
})();
// WO-21 (PO-89): ?practice=1 opens the site as a practice copy for a first-time scorer. The scorer's own code is not touched:
// this page's storage is a copy in memory, IndexedDB is off, and nothing but reading goes out. Closing or leaving it drops everything.
// If the browser refuses any of that, there is no practice: the normal page opens instead.
(() => {
  if (new URLSearchParams(location.search).get('practice') !== '1') return;
  const home = () => location.replace(location.pathname + '#/scorebook');
  const SKIP = ['rebas_active_game', 'rebas_pending_sync']; // the real game in progress and unsent edits stay out of it
  const box = new Map();
  try { for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i); if (!SKIP.includes(k)) box.set(k, localStorage.getItem(k)); } } catch (error) { /* private mode: starts empty */ }
  const store = {
    getItem: k => (box.has(String(k)) ? box.get(String(k)) : null), setItem: (k, v) => { box.set(String(k), String(v)); }, removeItem: k => { box.delete(String(k)); },
    clear: () => box.clear(), key: i => [...box.keys()][i] ?? null, get length() { return box.size; }
  };
  const read = window.fetch.bind(window);
  try {
    Object.defineProperty(window, 'localStorage', {configurable: true, value: store});
    Object.defineProperty(window, 'indexedDB', {configurable: true, value: undefined});
    window.fetch = (input, options = {}) => (/^(GET|HEAD)$/i.test(options.method || (input && input.method) || 'GET') ? read(input, options) : Promise.reject(new TypeError('practice: nothing is uploaded')));
  } catch (error) { /* checked below */ }
  if (window.localStorage !== store || window.indexedDB !== undefined) { home(); return; }
  window.flPractice = {end: home};
  document.documentElement.classList.add('fl-practice');
  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('p');
    bar.id = 'flPracticeBar';
    bar.innerHTML = '<span>練習中，不會存檔。<small>壘包圖要自己點，不點也行。</small></span><button type="button">結束練習</button>';
    bar.querySelector('button').addEventListener('click', home);
    document.getElementById('appWorkspace')?.prepend(bar);
  });
})();
