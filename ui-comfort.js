/* This layer never writes game data, calls cloud APIs, or replaces business handlers. */
// WO-19 A18: the two layout breakpoints, one place for every script (the CSS uses the same 767.98 / 1279.98 px).
// The first UI script to load sets it; the others read it (with the same values as a fallback when run alone).
window.flBreakpoints = window.flBreakpoints || Object.freeze({ phone: '(max-width: 767.98px)', compact: '(max-width: 1279.98px)', tablet: '(min-width: 768px) and (max-width: 1279.98px)' });
(() => {
  'use strict';
  const navigation = document.getElementById('mainNavigation');
  const workspace = document.getElementById('appWorkspace');
  const currentPanel = () => workspace.querySelector('[id^="panel"]:not(.hidden)') || workspace;
  // WO-03 B6 (J-11): resize fires many times per frame while a window is dragged or a tablet turns; these handlers read
  // and write layout, so each runs at most once per frame.
  const onResize = fn => { let queued = false; window.addEventListener('resize', () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fn(); }); }); };
  if (!navigation || !workspace) return;
  const toolbar = document.createElement('div');
  toolbar.className = 'ui-compact-toolbar';
  toolbar.innerHTML = '<button type="button" id="uiDrawerToggle" aria-controls="mainNavigation" aria-expanded="false">☰ 更多</button><span class="ui-current-page"></span>';
  const headerTools = document.querySelector('#appHeader > div > div:first-child');
  headerTools.firstElementChild.classList.add('ui-header-brand');
  headerTools.prepend(toolbar);
  const drawerToggle = document.getElementById('uiDrawerToggle');
  headerTools.id = 'uiHeaderTools';
  const syncBadge = document.getElementById('syncStatusBadge');
  syncBadge.setAttribute('role', 'button');
  syncBadge.setAttribute('tabindex', '0');
  syncBadge.setAttribute('title', '點擊檢視雲端同步狀態');
  syncBadge.addEventListener('click', () => window.showCloudStatusToast());
  syncBadge.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      window.showCloudStatusToast();
    }
  });
  const drawerClose = document.createElement('button');
  drawerClose.type = 'button';
  drawerClose.className = 'ui-drawer-close';
  drawerClose.textContent = '✕ 收起';
  navigation.prepend(drawerClose);
  const dateControls = document.getElementById('filterStartDate').parentElement;
  dateControls.classList.add('ui-date-controls');
  dateControls.id = 'uiDateControls';
  const dateToggle = document.createElement('button');
  dateToggle.type = 'button';
  dateToggle.className = 'ui-date-toggle';
  dateToggle.id = 'uiDateToggle';
  dateToggle.setAttribute('aria-controls', dateControls.id);
  dateToggle.setAttribute('aria-expanded', 'false');
  dateControls.before(dateToggle);
  document.body.classList.add('ui-date-collapsed');
  function updateDateLabel() {
    const start = document.getElementById('filterStartDate').value;
    const end = document.getElementById('filterEndDate').value;
    const label = start || end ? `${start || '不限起日'} ～ ${end || '不限迄日'}` : '全部日期';
    dateToggle.textContent = `日期篩選 · ${label}　${document.body.classList.contains('ui-date-collapsed') ? '⌄' : '⌃'}`;
    const md = v => v ? v.slice(5).replace('-', '/').replace(/^0/, '').replace('/0', '/') : '';
    // WO-20 G2 (G-05): the range chip reads 「全部日期」 (CSS draws the chevron), a school year as 「115 學年」, anything else as M/D～M/D.
    const year = /^(\d{4})-09-16$/.exec(start);
    const short = !start && !end ? '全部日期' : year && end === `${Number(year[1]) + 1}-09-15` ? `${Number(year[1]) - 1911} 學年` : `${md(start) || '起'}～${md(end) || '今'}`;
    const pill = document.getElementById('uiDatePill');
    if (pill && pill.textContent !== short) { pill.textContent = short; pill.setAttribute('aria-label', `日期範圍：${label}（點一下改範圍）`); }
  }
  dateToggle.addEventListener('click', () => {
    const collapsed = document.body.classList.toggle('ui-date-collapsed');
    dateToggle.setAttribute('aria-expanded', String(!collapsed));
    updateDateLabel();
  });
  dateControls.addEventListener('change', updateDateLabel);
  dateControls.addEventListener('click', () => queueMicrotask(updateDateLabel));
  updateDateLabel();
  // PO-57：學年按鈕（index.html 的 setDateRange）會同步整頁重算（renderAll，4× 手機上百毫秒）。
  // 在這裡包一層：先讓按下／放開那一格畫出來，下一格才真的換範圍＋重算；連按只算最後一次。index.html 本身不動（業務腳本雜湊不變）。
  const applyDateRange = window.setDateRange;
  if (typeof applyDateRange === 'function') {
    let dateFrame = 0, dateRange = null;
    window.setDateRange = range => {
      dateRange = range;
      if (dateFrame) return;
      dateFrame = requestAnimationFrame(() => setTimeout(() => { dateFrame = 0; applyDateRange(dateRange); updateDateLabel(); }, 0));
    };
  }
  const pages = {
    Home: ['主頁', '球隊近況與常用功能。'],
    Changelog: ['版本紀錄', '每個版本更新了什麼。'],
    Overview: ['全隊總覽', '全隊成績、比賽日誌與補登成績。'],
    Profile: ['球員檔案', '個人指標、逐場成績、擊球分布與診斷。'],
    Leaderboard: ['排行榜', '選擇指標與打席門檻，比較隊內表現。'],
    Analytics: ['數據分析', '象限圖、自訂圖表、全隊逐場近況與擊球落點。'],
    Compare: ['雙人比較', '兩位球員並列比較指標、逐場近況與擊球方向。'],
    Lineup: ['打線安排', '看今天建議的棒次，固定想固定的人，或自己排。'],
    Scorebook: ['比賽場記', '即時記分、換人換投、賽事覆盤與落點分析。'],
    Games: ['比賽覆盤', '一場比賽發生的所有事：關鍵時刻、比分走勢、逐局經過、打者與投手表現。'],
    Pitching: ['投手分析', '查看投球事件、出局結構與隊內投手指標。'],
    Records: ['隊史紀錄', '隊史之最、單場與連續紀錄、里程碑與趣味紀錄。'],
    Glossary: ['指標說明', '查閱各項數據的定義、公式與判讀方式。'],
    Health: ['球員名冊', '記錄基本資料與左右打，依打擊側校正拉打／推打判定。']
  };
  const heading = document.createElement('div');
  heading.className = 'ui-page-heading';
  heading.innerHTML = '<div><h1 id="uiPageTitle"></h1><p id="uiPageDescription"></p></div>';
  workspace.prepend(heading);
  // Phones: a small date pill beside the page title (the date range is otherwise only in 工具與篩選). It opens that
  // panel; tablets and desktops already show the dates in the top bar, so CSS shows the pill on phones only (WO-03 B2, U-11).
  const datePill = document.createElement('button');
  datePill.type = 'button';
  datePill.className = 'ui-date-pill';
  datePill.id = 'uiDatePill';
  datePill.setAttribute('aria-label', '日期範圍：全部日期（點一下改範圍）');
  datePill.textContent = '全部日期';
  datePill.addEventListener('click', () => (window.flOpenRange ? window.flOpenRange() : document.getElementById('flToolsButton')?.click()));
  heading.append(datePill);
  updateDateLabel();
  const bottom = document.createElement('nav');
  bottom.className = 'ui-mobile-nav';
  bottom.setAttribute('aria-label', '手機常用功能');
  // ---------- Site map ----------
  // Five places on the phone tab bar; each group's pages switch with a segmented control under the page title.
  // 參考 (glossary, version history) lives in 「更多」, which also lists every page. Buttons keep their own handlers.
  // A group's first value is its id (data-group, like tab* ids it never changes: bookmarks, tests and lastInGroup use it);
  // 2026/11/17 (WO-03 G3 v3, PO-27): 比賽 reads 場記 → 覆盤 → 打線 (打線 last); the group's first page is 場記.
  // GROUP_NAMES is what people read. 2026/11/12 (WO-03 B2, PO-23, 總監 DD-21): 球隊數據 reads 球隊 everywhere.
  const NAV_GROUPS = [
    ['', ['Home']],
    // 2026/12/15 (WO-20 G2, R5): the drawer reads in the bottom bar's order — 球員, 比賽, 球隊.
    ['球員', ['Profile', 'Leaderboard', 'Compare', 'Health']],
    ['比賽', ['Scorebook', 'Games', 'Lineup']],
    ['球隊數據', ['Overview', 'Analytics', 'Pitching', 'Records']],
    ['參考', ['Glossary', 'Changelog']]
  ];
  const GROUP_NAMES = {'球隊數據': '球隊'};
  const groupName = label => GROUP_NAMES[label] || label;
  // What each group holds (was the home page's 所有功能 tiles; now shown under each group in 更多 and the drawer).
  // A8 (WO-19): one line each in the tablet drawer (250 px) and the phone 更多 sheet.
  const GROUP_DESC = {'球隊數據': '全隊成績、分析、投手與隊史。', '球員': '個人檔案、排行、比較與名冊。',
    '比賽': '場記、覆盤與賽前打線。', '參考': '指標定義、公式與更新紀錄。'};
  const SUB_LABELS = {Overview: '總覽', Analytics: '分析', Pitching: '投手', Records: '隊史', Profile: '檔案', Leaderboard: '排行', Compare: '比較',
    Health: '名冊', Lineup: '打線', Scorebook: '場記', Games: '覆盤', Glossary: '指標說明', Changelog: '版本紀錄'};
  // Old names stay findable in search (WO-03 B2): people who learned 數據／健康／賽事分析 still get there.
  const ALIASES = {Overview: '數據 球隊數據', Analytics: '數據 球隊數據', Pitching: '數據 球隊數據', Records: '數據 球隊數據 生涯紀錄 紀錄', Leaderboard: '生涯排行 投手排行',
    Health: '健康 球員健康資料 名冊', Games: '賽事分析 覆盤 賽後'};
  // Sidebar names set here for buttons another file creates (game-analysis.js makes btnTabGames).
  const groupOf = key => NAV_GROUPS.find(([, keys]) => keys.includes(key)) || NAV_GROUPS[0];
  // WO-20 G2 D-COLOR: navigation icon category per group (same names as the bottom bar's data-tone, plus 參考).
  const NAV_TONES = {'': 'home', '球員': 'player', '比賽': 'game', '球隊數據': 'data', '參考': 'ref'};
  const ICON = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const TABS = [
    {group: '', label: '主頁', tone: 'home', icon: ICON('<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>')},
    // 2026/11/12 (WO-03 B2, D-2 = A): 主頁｜球員｜比賽｜球隊｜更多 — 球員, the most used, sits under the thumb.
    {group: '球員', label: '球員', tone: 'player', icon: ICON('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>')},
    {group: '比賽', label: '比賽', tone: 'game', icon: ICON('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>')},
    {group: '球隊數據', label: '球隊', tone: 'data', icon: ICON('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>')}
  ];
  // Each group reopens where it was last left, like an app's tabs.
  const lastInGroup = {};
  // A finger tap paints its new selected state first and switches the page on the next frame, so the press is answered
  // at once (mouse and programmatic navigation stay synchronous).
  let lastPointer = 'mouse';
  document.addEventListener('pointerdown', event => { lastPointer = event.pointerType; }, {capture: true, passive: true});
  const afterPaint = fn => requestAnimationFrame(() => setTimeout(fn, 0));
  const soon = fn => (lastPointer === 'touch' || lastPointer === 'pen' ? afterPaint(fn) : fn());
  // Only these class changes matter to the layout passes; press feedback and lens bookkeeping do not.
  const TRANSIENT = new Set(['ui-pressed', 'ui-release', 'fl-lens-on', 'ui-open', 'is-visible', 'is-docked', 'ui-gauge', 'v2lu-off']); // ui-tab-hidden is not: a shown section needs its tables measured
  const meaningful = records => records.some(r => {
    if (r.type !== 'attributes' || r.attributeName !== 'class') return true;
    const before = new Set((r.oldValue || '').split(/\s+/).filter(Boolean)), after = new Set(String(r.target.className?.baseVal ?? r.target.className ?? '').split(/\s+/).filter(Boolean));
    for (const c of before) if (!after.has(c) && !TRANSIENT.has(c)) return true;
    for (const c of after) if (!before.has(c) && !TRANSIENT.has(c)) return true;
    return false;
  });
  const openPage = key => { const button = document.getElementById(`btnTab${key}`); if (button) button.click(); };
  for (const tab of TABS) {
    const keys = NAV_GROUPS.find(([label]) => label === tab.group)[1];
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.group = tab.group || 'Home';
    // WO-20 G2 (R6): 比賽 always opens 覆盤 (the game list); 場記 is one tap away under the title.
    const home = tab.group === '比賽' ? 'Games' : keys[0];
    button.dataset.page = home;
    button.dataset.tone = tab.tone;
    button.innerHTML = `${tab.icon}<span>${tab.label}</span>`;
    button.addEventListener('click', () => {
      const target = tab.group === '比賽' ? home : (lastInGroup[tab.group] || keys[0]);
      // UX L-02: tapping the tab of the page already shown scrolls to the top; at the top it opens the group's first page.
      if (button.getAttribute('aria-current') === 'page' && keys.includes(document.body.dataset.page)) {
        if (window.scrollY > 8) { window.scrollTo({top: 0, behavior: 'smooth'}); return; }
        const first = tab.group === '比賽' ? home : keys[0];
        if (document.body.dataset.page !== first) soon(() => openPage(first));
        return;
      }
      if (document.body.dataset.page === target) return;
      bottom.querySelectorAll('[data-group], #uiMoreNavigation').forEach(b => { if (b === button) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
      placeTabThumb();
      soon(() => openPage(target));
    });
    bottom.append(button);
  }
  const more = document.createElement('button');
  more.type = 'button';
  more.id = 'uiMoreNavigation';
  more.setAttribute('aria-controls', navigation.id);
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>更多</span>';
  bottom.append(more);
  const backdrop = document.createElement('div');
  backdrop.className = 'ui-nav-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.append(backdrop, bottom);
  function closeNavigation(restoreFocus = false) {
    document.body.classList.remove('ui-nav-open');
    more.setAttribute('aria-expanded', 'false');
    drawerToggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) (matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches ? more : drawerToggle).focus();
  }
  drawerToggle.addEventListener('click', () => {
    const open = document.body.classList.toggle('ui-nav-open');
    drawerToggle.setAttribute('aria-expanded', String(open));
    if (open) navigation.querySelector('.tab-active')?.focus();
  });
  drawerClose.addEventListener('click', () => closeNavigation(true));
  more.addEventListener('click', () => {
    const open = document.body.classList.toggle('ui-nav-open');
    more.setAttribute('aria-expanded', String(open));
    if (open) navigation.querySelector('.tab-active')?.focus();
  });
  backdrop.addEventListener('click', () => closeNavigation(true));
  navigation.addEventListener('click', event => {
    if (event.target.closest('button')) {
      closeNavigation();
      // left: 0 too — with only top the browser must lay the new page out to keep the current scrollX (WO-05B9: ~400 ms at CPU 6x)
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  });
  // WO-20 G2 (docs/DESIGN.md §6.7; HIG Motion "feedback motion that follows people's gestures", HIG Gestures): the open
  // drawer follows the finger back the way it came, down for the phone 更多 sheet and left for the tablet drawer, moving
  // only transform. On release it closes when pulled past a third of its size or flicked (≥ 0.5 px/ms) and slides back
  // otherwise; with reduced motion the drag still works but nothing plays after the release (it closes or is simply back
  // in place). A sheet whose list is scrolled keeps its own scrolling, and a move the other way is not a drag. The tablet
  // keeps the side drawer only (no bottom tab bar). ui-theme.js starts the exit from where the finger let go.
  let navDrag = null;
  const motionTier = name => (window.flMotion?.tier ? window.flMotion.tier(name) : {'large-exit': 240}[name]);
  navigation.addEventListener('touchstart', event => {
    navDrag = null;
    if (!document.body.classList.contains('ui-nav-open') || event.touches.length !== 1 || !tabQuery.matches) return;
    const t = event.touches[0];
    navDrag = {x: t.clientX, y: t.clientY, phone: phone(), on: false, d: 0, v: 0, at: event.timeStamp};
  }, {passive: true});
  navigation.addEventListener('touchmove', event => {
    const g = navDrag;
    if (!g || event.touches.length !== 1) return;
    const t = event.touches[0];
    const dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.on) {
      const along = g.phone ? dy : -dx, across = Math.abs(g.phone ? dx : dy);
      if (Math.max(Math.abs(along), across) < 8) return;
      if (along <= across || (g.phone && navigation.scrollTop > 0)) { navDrag = null; return; }
      g.on = true;
      g.size = (g.phone ? navigation.offsetHeight : navigation.offsetWidth) || 1;
      window.flMotion?.calmGlassWhile?.(navigation, new Promise(resolve => { g.done = resolve; }));
    }
    if (event.cancelable) event.preventDefault();
    const d = Math.max(0, g.phone ? dy : -dx);
    const dt = event.timeStamp - g.at;
    if (dt > 0) g.v = g.v * .4 + ((d - g.d) / dt) * .6; // px per ms toward closing, lightly smoothed
    g.d = d; g.at = event.timeStamp;
    navigation.style.transform = g.phone ? `translate3d(0, ${d}px, 0)` : `translate3d(${-d}px, 0, 0)`;
  }, {passive: false});
  const endNavDrag = cancelled => {
    const g = navDrag;
    navDrag = null;
    if (!g || !g.on) return;
    const from = navigation.style.transform;
    navigation.style.transform = '';
    const finish = () => g.done?.();
    if (!cancelled && (g.d > g.size / 3 || g.v > .5)) {
      navigation.dataset.flDragFrom = from;
      closeNavigation();
      requestAnimationFrame(() => { delete navigation.dataset.flDragFrom; finish(); }); // reduced motion: nobody read it
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !g.d) { finish(); return; }
    const back = navigation.animate([{transform: from}, {transform: 'none'}], {duration: motionTier('large-exit'), easing: window.flMotion?.curve?.('ease-move') || 'cubic-bezier(.2, 0, 0, 1)'});
    back.finished.then(finish, finish);
  };
  navigation.addEventListener('touchend', () => endNavDrag(false), {passive: true});
  navigation.addEventListener('touchcancel', () => endNavDrag(true), {passive: true});
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.body.classList.contains('ui-nav-open')) closeNavigation(true);
    if (event.key === 'Tab' && document.body.classList.contains('ui-nav-open')) {
      const items = [...navigation.querySelectorAll('button'), matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches ? more : drawerToggle].filter(button => button.getClientRects().length);
      const index = items.indexOf(document.activeElement);
      const next = (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
      event.preventDefault();
      items[next].focus();
    }
  });
  let lastPage;
  function updateNavigation() {
    const active = navigation.querySelector('.tab-active');
    const key = active?.id.replace('btnTab', '') || 'Home';
    // WO-03 B6: no scrollY read here. The new page's content has just landed, so reading it laid the whole page out
    // (100–300 ms at CPU 4x); a scroll to (0, 0) needs no layout and does nothing when already at the top.
    if (lastPage && lastPage !== key) { window.scrollTo({top: 0, left: 0, behavior: 'instant'}); detail?.remove(); }
    lastPage = key;
    // WO-28 G3 外行修正 1：頁尾「得分權重＝…」白話說明；名詞卡頁有完整的得分權重卡，那頁不重複（也讓名詞卡索引維持原本高度）。
    const footerWhy = document.querySelector('[data-weights-footer-why]');
    if (footerWhy) footerWhy.hidden = key === 'Glossary';
    const [title, description] = pages[key] || pages.Home;
    const [groupLabel, groupKeys] = groupOf(key);
    lastInGroup[groupLabel] = key;
    document.body.dataset.page = key;
    // Move the chip row now, not on the next comfort pass: on 球員檔案 it belongs under the identity head, and waiting
    // left it under the page tabs for a moment before it jumped down (WO-03 B1).
    placeSectionBar();
    renderSubnav(groupLabel, groupKeys, key);
    toolbar.querySelector('.ui-current-page').textContent = title;
    document.getElementById('uiPageTitle').textContent = title;
    document.getElementById('uiPageDescription').textContent = description;
    // B2 (WO-19): sidebar and drawer icons share one ink (the page's own colour class is dropped once; CSS sets ink / accent).
    navigation.querySelectorAll(':scope > button > svg[class*="text-"]').forEach(svg => svg.classList.remove(...[...svg.classList].filter(c => c.startsWith('text-'))));
    // WO-20 G2 D-COLOR (CLR-01/02): each page icon takes its group's category colour (iOS Settings style); CSS maps
    // data-nav-tone to one --fl-cat-* step. Written only when it differs, so the observer never sees a needless change.
    navigation.querySelectorAll(':scope > button[id^="btnTab"]').forEach(button => {
      const tone = NAV_TONES[groupOf(button.id.slice(6))[0]] || 'home';
      if (button.dataset.navTone !== tone) button.dataset.navTone = tone;
    });
    navigation.querySelectorAll('button').forEach(button => {
      if (button === active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    bottom.querySelectorAll('[data-group]').forEach(button => {
      if (button.dataset.group === (groupLabel || 'Home')) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (groupLabel === '參考') more.setAttribute('aria-current', 'page');
    else more.removeAttribute('aria-current');
    bottom.dispatchEvent(new Event('fl-tab-change'));
  }
  // Segmented control for the pages of the current group (hidden on Home and for one-page groups).
  const subnav = document.createElement('nav');
  subnav.className = 'fl-subnav';
  subnav.setAttribute('aria-label', '本區頁面');
  heading.before(subnav);
  // WO-19 G2 batch 2 (總監 ruling 1, PO-155 first number ≤25%): on phones the page switcher sits in the title row, date pill
  // on the right; the h1 stays in the DOM for screen readers (CSS hides it). Tablets and desktops put it above the title (PO-362).
  const subnavPhone = window.matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)');
  const subnavHome = () => heading; // the section chips always follow the title (PO-362)
  // WO-20 G2 (G1 G-14): a tablet held sideways with a short screen also puts the sub-tabs on the title row.
  const subnavG14 = window.matchMedia('(min-width: 1024px) and (max-width: 1279.98px) and (max-height: 800px)');
  const placeSubnav = () => {
    const inRow = subnavPhone.matches || subnavG14.matches;
    heading.classList.toggle('fl-g14', subnavG14.matches);
    if (inRow) { if (subnav.parentElement !== heading) heading.insertBefore(subnav, datePill.parentElement === heading ? datePill : null); }
    else if (heading.previousElementSibling !== subnav) heading.before(subnav); // PO-362: where you can go first, then the page's name
  };
  placeSubnav();
  subnavG14.addEventListener('change', () => placeSubnav());
  function renderSubnav(groupLabel, keys, current) {
    const shown = keys.filter(k => document.getElementById(`btnTab${k}`));
    subnav.hidden = !groupLabel || shown.length < 2;
    const signature = `${groupLabel}|${shown.join(',')}`;
    if (subnav.dataset.signature !== signature) {
      subnav.dataset.signature = signature;
      subnav.innerHTML = '<span class="fl-subnav-thumb" aria-hidden="true"></span>' + shown.map(k => `<button type="button" data-sub="${k}">${SUB_LABELS[k] || pages[k][0]}</button>`).join('');
    }
    subnav.querySelectorAll('[data-sub]').forEach(b => {
      if (b.dataset.sub === current) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    requestAnimationFrame(() => moveThumb(subnav, subnav.querySelector('[aria-current="page"]')));
  }
  subnav.addEventListener('click', event => {
    const b = event.target.closest('[data-sub]');
    if (!b || b.getAttribute('aria-current') === 'page') return;
    subnav.querySelectorAll('[data-sub]').forEach(x => { if (x === b) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    moveThumb(subnav, b);
    soon(() => openPage(b.dataset.sub));
  });
  // A glass "thumb" glides to the selected item (the segmented control and the tab bar share it).
  const thumbBox = new WeakMap(); // thumb -> the box it was last given (WO-03 B4: played as a scale when the size changes)
  const thumbAt = new WeakMap(); // container -> the item its thumb already sits on (re-measured only when that changes or on resize)
  // box: the target's {w, h, x, y} when the caller already knows it (the tab bar's cached geometry), so no layout is read.
  function moveThumb(container, target, force = false, box = null) {
    const thumb = container.querySelector(':scope > .fl-subnav-thumb, :scope > .fl-tab-thumb');
    if (!thumb) return;
    // KI-PO1215-SUBNAV: the same item can move after the page opens (the sub-tab row is wider without the date chip on
    // 隊史), so the thumb is moved again unless it still matches the item's own box
    if (!force && target && thumbAt.get(container) === target && target.isConnected) {
      const had = thumbBox.get(thumb);
      if (box || (had && had.w === target.offsetWidth && had.h === target.offsetHeight && had.x === target.offsetLeft && had.y === target.offsetTop)) return;
    }
    thumbAt.set(container, target);
    if (!target || !(box ? box.w : target.offsetWidth)) { thumb.style.opacity = '0'; thumbAt.delete(container); return; }
    thumb.style.opacity = '1';
    // WO-03 B4 R-1: the size changes at once and is played as a scale (FLIP), so nothing is laid out per frame. WO-20 G2:
    // the same 250 ms move curve as the CSS transform transition (ui-comfort.css motion section; was a 0.5 s spring).
    const {w, h, x, y} = box || {w: target.offsetWidth, h: target.offsetHeight, x: target.offsetLeft, y: target.offsetTop};
    const was = thumbBox.get(thumb);
    thumbBox.set(thumb, {w, h, x, y});
    thumb.style.width = `${w}px`;
    thumb.style.height = `${h}px`;
    thumb.style.transform = `translate(${x}px, ${y}px)`;
    if (!force && was && (was.w !== w || was.h !== h) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      try {
        thumb.animate([{transform: `translate(${was.x}px, ${was.y}px) scale(${was.w / w}, ${was.h / h})`}, {transform: `translate(${x}px, ${y}px)`}],
          {duration: (window.flMotion?.dur || (x => x))(250), easing: window.flMotion?.curve ? window.flMotion.curve('ease-move') : 'cubic-bezier(.2, 0, 0, 1)'});
      } catch (e) { /* no Web Animations: the thumb just takes its new size */ }
    }
  }
  const tabThumb = document.createElement('span');
  tabThumb.className = 'fl-tab-thumb';
  tabThumb.setAttribute('aria-hidden', 'true');
  bottom.prepend(tabThumb);
  const placeTabThumb = () => moveThumb(bottom, bottom.querySelector('button[aria-current="page"]'));
  bottom.addEventListener('fl-tab-change', () => requestAnimationFrame(placeTabThumb));
  // WO-05B9 (PO-61 E6): a finger on a tab starts the thumb gliding to it on that very frame, not when the click lands
  // 100–170 ms later. The tap's click then finds the thumb already there (moveThumb does nothing twice). A press that
  // does not end in that tab's click (slid away, cancelled, scrubbed elsewhere) sends the thumb back to the open page.
  let thumbAhead = null, thumbBackTimer = 0;
  bottom.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    const b = event.target.closest?.('button[data-group]');
    if (!b || b.getAttribute('aria-current') === 'page') return;
    clearTimeout(thumbBackTimer);
    thumbAhead = b;
    // Written in this frame's rAF from geometry measured ahead of time (tabGeo), so the press frame reads no layout at
    // all; without a cached box it measures there, after every pointerdown handler has written (WO-05B9 B4).
    requestAnimationFrame(() => { if (thumbAhead === b) moveThumb(bottom, b, false, tabGeo.get(b)); });
  }, {passive: true});
  // The tab bar's buttons only move when the bar or a button is resized: measure them in idle time, again after any resize.
  const tabGeo = new WeakMap();
  const idle = window.requestIdleCallback || (fn => setTimeout(fn, 200));
  let geoQueued = false;
  const measureTabs = () => {
    if (geoQueued) return;
    geoQueued = true;
    idle(() => { geoQueued = false; bottom.querySelectorAll(':scope > button[data-group]').forEach(b => tabGeo.set(b, {w: b.offsetWidth, h: b.offsetHeight, x: b.offsetLeft, y: b.offsetTop})); });
  };
  if (window.ResizeObserver) { const ro = new ResizeObserver(measureTabs); ro.observe(bottom); bottom.querySelectorAll(':scope > button[data-group]').forEach(b => ro.observe(b)); } else measureTabs();
  const thumbSettle = () => {
    if (!thumbAhead) return;
    clearTimeout(thumbBackTimer);
    thumbBackTimer = setTimeout(() => {
      const open = bottom.querySelector('button[aria-current="page"]');
      thumbAhead = null;
      if (thumbAt.get(bottom) !== open) moveThumb(bottom, open, true);
    }, 400);
  };
  ['pointerup', 'pointercancel'].forEach(type => bottom.addEventListener(type, thumbSettle, {passive: true}));
  const refitThumbs = () => { moveThumb(bottom, bottom.querySelector('button[aria-current="page"]'), true); moveThumb(subnav, subnav.querySelector('[aria-current="page"]'), true); };
  onResize(refitThumbs);
  document.fonts?.ready.then(refitThumbs); // web fonts change the item widths
  window.uiNavigation = {groups: NAV_GROUPS, labels: SUB_LABELS, groupName, groupDesc: GROUP_DESC, aliases: ALIASES, openPage};
  new MutationObserver(records => { if (meaningful(records)) updateNavigation(); }).observe(navigation, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class'] });
  // Drawer and sidebar page buttons: a finger tap marks the page, paints, then switches.
  document.addEventListener('click', event => {
    const b = event.target.closest?.('#mainNavigation [id^="btnTab"]');
    if (!b || !event.isTrusted || (lastPointer !== 'touch' && lastPointer !== 'pen') || b.classList.contains('tab-active')) return;
    event.stopPropagation();
    navigation.querySelectorAll('[id^="btnTab"]').forEach(x => { if (x === b) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    afterPaint(() => b.click());
  }, true);
  // WO-18: the same for the other taps that open a page, a player or a game, or redraw most of the page: the press is painted
  // first, then the tap goes on to its own handler. Mouse, keyboard and scripts are not delayed.
  const HEAVY_TAP = '#panelHome :is([data-go], [data-game], [data-player]), [data-record-player], .fl-top-logo, .fl-step [data-step], ' +
    '.ui-section-bar [role="tab"], .v2r :is([data-r="step"], [data-r="tab"], [data-r="game"], [data-r="pa"]), #btnRuleNoDh, #btnRuleWithDh, #attendanceGrid [role="checkbox"]';
  document.addEventListener('click', event => {
    if (!event.isTrusted || (lastPointer !== 'touch' && lastPointer !== 'pen')) return;
    const from = event.target;
    if (!from.closest?.(HEAVY_TAP)) return;
    event.stopPropagation();
    event.preventDefault();
    const {clientX, clientY} = event;
    const tab = from.closest('.ui-section-bar [role="tab"]'); // the chosen chip lights up at once, its section follows
    if (tab) tab.parentElement.querySelectorAll('[role="tab"]').forEach(x => x.setAttribute('aria-selected', String(x === tab)));
    afterPaint(() => {
      if (!from.isConnected) return;
      const again = new MouseEvent('click', {bubbles: true, cancelable: true, view: window, clientX, clientY});
      again.flResent = true; // whoever counts taps has already counted this one (ui-delight.js)
      from.dispatchEvent(again);
    });
  }, true);

  const scrollAreas = new Set();
  const summary = document.getElementById('viewSummary');
  const columnToolbar = document.createElement('div');
  columnToolbar.className = 'ui-column-toolbar';
  columnToolbar.innerHTML = '<label for="uiSummaryColumns">顯示指標</label><select id="uiSummaryColumns"><option value="core">重點表現</option><option value="main">常用欄位</option><option value="traditional">傳統成績</option><option value="discipline">紀律與擊球</option><option value="advanced">進階指標</option><option value="all">全部欄位</option></select>';
  summary.before(columnToolbar);
  new MutationObserver(() => { columnToolbar.hidden = summary.classList.contains('hidden'); }).observe(summary, { attributes: true, attributeFilter: ['class'] });
  const columnSelect = document.getElementById('uiSummaryColumns');
  // WO-20 G3 (D-DATAVIZ DVZ-86; round 2, 總監 on PO-273): 重點表現 (the phone default) is name, 打擊率, 上壘率, 長打率 and
  // OPS+ - the basic three rates are seen without a tap. 打席 is in the row's tap (the player's profile), and 傳統成績／全部欄位
  // still list every column here.
  const columnGroups = {
    core: [0, 11, 12, 13, 15],
    // Tablets and desktops (DVZ-87): the 21 columns never fit, so the default is the common ten that do, 攻擊指數 included.
    main: [0, 1, 7, 8, 10, 11, 12, 13, 14, 15],
    traditional: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    discipline: [0, 1, 8, 9, 10, 12, 18, 19, 22],
    advanced: [0, 1, 14, 15, 16, 17, 18, 19, 20, 21, 22]
  };
  let customColumns = false;
  columnSelect.value = matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches ? 'core' : 'main';
  function applyColumns() {
    summary.dataset.uiColumns = columnSelect.value;
    const visible = columnGroups[columnSelect.value];
    summary.querySelectorAll('tr').forEach(row => {
      [...row.children].forEach((cell, index) => cell.classList.toggle('ui-column-hidden', Boolean(visible && !visible.includes(index))));
    });
  }
  columnSelect.addEventListener('change', () => { customColumns = true; applyColumns(); updateTableHints(); });
  function updateTableHints() { readTableHints()(); }
  function readTableHints() {
    const panel = currentPanel(), marks = [];
    scrollAreas.forEach(area => {
      if (!area.isConnected) { scrollAreas.delete(area); return; }
      if (!panel.contains(area) || shutIn(area) || farBelow(area)) return; // hidden pages are measured when shown
      const over = area.clientWidth > 0 && area.scrollWidth > area.clientWidth + 2;
      marks.push([area, over, over ? tableCut(area) : 0]);
    });
    // all reads first, then the writes: one layout. The area itself fades its cut edge while more columns wait (ui-theme.css).
    return () => marks.forEach(([area, on, fade]) => {
      area.previousElementSibling?.classList.toggle('is-overflowing', on);
      area.classList.toggle('is-overflowing', on);
      writeTableFade(area, fade);
    });
  }
  // WO-03 G3 v2: how much of the first column cut by the right edge is still in view (0 = every column in view is whole).
  // The fade covers only that part, so a column that is fully visible is never darkened.
  function tableCut(area) {
    const row = area.querySelector('thead tr, tr');
    // scrolled to the end: every column is in view (the last cell can reach a sub-pixel under the 1 px border)
    if (!row || area.scrollLeft + area.clientWidth >= area.scrollWidth - 2) return 0;
    const box = area.getBoundingClientRect(), right = box.left + area.clientLeft + area.clientWidth;
    for (const cell of row.children) {
      const r = cell.getBoundingClientRect();
      if (r.right > right + 2 && r.left < right) return Math.round(right - r.left);
    }
    return 0;
  }
  function writeTableFade(area, fade) {
    area.classList.toggle('is-end', !fade);
    if (fade) area.style.setProperty('--fl-table-fade', `${Math.max(12, Math.min(40, fade))}px`);
  }
  // measure = false: only the DOM work (before the first paint of a page, when a layout read would hold that paint back).
  function enhanceTables(measure = true) {
    applyColumns();
    currentPanel().querySelectorAll('table').forEach(table => {
      const area = table.closest('.overflow-x-auto');
      if (!area || area.classList.contains('ui-table-scroll')) return;
      area.classList.add('ui-table-scroll');
      area.tabIndex = 0;
      area.setAttribute('role', 'region');
      area.setAttribute('aria-label', '完整數據表，可左右捲動查看所有欄位');
      const hint = document.createElement('p');
      hint.className = 'ui-table-hint';
      hint.textContent = '左右滑動查看完整欄位';
      area.before(hint);
      area.addEventListener('scroll', () => { // WO-03 G3: no fade once the last column is in view
        writeTableFade(area, tableCut(area));
      }, {passive: true});
      scrollAreas.add(area);
    });
    if (measure) updateTableHints();
  }
  // Containers the stylesheet styles by what they hold get a class instead of a CSS :has() rule: a broad :has()
  // made every style recalculation of the page two to four times slower on phones.
  const EYEBROW = 'span.rounded-full.font-mono.font-bold.text-xs[class*="px-2.5"][class*="-500/"]';
  // An action group is one row of equal tiles when its longest label fits a tile on one line; otherwise two columns (a
  // lone last tile spans both). Decided from the label lengths and the screen width, no layout read.
  // WO-03 B7: reading window.innerWidth lays the page out first; fitActions runs as new content lands (mid page switch),
  // so it uses the width as of the last resize instead.
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => { lastWidth = window.innerWidth; });
  const viewWidth = () => lastWidth;
  function fitActions(group) {
    const buttons = [...group.children].filter(el => el.tagName === 'BUTTON' && !el.matches('[onclick^="undoGameFromTeamLogs"], [onclick="syncReviewGameToTeamLogs()"]'));
    if (!buttons.length) return;
    const longest = Math.max(...buttons.map(b => [...b.textContent.replace(/\s+/g, '')].length));
    const width = viewWidth();
    const avail = Math.min(width, 1240) - (width >= 1280 ? 340 : 48);
    const per = (avail - (buttons.length - 1) * 8) / buttons.length - 22;
    const cols = group.classList.contains('ui-review-bar') && buttons.length > 3 && width < 768 ? 2 : longest * 13.5 <= per ? buttons.length : 2;
    if (group.dataset.cols !== String(cols)) group.dataset.cols = String(cols);
  }
  onResize(() => workspace.querySelectorAll('.fl-actions, .fl-action-grid, .ui-review-bar').forEach(fitActions));
  const CHIP = 'main .justify-between > div > button.text-xs.py-1';
  const within = (root, selector) => [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  const ACTION_GROUPS = '.fl-actions, .fl-action-grid, .ui-review-bar';
  // 球員檔案 cards whose number line (span.text-slate-200) sits in a div beside a badge (ui-theme.css stacks them).
  const PROFILE_STACK = '#panelProfile div.justify-between > div > span.text-slate-200';
  // A holder class goes when what it marks is removed, so it always means what the old :has() rule meant.
  const HOLDERS = [['ui-note-holder', ':scope > .ui-note'], ['ui-seg-holder', ':scope > .ui-seg'], ['ui-profile-stack', ':scope > div > span.text-slate-200']];
  const recheckHolder = el => HOLDERS.forEach(([cls, inside]) => { if (el.classList.contains(cls) && !el.querySelector(inside)) el.classList.remove(cls); });
  const fitAllActions = () => workspace.querySelectorAll(ACTION_GROUPS).forEach(fitActions);
  const NOTE_HOST = 'main :is(span, div, b, button, label, h3, h4)';
  function markNote(el) {
    const hasNote = el.querySelector(':scope > .ui-note');
    if (hasNote) el.classList.add('ui-note-holder');
    if (hasNote || el.classList.contains('ui-note') || el.closest('td, th, select, option, .fl-actions, .fl-action-grid, .ui-review-bar')) return;
    const nodes = [...el.childNodes];
    const last = nodes.filter(n => n.nodeType !== 3 || n.nodeValue.trim()).pop();
    // The note may already be its own element (「無 DH 制 <span>(10 棒・全打全守)</span>」): mark it as the note.
    if (last && last.nodeType === 1 && nodes.length > 1 && /^[（(][^()（）]{1,26}[)）]$/.test(last.textContent.trim()) && !last.children.length) { last.classList.add('ui-note'); el.classList.add('ui-note-holder'); return; }
    if (!last || last.nodeType !== 3 || el.textContent.trim().length > 40) return;
    // 「<b>廖仲毅</b> (全方位廣角型)」: the note follows an element.
    const alone = last.nodeValue.match(/^\s*([（(][^()（）]{1,26}[)）])\s*$/);
    if (alone && last.previousSibling) {
      const note = document.createElement('span');
      note.className = 'ui-note';
      note.textContent = last.nodeValue;
      last.replaceWith(note);
      el.classList.add('ui-note-holder');
      return;
    }
    const m = last.nodeValue.match(/^([\s\S]*?\S)\s*([（(][^()（）]{1,26}[)）])\s*$/);
    if (!m || !/[\u4e00-\u9fff0-9%]/.test(m[1]) || /^[\s(（]*[A-Za-z]/.test(m[2].slice(1))) return; // English glosses: .ui-en
    const note = document.createElement('span');
    note.className = 'ui-note';
    note.textContent = m[2];
    last.nodeValue = last.nodeValue.slice(0, last.nodeValue.length - last.nodeValue.trimEnd().length) ? m[1] : m[1];
    last.after(note);
    el.classList.add('ui-note-holder');
  }
  function markHolders(root = workspace, fit = true) { // only the new content: this runs on every change while the page renders
    within(root, EYEBROW).forEach(span => span.parentElement?.classList.add('ui-has-eyebrow'));
    within(root, CHIP).forEach(b => b.parentElement.parentElement.classList.add('ui-has-chips'));
    document.getElementById('compareSpraySvgA')?.closest('.grid > div')?.parentElement.classList.add('ui-has-spray-pair');
    within(root, PROFILE_STACK).forEach(span => span.parentElement.parentElement.classList.add('ui-profile-stack'));
    // Grid cells holding a headline number size it to their own width (container query in ui-theme.css), so a big number
    // never overflows a narrow column.
    within(root, 'main section span.font-mono.font-black.block').forEach(num => {
      const cell = num.parentElement;
      if (cell && cell.parentElement && cell.parentElement.classList.contains('grid')) cell.classList.add('ui-num-cell');
    });
    // 場記覆盤與編輯: its row of status and actions is laid out as one tidy bar (ui-theme.css).
    within(root, 'button[onclick="deleteReviewGame()"]').forEach(b => b.parentElement?.classList.add('ui-review-bar'));
    // Groups of action buttons become one row of equal action tiles (ui-theme.css), never a ragged wrap.
    within(root, '[data-ga="replay"], [data-ga="download-image"], [data-ga="share-video"]').forEach(b => b.parentElement?.classList.add('fl-action-grid'));
    if (fit) fitAllActions();
    // A note in parentheses at the end of a short label or button (「本隊安打率 14%（不含全壘打）」, 「無 DH 制 (10 棒・全打全守)」,
    // 「廖仲毅 (全方位廣角型)」) becomes a second, smaller line of its own, instead of the whole label breaking
    // wherever the width runs out. The text itself is unchanged.
    within(root, NOTE_HOST).forEach(markNote);
    // A short caption made of phrases (「推薦打線 10.84 分・約 3.7 局」, 「依打擊側判定拉／推；球場落點保持原方向」, 「隊內 OPS
    // 比」) keeps each phrase whole: when it does not fit on one line it breaks only between phrases, never inside one.
    // Re-checked each time the text is replaced (some captions are rewritten in place).
    // Marks each break with , then splits there: Safari before 16.4 cannot parse a lookbehind, and one would stop
    // this whole file from running.
    const phraseParts = text => text.replace(/[・；，：、|｜]/g, '$&\uE000').replace(/([\u4e00-\u9fff]) (?=[A-Za-z])/g, '$1\uE000').split('\uE000').filter(Boolean);
    within(root, 'main :is(span, p, div, .ui-note)').forEach(el => {
      if (el.children.length || el.closest('td, th, button, select, option, .ui-seg') || el.matches('.font-bold, .font-semibold, .font-black')) return;
      const text = el.textContent.trim();
      if (text.length < 8 || text.length > 28 || /[（(。]/.test(text)) return; // glosses are handled above; sentences flow as prose
      // after a separator, or at the space between Chinese and a metric's code
      const parts = phraseParts(text);
      if (parts.length < 2) return;
      el.textContent = '';
      el.classList.add('ui-seg-holder');
      parts.forEach((part, i) => {
        const seg = document.createElement('span');
        seg.className = 'ui-seg';
        seg.textContent = part;
        if (i && /[\u4e00-\u9fff]$/.test(parts[i - 1]) && /^[A-Za-z]/.test(part)) el.append(' ');
        el.append(seg);
      });
    });
    // 「打線賽制：」 and the like: a label that introduces a row of buttons sits above them on phones.
    within(root, 'main :is(span, label)').forEach(el => {
      const text = el.textContent.trim();
      if (text.length > 14 || !/[：:]$/.test(text) || el.parentElement?.children.length < 2) return;
      el.parentElement.classList.add('ui-label-row');
    });
    // 生涯紀錄: record card grids (an odd last card spans the row on phones, see ui-theme.css).
    within(root, '[data-record-card]').forEach(card => card.parentElement?.classList.add('ui-record-grid'));
    // An English gloss in parentheses after a Chinese title (「攻擊指數 (Production)」) is set apart, so phones can drop it
    // instead of breaking the title over two lines.
    within(root, 'main section :is(h2, h3, h4, span.font-semibold, span.font-bold, span.font-black)').forEach(el => {
      if (el.dataset.uiGloss || el.textContent.length > 48) return;
      el.dataset.uiGloss = '';
      for (const node of el.childNodes) {
        if (node.nodeType !== 3) continue;
        const m = node.nodeValue.match(/^([\s\S]*?[\u4e00-\u9fff][\s\S]*?)(\s*[（(][A-Za-z][A-Za-z0-9 .&:+\-\/,'×%]*[)）])(\s*)$/);
        if (!m) continue;
        const gloss = document.createElement('span');
        gloss.className = 'ui-en';
        gloss.textContent = m[2];
        node.nodeValue = m[1];
        node.after(gloss);
        if (m[3]) gloss.after(document.createTextNode(m[3]));
        // The gloss is now a parenthesised last child, which the note step treats as the title's note (second line).
        // The old full rescan reached it on the next change; content is marked once now, so do it here.
        if (el.matches(NOTE_HOST)) markNote(el);
        break;
      }
    });
    // A chart that is not already inside a data card gets one (ui-theme.css: content groups sit on a material).
    within(root, 'main section canvas').forEach(canvas => {
      const box = canvas.parentElement;
      if (box && box.tagName === 'DIV' && !box.closest('[class*="slate-9"], [class*="slate-8"], [class*="gray-9"]')) box.classList.add('ui-chart-card'); // dark-filled boxes are cards already
    });
  }
  let scheduled = false;
  const NOT_CONTENT = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);
  new MutationObserver(records => {
    // At once (writes only): the layout must be right the moment new content lands.
    // One pass per batch: each new subtree once (a node inside another new node is covered by it), instead of a sweep
    // of the whole page for every added node.
    const roots = new Set();
    records.forEach(r => {
      if (r.removedNodes.length) { recheckHolder(r.target); if (r.target.parentElement) recheckHolder(r.target.parentElement); }
      // WO-03 G3 v3 (CI): while the page is still loading, the parser adds blank text and <script> tags straight into
      // <main>; each one used to send the whole page (about 3,000 elements) through markHolders again, holding the first
      // paint back by seconds on a slow device. Neither can change what is marked, so they are skipped.
      r.addedNodes.forEach(node => {
        if (node.nodeType === 3 ? !node.nodeValue.trim() : node.nodeType !== 1 || NOT_CONTENT.has(node.tagName)) return;
        const el = node.nodeType === 1 ? node : node.parentElement;
        if (el) roots.add(el);
      });
    });
    const marked = [];
    roots.forEach(el => {
      for (let up = el.parentElement; up; up = up.parentElement) if (roots.has(up)) return;
      if (!workspace.contains(el)) return;
      markHolders(el, false);
      marked.push(el);
    });
    // A group's columns depend only on its own buttons and the screen width (resize refits them all), so only the
    // groups inside the new content, or holding it, are fitted.
    const groups = new Set();
    marked.forEach(el => {
      within(el, ACTION_GROUPS).forEach(g => groups.add(g));
      const holder = el.closest(ACTION_GROUPS);
      if (holder) groups.add(holder);
    });
    groups.forEach(fitActions);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; enhanceTables(false); }); // measured after the paint (queueComfort)
  }).observe(workspace, { childList: true, subtree: true });
  markHolders();
  // Hidden pages are handled when they are shown (their tables have no size until then).
  onResize(() => {
    if (!customColumns) { columnSelect.value = matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches ? 'core' : 'main'; applyColumns(); }
    updateTableHints();
    if (!matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches) closeNavigation();
  });
  // SVG title tooltips are otherwise difficult to discover on touch screens.
  // WO-28 G2 (B39, PO-124b): the same tap-open layer also serves any element marked [data-touch-detail="text"] (a record
  // row, a tile's breakdown). The page code gives such a trigger tabindex="0" and role="button" in its markup (no extra
  // observer here); Enter or Space on it opens the layer, Esc closes it and focus goes back to the trigger.
  // window.uiTouchDetail.open(text) opens the layer from code.
  let detail, detailFrom = null;
  function closeDetail(restoreFocus) {
    if (!detail) return;
    detail.remove();
    detail = null;
    if (detailFrom) detailFrom.setAttribute('aria-expanded', 'false');
    if (restoreFocus && detailFrom && detailFrom.isConnected) detailFrom.focus({preventScroll: true});
    detailFrom = null;
  }
  // The glossary entry a tap-open number belongs to, read from the words it starts with (WO-20 G2, L-25).
  const GLOSS_BY_TEXT = [[/^每 ?3 ?出局估計得分/, 'rc3'], [/^攻擊指數/, 'ops-plus'], [/^(團隊)?整體攻擊|^OPS/, 'ops'], [/^(團隊)?打擊率/, 'avg'],
    [/^(團隊)?上壘率/, 'obp'], [/^(團隊)?長打率/, 'slg'], [/^長打力/, 'iso'], [/^場內安打率/, 'babip'], [/^綜合打擊指數/, 'woba-plus'], [/^(區間)?總?打席/, 'pa'], [/^三振/, 'foul-k'], [/^保送／三振/, 'bb-k-ratio']];
  const glossKeyFor = text => (GLOSS_BY_TEXT.find(([re]) => re.test(String(text || '').trim())) || [])[1];
  function openDetail(text, label = '關閉詳情', from = null) {
    if (!String(text || '').trim()) return;
    closeDetail(false);
    detail = document.createElement('div');
    detail.className = 'ui-touch-detail';
    detail.setAttribute('role', 'status');
    const content = document.createElement('span');
    content.textContent = window.g3Detail ? window.g3Detail(text) : text; // codes as on the page, the Chinese name beside the first one
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', label);
    close.addEventListener('click', () => closeDetail(true));
    detail.append(content, close);
    // WO-20 G2 (UX L-25): when the number has a glossary entry, the layer ends with 「完整說明 ›」 to it.
    const gloss = glossKeyFor(text);
    if (gloss && document.getElementById(`gloss-${gloss}`)) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'ui-detail-more';
      more.dataset.glossKey = gloss;
      more.textContent = '完整說明 ›';
      more.addEventListener('click', () => { closeDetail(false); window.openGlossaryCard?.(gloss); });
      detail.append(more);
    }
    detailFrom = from;
    if (from) from.setAttribute('aria-expanded', 'true');
    document.body.append(detail);
    placeDetail(detail, from);
  }
  // KI-AUD1215-47: the layer opens right under the card that was tapped (above it when there is no room below), not as a
  // bar at the foot of the screen; with no card to point at (a chart dot) it stays at the bottom as before.
  function placeDetail(box, from) {
    const r = from && from.isConnected ? from.getBoundingClientRect() : null;
    if (!r || (!r.width && !r.height)) return;
    box.classList.add('ui-detail-anchored');
    const vw = document.documentElement.clientWidth, w = box.offsetWidth, h = box.offsetHeight, gap = 8;
    const head = document.getElementById('appHeader'), headB = head && head.getClientRects().length ? Math.max(0, head.getBoundingClientRect().bottom) : 0;
    const footT = bottom.getClientRects().length ? bottom.getBoundingClientRect().top : window.innerHeight;
    let top = r.bottom + gap;
    if (top + h > footT - gap) top = r.top - gap - h >= headB + gap ? r.top - gap - h : Math.max(headB + gap, Math.min(top, footT - gap - h));
    const left = Math.max(12, Math.min(r.left, vw - w - 12));
    box.style.top = `${Math.round(top + window.scrollY)}px`;
    box.style.left = `${Math.round(left + window.scrollX)}px`;
  }
  const DETAIL_TRIGGER = '[data-touch-detail]';
  const openTrigger = el => openDetail(el.dataset.touchDetail, el.dataset.touchDetailLabel || '關閉詳情', el);
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.(DETAIL_TRIGGER);
    if (trigger && !event.target.closest('[data-record-player]')) { openTrigger(trigger); return; }
    const point = event.target.closest?.('svg circle');
    const title = point?.querySelector('title');
    if (!title || !title.textContent.trim()) return;
    openDetail(title.textContent, '關閉落點詳情');
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && detail) { closeDetail(true); return; }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const trigger = event.target.closest?.(DETAIL_TRIGGER);
    if (!trigger || event.target !== trigger) return; // a button inside the row keeps its own Enter
    event.preventDefault();
    openTrigger(trigger);
  });
  window.uiTouchDetail = {open: text => openDetail(text), close: () => closeDetail(false)};
  navigation.addEventListener('click', () => closeDetail(false));
  function watchToastContainer(container) {
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-relevant', 'additions');
    new MutationObserver(() => requestAnimationFrame(() => { container.scrollTop = container.scrollHeight; })).observe(container, {childList: true});
  }
  const existingToasts = document.getElementById('globalToastContainer');
  if (existingToasts) watchToastContainer(existingToasts);
  new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(node => {
      if (node.id === 'globalToastContainer') watchToastContainer(node);
    }));
  }).observe(document.body, {childList: true});
  // ---------- Phone comfort: section jump bar, back-to-top, sticky name column ----------
  const phoneQuery = window.matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)');
  const phone = () => phoneQuery.matches; // a media query: unlike innerWidth, it never forces a layout
  const sectionBar = document.createElement('nav');
  sectionBar.className = 'ui-section-bar';
  sectionBar.setAttribute('aria-label', '本頁段落');
  subnavHome().after(sectionBar); // page switcher first, then this page's section chips
  subnavPhone.addEventListener('change', () => { placeSubnav(); placeSectionBar(); refitThumbs(); });
  // K14-3 (WO-19 D-09): while a phone's on-screen keyboard is open (the visual viewport is >150px shorter than the window and a
  // field has focus), the tab bar steps aside so it never sits on the keyboard. Tablets have no tab bar.
  if (window.visualViewport) {
    const editing = () => { const a = document.activeElement; return Boolean(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))); };
    const keyboard = () => {
      const vv = window.visualViewport;
      const open = phone() && editing() && window.innerHeight - vv.height * vv.scale > 150;
      if (document.body.classList.contains('ui-kb-open') !== open) document.body.classList.toggle('ui-kb-open', open);
    };
    window.visualViewport.addEventListener('resize', keyboard, {passive: true});
    document.addEventListener('focusout', () => setTimeout(keyboard, 0));
  }
  let sectionTargets = [];
  let sectionJump = 0; // the latest chip jump; touching or scrolling by hand cancels its final correction
  ['touchstart', 'wheel'].forEach(type => window.addEventListener(type, () => { sectionJump++; }, {passive: true}));
  const visible = el => el.getClientRects().length > 0 && !el.closest('.hidden');
  // Short chip names for the long section titles (matched by a distinctive part of the title).
  const SHORT_LABELS = [
    // WO-03 B3: the shortened page titles keep their chip names.
    ['全隊排行', '排行榜'], ['投手總覽', '全隊'], ['投手個人', '個人'], ['投手排行', '投手排行'], ['投手比較', '投手比較'], ['投手分析', '全隊'], ['象限分析', '象限與圖表'], ['兩人比較', '指標對決'], ['落點對照', '落點對照'],
    ['為什麼改了三個月', '里程碑'], ['接下來要做的事', '接下來'], ['每一版改了什麼', '每一版'],
    ['球員名冊', '名單'], // KI-AUD1215-72: the chip does not repeat the page title
    ['基礎數據與打擊三圍', '基礎與三圍'], ['綜合產值（進階', '綜合產值'], ['紀律、擊球品質與方向', '紀律與擊球'], ['慢壘規則與本站模型', '規則與模型'], ['投手指標（慢速壘球', '投手指標'],
    ['生涯紀錄與趣味', '生涯'], ['生涯排行榜', '生涯排行'], ['單場紀錄', '單場紀錄'], ['連續紀錄', '連續紀錄'], ['趣味紀錄與里程碑', '趣味紀錄'],
    // KI-G4-PROFILE-TABS-CUT: two characters each, so all five player tabs show at once on a phone.
    // WO-20 G2 (R5, PF-08): 擊球方向 and 擊球落點 are one section now, 擊球分布.
    ['逐場成績與近況對決', '逐場對決'], ['逐場成績與近況', '近況'], ['深度能力檔案', '能力'], ['擊球落點噴流', '落點'], ['擊球分布', '落點'],
    ['擊球型態與方向圖', '落點'], ['擊球方向與防守站', '方向與站位'], ['擊球型態與預期', '擊球型態'], ['弱點診斷', '弱點'], ['多維象限', '象限與圖表'],
    ['空間擊球噴流', '全隊落點'], ['雙人選手數據對決', '指標對決'], ['雙雄球場擊球噴流', '落點對照'],
    ['出席陣容', '出席'], ['最佳棒次推薦', '推薦'], ['推薦棒次', '推薦'], ['自訂棒次', '自訂'], ['自訂打線', '自訂'], ['投手進階分析', '投手總覽'],
    ['數據排行總表', '投手排行'], ['實戰作戰與技術方針', '投手方針'], ['出賽率', '出賽率'], ['賽事日誌', '賽事日誌'], ['排行榜', '排行榜'],
    ['專屬特化規程', '慢壘特有'], ['進階賽伯計量高階', '進階指標'], ['傳統打擊三圍', '傳統成績'], ['擊球掌握度、控制紀律', '擊球與紀律'], ['投手賽伯計量進階指標', '投手指標']
  ];
  const shortLabel = text => (SHORT_LABELS.find(([match]) => text.includes(match)) || [])[1];
  const sectionLabel = section => {
    // The overview's results block has tab buttons instead of a heading.
    if (section.querySelector('#tabSummaryBtn')) return '成績';
    const h = section.matches('h2, h3, h4') ? section : section.querySelector('h2, h3');
    if (!h) return '';
    const short = shortLabel(h.textContent);
    if (short) return short;
    // Drop parenthetical English / notes so a chip stays short: 「全隊空間擊球噴流 (Spray)」→ the Chinese part.
    let text = h.textContent.replace(/\s+/g, ' ').replace(/[（(][^）)]*[）)]/g, '').replace(/^[一二三四五六七八九十]+、/, '').trim();
    text = text.replace(/^[A-Za-z0-9 .&:+\-/]+(?=[一-鿿])/, '').trim() || text;
    // WO-19 C15 / K-41: no fixed 10-character cut with 「…」 (it cut words even where tablets had room); a long title gets a
    // short name in SHORT_LABELS instead, and the chip row scrolls.
    return text;
  };
  // ---------- Phones and tablets: a long page shows one section at a time ----------
  // The chip row becomes the page's tabs (tap one, or swipe the page sideways); the other sections wait, hidden, with
  // everything in them. The desktop keeps the long page with jump chips. Each page reopens on the section left last.
  // 比賽場記 stays one page (the scorer must see everything). Code that scrolls to something inside a waiting section
  // (search, links) brings that section forward first. Off in the isolated test preview unless ?tabs.
  const tabQuery = window.matchMedia((window.flBreakpoints || {}).compact || '(max-width: 1279.98px)');
  const appConfig = window.BASEBALL_APP_CONFIG || {};
  let tabMode = false, activeTab = 0;
  const tabMemory = {}; // page -> label of the section last shown
  const pageKey = () => document.body.dataset.page || '';
  function tabsWanted() {
    // WO-20 G3 (方向甲, AUDIT_1215 12/48/78): the desktop shows one section at a time too, so a 1440 page is never a 6000 px
    // column with an empty side; the chips are its segmented control. tabQuery still places the chip row (below).
    return appConfig.sectionTabs !== false && pageKey() !== 'Scorebook'
      && sectionTargets.length >= 2 && sectionTargets.every(t => t.tagName === 'SECTION');
  }
  function showTab(index, how = '') {
    const chips = [...sectionBar.querySelectorAll('button')];
    const dir = index > activeTab ? 1 : -1;
    activeTab = Math.max(0, Math.min(sectionTargets.length - 1, index));
    tabMemory[pageKey()] = chips[activeTab]?.textContent;
    sectionTargets.forEach((section, i) => {
      const hide = i !== activeTab;
      if (section.classList.contains('ui-tab-hidden') !== hide) section.classList.toggle('ui-tab-hidden', hide);
    });
    chips.forEach((chip, i) => {
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', String(i === activeTab));
      if (i === activeTab) chip.setAttribute('aria-current', 'true'); else chip.removeAttribute('aria-current');
    });
    const chip = chips[activeTab];
    if (chip) sectionBar.scrollTo({left: chip.offsetLeft - (sectionBar.clientWidth - chip.offsetWidth) / 2, behavior: how ? 'smooth' : 'auto'});
    if (!how) return;
    fitTables(); // the section just shown was not measured while it waited; before its first frame, so nothing jumps
    document.dispatchEvent(new CustomEvent('ui-section', {detail: sectionTargets[activeTab]}));
    // Back to where the section starts (just under the docked bars), and the new section slides in from its side.
    const target = sectionTargets[activeTab];
    const top = target.getBoundingClientRect().top + window.scrollY - (stickyBottom() + 12);
    // Also forward when the section would start in the lower part of the screen (球員檔案: under the identity head on a
    // phone), so a tapped or swiped section is read at once; the compact bar then names the player. A jump, as the
    // backward case always was: no scroll animation, so reduced motion needs nothing more (WO-03 B1, 總監 DD-18).
    if (window.scrollY > top || target.getBoundingClientRect().top > innerHeight * .6) window.scrollTo({top, behavior: 'instant'});
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && how === 'swipe') {
      // WO-20 G2: the large tier on the site's entrance curve, 24 px of travel (was 420 ms, 60 px; DESIGN.md §6.4/§6.5).
      const m = window.flMotion;
      target.animate([{opacity: 0, transform: `translate3d(${dir * 24}px, 0, 0)`}, {opacity: 1, transform: 'none'}], {duration: m?.dur ? m.dur(m.tier('large')) : 340, easing: m?.curve ? m.curve('ease') : 'cubic-bezier(.2, .8, .2, 1)'});
    }
  }
  // Bring one section forward from another page or a link; kept until the page has built its chips (the page switch is
  // still settling when it is called).
  let wantedSection = null;
  window.uiSections = {show(section) {
    wantedSection = section;
    const index = sectionTargets.indexOf(section);
    if (tabMode && index >= 0) { wantedSection = null; showTab(index, 'tap'); }
    else if (appConfig.sectionTabs === false) { wantedSection = null; requestAnimationFrame(() => section.scrollIntoView({block: 'start'})); }
  }};
  function applyTabs() {
    const want = tabsWanted();
    if (!want) {
      if (tabMode) {
        sectionTargets.forEach(section => section.classList.remove('ui-tab-hidden'));
        workspace.querySelectorAll('.ui-tab-hidden').forEach(el => el.classList.remove('ui-tab-hidden'));
        sectionBar.querySelectorAll('button').forEach(chip => { chip.removeAttribute('role'); chip.removeAttribute('aria-selected'); });
        sectionBar.removeAttribute('role');
        document.body.classList.remove('ui-tabbed');
      }
      tabMode = false;
      return;
    }
    tabMode = true;
    sectionBar.setAttribute('role', 'tablist');
    document.body.classList.add('ui-tabbed');
    const labels = [...sectionBar.querySelectorAll('button')].map(chip => chip.textContent);
    const remembered = labels.indexOf(tabMemory[pageKey()]);
    const wanted = wantedSection ? sectionTargets.indexOf(wantedSection) : -1;
    wantedSection = null;
    activeTab = wanted >= 0 ? wanted : remembered >= 0 ? remembered : 0;
    showTab(activeTab, wanted >= 0 ? 'tap' : '');
  }
  tabQuery.addEventListener('change', () => { if (sectionTargets.length) applyTabs(); });
  // Swiping the page sideways moves to the next or previous section (not on tables, charts, fields or the player card,
  // which have their own sideways gestures).
  let swipe = null;
  workspace.addEventListener('touchstart', event => {
    swipe = null;
    if (!tabMode || event.touches.length !== 1) return;
    // WO-20 G2 (DESIGN.md §6.7; HIG-G "Avoid conflicting with gestures that access system UI"): a swipe that starts within
    // 24 px of either edge belongs to the system back / forward gesture, not to the section tabs.
    const edgeX = event.touches[0].clientX;
    if (edgeX < 24 || edgeX > window.innerWidth - 24) return;
    if (event.target.closest('.ui-table-scroll, .overflow-x-auto, canvas, input, select, textarea, #panelProfile > section:first-of-type, #profileIdentity, .ga-picker, .fl-subnav, .ui-section-bar')) return;
    const chart = event.target.closest('svg'); // a chart drawn in SVG (spray charts) has its own gestures; an icon does not
    if (chart && chart.getBoundingClientRect().width > 120) return;
    swipe = {x: event.touches[0].clientX, y: event.touches[0].clientY, t: performance.now()};
  }, {passive: true});
  workspace.addEventListener('touchend', event => {
    if (!swipe || !tabMode) return;
    const t = event.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    const quick = performance.now() - swipe.t < 650;
    swipe = null;
    if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    const next = activeTab + (dx < 0 ? 1 : -1);
    if (next >= 0 && next < sectionTargets.length) showTab(next, 'swipe');
  }, {passive: true});
  // Anything that scrolls to something inside a waiting section brings that section forward first.
  const nativeIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...args) {
    if (tabMode) {
      const index = sectionTargets.findIndex(section => section.contains(this));
      if (index >= 0 && index !== activeTab) showTab(index);
    }
    return nativeIntoView.apply(this, args);
  };
  // 球員檔案在手機、平板：段落晶片排在身分頭部（頁首）下面；其他頁與桌機照舊排在分頁切換列下面。
  function placeSectionBar() {
    // WO-20 G2 (G1 CP alt): a page may mark the block that must come before its section chips (比較: the two players
    // and their first numbers, so the number is in the top 25% of a phone).
    const lead = tabQuery.matches ? document.querySelector(`#panel${pageKey()} > [data-fl-bar-after]`) : null;
    const identity = pageKey() === 'Profile' && tabQuery.matches ? document.getElementById('profileIdentity') : lead;
    const home = identity && !identity.closest('.hidden') ? identity : subnavHome();
    if (sectionBar.previousElementSibling !== home) home.after(sectionBar);
  }
  tabQuery.addEventListener('change', placeSectionBar);
  function buildSections() {
    placeSectionBar();
    const panel = workspace.querySelector('[id^="panel"]:not(.hidden)');
    // A section waiting behind a tab (phones, tablets) still counts: hidden by us, not gone.
    const waiting = s => s.classList.contains('ui-tab-hidden') && sectionTargets.includes(s);
    // WO-18: only the section about to be shown is styled and laid out; the ones going behind a tab are held at a nominal
    // size until showTab puts them away (Chromium; see .ui-gauge in ui-comfort.css).
    const held = [];
    if (panel && appConfig.sectionTabs !== false && pageKey() !== 'Scorebook' && pageKey() !== 'Games') { // 比賽覆盤 draws its own page; the old sections stay behind it
      const own = [...panel.children].filter(s => s.tagName === 'SECTION' && !s.hidden && !s.classList.contains('hidden'));
      const first = (wantedSection && own.includes(wantedSection) && wantedSection) || own.find(s => sectionLabel(s) === tabMemory[pageKey()]) || own.find(sectionLabel);
      // Showing the chip row or marking the body restyles the whole page (Tailwind's `> :not([hidden]) ~ :not([hidden])` spacing
      // ends in a universal selector), so both are done before the one measurement, not after it.
      if (own.filter(sectionLabel).length >= 2) { sectionBar.hidden = false; document.body.classList.add('ui-tabbed'); }
      own.forEach(s => { if (s !== first && !s.classList.contains('ui-tab-hidden') && sectionLabel(s)) { s.classList.add('ui-gauge'); held.push(s); } });
    }
    try { measureSections(panel, waiting); } finally {
      held.forEach(s => s.classList.remove('ui-gauge'));
      const none = sectionTargets.length < 2; // a guess above that did not hold leaves no empty row behind
      if (sectionBar.hidden !== none) sectionBar.hidden = none;
      if (!tabMode) document.body.classList.remove('ui-tabbed');
    }
  }
  function measureSections(panel, waiting) {
    // 出賽率 is only a heading until the games arrive; a slow network measured it then and its tab never came (WO-39).
    const late = s => s.id === 'insightAttendanceSection' || s.id === 'luRec'; // the order list too, until it is worked out
    const found = panel ? [...panel.querySelectorAll('section')].filter(s => (waiting(s) || (visible(s) && (s.offsetHeight > 120 || late(s)))) && !s.parentElement.closest('section')) : [];
    let items = found.map(section => ({section, label: sectionLabel(section)})).filter(item => item.label);
    // A page that is one long section (the glossary) jumps between its own sub-headings instead.
    if (items.length < 2 && found.length === 1) items = [...found[0].querySelectorAll('h3')].filter(visible).map(h => ({section: h, label: sectionLabel(h)})).filter(item => item.label);
    const key = items.map(item => item.label).join('|');
    if (sectionBar.dataset.key === key && sectionTargets.length === items.length &&
        sectionTargets.every((section, index) => section.isConnected && section === items[index].section)) { if (tabMode !== tabsWanted()) applyTabs(); return; }
    sectionBar.dataset.key = key;
    sectionTargets = items.map(item => item.section);
    sectionBar.hidden = items.length < 2;
    sectionBar.innerHTML = '';
    items.forEach((item, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = item.label;
      chip.dataset.index = index;
      chip.addEventListener('click', () => {
        if (tabMode) { showTab(index, 'tap'); return; }
        // Land just below the sticky chip row.
        const target = sectionTargets[index];
        if (!target?.isConnected) return;
        const destination = () => target.getBoundingClientRect().top + window.scrollY - (stickyBottom() + 12);
        window.scrollTo({top: destination(), behavior: 'smooth'});
        // Sections not yet shown may be skipped by content-visibility (Chromium) with an estimated height, so the first
        // landing can be a little off: once the scroll ends, settle on the real position (unless the user took over).
        const jump = ++sectionJump;
        const settle = () => {
          window.removeEventListener('scrollend', settle);
          if (jump !== sectionJump || !target.isConnected) return;
          const top = destination();
          if (Math.abs(window.scrollY - top) > 2) window.scrollTo({top, behavior: 'instant'});
        };
        window.addEventListener('scrollend', settle);
        setTimeout(settle, 1500); // browsers without scrollend (they do not skip sections either)
      });
      sectionBar.append(chip);
    });
    applyTabs();
    markSection();
  }
  // The chip row docks under the app's top bar, so landing positions count both.
  const stickyBottom = () => (parseFloat(getComputedStyle(sectionBar).top) || 0) + sectionBar.offsetHeight;
  function markSection() {
    if (sectionBar.hidden || !sectionTargets.length || tabMode) return;
    let current = 0;
    // At the very bottom the last sections can never reach the top, so pick the last one on screen.
    const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
    const line = atBottom ? window.innerHeight * 0.7 : stickyBottom() + 28;
    sectionTargets.forEach((section, index) => { if (section.getBoundingClientRect().top < line) current = index; });
    sectionBar.querySelectorAll('button').forEach(chip => {
      const on = Number(chip.dataset.index) === current;
      if (on && chip.getAttribute('aria-current') !== 'true') {
        chip.setAttribute('aria-current', 'true');
        // Scroll only the chip row; scrollIntoView would also move the page.
        sectionBar.scrollTo({left: chip.offsetLeft - (sectionBar.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth'});
      } else if (!on) chip.removeAttribute('aria-current');
    });
  }
  const backTop = document.createElement('button');
  backTop.type = 'button';
  backTop.className = 'ui-back-top';
  backTop.setAttribute('aria-label', '回到頁面頂端');
  backTop.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  backTop.addEventListener('click', () => window.scrollTo({top: 0, behavior: 'smooth'}));
  document.body.append(backTop);
  let scrollQueued = false, lastScrollY = 0, dockTop = null, dockKey = '', settleFrames = 0;
  window.addEventListener('resize', () => { dockTop = null; });
  window.addEventListener('scroll', () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      // Only while scrolling back up (when someone is looking for the top), so it never sits on content being read.
      const y = window.scrollY;
      const up = y < lastScrollY - 4, down = y > lastScrollY + 4;
      if (up || down) lastScrollY = y;
      if (up) backTop.classList.toggle('is-visible', phone() && y > window.innerHeight * 1.2);
      if (down || y <= window.innerHeight * 1.2) backTop.classList.remove('is-visible');
      // Docked under the top bar (ui-theme.css gives it glass only then). Layout is clean here: the read costs nothing.
      updateDock();
      markSection();
    });
  }, {passive: true});
  function updateDock() {
    if (sectionBar.hidden) return;
    // WO-19 D-03: the player compact bar now sits inside the top bar, so the chips keep one sticky top on 球員檔案 too; the
    // top can still differ per page (the phone top bar height is set per page while the token moves), so re-read it then.
    const key = document.body.dataset.page || '';
    if (dockTop === null || key !== dockKey) { dockTop = parseFloat(getComputedStyle(sectionBar).top) || 0; dockKey = key; }
    const top = sectionBar.getBoundingClientRect().top, docked = window.scrollY > 0 && top <= dockTop + 1;
    if (sectionBar.classList.contains('is-docked') !== docked) sectionBar.classList.toggle('is-docked', docked);
    // On 球員檔案 the bar lives inside the page panel, whose entrance motion (Web Animations: no DOM event) can still be
    // shifting it a few px when the scroll lands; while it is that close, look again next frame (at most ~40 frames).
    if (!docked && window.scrollY > 0 && top > dockTop + 1 && top < dockTop + 24 && settleFrames < 40) { settleFrames++; requestAnimationFrame(updateDock); }
    else settleFrames = 0;
  }

  // Wide tables keep the player column in view while scrolling sideways (single-row headers only,
  // so grouped headers never get a mismatched sticky cell). A narrow first column (slot / rank) also
  // keeps the next column, which is then the name.
  function readStickyColumns() {
    const writes = [];
    currentPanel().querySelectorAll('.ui-table-scroll table').forEach(table => {
      if (shutIn(table) || farBelow(table)) return;
      const area = table.closest('.ui-table-scroll');
      const multiRowHead = table.tHead && table.tHead.rows.length > 1;
      const firstRow = table.rows[0];
      let one = false, two = false, left = 0;
      const width = area.clientWidth;
      if (!width) return; // behind a tab
      if (phone() && !multiRowHead && firstRow && firstRow.cells.length > 1 && area.scrollWidth > width + 2) {
        left = firstRow.cells[0].getBoundingClientRect().width;
        two = left > 0 && left < 64 && firstRow.cells.length > 3;
        // Pinning is only worth it while the pinned part leaves room for the data (at most about half).
        const pinned = left + (two ? firstRow.cells[1].getBoundingClientRect().width : 0);
        one = pinned <= area.clientWidth * 0.52;
        two = one && two;
      }
      // Decide first, then write once: class changes re-run this observer.
      writes.push(() => {
        if (table.classList.contains('ui-sticky-cols') !== one) table.classList.toggle('ui-sticky-cols', one);
        if (table.classList.contains('ui-sticky-two') !== two) table.classList.toggle('ui-sticky-two', two);
        if (two) table.style.setProperty('--ui-sticky-left', `${Math.round(left)}px`);
      });
    });
    return () => writes.forEach(write => write()); // every table read first: one layout for the whole page
  }
  // ---------- Phone density: fold long text, drop decorative labels ----------
  // Section descriptions and glossary explanations fold to a couple of lines; a tap opens them.
  // Elements are marked once (data-ui-density), so re-runs only touch new content.
  const toggleOpen = event => {
    const el = event.currentTarget;
    if (event.target.closest('button, a, select, input, label, summary') && event.target.closest('button, a, select, input, label, summary') !== el) return;
    const open = el.classList.toggle('ui-open');
    el.setAttribute('aria-expanded', String(open));
    el.querySelectorAll('details.fl-more').forEach(d => { d.open = open; }); // 看公式 shows the formula itself, not one more button (WO-56)
  };
  const foldable = el => {
    el.classList.add('ui-fold');
    el.setAttribute('aria-expanded', 'false');
    el.addEventListener('click', toggleOpen);
  };
  // The retired-metrics shelf (WO-24 G3) is reference only: it stays one row until asked for. G3 round 2 (AUDIT_1215 85):
  // at every width now, not only on phones (the button's look for wider screens is in ui-night.css).
  function foldRetired() {
    document.querySelectorAll('#panelGlossary [data-retired-section]:not([data-ui-density])').forEach(shelf => {
      shelf.dataset.uiDensity = '';
      const grid = shelf.querySelector(':scope > .grid');
      const head = shelf.querySelector(':scope > div:first-child');
      if (!grid || !head) return;
      shelf.classList.add('ui-shelf');
      if (!grid.id) grid.id = 'glossaryRetiredGrid';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-shelf-btn';
      btn.setAttribute('aria-controls', grid.id);
      const label = () => {
        const open = shelf.classList.contains('ui-shelf-open');
        btn.setAttribute('aria-expanded', String(open));
        btn.textContent = open ? '收起' : `展開 ${grid.children.length} 項`;
      };
      btn.addEventListener('click', () => { shelf.classList.toggle('ui-shelf-open'); label(); });
      label();
      head.appendChild(btn);
    });
  }
  function densify() {
    const main = workspace.querySelector('main');
    if (!main || !phone()) return;
    // Uppercase English badge pills (「SCOUTING & TACTICAL ADVISORY」…) repeat the Chinese title next to them.
    main.querySelectorAll('span.rounded-full:not([data-ui-density])').forEach(span => {
      span.dataset.uiDensity = '';
      if (/^[A-Z0-9 &:+\-./()·]{4,}$/.test(span.textContent.trim()) && span.closest('section') && span.parentElement.querySelector('h2, h3')) span.classList.add('ui-deco');
    });
    // The grey description under a section title.
    main.querySelectorAll('p.text-xs.text-slate-400:not([data-ui-density])').forEach(p => {
      p.dataset.uiDensity = '';
      const block = p.parentElement;
      if (block && !p.closest('details') && block.querySelector(':scope > div h2, :scope > div h3, :scope > h2, :scope > h3') && p.textContent.trim().length > 26) foldable(p);
    });
    // Long bullet lists (the lineup model notes) fold to a few lines.
    main.querySelectorAll('ul.list-disc:not([data-ui-density])').forEach(ul => {
      ul.dataset.uiDensity = '';
      if (ul.children.length >= 4 && !ul.closest('details')) foldable(ul); // inside <details> it is already folded
    });
    // Glossary cards: title and formula stay, the explanation folds.
    document.querySelectorAll('#panelGlossary .grid > div:not([data-ui-density])').forEach(card => {
      card.dataset.uiDensity = '';
      if (card.querySelectorAll('p').length >= 2) foldable(card);
    });
  }
  // 總監 12/24 (REVIEW 6): a glossary title is the name the pages show; the Chinese name stands small beside it. PO-314: 場內安打率
  // keeps its Chinese name. (U+2060 keeps the text converter of ui-night.js from reading 「wOBA」 as a word to translate.)
  Object.entries({ops: 'OPS', iso: 'ISO', woba: 'w\u2060OBA', 'woba-plus': 'w\u2060OBA+', 'ops-plus': 'OPS+'}).forEach(([key, code]) => {
    const title = document.querySelector(`#panelGlossary [data-gloss-key="${key}"] span.font-bold`);
    if (!title) return;
    title.dataset.uiGloss = '';
    const zhName = document.createElement('small');
    zhName.className = 'fl-gloss-zh';
    zhName.textContent = title.textContent.replace(/\s*[（(].*$/, '');
    title.replaceChildren(code, ' ', zhName);
  });
  // ---------- Navigation groups: the sidebar, drawer and 「更多」 sheet list every page under NAV_GROUPS ----------
  function arrangeNav() {
    const want = [];
    for (const [label, keys] of NAV_GROUPS) {
      let head = label ? navigation.querySelector(`.ui-nav-group[data-group="${label}"]`) : null;
      if (label && !head) {
        head = document.createElement('div');
        head.className = 'ui-nav-group';
        head.dataset.group = label;
        head.setAttribute('aria-hidden', 'true');
        head.textContent = groupName(label);
        // Shown under the name in 更多 and the drawer only (CSS, so the name stays the element's whole text).
        if (GROUP_DESC[label]) head.dataset.desc = GROUP_DESC[label];
      }
      want.push(...[head, ...keys.map(key => document.getElementById(`btnTab${key}`))].filter(Boolean));
    }
    const current = [...navigation.children].filter(el => want.includes(el));
    if (current.length === want.length && current.every((el, i) => el === want[i])) return;
    want.forEach(el => navigation.append(el)); // the drawer's close button stays first
  }
  new MutationObserver(arrangeNav).observe(navigation, {childList: true}); // the records page adds its button later
  arrangeNav();

  // WO-03 B10: the lineup page reads in the order it is used — the recommended order, who came today, your own order (WO-29).
  // PO-101 (repeated 12/24): the DH switch is one row under the tabs (#lineupRules in index.html), not a tab of its own.
  const lineupPanel = document.getElementById('panelLineup');
  const attendanceCard = document.getElementById('attendanceGrid')?.closest('section');
  if (lineupPanel && attendanceCard) {
    attendanceCard.classList.add('fl-lineup-attend');
  }

  // The lineup page gets its own way into the defensive rankings it is built on (the header button stays too).
  const lineupFirst = document.querySelector('#panelLineup > section');
  if (lineupFirst && typeof window.openDefenseModal === 'function' && !document.getElementById('uiLineupDefense')) {
    const shortcut = document.createElement('button');
    shortcut.type = 'button';
    shortcut.id = 'uiLineupDefense';
    shortcut.className = 'ui-lineup-defense';
    shortcut.textContent = '設定每個人的守位';
    shortcut.addEventListener('click', () => window.openDefenseModal());
    // WO-20 G2 (R11, G1 LU-02): it sits at the top of 自訂打線, the lineup it sets the positions for.
    const customHead = document.getElementById('customLineupPickersContainer')?.closest('section')?.firstElementChild;
    if (customHead) customHead.after(shortcut);
    else lineupFirst.querySelector('h3')?.closest('div.flex, div')?.parentElement?.append(shortcut);
  }

  // ---------- Phone tables: no sideways scrolling ----------
  // A wide table keeps its name column(s) plus the most useful columns that fit the screen; tapping a row
  // opens the rest underneath as label–value pairs. Tables with one or two rows become a full card instead.
  // Tables with form fields (editing) or merged body cells keep sideways scrolling.
  const KEY_COLUMNS = ['當前排行指標', '出賽率', '出賽／總場數', '近況 OPS', '差距', '狀態', '安打-打數', '安打／打數', '單場 OPS', 'OPS', '隊內 OPS 比', '攻擊指數', '打擊率', 'AVG',
    '領先優勢', '安打', '打數', '累計 OPS', '比分', '打席', '全壘打', '保送', '三振', '被上壘率', '局數 (IP)', '局數'];
  const keyRank = label => {
    // A column headed by a player (「#30 洪銘駿」, the two sides of a comparison) is what the table is about.
    // The header also carries the avatar (its initial comes first in textContent), so the jersey may not lead.
    if (/(^|\s)#\d+\s/.test(label)) return -1;
    const exact = KEY_COLUMNS.indexOf(label);
    if (exact !== -1) return exact;
    const partial = KEY_COLUMNS.findIndex(key => label.includes(key));
    return partial === -1 ? 100 : partial + 50;
  };
  const headerLabels = table => {
    const row = table.tHead && table.tHead.rows[table.tHead.rows.length - 1];
    return row ? [...row.cells].map(cell => cell.textContent.replace(/\s+/g, ' ').trim()) : [];
  };
  // Group header rows (one cell across the table) separate sections; they are not data rows.
  const bodyRows = table => [...(table.tBodies[0]?.rows || [])].filter(row => !row.classList.contains('ui-row-detail') && !row.classList.contains('ui-group-row'));
  // Runs in phases across all the page's tables (read all, then write all), so a page with many tables costs a few
  // layouts instead of a few per table.
  function foldTables() {
    const jobs = [];
    currentPanel().querySelectorAll('.ui-table-scroll table').forEach(table => {
      if (shutIn(table) || farBelow(table)) return;
      const area = table.closest('.ui-table-scroll');
      const rows = bodyRows(table);
      const labels = headerLabels(table);
      const areaWidth = area.clientWidth; // the container's width does not depend on the classes set below
      if (!areaWidth) return; // behind a tab: measured when its section is shown (showTab)
      const signature = `${phone()}|${areaWidth}|${rows.length}|${rows[0]?.textContent.length || 0}|${labels.join('|')}`;
      // Same table and still laid out: a re-render that rebuilt the rows (same size, new cells) must be redone.
      const intact = (!table.classList.contains('ui-fold-table') || rows.every(row => row.querySelector('.ui-col-folded'))) &&
        (!table.classList.contains('ui-card-table') || rows.every(row => row.cells.length === 1 || row.cells[0].dataset.label !== undefined));
      if (table.dataset.uiFoldSig === signature && intact) return;
      const hint = area.previousElementSibling?.classList.contains('ui-table-hint') ? area.previousElementSibling : null;
      jobs.push({table, area, rows, labels, areaWidth, signature, hint});
    });
    if (!jobs.length) return;
    jobs.forEach(({table, signature, hint}) => {
      table.dataset.uiFoldSig = signature;
      table.querySelectorAll('.ui-col-folded').forEach(cell => cell.classList.remove('ui-col-folded'));
      table.querySelectorAll('.ui-row-detail').forEach(row => row.remove());
      table.classList.remove('ui-fold-table', 'ui-card-table', 'ui-wrap-table');
      if (hint) hint.textContent = '左右滑動查看完整欄位';
    });
    jobs.forEach(job => { job.overflow = job.area.scrollWidth > job.area.clientWidth + 4; });
    const asCards = ({table, rows, labels}) => {
      // One or two rows (a single pitcher, a summary): every value as a labelled card.
      table.classList.add('ui-card-table');
      rows.forEach(row => [...row.cells].forEach((cell, i) => { cell.dataset.label = labels[i]; }));
    };
    const wrapTry = [], measure = [];
    const next = job => (job.rows.length <= 2 ? asCards(job) : measure.push(job));
    jobs.forEach(job => {
      const {table, rows, labels} = job;
      // An empty table (a single message row) needs no wide header on a phone.
      if (phone() && rows.length && rows.every(row => row.cells.length === 1 && row.cells[0].colSpan > 1)) { table.classList.add('ui-card-table'); return; }
      // The overview summary has its own column picker (重點表現／全部欄位…), which already fits a phone.
      const usable = phone() && !table.closest('#viewSummary') && labels.length >= 3 && table.tHead.rows.length === 1 && rows.length > 0 &&
        !table.querySelector('input, select, textarea') && rows.every(row => row.cells.length === labels.length) && job.overflow;
      if (!usable) return;
      // Small tables first try to fit by letting text wrap; nothing is folded if that works.
      if (labels.length <= 5) wrapTry.push(job); else next(job);
    });
    wrapTry.forEach(({table}) => table.classList.add('ui-wrap-table'));
    wrapTry.forEach(job => { job.fits = job.area.scrollWidth <= job.area.clientWidth + 2; });
    wrapTry.forEach(job => { if (!job.fits) { job.table.classList.remove('ui-wrap-table'); next(job); } });
    if (!measure.length) return;
    // Column width = its data, but never so narrow that a short header (「全壘打」) breaks into one character per line.
    const headerRoom = label => Math.min(64, label.length * 12 + 16);
    measure.forEach(({table}) => table.classList.add('ui-measure')); // natural column widths, without the table's desktop min-width
    measure.forEach(job => { job.widths = job.labels.map((label, i) => Math.max(headerRoom(label), ...job.rows.map(row => row.cells[i].getBoundingClientRect().width))); });
    measure.forEach(({table}) => table.classList.remove('ui-measure'));
    measure.forEach(({table, rows, labels, widths, areaWidth, hint}) => {
      // A slot / rank first column always brings the name next to it; the name column wraps at about 120px.
      const slotFirst = widths[0] < 72 || /^(棒次|名次|#|排名)$/.test(labels[0]);
      // A log's first column is its date, the same on every line of a game day: on a phone the player comes first (the date stands
      // small under the name) and 打數 opens with the row.
      const dated = /日期|時間/.test(labels[0]) ? labels.findIndex(label => /^(選手|球員)/.test(label)) : -1;
      const identity = dated > 0 ? [dated] : slotFirst && labels.length > 3 ? [0, 1] : [0];
      const NAME_MAX = 150;
      // Only a real name column wraps (a player with avatar, or the metric names of a comparison); dates do not.
      const last = identity[identity.length - 1];
      const nameCol = /^(選手|球員|隊員|打者|評比指標)$/.test(labels[last]) || rows.some(row => row.cells[last].querySelector('img, .rounded-full'));
      let used = identity.reduce((sum, i) => sum + (i === last && nameCol ? Math.min(widths[i], NAME_MAX) : widths[i]), 0);
      const keep = new Set(identity);
      // The two sides of a comparison (columns headed by a player) stay side by side, like the name: the name column
      // wraps narrower to make room (down to 96px) before the second player is folded away. WO-20 CI4: the G3 card is
      // 8px narrower and its cells a little wider, so on a 360px phone with a wider CJK font (the Linux CI runner) the
      // second player no longer fitted beside a 150px name column. Still too narrow (no sideways scrolling): fold as before.
      let nameMax = NAME_MAX;
      const sides = labels.map((label, i) => i).filter(i => !keep.has(i) && keyRank(labels[i]) === -1);
      if (sides.length && sides.length <= 2) {
        const need = sides.reduce((sum, i) => sum + widths[i], 0);
        const others = nameCol ? used - Math.min(widths[last], NAME_MAX) : used;
        const room = Math.floor(areaWidth - 18 - others - need);
        if (used + need <= areaWidth - 18 || (nameCol && room >= Math.min(96, widths[last]))) {
          if (nameCol && used + need > areaWidth - 18) { nameMax = Math.max(96, Math.min(NAME_MAX, room)); used = others + Math.min(widths[last], nameMax); }
          sides.forEach(i => { keep.add(i); used += widths[i]; });
        }
      }
      // A single game's box score reads as at-bats, hits and RBI rather than rates.
      const boxScore = labels.includes('打席歷程') && labels.includes('打數');
      const BOX = ['打數', '安打', '得分', '三振', '保送'];
      labels.map((label, i) => ({i, rank: dated > 0 && label === '打數' ? 200 : boxScore && BOX.includes(label) ? -0.5 + BOX.indexOf(label) / 10 : keyRank(label)})).filter(c => !keep.has(c.i)).sort((a, b) => a.rank - b.rank || a.i - b.i)
        .forEach(c => { if (used + widths[c.i] <= areaWidth - 18) { keep.add(c.i); used += widths[c.i]; } });
      if (keep.size === labels.length) { table.classList.add('ui-wrap-table'); return; } // everything fits once the desktop min-width goes
      table.classList.add('ui-fold-table');
      table.style.setProperty('--ui-name-max', `${nameMax}px`);
      if (nameCol) table.dataset.uiNameCol = String(last + 1); else delete table.dataset.uiNameCol;
      [table.tHead.rows[0], ...rows].forEach(row => [...row.cells].forEach((cell, i) => cell.classList.toggle('ui-col-folded', !keep.has(i))));
      if (hint) hint.textContent = `點一列查看其他 ${labels.length - keep.size} 項數據`;
    });
  }
  // Tapping a folded row shows its hidden columns right below it.
  workspace.addEventListener('click', event => {
    const row = event.target.closest('table.ui-fold-table tbody tr:not(.ui-row-detail):not(.ui-group-row)');
    if (!row || event.target.closest('button, a, select, input')) return;
    const table = row.closest('table');
    const tappedCell = event.target.closest('td');
    const nameIndex = Number(table.dataset.uiNameCol) - 1;
    // 姓名維持原本的球員跳轉／投手選取；其他欄位在捕捉階段攔下列的 onclick。
    if (tappedCell && tappedCell.cellIndex === nameIndex && row.onclick) return;
    event.stopPropagation();
    const next = row.nextElementSibling;
    if (next && next.classList.contains('ui-row-detail')) { next.remove(); row.classList.remove('ui-row-open'); return; }
    const labels = headerLabels(table);
    const detail = document.createElement('tr');
    detail.className = 'ui-row-detail';
    const cell = document.createElement('td');
    cell.colSpan = labels.length;
    const grid = document.createElement('div');
    grid.className = 'ui-detail-grid';
    [...row.cells].forEach((source, i) => {
      if (!source.classList.contains('ui-col-folded')) return;
      const item = document.createElement('div');
      if (source.textContent.trim().length > 18) item.className = 'ui-detail-wide';
      const label = document.createElement('span');
      label.textContent = labels[i];
      const value = document.createElement('b');
      value.innerHTML = source.innerHTML; // the site's own cell markup (colours, badges)
      item.append(label, value);
      grid.append(item);
    });
    cell.append(grid);
    if (row.onclick) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'mt-2 min-h-[36px] px-3 py-2 text-slate-100 text-xs';
      const rowName = () => String(row.cells[nameIndex]?.querySelector('span:last-child')?.textContent || row.cells[nameIndex]?.textContent || '').replace(/^\s*#\S+\s*/, '').trim();
      const pitching = table.closest('#panelPitching');
        // PO-318: one pitcher's own view is the 投手個人 section of this page.
      open.textContent = pitching ? '看他的投球' : '查看球員檔案';
      open.addEventListener('click', e => (pitching && window.wo20 ? window.wo20.openPitcher(rowName()) : row.onclick.call(row, e)));
      cell.append(open);
      if (pitching) {
        const profile = open.cloneNode(true);
        profile.textContent = '查看球員檔案';
        profile.addEventListener('click', () => {
          selectedPlayerName = rowName();
          switchMainTab('tabProfile');
          renderPlayerProfile(getAnalysisAgg());
        });
        cell.append(profile);
      }
      // WO-20 G2 (UX L-25): a leaderboard row's detail offers 「和他比 ›」: the player last opened against this one.
      if (table.closest('#panelLeaderboard') && window.wo20) {
        const vs = open.cloneNode(true);
        vs.textContent = '和他比 ›';
        vs.className += ' ml-2 fl-vs-link';
        vs.addEventListener('click', () => window.wo20.compareWith(rowName()));
        cell.append(vs);
      }
    }
    detail.append(cell);
    row.after(detail);
    row.classList.add('ui-row-open');
  }, true);

  // On phones the sync text gives way to the status dot (which opens the same message); the dot takes its colour,
  // so a failed upload still shows red at a glance.
  const statusDot = document.querySelector('.ui-header-brand button[onclick="showCloudStatusToast()"] span');
  const paintDot = () => { if (statusDot) statusDot.style.background = getComputedStyle(syncBadge).color; };
  new MutationObserver(paintDot).observe(syncBadge, {attributes: true, attributeFilter: ['class']});
  paintDot();
  // On phones the date toggle joins the tool row instead of taking a header row of its own.
  const toolRow = document.querySelector('#uiHeaderTools > div:last-child');
  const dateHome = dateToggle.parentElement, dateNext = dateToggle.nextSibling;
  function placeDateToggle() {
    if (dateToggle.closest('#flTopbar')) return; // the app top bar (ui-app.js) owns it now
    if (phone() && toolRow && dateToggle.parentElement !== toolRow) toolRow.append(dateToggle);
    else if (!phone() && dateToggle.parentElement !== dateHome) dateHome.insertBefore(dateToggle, dateNext);
  }

  let comfortQueued = false;
  function comfortPass() {
    window.flReadPage?.(currentPanel()); // ui-night.js: a page opened before its idle read gets its words first (tab names come from them)
    enhanceTables(false); densify(); foldRetired();
    // WO-18: the sections waiting behind a tab are put away first, so only the table on screen is styled and measured
    // (before: every section of a page was measured on the switch and hidden afterwards, about half of the switch).
    buildSections();
    fitTables(true);
  }
  // WO-18: a table inside a closed 「看全部數字」 is not on screen; reading its size makes the browser lay it out just for that.
  // It is measured the moment its box opens (a mutation runs before the next frame, so it opens already fitted).
  function shutIn(el) { return !!el.closest('details:not([open])'); }
  new MutationObserver(records => {
    if (records.some(r => r.target.open && r.target.querySelector('.ui-table-scroll table') && currentPanel().contains(r.target))) fitTables();
  }).observe(workspace, {subtree: true, attributes: true, attributeFilter: ['open']});
  // On a page switch, a section that starts more than a screen down is fitted right after the page has painted, not before:
  // nobody sees it yet, and Chromium has not laid it out (content-visibility), so reading it cost a second layout.
  let below = null;
  function farBelow(el) {
    if (!below) return false;
    const section = el.closest('main > [id^="panel"] > section');
    if (!section) return false;
    if (!below.has(section)) below.set(section, section.getBoundingClientRect().top > innerHeight * 1.2);
    return below.get(section);
  }
  function fitTables(first) {
    below = first === true ? new Map() : null;
    foldTables();
    const sticky = readStickyColumns(), hints = readTableHints(); // one layout for both
    sticky(); hints();
    const waiting = below && [...below.values()].includes(true);
    below = null;
    if (waiting) requestAnimationFrame(() => setTimeout(() => fitTables(), 0));
  }
  let passDone = false; // a page switch already ran the pass and nothing has changed since
  const queueComfort = () => {
    passDone = false;
    if (comfortQueued) return;
    comfortQueued = true;
    // After the frame has painted: layout is then clean, so these reads cost nothing extra (the page is still fading in).
    requestAnimationFrame(() => setTimeout(() => {
      comfortQueued = false;
      if (!passDone) comfortPass();
    }, 0));
  };
  // WO-20 G2 (docs/DESIGN.md §6.1 CLS; measured, D:\baseball-analytics-out\WO-20\g2\motion): on a page switch this pass
  // ran after the new page's first paint, so the section chip bar appeared or went away (53–57 px) and the sections
  // behind a phone/tablet tab were hidden while the page was already on screen and moving in: layout shifts of
  // 0.03–0.13 per switch, and a second long task in the middle of the entrance (CPU 4x). A page switch now runs the pass in
  // the switch's own task, before the first frame of the new page and of its entrance (heavy work before the first frame,
  // HIG Motion / web.dev "avoid layout shifts"). It waits for a microtask so the later modules' switch hooks have drawn
  // their parts too; the after-paint pass then has nothing left to do and is skipped. Re-renders inside a page keep it.
  window.siteHooks?.after?.('switchMainTab', 'ui-comfort', () => queueMicrotask(() => {
    comfortPass();
    workspaceWatch.takeRecords(); // its own changes need no second pass
    // WO-20 G2 CI fix (run 49516226616, 360 Overview jump bar empty): under load the new page's sections may not be
    // laid out yet in this task, so the pass finds fewer than 2 sections and hides the bar. Then keep the old
    // after-paint pass as the fallback instead of marking the work done.
    if (sectionBar.hidden) queueComfort(); else passDone = true;
  }));
  onResize(placeDateToggle);
  placeDateToggle();
  const workspaceWatch = new MutationObserver(records => { if (meaningful(records)) queueComfort(); });
  workspaceWatch.observe(workspace, {childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class']});
  window.addEventListener('resize', queueComfort);

  // WO-24 G3 補修 (D7): the weights line belongs at the very end of the page. Pages built later by script (the scorebook
  // v2 shell behind 場記／覆盤／打線) are appended to <main> after it, which left the line under the page title. Keep it
  // the last child of <main>; the observer sees direct children only, and re-appending it is a no-op once it is last.
  const weightsFooter = document.querySelector('[data-weights-version-footer]');
  const footerHost = weightsFooter && weightsFooter.parentElement;
  if (footerHost) {
    // The plain-words line under it (WO-28 G3 外行修正 1) travels with it.
    const footerWhy = document.querySelector('[data-weights-footer-why]');
    const keepFooterLast = () => { if (footerHost.lastElementChild !== (footerWhy || weightsFooter)) { footerHost.append(weightsFooter); if (footerWhy) footerHost.append(footerWhy); } };
    new MutationObserver(keepFooterLast).observe(footerHost, {childList: true});
    keepFooterLast();
  }

  updateNavigation();
  enhanceTables(false); // measured by queueComfort once the page has painted (the start-up splash still covers it now)
  queueComfort();
})();
