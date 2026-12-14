// WO-19 C18 design demos. Served and injected only by tests/ui-preview-server.cjs; the site never loads this file.
//   ?demo=h700        D1: section titles (h3) in 900 (today) next to a 700 copy
//   ?demo=scene       F2: page-scene fade-in candidates (today / 0.8 s / 460 ms), E-03 easing, E-04 press scale
//   ?demo=components  P3 shared parts for WO-20: small-sample badge, PR bar, range band, one legend
(() => {
  'use strict';
  const mode = new URLSearchParams(location.search).get('demo');
  if (!mode) return;
  const css = `
  .wo19d { position: fixed; z-index: 2147483000; left: 50%; bottom: 16px; translate: -50% 0; width: min(94vw, 720px); max-height: 70vh; overflow: auto;
    padding: 16px; border-radius: 22px; background: rgba(12, 14, 18, .92); border: 1px solid rgba(255, 255, 255, .14); color: #e8ecf2;
    font: 14px/1.5 var(--fl-font, system-ui); box-shadow: var(--fl-shadow-float); }
  .wo19d h4 { margin: 0 0 8px; font: 600 13px/1.4 var(--fl-font); letter-spacing: .08em; color: #a8b3c4; }
  .wo19d .row { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
  .wo19d button { min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.06); color: inherit; font: inherit; }
  .wo19d button[aria-pressed="true"] { background: #7cc0ff; color: #0a0b0e; border-color: transparent; }
  .wo19d .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .wo19d .pair > div { padding: 12px; border-radius: 12px; background: rgba(255,255,255,.04); }
  .wo19d .cap { font-size: 12px; color: #a8b3c4; }
  /* P3 parts come from ui-theme.css (.fl-small-sample, .fl-pr, .fl-range, .fl-legend). */`;
  const box = document.createElement('div');
  const start = () => {
    document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);
    box.className = 'wo19d'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'WO-19 demo');
    document.body.append(box);
    ({h700, scene, components}[mode] || (() => { box.textContent = 'demo: h700 | scene | components'; }))();
  };
  function h700() {
    const t = document.querySelector('main section h3, main section h2')?.textContent?.trim() || '打擊三圍';
    box.innerHTML = `<h4>D1 小標字重：左 900（現在）／右 700（候選）</h4><div class="pair">
      <div><div style="font:900 20px/1.3 var(--fl-mincho, serif)">${t}</div><div style="font:900 17px/1.3 var(--fl-mincho, serif);margin-top:6px">守備與跑壘</div><p class="cap">TK Mincho 900</p></div>
      <div><div style="font:700 20px/1.3 var(--fl-mincho, serif)">${t}</div><div style="font:700 17px/1.3 var(--fl-mincho, serif);margin-top:6px">守備與跑壘</div><p class="cap">TK Mincho 700（字檔只有一個重量時兩邊看起來會一樣，這也是要看的結果）</p></div></div>`;
  }
  function scene() {
    const C = { now: ['現在（Chrome 1.1 s）', '1.1s'], s08: ['統一 0.8 s', '.8s'], s46: ['統一 460 ms', '.46s'] };
    const E = { now: ['曲線：現在 (.2,.8,.2,1)', 'cubic-bezier(.2,.8,.2,1)'], soft: ['曲線：候選 (.32,.72,0,1)', 'cubic-bezier(.32,.72,0,1)'] };
    const P = { now: ['按下：現在', ''], s97: ['按下縮 0.97', 'scale(.97)'] };
    let c = 'now', e = 'now', p = 'now';
    const style = document.createElement('style'); document.head.append(style);
    const apply = () => {
      style.textContent = `html.ui-flight body[data-page]::before { animation: wo19-in calc(${C[c][1]} * var(--fl-motion-scale, 1)) ${E[e][1]} both !important; }
        @keyframes wo19-in { from { opacity: 0; transform: scale(1.1); } to { opacity: 1; transform: none; } }
        ${P[p][1] ? `html.ui-flight main button:active, html.ui-flight .ui-section-bar button:active { transform: ${P[p][1]}; transition: transform 90ms; }` : ''}`;
      box.querySelectorAll('button[data-k]').forEach(b => b.setAttribute('aria-pressed', String({c, e, p}[b.dataset.g] === b.dataset.k)));
    };
    const replay = () => { const b = document.body; const pg = b.dataset.page; b.dataset.page = 'Home'; void b.offsetWidth; b.dataset.page = pg; };
    const btns = (g, M) => Object.entries(M).map(([k, [t]]) => `<button type="button" data-g="${g}" data-k="${k}">${t}</button>`).join('');
    box.innerHTML = `<h4>F2 場景淡入（按一個就重播）／E-03 曲線／E-04 按下縮放</h4><div class="row">${btns('c', C)}</div><div class="row">${btns('e', E)}</div><div class="row">${btns('p', P)}<button type="button" data-replay>重播</button></div><p class="cap">長度都乘上全站動畫倍率（跟正式站一樣）；這個 demo 只在測試伺服器出現。</p>`;
    box.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.g === 'c') c = b.dataset.k; else if (b.dataset.g === 'e') e = b.dataset.k; else if (b.dataset.g === 'p') p = b.dataset.k;
      apply(); if (b.dataset.g !== 'p') replay();
    });
    apply();
  }
  function components() {
    box.innerHTML = `<h4>P3 共用元件（WO-19 建、WO-20 逐頁套用）</h4>
      <div class="row" style="align-items:center">打擊率 .286 <span class="fl-small-sample">樣本少</span></div>
      <div style="margin:12px 0"><div class="cap">PR 條（白＝本人，藍線＝隊平均）</div><div class="fl-pr" role="img" aria-label="PR 72，隊平均 50"><i style="width:72%"></i><b style="left:50%"></b></div></div>
      <div style="margin:12px 0"><div class="cap">範圍帶（淡藍＝隊上中間一半，白點＝本人）</div><div class="fl-range" role="img" aria-label="本人 .412，隊上中間一半 .300 到 .380"><i style="left:30%;width:28%"></i><b style="left:72%"></b></div></div>
      <div class="cap">圖例只出現一次：</div><div class="fl-legend"><span style="--c:#f4f6f9">本人</span><span style="--c:#7cc0ff">隊平均</span></div>`;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
