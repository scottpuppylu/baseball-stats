// WO-20 G2 design demos. Served and injected only by tests/ui-preview-server.cjs; the site never loads this file.
//   ?demo=glass   control-layer glass v2 (PO-249, GLASS_PATCH_DRAFT G-1..G-8): one regular recipe on every bar with
//                 text, --g-rim, scroll edge, lens edge taper, legibility halo, reduced-transparency frost, overlay dim.
//                 The site's CSS/JS only act under html.fl-glass-v2; this demo sets that class. Turning it on for
//                 everyone later = drop the class condition (the director decides after seeing the demo).
// Loaded without defer in <head>, so the class is on <html> before the site's own scripts run.
//   ?demo=rail    (G2 版面與動線, UX L-03) a collapsed side rail on a tablet held sideways (1024–1279 wide, landscape)
//                 for the PO to compare with today's drawer-only tablet (PO-08). Same five places as the phone bar;
//                 each icon presses the phone bar's own button, 更多 opens today's drawer. Off unless ?demo=rail.
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('demo') !== 'rail') return;
  const q = '(min-width: 1024px) and (max-width: 1279.98px) and (orientation: landscape)';
  document.head.insertAdjacentHTML('beforeend', `<style>.wo19d { display: none !important; }
@media ${q} {
  html.fl-demo-rail body { padding-left: 76px; }
  html.fl-demo-rail #uiDrawerToggle { display: none !important; }
  .fl-demo-rail-bar { position: fixed; left: 0; top: 0; bottom: 0; width: 76px; z-index: 60; display: flex; flex-direction: column; align-items: center;
    gap: 6px; padding: 76px 6px 16px; background: rgba(12, 16, 24, .72); -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4);
    border-right: 1px solid rgba(255, 255, 255, .1); }
  .fl-demo-rail-bar button { width: 64px; min-height: 56px; display: grid; justify-items: center; align-content: center; gap: 3px; border: 0; border-radius: 14px;
    background: transparent; color: #b4bcc8; font-size: 11px; font-weight: 600; }
  .fl-demo-rail-bar button svg { width: 22px; height: 22px; }
  .fl-demo-rail-bar button[aria-current="page"] { background: rgba(255, 255, 255, .1); color: #e8ebf0; }
}
@media not all and ${q} { .fl-demo-rail-bar { display: none; } }</style>`);
  const build = () => {
    const phoneBar = document.querySelector('.ui-mobile-nav');
    if (!phoneBar || document.querySelector('.fl-demo-rail-bar')) return Boolean(phoneBar);
    document.documentElement.classList.add('fl-demo-rail');
    const rail = document.createElement('nav');
    rail.className = 'fl-demo-rail-bar';
    rail.setAttribute('aria-label', '主要導覽（rail demo）');
    const sources = [...phoneBar.querySelectorAll('[data-group], #uiMoreNavigation')];
    sources.forEach(src => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = src.innerHTML;
      b.style.color = src.dataset.tone ? getComputedStyle(src).color : '';
      b.addEventListener('click', () => {
        if (src.id === 'uiMoreNavigation') document.getElementById('uiDrawerToggle')?.click();
        else src.click();
      });
      rail.append(b);
    });
    const paint = () => sources.forEach((src, i) => {
      const on = src.getAttribute('aria-current') === 'page';
      if (rail.children[i].hasAttribute('aria-current') !== on) rail.children[i].toggleAttribute('aria-current', on);
      if (on) rail.children[i].setAttribute('aria-current', 'page');
    });
    new MutationObserver(paint).observe(phoneBar, {subtree: true, attributes: true, attributeFilter: ['aria-current']});
    document.body.append(rail);
    paint();
    return true;
  };
  const wait = () => { if (!build()) setTimeout(wait, 200); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wait); else wait();
})();
(() => {
  'use strict';
  const mode = new URLSearchParams(location.search).get('demo');
  if (mode !== 'glass') return;
  document.documentElement.classList.add('fl-glass-v2');
  // wo19-demo.js shows its mode picker for any ?demo= value; it would cover the tab bar this demo is about.
  document.head.insertAdjacentHTML('beforeend', '<style>.wo19d { display: none !important; }</style>');
})();
