/* Light glass (PO-328, 12/24). Replaces the real-time refraction core: that one bent the page behind every surface with an SVG
   displacement filter, redrawn on every scrolled frame (31 surfaces on 球員檔案: 7 frames per second at a 4x slower CPU).
   Same call as before: LiquidGlass.attach(element, {shape}) -> {destroy, refresh, moveTo}. It only puts one decoration layer inside
   the element; everything seen (sheen, lit rim, the frost of the fixed bars) is CSS in ui-glass-po.css and is painted once.
   No canvas, no filter map, no scroll listener. */
(() => {
'use strict';
const SHAPES = ['capsule', 'lens', 'vertical', 'card', 'circle'];
const media = q => matchMedia(`(${q})`);
const reduced = media('prefers-reduced-transparency: reduce'), contrast = media('prefers-contrast: more'), motion = media('prefers-reduced-motion: reduce');
const winOS = /Windows/i.test(navigator.userAgent); // PO-300: Chrome reports the Windows 「透明效果」 switch as reduced transparency
const handles = new Map();
function attach(el, {shape = 'capsule'} = {}) {
  if (!(el instanceof HTMLElement)) throw Error('LiquidGlass.attach needs an element');
  if (!SHAPES.includes(shape)) throw Error('unknown shape: ' + shape);
  if (handles.has(el)) return handles.get(el);
  const style = getComputedStyle(el), saved = {position: el.style.position, zIndex: el.style.zIndex, translate: el.style.translate};
  if (style.position === 'static') el.style.position = 'relative';
  if (style.zIndex === 'auto') el.style.zIndex = '0'; // the layer (z-index -1) stays inside its host
  const layer = document.createElement('span');
  layer.setAttribute('aria-hidden', 'true'); layer.setAttribute('data-lg-layer', shape);
  layer.append(document.createElement('span')); // the frost: only the bars that stay in place use it
  el.setAttribute('data-lg-host', '');
  el.append(layer); // last, so no :first-child / :nth-child rule of the host moves
  const api = {
    refresh() {},
    moveTo(x, y = 0) { el.style.translate = `${x}px ${y}px`; },
    destroy() { if (handles.get(el) !== api) return; handles.delete(el); layer.remove(); el.removeAttribute('data-lg-host'); Object.assign(el.style, saved); },
    engine: 'css'
  };
  handles.set(el, api);
  return api;
}
window.LiquidGlass = {attach, invalidate() {}, get reducedMotion() { return motion.matches; }, get solid() { return contrast.matches || (!winOS && reduced.matches); }};
})();
