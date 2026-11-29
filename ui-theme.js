// ui-theme.js — touch feedback and chart typography for the "Flight" visual system (ui-theme.css).
// Presentation only: never changes data, handlers or what a button does. Safe to remove with the stylesheet.
(function () {
  'use strict';
  const root = document.documentElement;
  if (!root.classList.contains('ui-flight')) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const EASE = 'cubic-bezier(.2, .8, .2, 1)';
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
      overlay.animate([{opacity: 1}, {opacity: 1, offset: .3}, {opacity: 0}], {duration: 560, easing: EASE});
      glow.animate([{transform: 'scale(.04)'}, {transform: 'scale(1)'}], {duration: 560, easing: EASE});
    } catch (e) { /* older engines: the press compression still gives feedback */ }
  }

  document.addEventListener('pointerdown', event => {
    if (event.button > 0) return;
    const el = event.target.closest && event.target.closest(PRESSABLE);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    // Read layout before writing anything, so the press costs no forced style recalculation.
    const rect = el.getBoundingClientRect(), radius = getComputedStyle(el).borderRadius;
    el.classList.remove('ui-release');
    el.classList.add('ui-pressed');
    ripple(rect, radius, event);
    // A short tick where the browser supports it (Android). iOS Safari ignores vibrate.
    if (event.pointerType === 'touch' && navigator.vibrate && !reduceMotion.matches) { try { navigator.vibrate(6); } catch (e) { /* not allowed */ } }
  }, {passive: true});
  // PO-57：放開時 80 ms 收回、不回彈過頭（.ui-release，ui-theme.css）；彈回完就拿掉，平常的過渡（選中狀態的滑動等）不受影響。
  let releasing = [], releaseTimer = 0;
  const release = () => {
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
  const SPRING = 'cubic-bezier(.34, 1.56, .64, 1)';
  const motionOk = () => !reduceMotion.matches && document.visibilityState === 'visible';
  const play = (el, frames, options) => { try { return el.animate(frames, {fill: 'none', ...options}); } catch (e) { return null; /* not supported */ } };
  // While a glass surface slides in, a plain blur stands in for its refraction (recomputing the lens on every moving
  // frame costs most of a frame on phones); the refraction returns as soon as the surface comes to rest.
  const MOVING_GLASS = 'blur(10px) saturate(150%) brightness(.8)';
  function calmGlassWhile(el, finished) {
    if (!el) return;
    el.style.setProperty('--fl-glass-moving', MOVING_GLASS);
    Promise.resolve(finished).catch(() => {}).then(() => el.style.removeProperty('--fl-glass-moving'));
  }
  // ---------- One entrance for the whole site (WO-03 R-3) ----------
  // Pages, blocks, home bands, numbers and scrolled-in sections all arrive the same way, in one of three directions:
  // rise (cards, blocks, pages), title (headings) and zoom (charts). Each caller keeps its own duration (the 1.75x
  // numbers); `lift` sets how far it travels (0 = a plain fade). ui-delight.js uses the same table through window.flMotion.
  const SMOOTH = 'cubic-bezier(.16, 1, .3, 1)';
  const ENTER = {rise: ['translate3d(0, 64px, 0) scale(.92)', 1000], title: ['translate3d(0, 34px, 0)', 900], zoom: ['scale(.78)', 1100]};
  const enterFrom = (kind, lift) => (lift != null && kind !== 'zoom' ? (lift ? `translate3d(0, ${lift}px, 0)` : 'none') : (ENTER[kind] || ENTER.rise)[0]);
  function enter(el, kind = 'rise', {delay = 0, duration, easing = SMOOTH, lift, fill = 'backwards'} = {}) {
    const from = enterFrom(kind, lift); // a plain fade animates opacity only: a transform track would lift every block onto its own layer
    return play(el, from === 'none' ? [{opacity: 0}, {opacity: 1}] : [{opacity: 0, transform: from}, {opacity: 1, transform: 'none'}], {duration: duration || (ENTER[kind] || ENTER.rise)[1], delay, easing, fill});
  }
  window.flMotion = {ENTER, SMOOTH, enterFrom, enter};
  function revealPage(panel) {
    enter(panel, 'rise', {duration: 380, easing: EASE, lift: 10, fill: 'none'});
    // The page's own sections follow one after another, like an Apple app settling in.
    [...panel.children].filter(el => !el.hidden && !el.classList.contains('hidden')).slice(0, 8).forEach((child, i) => { // no layout read: it would force one mid-switch
      enter(child, 'rise', {duration: 420, delay: 50 + i * 45, easing: EASE, lift: 0});
    });
  }
  function revealBlock(el) { enter(el, 'rise', {duration: 300, easing: EASE, lift: 6, fill: 'none'}); }
  function revealDialog(dialog) {
    const card = dialog.firstElementChild || dialog;
    play(dialog, [{opacity: 0}, {opacity: 1}], {duration: 220, easing: EASE});
    play(card, [{opacity: 0, transform: 'scale(.94) translateY(12px)'}, {opacity: 1, transform: 'none'}], {duration: 460, easing: SPRING});
  }
  // ---------- Leaving mirrors arriving (WO-03 R-4) ----------
  // A dialog, the drawer / 更多 sheet and the tools panel play their entrance backwards over the same time when they close
  // (dialog card 460 ms, drawer 460 ms, tools 420 ms) instead of vanishing. The page state changes at once: the element
  // already carries `hidden` or the body class is already gone, so every handler sees it closed. Only the picture stays a
  // moment: the element is held on screen (inline display, inert, no pointer events) until its exit ends, and opening it
  // again cuts the exit short. Display comes from what each one uses when open (no style read). Off for reduced motion, a
  // hidden tab, and in the isolated test preview unless ?motion.
  const EXIT = 'cubic-bezier(.4, 0, .9, .6)';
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
    held.runs = parts.map(([target, frames, options]) => play(target, frames, {easing: EXIT, fill: 'forwards', ...options}));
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
      [card, [{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'scale(.94) translateY(12px)'}], {duration: 460}],
      [dialog, [{opacity: 1}, {opacity: 0}], {duration: 220, delay: 240}] // the dim lifts last, as it came first
    ]);
  }
  function pop(el) { play(el, [{transform: 'scale(.9)'}, {transform: 'scale(1.03)', offset: .55}, {transform: 'scale(1)'}], {duration: 420, easing: SPRING}); }
  const hasClass = (value, name) => new RegExp(`(^|\\s)${name}(\\s|$)`).test(value || '');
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
      if (r.attributeName === 'aria-current') { if (el.getAttribute('aria-current') && el.closest('.ui-mobile-nav, .ui-section-bar')) pop(el); continue; }
      const now = typeof el.className === 'string' ? el.className : '';
      if (hasClass(now, 'tab-active') && !hasClass(r.oldValue, 'tab-active')) { pop(el); continue; }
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
  // Drawer / "更多" sheet slide in with a spring; the desktop sidebar never animates.
  if (nav) {
    let wasOpen = false;
    new MutationObserver(() => {
      const open = document.body.classList.contains('ui-nav-open');
      if (open === wasOpen) return;
      wasOpen = open;
      stopLeaving(nav);
      if (!motionOk() || window.matchMedia('(min-width: 1280px) and (hover: hover) and (pointer: fine)').matches) return;
      const phone = window.innerWidth < 768;
      if (!open) { // slides back the way it came; the phone 更多 sheet is a two-column grid, the tablet drawer a column (ui-comfort.css)
        if (!exitOk()) return;
        const back = leave(nav, phone ? {display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '8px'} : {display: 'flex'}, [[nav, glassOut(phone ? 'translateY(40px)' : 'translateX(-28px)'), {duration: 460}]]);
        calmGlassWhile(nav, back[0] && back[0].finished);
        return;
      }
      const slide = play(nav, [{opacity: 0, transform: phone ? 'translateY(40px)' : 'translateX(-28px)'}, {opacity: 1, transform: 'none'}], {duration: 460, easing: SPRING});
      calmGlassWhile(nav, slide && slide.finished);
      [...nav.querySelectorAll(':scope > button')].forEach((b, i) => play(b, [{opacity: 0}, {opacity: 1}], {duration: 300, delay: 60 + i * 22, easing: EASE, fill: 'backwards'}));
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
      const back = leave(tools, {display: 'block'}, [[tools, glassOut('translateY(-10px) scale(.97)'), {duration: 420}]]);
      if (dim) leave(dim, {display: 'block'}, [[dim, [{opacity: 1}, {opacity: 0}], {duration: 420}]]);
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
  // "increase contrast" and "reduce motion" users. ui-app.js registers the pieces it creates via window.flRefract().
  const chromium = Boolean(navigator.userAgentData && navigator.userAgentData.brands && navigator.userAgentData.brands.some(b => /Chromium|Google Chrome|Microsoft Edge/.test(b.brand)));
  const contrastQuery = window.matchMedia('(prefers-contrast: more)');
  const NS = 'http://www.w3.org/2000/svg';
  let lensSvg = null;
  const lensCache = new Map(); // key -> Promise<filter id>
  // Touch devices (phones, tablets) keep the stylesheet's plain glass blur: the SVG refraction filter costs most of a
  // frame there whenever a bar or the drawer moves (measured: drawer animation p95 67 ms with it, 11 ms without).
  const coarsePointer = window.matchMedia('(pointer: coarse)');
  const lensEnabled = () => chromium && !contrastQuery.matches && !reduceMotion.matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)'); // content-panel lenses: mouse devices only
  const channel = k => [0, 1, 2].map(row => [0, 1, 2, 3, 4].map(col => (row === k && col === k ? 1 : 0)).join(' ')).join(' ') + ' 0 0 0 1 0';
  function lensMap(w, h, r, bezel) {
    // The map is smooth, so it is computed at reduced resolution (about 24k samples, the rim still at least ~5 samples wide)
    // and the filter stretches it to the element: a fraction of the work, the same refraction.
    const k = Math.min(1, Math.max(Math.sqrt(24000 / (w * h)), 5 / bezel));
    const mw = Math.max(8, Math.round(w * k)), mh = Math.max(8, Math.round(h * k));
    // Written as an uncompressed 24-bit BMP (top-down rows padded to 4 bytes): no canvas, no PNG encoding on the main thread.
    const stride = (mw * 3 + 3) & ~3, size = 54 + stride * mh;
    const buf = new ArrayBuffer(size), dv = new DataView(buf), bytes = new Uint8Array(buf);
    bytes[0] = 0x42; bytes[1] = 0x4d; dv.setUint32(2, size, true); dv.setUint32(10, 54, true); dv.setUint32(14, 40, true);
    dv.setInt32(18, mw, true); dv.setInt32(22, -mh, true); dv.setUint16(26, 1, true); dv.setUint16(28, 24, true); dv.setUint32(34, stride * mh, true);
    const cx = w / 2, cy = h / 2;
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const px = (mx + .5) * w / mw - cx, py = (my + .5) * h / mh - cy;
        const qx = Math.abs(px) - (cx - r), qy = Math.abs(py) - (cy - r);
        let dist, nx = 0, ny = 0;
        if (qx > 0 && qy > 0) { const len = Math.hypot(qx, qy) || 1; dist = r - len; nx = Math.sign(px) * qx / len; ny = Math.sign(py) * qy / len; }
        else if (qx > qy) { dist = cx - Math.abs(px); nx = Math.sign(px); }
        else { dist = cy - Math.abs(py); ny = Math.sign(py); }
        const t = Math.max(0, Math.min(1, 1 - dist / bezel));
        const m = t * t * (3 - 2 * t); // smooth rim curve
        // The whole surface is curved, not only the rim: a gentle magnifying bulge (sample toward the centre, more so
        // further out), with the rim bending hardest.
        const u = px / cx, v = py / cy, bulge = .32 * Math.min(1, Math.hypot(u, v));
        const dx = Math.max(-1, Math.min(1, u * bulge + nx * m)), dy = Math.max(-1, Math.min(1, v * bulge + ny * m));
        const i = 54 + my * stride + mx * 3; // B, G, R
        bytes[i] = 128;
        bytes[i + 1] = Math.round(128 - dy * 127);
        bytes[i + 2] = Math.round(128 - dx * 127);
      }
    }
    return Promise.resolve(new Blob([buf], {type: 'image/bmp'}));
  }
  function lensFilter(w, h, r, bezel, defocus) {
    const key = `${w}x${h}r${r}b${bezel}d${defocus}`;
    if (!lensCache.has(key)) {
      lensCache.set(key, lensMap(w, h, r, bezel).then(blob => {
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
        const scale = Math.round(Math.min(44, Math.max(bezel * 1.2, Math.min(w, h) * .2)));
        filter.innerHTML = `<feGaussianBlur in="SourceGraphic" stdDeviation="${defocus}" result="s"/>`
          + `<feImage href="${URL.createObjectURL(blob)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/>`
          + ['r', 'g', 'b'].map((c, k) => `<feDisplacementMap in="s" in2="m" scale="${scale + k * 2}" xChannelSelector="R" yChannelSelector="G" result="d${c}"/><feColorMatrix in="d${c}" type="matrix" values="${channel(k)}" result="${c}"/>`).join('')
          + '<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>';
        lensSvg.append(filter);
        return id;
      }));
    }
    return lensCache.get(key);
  }
  const tracked = new Map(); // element -> last size key
  const clearLens = el => { el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter'); el.classList.remove('fl-lens-on'); };
  async function applyLens(el) {
    if (!lensEnabled()) { clearLens(el); tracked.set(el, ''); return; }
    const rect = el.getBoundingClientRect();
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (w < 24 || h < 24) return; // hidden or tiny: wait for the next resize
    // Content panels only refract on pages with a space scene (CSS sets --fl-lens-gate there); very large panels keep
    // the depth-of-field glass without a lens, so scrolling stays smooth on phones.
    const gated = el.dataset.flGated !== undefined;
    if (gated && (!finePointer.matches || getComputedStyle(el).getPropertyValue('--fl-lens-gate').trim() !== '1' || w * h > 650000 || h > 1500)) {
      clearLens(el); tracked.set(el, ''); return;
    }
    const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2);
    const bezel = Math.round(Math.max(8, Math.min(18, Math.min(w, h) * .32)));
    const defocus = parseFloat(getComputedStyle(el).getPropertyValue('--fl-lens-defocus')) || 3;
    const key = `${w}x${h}r${Math.round(radius)}b${bezel}d${defocus}`;
    if (tracked.get(el) === key) return;
    tracked.set(el, key);
    const id = await lensFilter(w, h, Math.round(radius), bezel, defocus);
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
  window.flRefract = (el, gated = false) => {
    if (!el || tracked.has(el) || !chromium) return;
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
  if (chromium) {
    root.classList.add('fl-refract');
    ['.ui-mobile-nav', '#mainNavigation', '#appHeader', '.fl-subnav', '.ui-section-bar'].forEach(sel => window.flRefract(document.querySelector(sel)));
    [contrastQuery, reduceMotion, coarsePointer].forEach(q => q.addEventListener('change', () => { tracked.forEach((v, el) => { if (!el.isConnected) { tracked.delete(el); return; } tracked.set(el, 'stale'); applyLens(el); }); }));
  }

  // Charts follow the same type and quiet grid.
  if (window.Chart && Chart.defaults) {
    const css = getComputedStyle(root);
    Chart.defaults.font.family = css.getPropertyValue('--fl-font').trim().replace(/\s+/g, ' ') || Chart.defaults.font.family;
    Chart.defaults.font.size = 12;
    Chart.defaults.color = css.getPropertyValue('--fl-ink-2').trim() || '#b4bcc8';
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.08)';
    // Touch devices draw charts at once: a page switch then costs one draw instead of a second of redraws.
    if (window.matchMedia('(pointer: coarse)').matches) Chart.defaults.animation = false;
    if (Chart.defaults.plugins && Chart.defaults.plugins.tooltip) {
      Object.assign(Chart.defaults.plugins.tooltip, {backgroundColor: 'rgba(22, 25, 31, 0.94)', borderColor: 'rgba(255, 255, 255, 0.14)', borderWidth: 1, padding: 10, cornerRadius: 12, titleColor: '#e8ebf0', bodyColor: '#d2d8e0'});
    }
  }
})();
