// ui-theme.js — touch feedback and chart typography for the "Flight" visual system (ui-theme.css).
// Presentation only: never changes data, handlers or what a button does. Safe to remove with the stylesheet.
(function () {
  'use strict';
  const root = document.documentElement;
  if (!root.classList.contains('ui-flight')) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // F1 (WO-17 G2): one animation-length multiplier for CSS and JS. --fl-motion-scale (ui-theme.css :root, 1 = today's
  // lengths) is read once, the first time an animation plays, so it never adds a style recalculation of its own.
  let motionScale;
  const dur = ms => typeof ms === 'number' ? ms * (motionScale ??= parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fl-motion-scale')) || 1) : ms;
  const scaled = options => options && typeof options === 'object' ? {...options, duration: dur(options.duration), ...(options.delay != null ? {delay: dur(options.delay)} : {})} : dur(options);
  // WO-20 G2 (docs/DESIGN.md §6.4, §6.1 curves): the duration tiers and curves live once, as tokens in ui-comfort.css
  // (--fl-dur-press … --fl-dur-hero, an -exit length for the leaving half, --fl-ease / -exit / -move, --fl-spring). JS reads
  // the same tokens once, on first use, so CSS and JS cannot drift; the table below mirrors them for a page without the
  // stylesheet (tests/wo20-g2-motion.test.cjs keeps the two equal). Values are plain milliseconds (industry ranges:
  // NN/g 100 / 200–300 / 400 cap, M3 Fade 150/75 and Container 300/250); --fl-motion-scale is applied by dur().
  const TIERS = {press: 100, 'press-exit': 80, small: 200, 'small-exit': 150, medium: 300, 'medium-exit': 200, large: 340, 'large-exit': 240, hero: 1000, stagger: 40};
  const CURVES = {ease: 'cubic-bezier(.2, .8, .2, 1)', 'ease-exit': 'cubic-bezier(.3, 0, .8, .15)', 'ease-move': 'cubic-bezier(.2, 0, 0, 1)', spring: 'cubic-bezier(.34, 1.25, .64, 1)'};
  let tokens;
  function readTokens() {
    const cs = getComputedStyle(root);
    tokens = {ms: {}, curve: {}};
    for (const name in TIERS) {
      const m = /(\d*\.?\d+)\s*(ms|s)\b/.exec(cs.getPropertyValue(`--fl-dur-${name}`));
      tokens.ms[name] = m ? parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1) : TIERS[name];
    }
    for (const name in CURVES) tokens.curve[name] = cs.getPropertyValue(`--fl-${name}`).trim() || CURVES[name];
    return tokens;
  }
  const tier = name => (tokens || readTokens()).ms[name] ?? TIERS[name] ?? 0; // unscaled ms (play()/scaled() apply the scale)
  const curve = name => (tokens || readTokens()).curve[name] || CURVES[name] || CURVES.ease;
  const EASE = CURVES.ease;
  // Everything a finger can press: buttons, links styled as buttons, clickable cards and rows, chips, summaries, selects.
  const PRESSABLE = 'button, [role="button"], a.inline-flex, label.cursor-pointer, [onclick], .cursor-pointer, summary, select, [data-player], [data-game], [data-health-name], tr[onclick]';

  // Light-catch ripple from the touch point. One shared overlay (#flRipple) is placed over the pressed control and only
  // its opacity and the glow's transform animate (compositor work: a press never re-lays out or repaints the page).
  const overlay = document.createElement('div');
  overlay.id = 'flRipple';
  overlay.setAttribute('aria-hidden', 'true');
  const glow = document.createElement('span');
  overlay.append(glow);
  document.body.append(overlay);
  function ripple(rect, radius, event) {
    if (reduceMotion.matches) return;
    if (rect.width < 24 || rect.height < 18) return;
    const x = (event.clientX || rect.left + rect.width / 2) - rect.left;
    const y = (event.clientY || rect.top + rect.height / 2) - rect.top;
    const r = Math.ceil(Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)));
    Object.assign(overlay.style, {transform: `translate(${rect.left}px, ${rect.top}px)`, width: `${rect.width}px`, height: `${rect.height}px`, borderRadius: radius});
    Object.assign(glow.style, {left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px`});
    try {
      overlay.getAnimations({subtree: true}).forEach(a => a.cancel());
      // WO-20 G2: 560 -> the medium tier (300): the press light is gone before the next tap (DESIGN.md §6.4: ripple ≤ 300 ms).
      overlay.animate([{opacity: 1}, {opacity: 1, offset: .3}, {opacity: 0}], {duration: dur(tier('medium')), easing: curve('ease')});
      glow.animate([{transform: 'scale(.04)'}, {transform: 'scale(1)'}], {duration: dur(tier('medium')), easing: curve('ease')});
    } catch (e) { /* older engines: the press compression still gives feedback */ }
  }

  // WO-05B9（PO-61）：玻璃按鈕按下時不放白色霧面光暈，改在按鍵上蓋一片「按下透鏡」（真折射／假折射，見下方折射段）。
  const GLASS_BTN = '.ui-mobile-nav > button, .fl-subnav button, .ui-section-bar button, #appHeader button, #mainNavigation button, #flTools button, .fl-lens, .fl-chip, .fl-version, .ui-date-toggle, #uiDrawerToggle, #panelScorebook [id^="btnScoreSub"]';
  let pressLens = null, pressLensOff = null; // set by the refraction section
  // 下方導覽列果凍跟手：按下那一格就壓扁（ui-theme.css），手指左右移動時鍵跟著偏一點（只動 transform 用的變數，不觸發 layout）。
  let jelly = null;
  // WO-20 CI5 (platform tap timeout): on a touch screen the press look waits until the touch is a tap, as iOS
  // (UIScrollView delaysContentTouches) and Android (ViewConfiguration tap timeout 100 ms, touch slop) do. A finger that
  // moves more than 10 px within 100 ms is a swipe or a scroll and gets no ripple, sparks or press-in: on a screen drawn
  // without a GPU those three repainted the glass under the finger and stalled the swipe itself (820 px: 1.0-1.5 s ->
  // 0.45-0.5 s with them off). A quick tap still gets them, on lift, held for one tap timeout. Mouse, pen, the bottom bar and 比賽場記: at once.
  const TAP_MS = 100, TAP_SLOP = 10;
  let intent = null, lateTap = false;
  const fireIntent = late => {
    if (!intent) return;
    clearTimeout(intent.timer);
    const list = intent.list;
    intent = null;
    lateTap = late;
    list.forEach(fire => fire());
  };
  const dropIntent = () => { if (intent) { clearTimeout(intent.timer); intent = null; } };
  window.flPressIntent = (event, fire) => {
    // The bottom bar does not scroll (as a native tab bar it presses at once).
    if (event.pointerType !== 'touch' || document.body.dataset.page === 'Scorebook' || (event.target.closest && event.target.closest('.ui-mobile-nav'))) { fire(); return; }
    if (intent && intent.id === event.pointerId) { intent.list.push(fire); return; }
    dropIntent();
    intent = {id: event.pointerId, x: event.clientX, y: event.clientY, list: [fire], timer: setTimeout(() => fireIntent(false), TAP_MS)};
  };
  window.addEventListener('pointermove', event => {
    if (intent && event.pointerId === intent.id && Math.hypot(event.clientX - intent.x, event.clientY - intent.y) > TAP_SLOP) dropIntent();
  }, {passive: true, capture: true});
  window.addEventListener('pointerup', event => { if (intent && event.pointerId === intent.id) fireIntent(true); }, {passive: true, capture: true});
  window.addEventListener('pointercancel', event => { if (intent && event.pointerId === intent.id) dropIntent(); }, {passive: true, capture: true});
  document.addEventListener('pointerdown', event => {
    if (event.button > 0) return;
    const el = event.target.closest && event.target.closest(PRESSABLE);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    window.flPressIntent(event, () => press(el, event));
  }, {passive: true});
  function press(el, event) {
    if (!el.isConnected) return;
    // Read layout before writing anything, so the press costs no forced style recalculation.
    const rect = el.getBoundingClientRect(), radius = getComputedStyle(el).borderRadius;
    const lensed = Boolean(pressLens && el.matches(GLASS_BTN) && pressLens(el, rect, radius)); // before any class change: it may hit-test
    el.classList.remove('ui-release');
    el.classList.add('ui-pressed');
    jelly = event.pointerType !== 'mouse' && el.parentElement && el.parentElement.classList.contains('ui-mobile-nav') ? {el, cx: rect.left + rect.width / 2} : null;
    if (!lensed) ripple(rect, radius, event);
    // A short tick where the browser supports it (Android). iOS Safari ignores vibrate.
    if (event.pointerType === 'touch' && navigator.vibrate && !reduceMotion.matches) { try { navigator.vibrate(6); } catch (e) { /* not allowed */ } }
  }
  // PO-57：放開時 80 ms 收回、不回彈過頭（.ui-release，ui-theme.css）；彈回完就拿掉，平常的過渡（選中狀態的滑動等）不受影響。
  let releasing = [], releaseTimer = 0;
  document.addEventListener('pointermove', event => {
    if (!jelly || reduceMotion.matches) return;
    const dx = Math.max(-6, Math.min(6, (event.clientX - jelly.cx) * .14));
    jelly.el.style.setProperty('--fl-jx', `${dx.toFixed(1)}px`);
  }, {passive: true});
  const release = () => {
    // A quick tap's press look was only put on at lift: keep it one tap timeout so it is seen.
    if (lateTap) { lateTap = false; setTimeout(release, TAP_MS); return; }
    if (pressLensOff) pressLensOff();
    if (jelly) { const el = jelly.el; jelly = null; el.style.removeProperty('--fl-jx'); }
    const pressed = document.querySelectorAll('.ui-pressed');
    if (!pressed.length) return;
    pressed.forEach(el => { el.classList.add('ui-release'); el.classList.remove('ui-pressed'); releasing.push(el); });
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => { releasing.forEach(el => el.classList.remove('ui-release')); releasing = []; }, 160);
  };
  ['pointerup', 'pointercancel', 'dragstart'].forEach(type => document.addEventListener(type, release, {passive: true}));
  window.addEventListener('blur', release);
  // Keyboard presses get the same compression.
  document.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches && event.target.matches(PRESSABLE)) event.target.classList.add('ui-pressed');
  });
  document.addEventListener('keyup', release);

  // ---------- Layout placement (moves existing elements; every ID and handler stays with its element) ----------
  // The navigation leaves the header so both can be glass: a backdrop-filter on the header would otherwise become the
  // containing block of the fixed sidebar/drawer inside it.
  const nav = document.getElementById('mainNavigation');
  const header = document.getElementById('appHeader');
  if (nav && header && header.contains(nav)) header.after(nav);
  // The cloud status, version and builder credit live in the tools panel (ui-app.js).

  // ---------- Motion: pages, panels, dialogs, drawers and selected states ----------
  // Web Animations only: nothing is left in the DOM or in inline styles afterwards. Page content fades in from a soft
  // blur (opacity/filter do not move layout, so taps and measurements land where the user sees them).
  // WO-20 G2: one spring for CSS and JS (was 1.56 here and 1.4 in CSS: 9.8 % / 5.3 % overshoot); now about 2 % (CURVES.spring,
  // --fl-spring), only for small selected-state feedback. Large surfaces (pages, dialogs, drawer, panels) never use it.
  const motionOk = () => !reduceMotion.matches && document.visibilityState === 'visible';
  const play = (el, frames, options) => { try { return el.animate(frames, {fill: 'none', ...scaled(options)}); } catch (e) { return null; /* not supported */ } };
  // While a glass surface slides in, a plain blur stands in for its refraction (recomputing the lens on every moving
  // frame costs most of a frame on phones); the refraction returns as soon as the surface comes to rest.
  // PO-289: a page may set its own moving glass (--fl-moving-glass; ui-night.css has no frost outside reduce transparency)
  const movingGlass = () => getComputedStyle(document.documentElement).getPropertyValue('--fl-moving-glass').trim() || 'blur(10px) saturate(150%) brightness(.8)';
  function calmGlassWhile(el, finished) {
    if (!el) return;
    el.style.setProperty('--fl-glass-moving', movingGlass());
    Promise.resolve(finished).catch(() => {}).then(() => el.style.removeProperty('--fl-glass-moving'));
  }
  // ---------- One entrance for the whole site (WO-03 R-3) ----------
  // Pages, blocks, home bands, numbers and scrolled-in sections all arrive the same way, in one of three directions:
  // rise (cards, blocks, pages), title (headings) and zoom (charts). `lift` sets how far it travels (0 = a plain fade).
  // ui-delight.js uses the same table through window.flMotion. WO-20 G2 (DESIGN.md §6.4/§6.5): every entrance is the large
  // tier (≤ 400 ms, was 900–1100), travels 16–20 px (was 34–64) and scales from .98 (was .92 / .78); the curve is the
  // site's one entrance curve --fl-ease (the old (.16, 1, .3, 1) is retired; SMOOTH stays as its name for callers).
  const SMOOTH = EASE;
  const ENTER = {rise: ['translate3d(0, 20px, 0) scale(.98)', TIERS.large], title: ['translate3d(0, 16px, 0)', TIERS.large], zoom: ['scale(.98)', TIERS.large]};
  const enterFrom = (kind, lift) => (lift != null && kind !== 'zoom' ? (lift ? `translate3d(0, ${lift}px, 0)` : 'none') : (ENTER[kind] || ENTER.rise)[0]);
  function enter(el, kind = 'rise', {delay = 0, duration, easing = SMOOTH, lift, fill = 'backwards'} = {}) {
    const from = enterFrom(kind, lift); // a plain fade animates opacity only: a transform track would lift every block onto its own layer
    return play(el, from === 'none' ? [{opacity: 0}, {opacity: 1}] : [{opacity: 0, transform: from}, {opacity: 1, transform: 'none'}], {duration: duration || tier('large'), delay, easing, fill});
  }
  window.flMotion = {ENTER, SMOOTH, enterFrom, enter, dur, scaled, tier, curve, TIERS, CURVES, calmGlassWhile};
  // A18 (WO-17 G2): the page breakpoints in one place (values = today's; table in docs/DESIGN.md §4.2).
  window.flBreakpoints = Object.freeze({phoneMax: 767, tablet: 768, sm: 640, lg: 1024, desktop: 1280, desktopMaxQuery: 1279.98, wide: 1440});
  // WO-05B9 (PO-61 E7): the new page is on screen from its first frame. It used to rise from opacity 0 with its sections
  // held invisible for 50 ms+, so for 100–150 ms (longer on a slow phone, whose first frame after the switch comes late)
  // only the starfield and the title bar showed. Now the page itself settles by movement only and its sections brighten
  // from 45 % one after another: the same cascade, never an empty frame.
  const SETTLE_FROM = .45;
  // WO-20 G2 (DESIGN.md §6.4/§6.5): a page switch ends within 400 ms (NN/g cap): the page settles over the medium tier
  // (300) and its first 3 sections (what is on screen) brighten 30 ms apart (2 × 30 + 300 = 360; was 8 × 45 + 420 = 735),
  // so with the tab and the page title at most 6 things move at once (DESIGN.md §6.5).
  function revealPage(panel) {
    play(panel, [{transform: 'translateY(10px)'}, {transform: 'none'}], {duration: tier('medium'), easing: curve('ease')});
    // The page's own sections follow one after another, like an Apple app settling in.
    [...panel.children].filter(el => !el.hidden && !el.classList.contains('hidden') && !el.classList.contains('ui-tab-hidden')).slice(0, 3).forEach((child, i) => { // no layout read: it would force one mid-switch
      play(child, [{opacity: SETTLE_FROM}, {opacity: 1}], {duration: tier('medium'), delay: i * 30, easing: curve('ease'), fill: 'backwards'});
    });
  }
  function revealBlock(el) { enter(el, 'rise', {duration: tier('medium'), easing: curve('ease'), lift: 6, fill: 'none'}); }
  // A dialog is a large surface: no overshoot (M3: effects never overshoot; DESIGN.md §6.1), medium tier in, shorter out.
  function revealDialog(dialog) {
    const card = dialog.firstElementChild || dialog;
    play(dialog, [{opacity: 0}, {opacity: 1}], {duration: tier('small'), easing: curve('ease')});
    play(card, [{opacity: 0, transform: 'scale(.96) translateY(12px)'}, {opacity: 1, transform: 'none'}], {duration: tier('medium'), easing: curve('ease')});
  }
  // ---------- Leaving mirrors arriving (WO-03 R-4), shorter (WO-20 G2) ----------
  // A dialog, the drawer / 更多 sheet and the tools panel play their entrance backwards when they close instead of
  // vanishing, over the shorter -exit tier on the accelerating exit curve (dialog 200, drawer 240, tools 200: M3 300/250,
  // NN/g 300/200–250; DESIGN.md §6.4). The page state changes at once: the element
  // already carries `hidden` or the body class is already gone, so every handler sees it closed. Only the picture stays a
  // moment: the element is held on screen (inline display, inert, no pointer events) until its exit ends, and opening it
  // again cuts the exit short. Display comes from what each one uses when open (no style read). Off for reduced motion, a
  // hidden tab, and in the isolated test preview unless ?motion.
  const EXIT = CURVES['ease-exit']; // read per call through curve('ease-exit') in leave(); this is the fallback
  const appConfig = window.BASEBALL_APP_CONFIG || {};
  const exitOk = () => appConfig.motion !== false && motionOk();
  const leaving = new Map(); // element -> {runs, saved inline styles, inert}
  function stopLeaving(el) {
    const held = leaving.get(el);
    if (!held) return;
    leaving.delete(el);
    held.runs.forEach(a => a && a.cancel());
    held.saved.forEach(([name, value, priority]) => { if (value) el.style.setProperty(name, value, priority); else el.style.removeProperty(name); });
    el.inert = held.inert;
  }
  function leave(el, look, parts) { // look: the open layout to hold ({display, ...}); parts: [[element, keyframes, options], ...]
    stopLeaving(el);
    const hold = {...look, 'pointer-events': 'none'};
    const held = {saved: Object.keys(hold).map(name => [name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]), inert: el.inert, runs: []};
    Object.entries(hold).forEach(([name, value]) => el.style.setProperty(name, value, 'important'));
    el.inert = true;
    held.runs = parts.map(([target, frames, options]) => play(target, frames, {easing: curve('ease-exit') || EXIT, fill: 'forwards', ...options}));
    leaving.set(el, held);
    const end = () => { if (leaving.get(el) === held) stopLeaving(el); };
    Promise.all(held.runs.map(a => a && a.finished)).then(end, end);
    return held.runs;
  }
  // A glass surface loses its backdrop blur in Chrome as soon as its opacity drops below 1 (what lies behind shows through
  // sharp), so a glass panel slides out solid and fades only at the very end of its exit.
  const glassOut = to => [{opacity: 1, transform: 'none'}, {opacity: 1, offset: .5}, {opacity: 0, transform: to}];
  function closeDialog(dialog) {
    if (!exitOk()) return;
    const card = dialog.firstElementChild || dialog;
    const display = hasClass(dialog.className, 'grid') ? 'grid' : hasClass(dialog.className, 'flex') ? 'flex' : 'block';
    leave(dialog, {display}, [
      [card, [{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'scale(.96) translateY(12px)'}], {duration: tier('medium-exit')}],
      [dialog, [{opacity: 1}, {opacity: 0}], {duration: tier('medium-exit')}] // together: the whole exit ends in 200 ms
    ]);
  }
  // A selected tab / chip answers in the small tier with no overshoot (HIG Motion: avoid adding motion to frequent
  // interactions; was scale .9 -> 1.03 -> 1 over 420 ms on a 1.56 spring). The sliding thumb carries the movement.
  function pop(el) { play(el, [{transform: 'scale(.96)'}, {transform: 'none'}], {duration: tier('small-exit'), easing: curve('ease-move')}); }
  const hasClass = (value, name) => new RegExp(`(^|\\s)${name}(\\s|$)`).test(value || '');
  const compactNav = matchMedia('(max-width: 1279.98px)'); // phones and tablets: the side nav lives in the drawer
  // Reduced motion: no movement at all, only a short fade so a page or dialog does not pop in from nothing (WO-03 R-7).
  const fadeIn = el => play(el, [{opacity: 0}, {opacity: 1}], {duration: 120, easing: 'linear'});
  // Blocks worth a reveal; a cheap selector test instead of a layout read (offsetHeight forced a layout on every class change).
  const BLOCKS = 'div, section, article, form, table, ul, ol, details, figure';
  const motionWatch = new MutationObserver(records => {
    if (document.visibilityState !== 'visible') return;
    const still = reduceMotion.matches;
    for (const r of records) {
      const el = r.target;
      if (!(el instanceof HTMLElement)) continue;
      if (still) {
        if (r.attributeName === 'class' && hasClass(r.oldValue, 'hidden') && !hasClass(el.className, 'hidden') && (/^panel/.test(el.id) || /Modal$/.test(el.id) || el.matches('.fixed.inset-0'))) fadeIn(el);
        continue;
      }
      // WO-20 G2 (DESIGN.md §6.5): a chip pops only where the section bar is a tab bar someone just used (body.ui-tabbed);
      // on wide screens aria-current follows the scroll (scroll-spy), a frequent change that gets no motion (HIG Motion).
      if (r.attributeName === 'aria-current') { if (el.getAttribute('aria-current') && document.body.classList.contains('ui-tabbed') && el.closest('.ui-section-bar')) pop(el); continue; } // the tab bar's own press already deforms and settles without overshoot (WO-05B9 B3)
      const now = typeof el.className === 'string' ? el.className : '';
      // A side-nav button in a closed drawer is not on screen: no pop (WO-20 G2; the bottom bar's thumb shows the move).
      if (hasClass(now, 'tab-active') && !hasClass(r.oldValue, 'tab-active')) { if (!(compactNav.matches && el.closest('#mainNavigation') && !document.body.classList.contains('ui-nav-open'))) pop(el); continue; }
      if (r.attributeName === 'class' && !hasClass(r.oldValue, 'hidden') && hasClass(now, 'hidden')) {
        if (/Modal$/.test(el.id) || el.matches('.fixed.inset-0')) closeDialog(el);
        continue;
      }
      if (!hasClass(r.oldValue, 'hidden') || hasClass(now, 'hidden')) continue;
      stopLeaving(el);
      if (/^panel/.test(el.id)) revealPage(el);
      else if (/Modal$/.test(el.id) || el.matches('.fixed.inset-0')) revealDialog(el);
      else if (el.firstElementChild && el.matches(BLOCKS) && el.closest('#appWorkspace') && !el.closest('#panelScorebook')) revealBlock(el); // live scoring swaps blocks constantly: controls must not move under the scorer's finger
    }
  });
  // Watch only where motion happens (WO-03 R-6): the workspace, the navigation and the dialogs, not every node of the body.
  const WATCH = {subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'aria-current']};
  const watchRoots = [document.getElementById('appWorkspace'), nav, document.querySelector('.ui-mobile-nav')].filter(Boolean);
  if (!watchRoots.length) watchRoots.push(document.body);
  watchRoots.forEach(root => motionWatch.observe(root, WATCH));
  document.querySelectorAll('body > [id$="Modal"], body > .fixed.inset-0').forEach(el => motionWatch.observe(el, {attributes: true, attributeOldValue: true, attributeFilter: ['class']}));
  // Dialogs created on demand (form dialog, post-game image, detail sheets), and the mobile bar if it arrives later.
  new MutationObserver(records => {
    if (document.visibilityState !== 'visible') return;
    for (const r of records) for (const node of r.addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.matches('.ui-mobile-nav') && !watchRoots.includes(node)) { watchRoots.push(node); motionWatch.observe(node, WATCH); continue; }
      if (!(node.id === 'uiFormDialog' || node.id === 'insightImageModal' || /Modal$/.test(node.id) || node.matches('.fixed.inset-0'))) continue;
      motionWatch.observe(node, {attributes: true, attributeOldValue: true, attributeFilter: ['class']});
      if (reduceMotion.matches) fadeIn(node); else revealDialog(node);
    }
  }).observe(document.body, {childList: true});
  // Endless decorative loops pause while off screen (WO-03 R-5): CSS reads .fl-offscreen.
  const offscreen = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const e of entries) e.target.classList.toggle('fl-offscreen', !e.isIntersecting);
  }) : null;
  window.flPauseOffscreen = el => { if (offscreen && el instanceof Element) offscreen.observe(el); };
  document.querySelectorAll('.animate-ping').forEach(el => window.flPauseOffscreen(el));
  // Drawer / "更多" sheet slide in (WO-20 G2: large tier 340 on --fl-ease, no spring: a large surface never overshoots;
  // out over the 240 ms exit tier). Its buttons ride in with it: one moving surface instead of 23 staggered fades (§6.5:
  // at most 6 things move at once). The desktop sidebar never animates. A drag-to-close (ui-comfort.js) leaves the
  // sheet where the finger let go: the exit starts from there (data-fl-drag-from), not from the resting place.
  if (nav) {
    let wasOpen = false;
    new MutationObserver(() => {
      const open = document.body.classList.contains('ui-nav-open');
      if (open === wasOpen) return;
      wasOpen = open;
      stopLeaving(nav);
      if (!motionOk() || window.matchMedia('(min-width: 1280px) and (hover: hover) and (pointer: fine)').matches) return;
      const phone = matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches;
      if (!open) { // slides back the way it came; the phone 更多 sheet is a two-column grid, the tablet drawer a column (ui-comfort.css)
        if (!exitOk()) return;
        const from = nav.dataset.flDragFrom;
        delete nav.dataset.flDragFrom;
        const to = phone ? 'translateY(40px)' : 'translateX(-28px)';
        const frames = from ? [{opacity: 1, transform: from}, {opacity: 0, transform: phone ? 'translateY(100%)' : 'translateX(-100%)'}] : glassOut(to);
        const back = leave(nav, phone ? {display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '8px'} : {display: 'flex'}, [[nav, frames, {duration: tier('large-exit')}]]);
        calmGlassWhile(nav, back[0] && back[0].finished);
        return;
      }
      const slide = play(nav, [{opacity: 0, transform: phone ? 'translateY(40px)' : 'translateX(-28px)'}, {opacity: 1, transform: 'none'}], {duration: tier('large'), easing: curve('ease')});
      calmGlassWhile(nav, slide && slide.finished);
    }).observe(document.body, {attributes: true, attributeFilter: ['class']});
  }
  // The tools panel drops in with a CSS animation (ui-theme.css, fl-drop): same treatment until it ends.
  let toolsOpen = false;
  new MutationObserver(() => {
    const open = document.body.classList.contains('fl-tools-open');
    if (open === toolsOpen) return;
    toolsOpen = open;
    const tools = document.getElementById('flTools');
    if (!tools) return;
    const dim = document.querySelector('.fl-tools-backdrop');
    stopLeaving(tools);
    if (dim) stopLeaving(dim);
    if (!open) { // fl-drop backwards, and the dim behind it lifts with it
      if (!exitOk()) return;
      const back = leave(tools, {display: 'block'}, [[tools, glassOut('translateY(-10px) scale(.97)'), {duration: tier('medium-exit')}]]);
      if (dim) leave(dim, {display: 'block'}, [[dim, [{opacity: 1}, {opacity: 0}], {duration: tier('medium-exit')}]]);
      calmGlassWhile(tools, back[0] && back[0].finished);
      return;
    }
    calmGlassWhile(tools, new Promise(resolve => {
      const done = () => { tools.removeEventListener('animationend', done); resolve(); };
      tools.addEventListener('animationend', done);
      setTimeout(done, 600); // no animation (reduced motion) or an interrupted one
    }));
  }).observe(document.body, {attributes: true, attributeFilter: ['class']});

  // ---------- Refraction for every glass surface (Chromium) ----------
  // Liquid glass: the whole surface is a lens (a gentle bulge, strongest bend at the rim) and what lies behind is set out of
  // focus like a shallow depth of field, instead of frosted. Each glass element
  // gets a displacement map shaped like a lens for its own size and corner radius (strongest at the rim, flat in the
  // middle), used as an SVG filter in its backdrop-filter, so content passing underneath is bent live at the edges with
  // a slight colour fringe (red/green/blue displaced by different amounts). Maps are cached by size, built when an
  // element appears or resizes, and set as an inline style, so nothing else in the page changes. Safari and Firefox do
  // not render SVG backdrop filters; they keep the clear glass from ui-theme.css (a touch of blur only). Off for
  // "increase contrast" users (fully solid); "reduce motion" keeps it, since a lens is a still picture. ui-app.js registers the pieces it creates via window.flRefract().
  const chromium = Boolean(navigator.userAgentData && navigator.userAgentData.brands && navigator.userAgentData.brands.some(b => /Chromium|Google Chrome|Microsoft Edge/.test(b.brand)));
  const contrastQuery = window.matchMedia('(prefers-contrast: more)');
  const NS = 'http://www.w3.org/2000/svg';
  let lensSvg = null;
  const lensCache = new Map(); // key -> Promise<filter id>
  // Touch devices get the lens too: while a bar or the drawer moves it stands in a plain blur (calmGlassWhile), which is
  // what kept the drawer animation fast (measured: p95 67 ms with a live lens, 11 ms with the stand-in).
  const coarsePointer = window.matchMedia('(pointer: coarse)');
  // PO-302: GPT's refraction core (liquid-glass.js) also runs on Safari (its own canvas engine), so glass is no longer Chromium-only
  const lgCore = Boolean(window.LiquidGlass), glassOn = chromium || lgCore; // GPT 網站套用版：Safari 也用 GPT 核心
  const lensEnabled = () => glassOn && !contrastQuery.matches; // 減少動態照樣折射：折射是靜態畫面，不是動態（總監決定，WO-05B9）
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)'); // content-panel lenses: mouse devices only
  const channel = k => [0, 1, 2].map(row => [0, 1, 2, 3, 4].map(col => (row === k && col === k ? 1 : 0)).join(' ')).join(' ') + ' 0 0 0 1 0';
  function lensMap(w, h, r, bezel, edge) {
    // The map is smooth, so it is computed at reduced resolution (about 24k samples, the rim still at least ~5 samples wide)
    // and the filter stretches it to the element: a fraction of the work, the same refraction.
    const k = Math.min(1, Math.max(Math.sqrt(24000 / (w * h)), 5 / bezel));
    const mw = Math.max(8, Math.round(w * k)), mh = Math.max(8, Math.round(h * k));
    // Written as an uncompressed 24-bit BMP (top-down rows padded to 4 bytes): no canvas, no PNG encoding on the main thread.
    const stride = (mw * 3 + 3) & ~3, size = 54 + stride * mh;
    const buf = new ArrayBuffer(size), dv = new DataView(buf), bytes = new Uint8Array(buf);
    bytes[0] = 0x42; bytes[1] = 0x4d; dv.setUint32(2, size, true); dv.setUint32(10, 54, true); dv.setUint32(14, 40, true);
    dv.setInt32(18, mw, true); dv.setInt32(22, -mh, true); dv.setUint16(26, 1, true); dv.setUint16(28, 24, true); dv.setUint32(34, stride * mh, true);
    const cx = w / 2, cy = h / 2, d = [0, 0];
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        lensVec((mx + .5) * w / mw - cx, (my + .5) * h / mh - cy, cx, cy, r, bezel, d, edge);
        const i = 54 + my * stride + mx * 3; // B, G, R
        bytes[i] = 128;
        bytes[i + 1] = Math.round(128 - d[1] * 127);
        bytes[i + 2] = Math.round(128 - d[0] * 127);
      }
    }
    return Promise.resolve(new Blob([buf], {type: 'image/bmp'}));
  }
  // How far the lens bends the view at (px, py) from the centre of a w = 2cx by h = 2cy surface, as -1..1 per axis (into d).
  // Shared by the SVG lens (Chromium) and the precomputed slices that stand in for it elsewhere (WO-05B9).
  // R2 (out/WO-20/GLASS_RESEARCH_R2 §7-9): the cards' rim profile (ui-night.js) — a convex superellipse surface
  // h(x) = ⁴√(1 − (1 − x)⁴) refracting at IOR 1.5 — tabulated once, peak 1; the centre stays flat.
  const R2N = 128, r2Prof = new Float32Array(R2N);
  (() => { let mx = 0; for (let i = 0; i < R2N; i++) { const x = Math.max(1e-4, i / (R2N - 1)), a = 1 - Math.pow(1 - x, 4), h = Math.pow(a, .25), s = Math.pow(1 - x, 3) * Math.pow(Math.max(a, 1e-6), -.75); const t1 = Math.atan(s), t2 = Math.asin(Math.sin(t1) / 1.5); r2Prof[i] = Math.tan(t1 - t2) * h; mx = Math.max(mx, r2Prof[i]); } for (let i = 0; i < R2N; i++) r2Prof[i] /= mx; })();
  function lensVec(px, py, cx, cy, r, bezel, d, edge) {
    // Glass v2 (html.fl-glass-v2, WO-20 G2 G-5/G19): `edge` = {fx} — the normal field gets corners at least a bezel round
    // (a square corner switched the bend from sideways to vertical along a diagonal: the wedge/triangle at a bar's ends),
    // a bar spanning the whole viewport width (fx) has no side rims at all (its sides are the screen edge), and the
    // displacement eases to 0 over the outermost few px so the very edge never tears.
    if (edge) r = Math.max(r, Math.min(bezel, cx, cy));
    const qx = edge && edge.fx ? -Infinity : Math.abs(px) - (cx - r), qy = Math.abs(py) - (cy - r);
    let dist, nx = 0, ny = 0;
    if (qx > 0 && qy > 0) { const len = Math.hypot(qx, qy) || 1; dist = r - len; nx = Math.sign(px) * qx / len; ny = Math.sign(py) * qy / len; }
    else if (qx > qy) { dist = cx - Math.abs(px); nx = Math.sign(px); }
    else { dist = cy - Math.abs(py); ny = Math.sign(py); }
    if (edge && edge.r2) {
      const x = Math.max(0, dist) / bezel, m = x >= 1 ? 0 : r2Prof[Math.round(x * (R2N - 1))];
      // edge.mag: the chosen-item drop bends over its whole face, not only at the rim — a magnifying bulge that grows
      // from the centre out (as the Photos 「月」: what lies under it shows larger), the rim still bending hardest
      const g = edge.mag ? edge.mag * Math.min(1, Math.hypot(px / cx, py / cy)) : 0;
      d[0] = Math.max(-1, Math.min(1, (px / cx) * g + nx * m)); d[1] = Math.max(-1, Math.min(1, (py / cy) * g + ny * m));
    } else {
      const t = Math.max(0, Math.min(1, 1 - dist / bezel));
      const m = t * t * (3 - 2 * t); // smooth rim curve
      // The whole surface is curved, not only the rim: a gentle magnifying bulge (sample toward the centre, more so
      // further out), with the rim bending hardest.
      const u = edge && edge.fx ? 0 : px / cx, v = py / cy, bulge = .32 * Math.min(1, Math.hypot(u, v));
      d[0] = Math.max(-1, Math.min(1, u * bulge + nx * m)); d[1] = Math.max(-1, Math.min(1, v * bulge + ny * m));
    }
    if (edge) {
      const e = Math.max(0, Math.min(1, dist / Math.max(2, bezel * .25)));
      const f = e * e * (3 - 2 * e);
      d[0] *= f; d[1] *= f;
    }
  }
  function lensFilter(w, h, r, bezel, defocus, split = 2, bend = 0, edge = null) {
    const key = `${w}x${h}r${r}b${bezel}d${defocus}s${split}k${bend}${edge ? `e${edge.fx ? 'x' : ''}${edge.r2 ? 'r' : ''}${edge.mag ? `m${edge.mag}` : ''}` : ''}`;
    if (!lensCache.has(key)) {
      lensCache.set(key, lensMap(w, h, r, bezel, edge).then(blob => {
        if (!blob) return '';
        if (!lensSvg) {
          lensSvg = document.createElementNS(NS, 'svg');
          lensSvg.setAttribute('aria-hidden', 'true');
          lensSvg.setAttribute('width', '0');
          lensSvg.setAttribute('height', '0');
          lensSvg.setAttribute('style', 'position:absolute');
          document.body.append(lensSvg);
        }
        const id = `flLens${lensCache.size}_${w}x${h}`;
        const filter = document.createElementNS(NS, 'filter');
        filter.id = id;
        for (const [a, v] of [['filterUnits', 'userSpaceOnUse'], ['color-interpolation-filters', 'sRGB'], ['x', '0'], ['y', '0'], ['width', w], ['height', h]]) filter.setAttribute(a, String(v));
        // Depth of field rather than frost: a clean defocus that keeps colour and contrast (no milky haze).
        const scale = bend || Math.round(Math.min(44, Math.max(bezel * 1.2, Math.min(w, h) * .2)));
        filter.innerHTML = `<feGaussianBlur in="SourceGraphic" stdDeviation="${defocus}" result="s"/>`
          + `<feImage href="${URL.createObjectURL(blob)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/>`
          + ['r', 'g', 'b'].map((c, k) => `<feDisplacementMap in="s" in2="m" scale="${scale + k * split}" xChannelSelector="R" yChannelSelector="G" result="d${c}"/><feColorMatrix in="d${c}" type="matrix" values="${channel(k)}" result="${c}"/>`).join('')
          + '<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>';
        lensSvg.append(filter);
        return id;
      }));
    }
    return lensCache.get(key);
  }
  // PO-296: the Liquid Glass optics of the PO's Codex reference (outputs/liquid-glass.js, 2026-12-20), moved from canvas
  // sampling of a still image to an SVG filter so it bends the live page. Per pixel, in the reference's own units
  // (track 462×98, drop 194×124): a Snell bend at the rim (IOR 1.48), the drop's second light path that folds a squeezed,
  // reversed strip into a crescent at its top and bottom, and the light (gain + white + cool) of the rim and glints.
  // kind 'track' = the bar (softened a little), 'lens' = the chosen-item drop (clear: it refracts the bar under it too).
  const lgCache = new Map();
  const lgClamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const lgEase = a => (a = lgClamp(a), a * a * (3 - 2 * a));
  const lgPeak = x => Math.exp(-x * x);
  function lgBmp(w, h, px) {
    const stride = (w * 3 + 3) & ~3, size = 54 + stride * h;
    const buf = new ArrayBuffer(size), dv = new DataView(buf), b = new Uint8Array(buf);
    b[0] = 0x42; b[1] = 0x4d; dv.setUint32(2, size, true); dv.setUint32(10, 54, true); dv.setUint32(14, 40, true);
    dv.setInt32(18, w, true); dv.setInt32(22, -h, true); dv.setUint16(26, 1, true); dv.setUint16(28, 24, true); dv.setUint32(34, stride * h, true);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 54 + y * stride + x * 3, j = (y * w + x) * 3; b[i] = px[j + 2]; b[i + 1] = px[j + 1]; b[i + 2] = px[j]; }
    return URL.createObjectURL(new Blob([buf], {type: 'image/bmp'}));
  }
  function lgOptics(lens, x, y, Wr, Hr, o) {
    const radius = Hr / 2, flat = Wr / 2 - radius;
    const ex = x - lgClamp(x, -flat, flat), r = Math.hypot(ex, y) || 1e-5, d = radius - r;
    o.du = 0; o.dv = 0; o.gain = 1; o.wr = 0; o.wg = 0; o.wb = 0; o.rdu = 0; o.rdv = 0; o.sharp = 0;
    if (d < -.5) return;
    const nx = ex / r, ny = y / r, t = lgClamp(1 - d / (lens ? 22 : 13));
    const inc = Math.asin(t * .997), bend = Math.tan(inc - Math.asin(Math.sin(inc) / 1.48)), shift = bend * (lens ? 10 : 12);
    let u = x - shift * nx, v = y - shift * ny, gain, white, cool;
    const light = lgClamp(.44 + .24 * nx + .32 * ny + .38 * nx * ny), line = lgPeak((d - .55) / 1.06), glow = lgPeak((d - 2.1) / 3.8);
    if (lens) {
      u += -.03 * x + 10.3 * nx * lgPeak((d - 10) / 13); v -= .042 * y;
      // the crescent: straight inner side, round outer side, round tips (Codex revision 01:50)
      const inner = 42.5, outer = 58.5, corner = 4, arcX = 32, tipY = inner + corner;
      const tangentX = Math.sqrt((outer - corner) ** 2 - tipY ** 2), tipX = arcX + tangentX;
      const ax = Math.abs(x), ay = Math.abs(y), arcDX = Math.max(0, ax - arcX);
      const onTip = ax > tipX && arcDX * tipY > ay * tangentX;
      const band = onTip ? corner - Math.hypot(ax - tipX, ay - tipY) : Math.min(ay - inner, outer - Math.hypot(arcDX, ay));
      const inside = lgEase((band + 1) / 2), rim = lgPeak(band / 1.11), halo = lgPeak(band / 3.05);
      const factor = lgClamp((ay - inner) / (outer - inner)), sign = Math.sign(y);
      const rev = sign < 0 ? 76 - 23 * factor : 76 - 17 * factor; // 53..76: above/below the drop
      // the drop's backdrop ends at its own edge, so the reversed strip is read from its outermost 12 units instead
      o.rdu = x * 1.065 - x; o.rdv = sign * (Hr / 2 - 1 - (rev - 53) / 23 * 11) - y; o.sharp = inside * .91;
      const bottom = lgClamp(.48 + .56 * ny), flank = lgPeak((d - 9) / 12) * nx * nx, glint = lgClamp(.11 + .76 * ny + .54 * nx + .17 * nx * ny);
      const top = lgClamp(-ny), litEdge = lgPeak((d - 1.08) / .98);
      gain = .87 + .02 * glow + .09 * halo + .24 * rim - .075 * inside + .12 * line + .03 * bottom * inside - .39 * line * top - .17 * flank;
      white = 18 + 36 * flank + inside * (bottom * (6 + 52 * factor) - 7) + glow * (2 + 9 * light) + litEdge * (3 + 147 * glint) + rim * (1 + 3 * bottom) - top * glow * 17;
      cool = 3 + glow * 4 + line * (5 + 14 * light) + rim * 27 + halo * 4 + top * glow * 4;
    } else {
      u -= Math.sign(x) * (x < 0 ? 11 : 8) * lgPeak((d - 3) / 9) * Math.min(1, Math.abs(x) / 74) * ny * ny;
      gain = .76 + .10 * glow - .085 * lgPeak((d - 3.5) / 2);
      white = 25 + line * (14 + 61 * light) - 6 * lgPeak((d - 3) / 1.9);
      cool = 3 + 4 * glow;
    }
    o.du = u - x; o.dv = v - y; o.gain = gain; o.wr = white; o.wg = white + cool * .73; o.wb = white + cool;
  }
  function lgFilter(w, h, kind) {
    const key = `${kind}${w}x${h}`;
    if (lgCache.has(key)) return lgCache.get(key);
    const lens = kind === 'lens', Hr = lens ? 124 : 98, sc = h / Hr, Wr = w / sc; // reference units: the height is fixed
    const off = new Float32Array(w * h * 4), disp = new Uint8Array(w * h * 3), refl = new Uint8Array(w * h * 3), add = new Uint8Array(w * h * 3), o = {};
    let max = 1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      lgOptics(lens, (i + .5) / sc - Wr / 2, (j + .5) / sc - Hr / 2, Wr, Hr, o);
      const n = j * w + i;
      off[n * 4] = o.du * sc; off[n * 4 + 1] = o.dv * sc; off[n * 4 + 2] = o.rdu * sc; off[n * 4 + 3] = o.rdv * sc;
      for (let q = 0; q < 4; q++) max = Math.max(max, Math.abs(off[n * 4 + q]));
      refl[n * 3 + 2] = Math.round(lgClamp(o.sharp) * 255);
      disp[n * 3 + 2] = Math.round(lgClamp(o.gain / 1.5) * 255);
      add[n * 3] = Math.round(lgClamp(o.wr, 0, 255)); add[n * 3 + 1] = Math.round(lgClamp(o.wg, 0, 255)); add[n * 3 + 2] = Math.round(lgClamp(o.wb, 0, 255));
    }
    const scale = Math.ceil(max * 2) + 2;
    const enc = v => Math.round(lgClamp(128 + v / scale * 255, 0, 255));
    for (let n = 0; n < w * h; n++) { disp[n * 3] = enc(off[n * 4]); disp[n * 3 + 1] = enc(off[n * 4 + 1]); refl[n * 3] = enc(off[n * 4 + 2]); refl[n * 3 + 1] = enc(off[n * 4 + 3]); }
    if (!lensSvg) {
      lensSvg = document.createElementNS(NS, 'svg');
      lensSvg.setAttribute('aria-hidden', 'true'); lensSvg.setAttribute('width', '0'); lensSvg.setAttribute('height', '0'); lensSvg.setAttribute('style', 'position:absolute');
      document.body.append(lensSvg);
    }
    const id = `flLG_${kind}_${w}x${h}`, filter = document.createElementNS(NS, 'filter');
    filter.id = id;
    for (const [a, v] of [['filterUnits', 'userSpaceOnUse'], ['color-interpolation-filters', 'sRGB'], ['x', '0'], ['y', '0'], ['width', w], ['height', h]]) filter.setAttribute(a, String(v));
    const img = (href, res) => `<feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="${res}"/>`;
    filter.innerHTML = (lens ? '' : `<feGaussianBlur in="SourceGraphic" stdDeviation="${(4.15 * sc).toFixed(2)}" edgeMode="duplicate" result="s"/>`) /* PO-297: GPT values verbatim */
      + img(lgBmp(w, h, disp), 'm')
      + `<feDisplacementMap in="${lens ? 'SourceGraphic' : 's'}" in2="m" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="d"/>`
      // the drop mixes a second, reflected light path in by its weight (blue of the second map): d·(1−w) + reflected·w
      + (lens ? img(lgBmp(w, h, refl), 'rm')
        + `<feDisplacementMap in="SourceGraphic" in2="rm" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="rd"/>`
        + '<feColorMatrix in="rm" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 1 0 0" result="wk"/>'
        + '<feColorMatrix in="rm" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 -1 0 1" result="wm"/>'
        + '<feComposite in="rd" in2="wk" operator="in" result="rdw"/><feComposite in="d" in2="wm" operator="in" result="dw"/>'
        + '<feComposite in="dw" in2="rdw" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="d"/>' : '')
      + '<feColorMatrix in="m" type="matrix" values="0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 1" result="g"/>'
      + '<feComposite in="d" in2="g" operator="arithmetic" k1="1.5" k2="0" k3="0" k4="0" result="dg"/>'
      + img(lgBmp(w, h, add), 'a')
      + '<feComposite in="dg" in2="a" operator="arithmetic" k1="0" k2="1" k3="1" k4="0"/>';
    lensSvg.append(filter);
    const p = Promise.resolve(id); lgCache.set(key, p); return p;
  }
  const tracked = new Map(); // element -> last size key
  const lgHandles = new Map(); // PO-302: element -> LiquidGlass handle
  const clearLens = el => { if (lgHandles.has(el)) { lgHandles.get(el).destroy(); lgHandles.delete(el); el.removeAttribute('data-lg-ignore'); } el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter'); el.classList.remove('fl-lens-on'); };
  async function applyLens(el) {
    if (!lensEnabled()) { clearLens(el); tracked.set(el, ''); return; }
    const rect = el.getBoundingClientRect();
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (w < 24 || h < 24) return; // hidden or tiny: wait for the next resize
    // Content panels only refract on pages with a space scene (CSS sets --fl-lens-gate there); very large panels keep
    // the depth-of-field glass without a lens, so scrolling stays smooth on phones.
    const gated = el.dataset.flGated !== undefined;
    // PO-306: with GPT's core every card is its glass (the old space-scene gate left page sections as old frames);
    // only the size cap stays, so a very long panel does not cost scrolling
    const lgOn = root.classList.contains('g3n') && lgCore;
    if (gated && ((!lgOn && (!finePointer.matches || getComputedStyle(el).getPropertyValue('--fl-lens-gate').trim() !== '1')) || (lgOn ? (w * h > 12e6 || h > 8000) : (w * h > 650000 || h > 1500)))) { // PO-308: with GPT's core a big page section is a GPT card too (the 1500 px cap left it as the old frame)
      clearLens(el); tracked.set(el, ''); return;
    }
    // PO-302: every glass surface (bars, header, chips, panels) is drawn by GPT's refraction core (liquid-glass.js),
    // unchanged; it sizes itself on resize, so each surface is attached once per shape. Pills take its capsule (or
    // circle) shape, everything else its card shape with the element's own corner radius.
    if (root.classList.contains('g3n') && window.LiquidGlass) {
      // G3 CI fix (switching pages measured 2-4x the old site's work): a surface far off screen gets its glass only when it
      // comes within a screen of the view (nearObserver below), so a long page no longer builds every card's refraction map
      // at once. The optics are GPT's, unchanged; only when each surface is built moves.
      if (!nearSet.has(el)) { nearObserver.observe(el); return; }
      const r0 = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const pill = el.matches('.ui-mobile-nav, .fl-subnav') || r0 >= Math.min(w, h) / 2 - 1;
      const shape = pill ? (Math.abs(w - h) < 2 ? 'circle' : 'capsule') : 'card';
      // PO-306: a card is GPT's sample card (無色玻璃.png): whole-face refraction with its light frost (photo) and the
      // sample's corner, short side x .235 kept between 14 and 28 px (GPT's test cards: 23 at 98 high, 32 at 150), so a
      // big card stays a rounded square, never an ellipse (PO-305) and never the old 10 px box. Its own corner follows.
      const rad = pill ? 0 : Math.max(14, Math.min(36, Math.round(Math.min(w, h) * .235))); // PO-307: GPT 02-card.js 範例 radius 36
      const want = `lg:${shape}:${rad}:${h > 800 ? 1 : 0}`;
      if (tracked.get(el) === want && lgHandles.has(el)) return;
      if (lgHandles.has(el)) { lgHandles.get(el).destroy(); lgHandles.delete(el); }
      tracked.set(el, want);
      el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter');
      el.setAttribute('data-lg-ignore', '');
      if (!pill) el.style.setProperty('border-radius', `${rad}px`, 'important');
      // G3 self-check S2: a frame taller than 800 px (the replay page's outer shell, the roster list) is a container, not a
      // sample-sized card. GPT's photo mode magnifies the whole face 8.5 %, which on a 1400 px frame shifts the scene by
      // 60 px and smears a bright band across both edges. A tall frame keeps GPT's edge bend without the face magnifier.
      const tall = !pill && h > 800;
      lgHandles.set(el, window.LiquidGlass.attach(el, pill ? {shape, photo:true} : {shape, photo:!tall, radius: rad}));
      el.classList.toggle('g3-lg-tall', tall); // G3 self-check 5: GPT's light frost without the face magnifier (ui-glass-po.css)
      el.classList.add('fl-lens-on');
      return;
    }
    if (root.classList.contains('g3n') && el.matches('.ui-mobile-nav, .fl-subnav')) { // PO-296 track
      const k = `lg${w}x${h}`;
      if (tracked.get(el) === k) return;
      tracked.set(el, k);
      const id = await lgFilter(w, h, 'track');
      if (tracked.get(el) !== k) return;
      const value = `var(--fl-glass-moving, url(#${id}))`;
      el.style.setProperty('backdrop-filter', value, 'important'); el.style.setProperty('-webkit-backdrop-filter', value, 'important');
      el.classList.add('fl-lens-on');
      return;
    }
    const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2);
    // --fl-lens-boost (PO-288, ui-night.css): a wider rim, a larger shift and more colour split; 1 = the old lens
    const boost = parseFloat(getComputedStyle(el).getPropertyValue('--fl-lens-boost')) || 1;
    let bezel = Math.round(Math.max(8, Math.min(18 * boost, Math.min(w, h) * .32 * boost)));
    const dv = parseFloat(getComputedStyle(el).getPropertyValue('--fl-lens-defocus')), defocus = Number.isFinite(dv) ? dv : 3; // 0 = no defocus (PO-289)
    // Glass v2 (?demo=glass, WO-20 G2): clean lens edges (see lensVec); a bar touching both screen sides has no side rims.
    const edge = root.classList.contains('fl-glass-v2') && !gated ? {fx: rect.left <= 1 && rect.right >= window.innerWidth - 1} : null;
    // R2 (--fl-lens-r2, ui-night.css): the cards' rim profile, a band of min(half height, 34) px, a shift of 1.1 × the band
    // (the filter moves by half its scale) and a colour split of ±8 % of it (red less, blue more)
    let split = 2, bend = boost > 1 ? Math.round(Math.min(44 * boost, Math.max(bezel * 1.2 * boost, Math.min(w, h) * .2 * boost))) : 0;
    if (edge && getComputedStyle(el).getPropertyValue('--fl-lens-r2').trim() === '1') {
      edge.r2 = true;
      bezel = Math.round(Math.max(4, Math.min(h / 2, w / 2, 34)));
      const S = Math.round(bezel * 1.1); split = Math.max(1, Math.round(S * .08)); bend = S - split;
    }
    const tone0 = getComputedStyle(el).getPropertyValue('--fl-lens-tone').trim();
    const key = `${w}x${h}r${Math.round(radius)}b${bezel}d${defocus}${edge ? `e${edge.fx ? 'x' : ''}${edge.r2 ? 'r' : ''}|${tone0}` : ''}`;
    if (tracked.get(el) === key) return;
    tracked.set(el, key);
    const id = await lensFilter(w, h, Math.round(radius), bezel, defocus, split, bend, edge);
    if (!id || tracked.get(el) !== key) return;
    // Each surface can dim what lies behind it (no blur): --fl-lens-tone in ui-theme.css.
    const tone = getComputedStyle(el).getPropertyValue('--fl-lens-tone').trim() || 'saturate(165%) brightness(.94)';
    const value = `var(--fl-glass-moving, url(#${id}) ${tone})`; // --fl-glass-moving: see calmGlassWhile()
    el.style.setProperty('backdrop-filter', value, 'important');
    el.style.setProperty('-webkit-backdrop-filter', value, 'important');
    el.classList.add('fl-lens-on');
  }
  let lensObserver = null;
  const queued = new Set();
  const nearSet = new WeakSet();
  // Built when the page is idle (at most 600 ms later), so a page switch draws its content first and the glass after.
  // G3 CI fix (分段左右滑): the surfaces that come near together are built in ONE idle callback, not one callback
  // each. One callback each added a glass layer every few frames for about a second after a
  // section switch, and every added layer redrew all the glass on screen (a 250 ms frame on a machine without a graphics
  // chip), so a swipe started in that second took 1.1-1.4 s. While a finger is down nothing new is built; it is built when the finger lifts.
  const nearPending = new Set();
  let nearTicket = 0, nearTouch = 0;
  const flushNear = () => {
    nearTicket = 0;
    if (nearTouch) return;
    const list = [...nearPending]; nearPending.clear();
    list.forEach(el => { if (el.isConnected && tracked.has(el)) applyLens(el); });
  };
  const queueNear = () => { if (nearTicket || !nearPending.size) return; nearTicket = window.requestIdleCallback ? requestIdleCallback(flushNear, {timeout: 2000}) : setTimeout(flushNear, 60); };
  const liftNear = () => { clearTimeout(nearTouch); nearTouch = 0; queueNear(); };
  window.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; clearTimeout(nearTouch); nearTouch = setTimeout(liftNear, 1500); }, {passive: true, capture: true}); // 1.5 s: a lost lift never holds the glass back
  window.addEventListener('pointerup', e => { if (e.pointerType === 'touch' && nearTouch) liftNear(); }, {passive: true, capture: true});
  window.addEventListener('pointercancel', e => { if (e.pointerType === 'touch' && nearTouch) liftNear(); }, {passive: true, capture: true});
  const nearObserver = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return; // a surface that leaves keeps its glass (no rebuild when it comes back)
      nearSet.add(e.target); nearObserver.unobserve(e.target); nearPending.add(e.target);
    });
    queueNear();
  }, {rootMargin: '100% 0px'});
  window.flRefract = (el, gated = false) => {
    if (!el || tracked.has(el) || !glassOn) return;
    if (gated) el.dataset.flGated = '';
    tracked.set(el, '');
    if (!lensObserver) {
      lensObserver = new ResizeObserver(entries => {
        entries.forEach(e => queued.add(e.target));
        requestAnimationFrame(() => { queued.forEach(applyLens); queued.clear(); });
      });
    }
    lensObserver.observe(el);
  };
  if (glassOn) {
    if (chromium) root.classList.add('fl-refract'); // content-visibility (ui-comfort.css) stays Chromium-only: WebKit crashed with it
    ['.ui-mobile-nav', '#mainNavigation', '#appHeader', '.fl-subnav', '.ui-section-bar'].forEach(sel => window.flRefract(document.querySelector(sel)));
    [contrastQuery, reduceMotion, coarsePointer].forEach(q => q.addEventListener('change', () => { tracked.forEach((v, el) => { if (!el.isConnected) { tracked.delete(el); return; } tracked.set(el, 'stale'); applyLens(el); }); }));
    // Glass v2 (WO-20 G2): the lens is rebuilt when the v2 class is turned on or off, and when the system asks for reduced
    // transparency (the tone, read from --fl-lens-tone, turns frostier; ui-theme.css glass v2 block).
    const relens = () => tracked.forEach((v, el) => { if (!el.isConnected) { tracked.delete(el); return; } tracked.set(el, 'stale'); applyLens(el); });
    let wasV2 = root.classList.contains('fl-glass-v2');
    new MutationObserver(() => { const v2 = root.classList.contains('fl-glass-v2'); if (v2 !== wasV2) { wasV2 = v2; relens(); } }).observe(root, {attributes: true, attributeFilter: ['class']});
    window.matchMedia('(prefers-reduced-transparency: reduce)').addEventListener('change', () => { if (wasV2) relens(); });
  }

  // ---------- PO-303/305: every standalone button and every card in the page wears GPT's glass, in GPT's standard shapes:
  // a square or round icon button -> circle, any other button -> short capsule, a card -> continuous corner card.
  // Items inside a glass bar follow the bar standard instead (plain text, the chosen one gets the lens; PO-291).
  if (glassOn && window.LiquidGlass) {
    const LG_BTN = 'main button, main select, main input[type="number"], main input[type="search"], main .pf-tags > span, main .pf-pick-label, .ui-back-top, #uiDatePill, #appHeader button'; // PO-308: the player's tags are short capsules too
    const LG_BARE_X = '.fl-bare-x, .v2r-qx, .fl-point-close'; // PO-317: a small × inside a chip or a box is only an icon (ui-glass-po.css)
    const LG_IN_BAR = '.ui-section-bar, .fl-subnav, .fl-seg, .v2u-seg, .v2r-tabs, .ui-mobile-nav, #mainNavigation, #flTools, table, .g3-sel-lens, .fl-top-logo';
    const LG_CARD = 'main section, main div, main li, main article, main details, main aside';
    const LG_NOT_CARD = 'button, a, table, svg, canvas, img, input, select, textarea, label, .g3-sel-lens, .ui-section-bar, .fl-subnav, .fl-seg, .v2r-tabs, .fl-chart, .fl-lb-after > div, [data-lg-ignore]';
    const alphaOf = c => { const m = c.match(/rgba?\(([^)]*)\)/); if (!m) return 0; const v = m[1].split(/[ ,/]+/).filter(Boolean); return v.length > 3 ? parseFloat(v[3]) : 1; };
    const seen = new WeakSet();
    const glassPage = () => {
      if (!root.classList.contains('g3n')) return;
      tracked.forEach((v, el) => { if (!el.isConnected) { clearLens(el); tracked.delete(el); } });
      // PO-308: every in-page bar (segmented tracks, section bars) is GPT glass, not only the first one of each kind
      document.querySelectorAll('main .fl-seg, main .v2r-tabs, main .ui-section-bar, main .fl-subnav').forEach(b => { if (!tracked.has(b) && b.offsetParent !== null) window.flRefract(b); });
      document.querySelectorAll(LG_BTN).forEach(btn => {
        if (seen.has(btn) || btn.closest(LG_IN_BAR) || btn.hasAttribute('data-sync') || btn.offsetParent === null || btn.matches(LG_BARE_X)) return;
        const cs = getComputedStyle(btn), r = btn.getBoundingClientRect();
        if (r.width < 24 || r.height < 24) return;
        seen.add(btn);
        const bg = alphaOf(cs.backgroundColor), edge = parseFloat(cs.borderTopWidth) || 0;
        if (((parseFloat(cs.borderTopLeftRadius) || 0) < 8 || ((parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) < 4 && /^(left|start)$/.test(cs.textAlign))) && bg < .03 && !edge && !btn.closest('.fl-actions, .fl-action-grid, .ui-review-bar')) return; // a text link stays a text link: no fill, no frame and either a small corner or no side padding with left-aligned text — a centred icon button stays a circle (G3 enlarges the corner tokens, so 隊史's game links read 12 px; PO-309: an action row is short capsules)
        if (bg > .6) return; // a solid accent action
        const par = btn.parentElement, pr = par.getBoundingClientRect();
        if (par.tagName !== 'MAIN' && pr.height < r.height + 12 && alphaOf(getComputedStyle(par).backgroundColor) > .03 && !par.closest(LG_IN_BAR)) return; // a button inside a chip (the 「×」 of a tag) is part of the chip (首頁「開始比賽場記」) keeps its fill
        let el = btn;
        if (btn.tagName === 'SELECT' || btn.tagName === 'INPUT') { // a select or a text box cannot hold the glass layer: it goes on a wrapper
          if (btn.tagName === 'INPUT' && btn.closest('[data-page="Scorebook"], form, dialog')) return; // the scorebook and edit forms keep their plain boxes
          el = btn.parentElement.classList.contains('g3-lg-wrap') ? btn.parentElement : null;
          if (!el && par.hasAttribute('data-lg-host') && pr.height < r.height + 12) return; // PO-309: its frame (the profile picker) is already the glass
          if (!el) { el = document.createElement('span'); el.className = 'g3-lg-wrap'; btn.before(el); el.append(btn); }
          if (r.width > pr.width * .85) { el.style.setProperty('display', 'flex', 'important'); el.style.width = '100%'; btn.style.setProperty('flex', '1 1 auto', 'important'); } // a full-width picker stays full width
        }
        const tb = (() => { const rg = document.createRange(); rg.selectNodeContents(btn); return rg.getBoundingClientRect(); })();
        // PO-309: a tall button (a home card, a leader tile) is a GPT 02 card with continuous corners, never a giant capsule
        const card = r.height > 64;
        const round = card ? Math.round(Math.min(36, Math.max(14, Math.min(r.width, r.height) * .235))) + 'px'
          : Math.abs(r.width - r.height) < 6 && !(btn.textContent.trim().length > 1 && tb.width > r.width - 16) ? '50%' : '999px'; // a word in a square box is a capsule, not a circle
        if (!card && (cs.display === 'block' || cs.display === 'inline-block')) { // PO-309: a capsule's label sits in its middle both ways
          btn.style.setProperty('display', cs.display === 'block' ? 'flex' : 'inline-flex', 'important');
          btn.style.setProperty('align-items', 'center', 'important'); btn.style.setProperty('justify-content', 'center', 'important');
        }
        if (round === '999px') { // PO-308: a capsule keeps its label off the rim (a text link given glass had none)
          const rg = document.createRange(); rg.selectNodeContents(btn); const t = rg.getBoundingClientRect();
          if (t.width && (t.left - r.left < 8 || r.right - t.right < 8)) { btn.style.setProperty('padding-left', '16px', 'important'); btn.style.setProperty('padding-right', '16px', 'important'); }
        }
        btn.style.setProperty('border-radius', round, 'important');
        if (el !== btn) el.style.setProperty('border-radius', round, 'important');
        window.flRefract(el);
      });
      let n = 0;
      for (const el of document.querySelectorAll(LG_CARD)) {
        if (seen.has(el) || tracked.has(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 120 || r.height < 40 || el.offsetParent === null) continue;
        seen.add(el);
        if (el.matches(LG_NOT_CARD) || el.closest('table, .fl-chart, .g3-sel-lens')) continue;
        const cs = getComputedStyle(el);
        if ((parseFloat(cs.borderTopLeftRadius) || 0) < 6) continue;
        // a plain layout box is not a card; a box the site draws only with a ring or an inner rim line (the page sections)
        // is one (PO-306: it was left as the old frame around glass rows)
        if (alphaOf(cs.backgroundColor) < .03 && !(parseFloat(cs.borderTopWidth) > 0) && cs.boxShadow === 'none' && cs.backgroundImage === 'none') continue;
        // PO-306: never glass on glass. A card inside a glass card is that card's content: it drops its own box
        // (ui-glass-po.css .g3-lg-inner: a quiet fill, no ring, no shadow) and refracts nothing itself.
        if (el.parentElement.closest('[data-lg-host]')) { el.classList.add('g3-lg-inner'); continue; }
        if (++n > 60) break; // keep a page from carrying too many lenses
        window.flRefract(el);
      }
    };
    let lgQueued = false;
    const queuePage = () => { if (lgQueued) return; lgQueued = true; requestAnimationFrame(() => { lgQueued = false; glassPage(); }); };
    new MutationObserver(queuePage).observe(document.body, {childList: true, subtree: true});
    queuePage();
  }

  // G3 self-check 5: a sideways-scrolled table marks its scroller, so its frozen column turns solid only while
  // numbers slide under it (ui-glass-po.css). One passive capture listener; scroll events of other elements cost a check.
  document.addEventListener('scroll', e => {
    const t = e.target;
    if (!t || t.nodeType !== 1 || !t.closest('main')) return;
    const on = t.scrollLeft > 0;
    if (t.classList.contains('g3-xs') !== on) t.classList.toggle('g3-xs', on);
  }, {capture: true, passive: true});
  // ---------- PO-291: the chosen item is a clear little lens (GLASS_RESEARCH_R2 §7-13) ----------
  // The PO's favourite (out/WO-20/glass-ref-1216/PO291-favorite-photos-segment.jpg, iOS Photos 年／月／全部): the chosen
  // segment is nearly colourless, a little larger than its slot, and its rim magnifies what lies under it. A bar with its
  // own backdrop filter is a backdrop root (a lens inside it would only see the bar), so Chromium gets one body-level drop
  // per chosen item: its backdrop is the R2 rim lens (flat middle, the label stays sharp), it follows a sliding thumb, and
  // it hides when something covers the item. The item itself then drops its own fill (.g3-sel-lensed). Everywhere else the
  // chosen item wears the clear glass itself (.12 white, bright rim, faint colour rim: ui-night.css).
  if (glassOn) (() => {
    const GROUPS = [
      {item: '.ui-mobile-nav > button:is([aria-current="page"], [aria-current="true"], .is-active)', bar: '.ui-mobile-nav', thumb: '.fl-tab-thumb'},
      {item: '.fl-subnav > button:is([aria-current="page"], [aria-current="true"])', bar: '.fl-subnav', thumb: '.fl-subnav-thumb'},
      {item: '.ui-section-bar > button[aria-current="true"]', bar: '.ui-section-bar'},
      {item: '#mainNavigation > button:is(.tab-active, [aria-current="page"]):not(.fl-side-brand)', bar: '#mainNavigation'},
      {item: 'main .fl-seg > button:is([aria-pressed="true"], [class*="bg-sky-600"])', bar: '.fl-seg'},
      {item: 'main .v2r-tabs > button[aria-selected="true"]', bar: '.v2r-tabs'} // PO-309: 比賽覆盤的 摘要／逐局／打者／投守 is a GPT 04 track too
    ];
    // PO-291 (director): as in the Photos 「月」 drop, the lens stands well past its slot (ui-glass-po.css sets the sizes)
    const cssNum = (n, d) => { const v = parseFloat(getComputedStyle(root).getPropertyValue(n)); return Number.isFinite(v) ? v : d; };
    let EX = 2, EY = 3, LB = .26, LS = 2, LO = 0, LR = 1.7, LM = 0;
    const readLens = () => { EX = cssNum('--g3-lens-ex', 2); EY = cssNum('--g3-lens-ey', 3); LB = cssNum('--g3-lens-band', .26); LS = cssNum('--g3-lens-shift', 2); LO = cssNum('--g3-lens-over', 0); LR = cssNum('--g3-lens-ratio', 1.7); LM = cssNum('--g3-lens-mag', 0); };
    const live = new Map(); // chosen item -> {lens, box, key, want, last}
    const on = () => root.classList.contains('g3n') && !root.classList.contains('g3n-rt') && !contrastQuery.matches
      && !document.body.classList.contains('v2-hc') && document.body.dataset.page !== 'Scorebook';
    const mark = (el, v) => { if (el && el.classList.contains('g3-sel-lensed') !== v) el.classList.toggle('g3-sel-lensed', v); };
    function drop(item) {
      const s = live.get(item); if (!s) return;
      if (s.lg) s.lg.destroy(); s.lens.remove(); mark(item, false); mark(s.box, false); live.delete(item);
    }
    function place(item, bar, box) {
      let r = box.getBoundingClientRect();
      let s = live.get(item);
      if (r.width < 16 || r.height < 16) { drop(item); return; } // on a page that is not showing
      const gone = r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth;
      // covered (a menu, the top bar, the drawer's shade): the drop hides and the item shows its own clear glass
      // mid-scroll the last cover test is kept (a hit test every frame costs a layout); it runs again once the scroll settles
      const top = gone || (scrolling && s) ? null : document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
      const seen = scrolling && s && !gone ? s.seen : Boolean(top && (bar.contains(top) || top === bar));
      if (!s) {
        if (!seen) return;
        const lens = document.createElement('div');
        lens.className = 'g3-sel-lens'; lens.setAttribute('aria-hidden', 'true');
        document.body.append(lens);
        s = {lens, box, key: '', want: '', last: '', pos: ''}; live.set(item, s);
      }
      s.seen = seen;
      if (s.box !== box) { mark(s.box, false); s.box = box; }
      if (!seen) { s.lens.classList.remove('is-on'); mark(item, false); mark(box, false); return; }
      const cs = getComputedStyle(bar);
      const stuck = cs.position === 'fixed' || (cs.position === 'sticky' && cs.top !== 'auto' && Math.abs(bar.getBoundingClientRect().top - parseFloat(cs.top)) < 1);
      const z = (parseInt(cs.zIndex, 10) || 0) + 1;
      // never past the screen's sides (a drop there would make the page scroll sideways)
      // nor past its own bar's ends (the first and last item keep the capsule inside the bar, as in the Photos segment)
      let br = bar.getBoundingClientRect(); const vw = document.documentElement.clientWidth;
      // the capsule sits inside its bar with an even inset on every side (no edge touching the bar's rim, no ring inside a ring);
      // in a one-row bar it takes the bar's height, centred, so it never reaches the row above or below
      // in a one-row bar the drop is bigger than the bar, as the Photos 「月」: it stands past the bar's top and bottom by a
      // share of the bar's height (--g3-lens-over) and past the slot's sides by EX, so the bar's own rim lies in the drop's
      // bending band and shows bent inside it; in a list (the side rail) it stays inside its bar with an even inset
      // PO-307: a one-row bar takes GPT's 04-segment.js geometry unchanged: the lens is 124/98 of the bar's height (it stands
      // past the bar's top and bottom evenly), its width max(height, slot x 194/154), never wider than the bar, centred on
      // the chosen slot and kept inside the bar's ends. In a list (the side rail) it stays inside its bar with an even inset.
      const IN = 9, row = br.height < r.height * 1.8; // G3 self-check A: 3 px let the lens rim touch the side rail's frame
      let lx, w, ly, h;
      if (row) {
        // a bar that scrolls sideways clips anything past its top and bottom, so there the lens keeps the bar's height
        let scrolls = bar.scrollWidth > bar.clientWidth + 1;
        if (scrolls && bar.style.paddingLeft) { // our end-lens padding no longer fits (the bar got narrower: a page with the date pill beside it)
          bar.style.removeProperty('padding-left'); bar.style.removeProperty('padding-right'); bar.dataset.g3PadOff = String(innerWidth);
          scrolls = bar.scrollWidth > bar.clientWidth + 1; r = box.getBoundingClientRect(); br = bar.getBoundingClientRect();
        }
        if (!scrolls && bar.matches('.ui-mobile-nav, .fl-seg, .v2r-tabs, .fl-subnav, .ui-section-bar') && !(innerWidth < 768 && bar.closest('#flLbBar')) && bar.dataset.g3PadOff !== String(innerWidth)) {
          // PO-308: room for the end lenses. G3 self-check 5 (PO 12/20 「這個修了沒」): the end lens stood past the bar's round
          // end (its taller arc bulged out of the bar's corners: two capsules fighting). Each side now leaves the lens
          // overhang plus half the bar's height, so every lens, the first and the last too, ends on the bar's straight edge
          // as GPT's middle lens does. Equal cells (.ui-mobile-nav, .fl-seg, .v2r-tabs) share the bar's width; the page
          // and section rows size each item to its label, so there the overhang comes from the end items themselves.
          const btns = [...bar.children].filter(c => c.tagName === 'BUTTON' && c.getClientRects().length), n = btns.length, k = 20 / 154;
          let pad;
          if (bar.matches('.fl-subnav, .ui-section-bar')) {
            const hh = br.height * 124 / 98, ov = w0 => (Math.max(hh, w0 * 194 / 154) - w0) / 2;
            pad = n ? Math.round(Math.max(ov(btns[0].offsetWidth), ov(btns[n - 1].offsetWidth)) + br.height / 2) : 0;
          } else pad = Math.round((k * bar.clientWidth / n + br.height / 2) / (1 + 2 * k / n));
          if (n > 1 && Math.abs(parseFloat(getComputedStyle(bar).paddingLeft) - pad) > 1) {
            bar.style.setProperty('padding-left', pad + 'px', 'important'); bar.style.setProperty('padding-right', pad + 'px', 'important');
          }
          // checked on every pass, not only when the padding changes: a padding set at a wider screen may no longer fit here
          // also when the padded bar runs under the button beside it (陣容 「更多」) or squeezes a neighbour below the 44 px tap size (排行 指標)
          const nx = bar.nextElementSibling, nr = nx && nx.getClientRects().length && nx.getBoundingClientRect();
          const squeezed = nr && (bar.parentElement.contains(nx) && (nr.left < bar.getBoundingClientRect().right + 7.5 && nr.top < bar.getBoundingClientRect().bottom && nr.bottom > bar.getBoundingClientRect().top || (nx.matches('div, span') && nr.width < 43.5 && nx.querySelector('select'))));
          if (bar.style.paddingLeft && (squeezed || bar.scrollWidth > bar.clientWidth + 1 || btns.some(b => b.scrollWidth > b.clientWidth + 1))) {
            bar.style.removeProperty('padding-left'); bar.style.removeProperty('padding-right'); bar.dataset.g3PadOff = String(innerWidth);
          }
          r = box.getBoundingClientRect(); br = bar.getBoundingClientRect();
        }
        // a row with no room for the end lenses (the 390 page heading shares its row with the date pill) keeps the lens at the
        // bar's own height there, so its round ends sit exactly in the bar's round ends instead of bulging past them
        const tight = scrolls || bar.dataset.g3PadOff === String(innerWidth);
        h = Math.round(tight ? br.height : br.height * 124 / 98); ly = br.top - (h - br.height) / 2;
        w = Math.round(Math.min(br.width, Math.max(h, r.width * 194 / 154)));
        const lim0 = Math.max(2, br.left), lim1 = Math.min(vw - 2, br.right);
        lx = Math.max(lim0, Math.min(lim1 - w, r.left + r.width / 2 - w / 2));
      } else {
        lx = Math.max(0, br.left + IN, r.left - EX); w = Math.round(Math.min(vw, br.right - IN, r.right + EX) - lx);
        ly = r.top - EY; h = Math.round(r.height + 2 * EY);
      }
      if (row) { // PO-308: GPT's size, always centred on the item's own label, inside the bar, never over a neighbour's label (6 px clear)
        const textBox = el => { const rg = document.createRange(); rg.selectNodeContents(el); const q = rg.getBoundingClientRect(); return q.width ? q : el.getBoundingClientRect(); };
        const own = textBox(item), cx = own.left + own.width / 2;
        const sib = [...bar.children].filter(c => !c.contains(item) && c.tagName === 'BUTTON' && c.getClientRects().length).map(textBox);
        const leftLim = Math.max(2, br.left, ...sib.filter(q => q.right <= own.left).map(q => q.right + 6));
        const rightLim = Math.min(vw - 2, br.right, ...sib.filter(q => q.left >= own.right).map(q => q.left - 6));
        const half = Math.max(h / 2, Math.min(w / 2, cx - leftLim, rightLim - cx));
        w = Math.round(half * 2); lx = cx - half;
      }
      const x = Math.round(lx + (stuck ? 0 : scrollX)), y = Math.round(ly + (stuck ? 0 : scrollY));
      // 選中透鏡位於透明橫條內，排在折射層之後、所有按鈕文字之前。
      const local = window.LiquidGlass && bar.matches('.ui-mobile-nav, .fl-subnav, #mainNavigation, .fl-seg, .v2r-tabs, .ui-section-bar'); // PO-307: 頁內分段鈕的透鏡也在字下面（照 GPT 04：玻璃層之後、標籤之前） // 總監：子分頁列可橫向捲動會裁切，透鏡留在外層；側欄的長條也放在欄內、字的下面
      const ox = local ? Math.round(lx - br.left - bar.clientLeft + bar.scrollLeft) : x;
      const oy = local ? Math.round(ly - br.top - bar.clientTop + bar.scrollTop) : y;
      if (local && s.lens.parentNode !== bar) bar.append(s.lens);
      if (local) bar.classList.toggle('g3-fits', bar.scrollWidth <= bar.clientWidth + 1); // a bar that does not scroll lets the drop stand past its rim
      const pos = `${ox},${oy}|${stuck ? 'f' : 'a'}|${x},${y}|${w}x${h}|${z}`;
      s.f = stuck; s.x = x; s.y = y; s.dx = lx - r.left; s.dy = ly - r.top;
      if (pos !== s.pos) {
        s.pos = pos;
        Object.assign(s.lens.style, {position: !local && stuck ? 'fixed' : 'absolute', width: `${w}px`, height: `${h}px`, zIndex: local ? '-1' : String(z), borderRadius: `${h / 2}px`, transform: `translate(${ox}px, ${oy}px)`});
      }
      s.lens.classList.add('is-on'); mark(item, true); mark(box, true);
      // the lens is built for a size once it holds still for a frame (a sliding, growing thumb keeps the last one meanwhile)
      const size = `${w}x${h}`;
      if (size !== s.last) { s.last = size; kick(); return; }
      if (size === s.key || size === s.want) return;
      s.want = size;
      // the R2 profile bends hardest in the outer third of the band: a wide band and a strong shift magnify the rim
      // while the words in the middle stay flat
      const bezel = Math.round(Math.max(8, Math.min(32, Math.min(w, h) * LB)));
      const S = Math.round(bezel * LS), split = 0; // no colour split: it fringed the item's own icon and label
      if (window.LiquidGlass) { // PO-302: GPT's lens shape; it follows the drop's size by itself
        if (!s.lg) { s.lens.setAttribute('data-lg-ignore', ''); s.lg = window.LiquidGlass.attach(s.lens, row ? {shape:'lens', photo:true} : {shape:'capsule', photo:true}); } // 長條（側欄選中）用 GPT 長膠囊，不用分頁透鏡
        s.key = size; return;
      }
      lgFilter(w, h, 'lens').then(id => { // PO-296 drop
        if (!id || s.want !== size || !live.has(item)) return;
        s.key = size;
        // important: the night theme's blanket `*:not(.fl-lens-on) { backdrop-filter: none !important }` (ui-night.css)
        // otherwise wins over a plain inline value and the drop never bends anything — only its rim showed
        const bf = `url(#${id})`;
        s.lens.style.setProperty('backdrop-filter', bf, 'important'); s.lens.style.setProperty('-webkit-backdrop-filter', bf, 'important');
      });
    }
    function update() {
      const keep = new Set();
      if (on()) {
        if (!live.size) readLens();
        GROUPS.forEach(g => document.querySelectorAll(g.item).forEach(item => {
          const bar = item.closest(g.bar); if (!bar) return;
          keep.add(item);
          place(item, bar, (g.thumb && bar.querySelector(g.thumb)) || item);
        }));
      }
      [...live.keys()].forEach(item => { if (!keep.has(item) || !item.isConnected) drop(item); });
    }
    let raf = 0, until = 0;
    function tick() { raf = 0; update(); if (performance.now() < until) raf = requestAnimationFrame(tick); }
    function kick(ms = 0) { until = Math.max(until, performance.now() + ms); if (!raf) raf = requestAnimationFrame(tick); }
    // While the page scrolls a fixed drop stays put and an absolute one rides with the page, so a frame only reads where
    // each chosen item is now (no hit test, no style read) and does the full pass only when one has moved off its drop
    // (a sticky bar catching or letting go); the full pass, with its cover test, runs once the scroll settles.
    let still = 0, fastRaf = 0, scrolling = false;
    function fast() {
      fastRaf = 0;
      for (const s of live.values()) {
        if (!s.lens.classList.contains('is-on') || s.x === undefined) continue;
        const r = s.box.getBoundingClientRect();
        const vx = s.f ? s.x : s.x - scrollX, vy = s.f ? s.y : s.y - scrollY;
        if (Math.abs(r.left + (s.dx || 0) - vx) > 1 || Math.abs(r.top + (s.dy || 0) - vy) > 1) { kick(); return; }
      }
    }
    addEventListener('scroll', () => {
      scrolling = true;
      if (!fastRaf && !raf) fastRaf = requestAnimationFrame(fast);
      clearTimeout(still); still = setTimeout(() => { scrolling = false; kick(); }, 140);
    }, {capture: true, passive: true});
    addEventListener('resize', () => kick(120), {passive: true});
    addEventListener('click', () => kick(700), {capture: true, passive: true});
    // attributes only: a list or chart that adds rows while the page scrolls must not wake this every frame (a new seg
    // arrives with a page change or a tap, both of which kick)
    // a chosen item changing in a bar with a sliding thumb follows the slide; anything else needs one frame
    new MutationObserver(list => kick(list.some(m => m.target.closest && m.target.closest('.ui-mobile-nav, .fl-subnav')) ? 450 : 0)).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['aria-current', 'aria-pressed', 'data-page']});
    new MutationObserver(() => kick()).observe(root, {attributes: true, attributeFilter: ['class']});
    // a thumb slides after a tap (the click kick covers its slide); fonts or a late chart can move a bar without any
    // attribute changing. No transition listener: bars run transitions while the page scrolls, which would keep this
    // awake every frame.
    const barsMoved = new ResizeObserver(() => kick(120));
    ['.ui-mobile-nav', '.fl-subnav', '.ui-section-bar', '#mainNavigation', 'main'].forEach(sel => document.querySelectorAll(sel).forEach(el => barsMoved.observe(el)));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => kick(300));
    contrastQuery.addEventListener('change', () => kick());
    kick(1500);
    // a bar can also move without resizing (a card above it grows after a late image or chart): check the drops' places
    // once a second while the page is shown (a few rectangle reads; fast() re-places them only when one is off by >1 px)
    setInterval(() => { if (!document.hidden && live.size && !fastRaf) fast(); }, 1000);
    window.g3SelLens = { state: () => [...live.values()].map(s => ({on: s.lens.classList.contains('is-on'), size: s.key, pos: s.pos}))};
  })();

  // ---------- Press lens on every glass button (WO-05B9, PO-61) ----------
  // A pressed glass button shows the view behind it bent and colour-split, with a bright rim, instead of a white haze.
  // Chromium: one shared overlay over the button, its backdrop-filter set to an SVG lens built ahead of time for that
  // button's size (filters are cached by size and built in idle time when a page shows, so a press only sets a style).
  // WebKit / Firefox (no SVG backdrop filters): a slice of the page's scene under the button, bent and split the same
  // way, computed ahead in idle time and shown behind the button's label; where page content scrolls under the button
  // (not the scene), it stays frosted. Never for "increase contrast" or 場記's high contrast: those stay fully solid.
  const glassBackdrop = window.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  const fakeLens = !chromium && glassBackdrop;
  // A pressed key bends gently: a small key with a bar-sized bend samples past its own edge (neighbouring colour bleeds in
  // as a crescent) and a wide colour split tears the label apart (WO-05B9 screenshots).
  const PRESS_DEFOCUS = .4, PRESS_SPLIT = 1, pressBend = (w, h) => Math.round(Math.max(6, Math.min(12, Math.min(w, h) * .22))), PRESS_TONE = 'saturate(185%) brightness(1.12) contrast(1.04)';
  const PRESS_FROST = 'blur(8px) saturate(170%) brightness(1.08)';
  const BARS = '.ui-mobile-nav, #appHeader, .fl-subnav, .ui-section-bar, #mainNavigation, #flTools';
  const pressOn = () => (chromium || fakeLens) && !contrastQuery.matches && !document.body.classList.contains('v2-hc'); // 減少動態也開（只是不淡出，ui-theme.css）
  const lensOverlay = document.createElement('div');
  lensOverlay.id = 'flPressLens';
  lensOverlay.setAttribute('aria-hidden', 'true');
  document.body.append(lensOverlay);
  if (fakeLens) root.classList.add('fl-fake-refract');
  const pressGeom = (w, h, radius) => ({r: Math.round(Math.min(parseFloat(radius) || 0, h / 2, w / 2)), bezel: Math.round(Math.max(6, Math.min(14, Math.min(w, h) * .3)))});
  const pressReady = new Map(); // `${w}x${h}r${r}` -> filter id ('' while it is built)
  function warmLens(w, h, radius) {
    const g = pressGeom(w, h, radius), key = `${w}x${h}r${g.r}`;
    if (pressReady.has(key)) return pressReady.get(key);
    pressReady.set(key, '');
    lensFilter(w, h, g.r, g.bezel, PRESS_DEFOCUS, PRESS_SPLIT, pressBend(w, h)).then(id => pressReady.set(key, id || ''));
    return '';
  }
  // --- precomputed slices (WebKit / Firefox) ---
  const sceneImages = new Map(); // url -> Promise<HTMLImageElement|null>
  const slices = new Map(); // key -> object URL ('' while it is built)
  const urlOf = value => { const m = /url\(["']?([^"')]+\.(?:webp|png|jpe?g))["']?\)/.exec(value || ''); return m ? m[1] : ''; };
  // The scene right under the middle of the button, past the bar it sits in: the page's fixed scene, or the home hero.
  // Anything else (cards, tables) scrolls under the button, so there is nothing fixed to precompute: frosted.
  function sceneUnder(el, rect) {
    const bar = el.closest(BARS) || el;
    const below = document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).find(n => !bar.contains(n) && n !== lensOverlay);
    if (!below) return null;
    if (below.classList.contains('fl-hero')) {
      const r = below.getBoundingClientRect();
      const url = urlOf(getComputedStyle(below).backgroundImage);
      return url ? {url, box: [r.left, r.top, r.width, r.height], py: .68} : null;
    }
    if (below === document.body || below === document.documentElement || below.tagName === 'MAIN' || below.id === 'appWorkspace' || /^panel/.test(below.id)) {
      const url = urlOf(getComputedStyle(document.body, '::before').backgroundImage);
      return url ? {url, box: [0, 0, innerWidth, innerHeight], py: .5} : null;
    }
    return null;
  }
  const loadScene = url => {
    if (!sceneImages.has(url)) sceneImages.set(url, new Promise(resolve => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = url; }));
    return sceneImages.get(url);
  };
  async function buildSlice(key, scene, rect, radius) {
    slices.set(key, '');
    const img = await loadScene(scene.url);
    if (!img || !img.naturalWidth) return;
    const w = Math.round(rect.width), h = Math.round(rect.height), g = pressGeom(w, h, radius);
    const [bx, by, bw, bh] = scene.box;
    const s = Math.max(bw / img.naturalWidth, bh / img.naturalHeight); // background-size: cover
    const ox = bx + (bw - img.naturalWidth * s) * .5, oy = by + (bh - img.naturalHeight * s) * scene.py;
    const k = Math.min(2, window.devicePixelRatio || 1), M = 16;
    const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k)), sw = Math.round((w + 2 * M) * k), sh = Math.round((h + 2 * M) * k);
    const src = document.createElement('canvas'); src.width = sw; src.height = sh;
    const sx = src.getContext('2d', {willReadFrequently: true});
    sx.drawImage(img, (rect.left - M - ox) / s, (rect.top - M - oy) / s, (w + 2 * M) / s, (h + 2 * M) / s, 0, 0, sw, sh);
    const from = sx.getImageData(0, 0, sw, sh).data;
    const out = document.createElement('canvas'); out.width = cw; out.height = ch;
    const ox2 = out.getContext('2d'), image = ox2.createImageData(cw, ch), px = image.data;
    // The same bend as the SVG lens (feDisplacementMap moves a sample by scale × (map − ½)), each colour a little further.
    // WO-05B9（PO-64 缺口 2）：平板／桌機的鍵比較寬，同樣的彎曲在柔和的場景上幾乎看不出來。參考 kube.io「Liquid Glass in
    // the browser」與 liquid-glass-js（MIT）的做法：彎曲集中在邊框、邊框分色（光譜邊）、朝光的一側畫鏡面高光。切片畫在
    // 字的下面（::after z-index −1），分色不會撕裂文字，所以邊框可以比 Chromium 的 SVG 透鏡分得開一點。
    const scale = pressBend(w, h) * 1.5, RIM_SPLIT = 3, d = [0, 0];
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        lensVec(x / k - w / 2, y / k - h / 2, w / 2, h / 2, g.r, g.bezel, d);
        const o = (y * cw + x) * 4, e = Math.min(1, Math.hypot(d[0], d[1]));
        for (let c = 0; c < 3; c++) {
          const amt = (scale + c * PRESS_SPLIT + (c - 1) * RIM_SPLIT * e * e) / 2;
          const qx = Math.max(0, Math.min(sw - 1, Math.round((x / k + M - d[0] * amt) * k))), qy = Math.max(0, Math.min(sh - 1, Math.round((y / k + M - d[1] * amt) * k)));
          px[o + c] = from[(qy * sw + qx) * 4 + c];
        }
        // the scene layer's dimming and the lens tone (saturate 1.6, brightness .86)
        const l = .2126 * px[o] + .7152 * px[o + 1] + .0722 * px[o + 2];
        // specular: the rim facing the light (top-left) catches a highlight, the opposite rim a faint bounce.
        // 第 3 輪：原本 ×.86 讓鍵比旁邊的鍵暗、像黑色玻璃珠；改成提亮的玻璃（×1.25＋一層白），場景透得出來，高光放輕。
        const facing = -d[0] * .45 - d[1] * .9, spec = e * e * e * (facing > 0 ? .38 * facing : .14 * -facing) * 255;
        for (let c = 0; c < 3; c++) px[o + c] = Math.max(0, Math.min(255, (l + (px[o + c] - l) * 1.6) * 1.25 + 34 + spec));
        px[o + 3] = 255;
      }
    }
    ox2.putImageData(image, 0, 0);
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
    if (blob) slices.set(key, URL.createObjectURL(blob));
  }
  const sliceKey = (scene, rect) => `${scene.url}|${scene.box.map(Math.round).join(',')}|${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)}x${Math.round(rect.height)}`;
  // --- ahead of time: lenses (and slices) for the glass buttons on screen, in idle time after a page or panel shows ---
  const idle = window.requestIdleCallback ? fn => requestIdleCallback(fn, {timeout: 2000}) : fn => setTimeout(fn, 300);
  function warmAll() {
    if (!pressOn()) return;
    const work = [];
    document.querySelectorAll(GLASS_BTN).forEach(el => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 16 || rect.height < 16 || rect.bottom < 0 || rect.top > innerHeight) return;
      work.push([el, rect, getComputedStyle(el).borderTopLeftRadius]);
    });
    // one button per idle slice, so warming never holds a frame
    const next = () => {
      const job = work.shift();
      if (!job) return;
      const [el, rect, radius] = job;
      if (chromium) warmLens(Math.round(rect.width), Math.round(rect.height), radius);
      else if (el.closest('.ui-mobile-nav, #appHeader')) { const scene = sceneUnder(el, rect); if (scene && !slices.has(sliceKey(scene, rect))) buildSlice(sliceKey(scene, rect), scene, rect, radius); }
      idle(next);
    };
    idle(next);
  }
  let warmTimer = 0;
  const scheduleWarm = () => { clearTimeout(warmTimer); warmTimer = setTimeout(warmAll, 700); };
  if (chromium || fakeLens) {
    scheduleWarm();
    new MutationObserver(scheduleWarm).observe(document.body, {attributes: true, attributeFilter: ['data-page', 'class']});
    window.addEventListener('resize', scheduleWarm, {passive: true});
  }
  let lensOwner = null, lensTimer = 0;
  pressLens = (el, rect, radius) => {
    if (!pressOn()) return false;
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (w < 16 || h < 16) return false;
    const g = pressGeom(w, h, radius), st = lensOverlay.style;
    clearTimeout(lensTimer);
    st.transform = `translate(${rect.left}px, ${rect.top}px)`; st.width = `${w}px`; st.height = `${h}px`; st.borderRadius = `${g.r}px`;
    // The tab bar's thumb is already the glass edge (and may still be gliding in): a second rim there reads as a ghost outline.
    lensOverlay.classList.toggle('fl-on-tab', !!el.closest('.ui-mobile-nav'));
    if (chromium) {
      const id = warmLens(w, h, radius);
      const value = id ? `url(#${id}) ${PRESS_TONE}` : PRESS_FROST; // not built yet (a size never seen): frosted this once
      st.backdropFilter = value; st.webkitBackdropFilter = value;
    } else {
      const scene = sceneUnder(el, rect), key = scene && sliceKey(scene, rect), url = key && slices.get(key);
      if (scene && url === undefined) buildSlice(key, scene, rect, radius);
      st.backdropFilter = url ? 'none' : PRESS_FROST; st.webkitBackdropFilter = st.backdropFilter;
      lensOverlay.classList.toggle('fl-frost', !url); // 底下是會捲動的內容：霧面之外再加鏡面光澤與光譜邊（ui-theme.css），不只是霧面
      if (url) { el.style.setProperty('--fl-slice', `url("${url}")`); el.classList.add('fl-slice-on'); lensOwner = el; }
    }
    lensOverlay.classList.add('is-on');
    return true;
  };
  pressLensOff = () => {
    if (!lensOverlay.classList.contains('is-on')) return;
    lensOverlay.classList.remove('is-on'); // fades out (ui-theme.css), then the filter is dropped so nothing is left to paint
    if (lensOwner) { lensOwner.classList.remove('fl-slice-on'); lensOwner.style.removeProperty('--fl-slice'); lensOwner = null; }
    clearTimeout(lensTimer);
    lensTimer = setTimeout(() => { const st = lensOverlay.style; st.width = st.height = '0px'; st.backdropFilter = st.webkitBackdropFilter = ''; }, 260);
  };

  // Charts follow the same type and quiet grid.
  if (window.Chart && Chart.defaults) {
    const css = getComputedStyle(root);
    Chart.defaults.font.family = css.getPropertyValue('--fl-font').trim().replace(/\s+/g, ' ') || Chart.defaults.font.family;
    Chart.defaults.font.size = 12;
    Chart.defaults.color = css.getPropertyValue('--fl-ink-2').trim() || '#b4bcc8';
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.08)';
    // Touch devices draw charts at once: a page switch then costs one draw instead of a second of redraws.
    // DVZ-97: 「減少動態」 also draws at once (with a pointer it used to keep Chart.js's 1000 ms).
    if (window.matchMedia('(pointer: coarse)').matches || reduceMotion.matches) Chart.defaults.animation = false;
    // WO-20 G2 (DESIGN.md §6.4): a chart's first draw with a pointer takes the medium tier (Chart.js default 1000 ms).
    else if (Chart.defaults.animation && !reduceMotion.matches) Chart.defaults.animation.duration = dur(tier('medium'));
    if (Chart.defaults.plugins && Chart.defaults.plugins.tooltip) {
      Object.assign(Chart.defaults.plugins.tooltip, {backgroundColor: 'rgba(22, 25, 31, 0.94)', borderColor: 'rgba(255, 255, 255, 0.14)', borderWidth: 1, padding: 10, cornerRadius: 12, titleColor: '#e8ebf0', bodyColor: '#d2d8e0'});
    }
  }
})();

// ---------- Glass v2: scroll edge and overlay state (WO-20 G2, PO-249; GLASS_PATCH_DRAFT G-4/G-8/G-9/G-15) ----------
// Acts only under html.fl-glass-v2 (?demo=glass until the director makes it the default). One fixed, click-through
// strip under the top glass (z below the bars, above the page): content dims before it reaches the glass (soft scroll
// edge, dimming over a dark site), the 14 px gap above the floating desktop bar is covered, and it shows only while
// content is scrolled under the bars. html.fl-under (scrolled) also lets the bars' label halo deepen (W219: shadows grow
// as text scrolls underneath). html.fl-overlay-open (search, tools, the phone 更多 sheet) hides the back-to-top glass so
// an open overlay keeps at most 5 backdrops. Geometry is read only on resize and class changes, never per scroll frame.
(() => {
  'use strict';
  const root = document.documentElement;
  const v2 = () => root.classList.contains('fl-glass-v2');
  let edge = null, frame = 0, under = false;
  // WO-20 CI4: the scene's scroll drift runs only while the page scrolls (see html.fl-scroll-still in ui-theme.css).
  let stillTimer = 0;
  const still = () => root.classList.add('fl-scroll-still');
  window.addEventListener('scroll', () => {
    root.classList.remove('fl-scroll-still');
    clearTimeout(stillTimer);
    stillTimer = setTimeout(still, 200);
  }, {passive: true});
  still();
  const measure = () => {
    frame = 0;
    if (!v2()) { if (edge) edge.hidden = true; root.classList.remove('fl-under', 'fl-overlay-open'); return; }
    if (!edge) {
      edge = document.createElement('div');
      edge.className = 'fl-scroll-edge';
      edge.setAttribute('aria-hidden', 'true');
      document.body.append(edge);
    }
    edge.hidden = false;
    const header = document.getElementById('appHeader');
    const bar = document.querySelector('.ui-section-bar.is-docked');
    const hr = header ? header.getBoundingClientRect() : null;
    const br = bar && bar.getClientRects().length ? bar.getBoundingClientRect() : null;
    const top = hr ? Math.max(0, Math.round(hr.top)) : 0;
    const bottom = Math.round(Math.max(hr ? hr.bottom : 0, br && hr && br.top <= hr.bottom + 2 ? br.bottom : 0));
    edge.style.setProperty('--g-edge-top', top + 'px');
    edge.style.setProperty('--g-edge-bottom', bottom + 'px');
    // Floating desktop bar: the strip starts at the sidebar's edge (the gap beside it) and its cap covers the gap above.
    edge.style.setProperty('--g-edge-left', (hr ? Math.max(0, Math.round(hr.left) - top) : 0) + 'px');
    edge.style.setProperty('--g-edge-cap', top > 0 ? '.9' : 'var(--g-under-dim)');
    root.classList.toggle('fl-sb-docked', Boolean(br));
    const clear = header && header.classList.contains('fl-bar-clear');
    edge.classList.toggle('is-on', under && !clear && bottom > 0);
  };
  const queue = () => { if (!frame) frame = requestAnimationFrame(measure); };
  const onScroll = () => {
    if (!v2()) return;
    const now = window.scrollY > 2;
    if (now !== under) { under = now; root.classList.toggle('fl-under', now); queue(); }
  };
  const overlay = () => {
    if (!v2()) return;
    const b = document.body;
    root.classList.toggle('fl-overlay-open', b.classList.contains('fl-tools-open') || Boolean(document.getElementById('flSearch'))
      || (b.classList.contains('ui-nav-open') && !window.matchMedia('(min-width: 1280px) and (hover: hover) and (pointer: fine)').matches));
  };
  const start = () => {
    window.addEventListener('scroll', onScroll, {passive: true});
    window.addEventListener('resize', queue, {passive: true});
    new MutationObserver(() => { onScroll(); queue(); overlay(); }).observe(root, {attributes: true, attributeFilter: ['class']});
    new MutationObserver(() => { queue(); overlay(); }).observe(document.body, {attributes: true, attributeFilter: ['class', 'data-page'], childList: true});
    const watch = () => {
      const header = document.getElementById('appHeader'), bar = document.querySelector('.ui-section-bar');
      const mo = new MutationObserver(queue);
      if (header) mo.observe(header, {attributes: true, attributeFilter: ['class']});
      if (bar) mo.observe(bar, {attributes: true, attributeFilter: ['class', 'hidden']});
    };
    watch();
    onScroll(); queue(); overlay();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
})();

// G3 self-check S1 (12/20): on a short screen (1440 × 900) the sidebar scrolls its own items. Its glass layers are
// absolute children, so they scrolled away with the items and left the items outside the frame. They stay on the box.
(() => {
  const start = () => {
    const nav = document.getElementById('mainNavigation');
    if (!nav) return;
    const pin = () => {
      const y = nav.scrollTop;
      nav.querySelectorAll(':scope > [data-lg-layer], :scope > .g3-band').forEach(l => { l.style.transform = y ? `translateY(${y}px)` : ''; });
    };
    nav.addEventListener('scroll', pin, {passive: true});
    new MutationObserver(pin).observe(nav, {childList: true});
    pin();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
})();
