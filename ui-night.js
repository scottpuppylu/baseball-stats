// WO-20 G3 (PO-260/261, PO-266/267/268): the parts of the shared upgrade that need script — the one-line footer (審查 01,
// 91), Chinese labels on screen (審查 05), the reduce-transparency switch and the frosted-glass mark on tall list cards
// (GLASS_RESEARCH S5). The site's own design stays (PO-268); this file only answers listed problems.
(function () {
  'use strict';
  const root = document.documentElement;
  if (!root.classList.contains('g3n')) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduceTransparency = window.matchMedia('(prefers-reduced-transparency: reduce)');

  // PO-266: the site keeps its own night sky (the per-page star and planet pictures, ui-theme.css). Direction A's aurora
  // sky is not used; the glass shows the picture's own bright spots, planet and nebula through it.

  // ───────── Reduce transparency: frostier, darker glass (system switch) ─────────
  const syncTransparency = () => root.classList.toggle('g3n-rt', reduceTransparency.matches);
  syncTransparency();
  reduceTransparency.addEventListener?.('change', syncTransparency);

  // ───────── Footer (審查 01, 91): team name and version in one quiet line ─────────
  function footer() {
    if (document.querySelector('.g3-foot')) return;
    // The version is the release badge in the old header (v + 6 digits . 4 digits), or the newest changelog entry.
    const badge = [...document.querySelectorAll('#appHeader .font-mono')].map(e => e.textContent.trim()).find(t => /^v\d{6}\.\d{4}$/.test(t));
    const version = (badge || window.CHANGELOG?.[0]?.v || '').replace(/^v/i, '');
    const foot = document.createElement('footer');
    foot.className = 'g3-foot';
    foot.innerHTML = `<span>淡江航太系壘</span><button type="button" data-g3-changelog>版本 ${version}</button>`;
    foot.querySelector('button').addEventListener('click', () => window.uiNavigation?.openPage?.('Changelog') || window.switchMainTab?.('tabChangelog'));
    // After <main>, not inside it: pages built later by script are appended to <main> (ui-comfort.js keeps the old
    // weights line last there), so a line inside it could end up above a page's own content.
    const main = document.querySelector('#appWorkspace > main');
    if (main) main.after(foot); else document.body.append(foot);
  }

  // ───────── Glass weight (GLASS_RESEARCH S5): tall list cards are frosted, never refracted ─────────
  // A card taller than 1.4 screens is a list; refracting it costs a full-screen lens per frame on phones.
  function frost() {
    const limit = innerHeight * 1.4;
    document.querySelectorAll('main section:not(.grid), main section.grid > div').forEach(card => {
      if (!card.offsetParent) return;
      const tall = card.offsetHeight > limit;
      if (card.classList.contains('g3-frost') !== tall) card.classList.toggle('g3-frost', tall);
    });
  }

  // ───────── Capsules (PO-285): every pressable control in a page is a full capsule ─────────
  // A control counts when it draws a shape of its own (a fill, a frame or a shadow) and is control-sized (24–56 tall, under
  // 420 wide); plain text links and table rows stay as they are. The 場記 scorer is never touched. Reads first, then writes.
  function pills() {
    if (document.body.dataset.page === 'Scorebook') return;
    const seen = [...document.querySelectorAll('main :is(button, select, [role="button"], [role="tab"]):not([data-g3p])')]
      .filter(el => !el.closest('[data-sb-v2], svg, table'));
    const marks = seen.map(el => {
      if (!el.offsetParent) return null;
      const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      const shape = (c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent') || c.backgroundImage !== 'none'
        || parseFloat(c.borderTopWidth) > 0 && c.borderTopColor !== 'rgba(0, 0, 0, 0)' || c.boxShadow !== 'none';
      return r.height >= 24 && r.height <= 56 && r.width < 420 && shape ? 1 : 0;
    });
    seen.forEach((el, i) => { if (marks[i] === null) return; el.dataset.g3p = marks[i]; if (marks[i]) el.classList.add('g3-pill'); });
  }

  // ───────── Words on screen (審查 05, PO-264): every label reads in Chinese ─────────
  // The pages were built with English short forms (整體攻擊 (OPS)、AVG、GAME LOG …). The screen shows the Chinese name
  // only; the short form is dropped after a Chinese name and replaced where it stands alone. Inputs, scripts and
  // anything marked data-g3-raw keep their text. One pass per changed node; a replaced node is not visited again.
  const PHRASES = [
    [/TEAM GAME LOG/g, '全隊逐場紀錄'], [/GAME LOG H2H/g, '對戰紀錄'], [/GAME LOG/g, '逐場紀錄'], [/HEAD TO HEAD/g, '對戰'],
    [/PLAYER STUDIO/g, ''], [/ATTENDANCE/g, '出席'], [/GLOSSARY/g, '名詞'], [/CLOUD AUTO-SYNC/g, ''],
    [/RC\/3出局/g, '每 3 出局'], [/RC\/3/g, '每 3 出局估計得分'], [/壘打數\s*TB(?![A-Za-z])/g, '壘打數'],
    // WO-20 G3 (總監 12/19, PO-264): the rest of the Latin left on screen — 3D, axis letters, zoom, video spec, a file
    // name, a source title, placeholders written as n／N／x／X in the glossary, and the scorer's key that reads 失誤.
    [/3D\s?(?=[\u4e00-\u9fff])/g, '立體'], [/3D(?![A-Za-z])/g, '立體'], [/X 軸/g, '橫軸'], [/Y 軸/g, '縱軸'], [/(\d)x(?![A-Za-z0-9])/g, '$1 倍'],
    [/IG 限動/g, '限時動態'], [/(\d+)\s*fps/g, '每秒 $1 格'], [/含投手 P(?![A-Za-z])/g, '含投手'], [/data\/defense\.json/g, '守備資料檔'],
    [/參考 FanGraphs〈[^〉]*〉/g, '參考美國棒球數據網站的球探量表說明'], [/Wilson 區間/g, '威爾森區間'], [/Slowpitch\s*/g, '慢壘'],
    [/「E」鍵/g, '「失誤」鍵'], [/界外 n／揮空 n/g, '界外幾次／揮空幾次'], [/連續 N 人/g, '連續幾人'], [/（N＝\d+）/g, ''],
    [/保送 n 次/g, '保送幾次'], [/全隊第 n(?![A-Za-z])/g, '全隊第幾'], [/（n／(\d+) 打席）/g, '（已打幾席／$1 打席）'],
    [/落點 x /g, '落點橫向位置 '], [/約多 X 支/g, '約多幾支']
  ];
  // A short form in brackets after a name or a number: 「整體攻擊 (OPS)」→「整體攻擊」, 「.350 (AVG)」→「.350」.
  const BRACKETED = /\s*[（(]\s*[A-Za-z][A-Za-z0-9+%/\-–.,·・ ]*[)）]/g;
  // …and inside a Chinese bracket: 「（不保送比例，ZCR）」→「（不保送比例）」, 「(FKR，只描述…」→「(只描述…」.
  const TAIL = /[，,、]\s*[A-Za-z][A-Za-z0-9%/+]*\s*(?=[)）])/g;
  const HEAD = /([（(])\s*[A-Za-z][A-Za-z0-9%/+]*\s*[，,]\s*/g;
  // A label written only in capital English (LEADERBOARD, PITCHER ROSTER & METRICS) is decoration: it is taken away.
  const CAPS = /^[A-Z][A-Z0-9 &·/\-]{3,}$/;
  const WORDS = {
    'OPS+': '攻擊指數', 'wOBA+': '綜合打擊指數', 'wRC+': '得分創造指數', 'BB%': '保送率', 'K%': '三振率',
    OPS: '整體攻擊', wOBA: '加權上壘率', AVG: '打擊率', OBP: '上壘率', SLG: '長打率', ISO: '長打力', BABIP: '場內安打率',
    RC: '預估創造得分', BB: '保送', SO: '三振', HR: '全壘打', RBI: '打點', PA: '打席', AB: '打數', SF: '高飛犧牲打', SH: '犧牲短打',
    'GO%': '滾地出局比例', 'GO/AO': '滾飛比', DP: '雙殺', MVP: '最有價值球員', MLB: '美國職棒', XBH: '長打',
    DH: '指定打擊', ERA: '自責分率', WHIP: '每局被上壘', IP: '局數', FIP: '獨立防禦率', H2H: '對戰',
    '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外野', CF: '中外野', RF: '右外野', vs: '對', VS: '對', K: '三振',
    // WO-20 G3 (PO-264): formula and changelog short forms
    '1H': '一安', '2H': '二安', '3H': '三安', GO: '滾地出局', FO: '飛球出局', AO: '飛球出局', TB: '壘打數', BF: '面對打者數',
    BIP: '打進場球數', SecA: '次級打擊率', ZCR: '控球', FKR: '界外三振占比', Outs: '出局數', PR: '隊內名次比例',
    'LD%': '平飛比例', 'GB%': '滾地比例', 'FB%': '高飛比例', 'PU%': '內野高飛比例', 'Pull%': '拉打比例', 'Center%': '中間比例',
    App: '應用程式', GitHub: '雲端倉庫', Android: '安卓手機', iPhone: '蘋果手機', iPad: '蘋果平板', Safari: '蘋果瀏覽器',
    'Oppo%': '推打比例', 'Contact%': '沒被三振的打數比例'
  };
  // In the glossary and the paper-record form a single letter inside a formula is a stat: 「H = 一安 + …」, 「R/3」.
  const GLOSS = {H: '安打', R: '失分', E: '失誤', P: '投手', C: '捕手'};
  const GLOSS_TOKEN = new RegExp('(^|[^A-Za-z0-9])(' + Object.keys(GLOSS).join('|') + ')(?![A-Za-z0-9])', 'g');
  const GLOSS_SCOPE = '#panelGlossary, #addLogForm';
  // Single letters only when they are the whole label (a table head 「R」, a key 「H」).
  const ALONE = {R: '得分', H: '安打', E: '失誤', C: '捕手', P: '投手'};
  const TOKEN = new RegExp('(^|[^A-Za-z0-9])(' + Object.keys(WORDS).sort((a, b) => b.length - a.length)
    .map(w => w.replace(/[+%]/g, '\\$&')).join('|') + ')(?![A-Za-z0-9])', 'g');
  // The live scorer ([data-sb-v2]) is left exactly as it is: its labels are the values the scorer records and taps on
  // (ui-v2-parity, ui-wo21a-scorer-parity guard them), and PO rules keep 場記 free of display-layer changes.
  const SKIP = 'script, style, textarea, input, code, pre, [data-g3-raw], [contenteditable="true"], [data-sb-v2]';
  // On 場記 and 打線 the codes are fielding positions (softball: SF 自由手, RC 右中外野), not a sacrifice fly or runs created.
  const POS = {SF: '自由手', RC: '右中外野', LC: '左中外野', EH: '指定打擊'};
  const OWN = {P: ['投手'], C: ['捕手'], '1B': ['一壘'], '2B': ['二壘'], '3B': ['三壘'], SS: ['游擊'], LF: ['左外野'], CF: ['中外野'], RF: ['右外野'],
    SF: ['自由手'], RC: ['右中外野'], LC: ['左中外野'], DH: ['指定打擊'], EH: ['指定打擊']};
  const POS_SCOPE = '#panelScorebook, #panelLineup, [data-lineup], .v2u-dh';
  function zh(text, pos, gloss) {
    if (!/[A-Za-z]/.test(text)) return text;
    const bare = text.trim();
    if (ALONE[bare]) return text.replace(bare, ALONE[bare]);
    let out = text;
    PHRASES.forEach(([re, to]) => { out = out.replace(re, to); });
    if (CAPS.test(out.trim()) && !WORDS[out.trim()]) return '';
    out = out.replace(BRACKETED, m => /\s[+\-−×÷*/]\s/.test(m) ? m : '') /* a formula's own brackets stay: 「(H + BB) × TB」 */.replace(TAIL, '').replace(HEAD, '$1');
    // 「SS 游擊」: a code followed by its own Chinese name keeps only the name
    // (only when the Chinese that follows is that code's own name: 「DH 制」 keeps its code and becomes 「指定打擊制」)
    out = out.replace(/(^|[^A-Za-z0-9])(P|C|1B|2B|3B|SS|LF|CF|RF|SF|RC|LC|DH|EH)\s+(?=[\u3400-\u9fff])/g, (m, lead, code, at, str) =>
      (OWN[code] || []).some(n => str.startsWith(n, at + m.length)) ? lead : m);
    out = out.replace(TOKEN, (m, lead, word) => lead + ((pos && POS[word]) || WORDS[word]));
    if (gloss) out = out.replace(GLOSS_TOKEN, (m, lead, word) => lead + GLOSS[word]);
    // a translated code that was spaced off from the Chinese after it joins it: 「指定打擊 制」→「指定打擊制」
    Object.values(WORDS).concat(Object.values(POS)).forEach(w => { if (out.includes(w + ' ')) out = out.split(w + ' ').map((part, i, all) => i < all.length - 1 && /^[\u3400-\u9fff]/.test(all[i + 1]) ? part + w : part + (i < all.length - 1 ? w + ' ' : '')).join(''); });
    return out.replace(/([\u3400-\u9fff]{2,5})\s+\1(?![\u3400-\u9fff])/g, '$1');
  }
  function words(scope) {
    if (!scope || scope.nodeType !== 1 || scope.closest?.(SKIP)) return;
    // WO-20 G3 (PO-264): the glossary's 「英文：」 and 「縮寫：」 lines only spell the English; they are not shown.
    scope.querySelectorAll?.('.fl-more-body > p > span.text-slate-400:first-child').forEach(k => {
      if (/^(英文|縮寫)：$/.test(k.textContent.trim())) k.parentElement.hidden = true;
    });
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement && !n.parentElement.closest(SKIP) && /[A-Za-z]/.test(n.nodeValue)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    });
    const change = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const to = zh(n.nodeValue, Boolean(n.parentElement.closest(POS_SCOPE)), Boolean(n.parentElement.closest(GLOSS_SCOPE)));
      if (to !== n.nodeValue) change.push([n, to]);
    }
    change.forEach(([n, to]) => {
      n.nodeValue = to;
      // a pill that held only an English label goes away with it
      const box = n.parentElement;
      if (!to.trim() && box && !box.textContent.trim() && !box.querySelector('img, svg, canvas, input, button')) box.hidden = true;
    });
  }
  const pendingWords = new Set();
  let wordsQueued = false;
  function queueWords(node) {
    pendingWords.add(node);
    if (wordsQueued) return;
    wordsQueued = true;
    requestAnimationFrame(() => {
      wordsQueued = false;
      const list = [...pendingWords]; pendingWords.clear();
      list.forEach(n => words(n.nodeType === 3 ? n.parentElement : n));
    });
  }
  let cardsLater = 0; // cards built later by a page's script join the canvas list (debounced)
  new MutationObserver(list => {
    let added = false;
    list.forEach(m => {
      if (m.type === 'characterData') queueWords(m.target);
      else m.addedNodes.forEach(n => { queueWords(n); if (n.nodeType === 1 && n.tagName !== 'CANVAS') added = true; });
    });
    if (added) { clearTimeout(cardsLater); cardsLater = setTimeout(() => { barBands(); if (GL.on) { frost(); glCards(); glKick(300); } }, 120); }
  }).observe(document.body, {childList: true, subtree: true, characterData: true});
  // PO-288: the bars' edge band (glass-css.css .g-band) needs its own layer — the bars' ::before / ::after already carry
  // labels and the sliding thumb — so each bar gets one empty, hidden span (CSS: .g3-band). Only the band's sheen is in it:
  // the bend itself is the lens (Chromium) or the canvas (sidebar / resting top bar elsewhere).
  const BAR_SEL = '#mainNavigation, .ui-mobile-nav, #appHeader, .fl-subnav, .ui-section-bar';
  function barBands() {
    if (document.body.dataset.page === 'Scorebook') return;
    document.querySelectorAll(BAR_SEL).forEach(b => {
      if (b.querySelector(':scope > .g3-band')) return;
      const s = document.createElement('span'); s.className = 'g3-band'; s.setAttribute('aria-hidden', 'true'); b.append(s);
    });
  }
  barBands();
  window.g3Words = {zh, words};

  // ───────── Card glass (GLASS_RESEARCH S5, glass-samples/s5-hybrid.html; 總監 12/19 confirmed as current) ─────────
  // One fixed WebGL canvas sits between the page's scene picture (body::before, ui-theme.css) and the page. For every
  // top-level card on screen (at most 24) it draws only the card's edge band: the scene bent inward, a 1.6 px colour split
  // and a soft light from the top left. The card's own dim layer stays in CSS (ui-night.css), so it scrolls natively with
  // the text and the flat clear centre needs no drawing (research §7-1: the canvas may trail scrolling by one frame;
  // the centre cannot show it). Off — the cards fall back to S1 (pure CSS, ui-night.css) — with no WebGL, a lost
  // context, no scene picture (home, 場記), "reduce transparency" or "increase contrast".
  const CARD_SEL = 'main section:not(.grid), main section.grid > div, #teamSummaryCards > div';
  const contrastMore = window.matchMedia('(prefers-contrast: more)');
  const GL = {cv: null, gl: null, prog: null, u: null, tex: null, scene: '', img: null, cards: [], on: false, lost: false, until: 0, raf: 0};
  const MAXN = 24;
  const shapeN = window.CSS?.supports?.('corner-shape', 'superellipse(1.5)') ? Math.pow(2, 1.5) : 2; // superellipse(K): |x|^(2^K)
  function glInit() {
    const cv = document.createElement('canvas');
    cv.className = 'g3-gl-canvas'; cv.setAttribute('aria-hidden', 'true');
    // ?pdb=1 keeps the drawing buffer so WebKit screenshots can capture the canvas (research §7-7); off for visitors
    const gl = cv.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: /[?&]pdb=1/.test(location.search)});
    if (!gl) return false;
    const vs = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
    const fs = `precision highp float;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uDpr; uniform vec4 uXf; uniform float uAlpha; uniform float uN2;
uniform vec4 uRect[${MAXN}]; uniform float uRad[${MAXN}]; uniform int uN;
vec3 sc(vec2 p){ vec2 q = (p - uXf.xy) / uXf.z; return texture2D(uTex, clamp(q / uRes, 0., 1.)).rgb; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y*uDpr - gl_FragCoord.y)/uDpr;
  vec4 outc = vec4(0.);
  for (int i = 0; i < ${MAXN}; i++) {
    if (i >= uN) break;
    vec4 r = uRect[i]; float rad = uRad[i];
    vec2 hw = r.zw*.5, c = r.xy + hw, q = abs(p - c) - (hw - rad);
    vec2 qp = max(q, 0.);
    float len = pow(pow(qp.x, uN2) + pow(qp.y, uN2), 1./uN2);
    float sd = len + min(max(q.x, q.y), 0.) - rad;
    if (sd < 0.) {
      vec2 g2 = vec2(pow(qp.x, uN2 - 1.), pow(qp.y, uN2 - 1.));
      vec2 n = (q.x > 0. && q.y > 0.) ? normalize(g2)*sign(p - c) : (q.x > q.y ? vec2(sign(p.x - c.x), 0.) : vec2(0., sign(p.y - c.y)));
      // PO-288: a 40 px band (was 28) that bends harder and splits colour more, iOS 26 style; the centre stays flat and clear
      float bezel = min(min(rad*.9 + 8., 40.), min(hw.x, hw.y));
      float t = clamp(-sd/bezel, 0., 1.);
      float m = pow(1. - t, 3.) * clamp(t*10., 0., 1.);
      float a = clamp(m*4., 0., 1.) * clamp(-sd, 0., 1.) * uAlpha;
      if (a > 0.) {
        float S = min(64., bezel*1.55);
        vec2 pc = p - n*m*S;
        float ca = 3.2*m;
        vec3 g = vec3(sc(pc - n*ca).r, sc(pc).g, sc(pc + n*ca).b); // PO-289: no blur in the band
        float l = dot(g, vec3(.2126, .7152, .0722));
        g = mix(vec3(l), g, 1. + .55*a) * (1. - .05*a);
        vec2 L = normalize(vec2(-.55, -.85));
        g += vec3(1.) * m * .06 * max(0., dot(n, L)); // template .10; on this dark sky .10 read as grey haze
        outc = vec4(g*a, a);
      }
      break;
    }
  }
  gl_FragColor = outc;
}`;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    try {
      const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
      gl.useProgram(pr);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const aLoc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(aLoc); gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);
      const U = n => gl.getUniformLocation(pr, n);
      GL.u = {res: U('uRes'), dpr: U('uDpr'), xf: U('uXf'), alpha: U('uAlpha'), n2: U('uN2'), rect: U('uRect'), rad: U('uRad'), n: U('uN')};
      GL.tex = gl.createTexture();
    } catch (e) { return false; }
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); GL.lost = true; glOff(); });
    cv.addEventListener('webglcontextrestored', () => { GL.lost = false; GL.cv.remove(); GL.cv = null; GL.scene = ''; glSync(); });
    GL.cv = cv; GL.gl = gl;
    document.body.append(cv);
    return true;
  }
  const sceneStyle = () => getComputedStyle(document.body, '::before');
  function glWanted() {
    if (GL.lost || reduceTransparency.matches || root.classList.contains('g3n-rt') || contrastMore.matches || document.body.classList.contains('v2-hc')) return '';
    const page = document.body.dataset.page;
    if (!page || page === 'Scorebook' || page === 'Home') return '';
    const m = /url\(["']?([^"')]+)["']?\)/.exec(sceneStyle().backgroundImage || '');
    return m ? m[1] : '';
  }
  // DOMTokenList writes the attribute even when nothing changes, which would wake the class observer below: flip only on change.
  const glClass = on => { if (root.classList.contains('g3-gl') !== on) root.classList.toggle('g3-gl', on); };
  function glOff() {
    GL.on = false; glClass(false);
    document.querySelectorAll('.g3-gl-card').forEach(c => c.classList.remove('g3-gl-card'));
    if (GL.cv) GL.cv.style.display = 'none';
  }
  // The scene as the page paints it (cover, centred) with its veil (the first gradient of body::before), at screen size.
  function glTexture(url) {
    const im = new Image();
    im.onload = () => {
      if (glWanted() !== url) return;
      const W = innerWidth, H = innerHeight, k = Math.min(2, devicePixelRatio || 1);
      const c2 = document.createElement('canvas'); c2.width = Math.round(W * k); c2.height = Math.round(H * k);
      const x = c2.getContext('2d'); x.scale(k, k);
      const s = Math.max(W / im.naturalWidth, H / im.naturalHeight), iw = im.naturalWidth * s, ih = im.naturalHeight * s;
      x.fillStyle = '#0a0b0e'; x.fillRect(0, 0, W, H); x.drawImage(im, (W - iw) / 2, (H - ih) / 2, iw, ih);
      const veil = /^linear-gradient\(([^]*?)\)\s*,\s*url/.exec(sceneStyle().backgroundImage || '');
      if (veil) {
        const stops = [...veil[1].matchAll(/(rgba?\([^)]*\))\s*([\d.]+%)?/g)];
        if (stops.length > 1) {
          const g = x.createLinearGradient(0, 0, 0, H);
          stops.forEach((st, i) => g.addColorStop(Math.min(1, st[2] ? parseFloat(st[2]) / 100 : i / (stops.length - 1)), st[1]));
          x.fillStyle = g; x.fillRect(0, 0, W, H);
        }
      }
      const gl = GL.gl; gl.bindTexture(gl.TEXTURE_2D, GL.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c2);
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
      GL.img = {w: W, h: H}; GL.on = true; glClass(true); GL.cv.style.display = '';
      glCards(); glKick(700);
    };
    im.src = url;
  }
  // Top-level cards only (a card inside a card keeps S1: the canvas can only bend the scene, research §7-2); tall list
  // cards (.g3-frost) stay frosted.
  function glCards() {
    if (!GL.on) return;
    const all = [...document.querySelectorAll(CARD_SEL)];
    const set = new Set(all);
    // the number tiles stay S1 with an 8 px band (glass-css.css .tile): a bent band would cover half a small tile
    // PO-289: tall list cards (.g3-frost) no longer keep a frosted S1 layer, so they get the bent band too
    GL.cards = all.filter(el => !(el.parentElement && el.parentElement.id === 'teamSummaryCards') && !(el.parentElement && el.parentElement.closest(CARD_SEL) && set.has(el.parentElement.closest(CARD_SEL))));
    document.querySelectorAll('.g3-gl-card').forEach(c => { if (!GL.cards.includes(c)) c.classList.remove('g3-gl-card'); });
    GL.cards.forEach(c => { if (!c.classList.contains('g3-gl-card')) c.classList.add('g3-gl-card'); });
  }
  // PO-288 (iPhone / Safari, any browser without the SVG lens): a bar whose backdrop is only the scene — the sidebar, and
  // the top bar while the page is at the top — gets its bent edge from the same canvas. Bars over scrolling content (tab
  // bar, segmented bars, the top bar once scrolled) stay pure CSS; the drawer sits over the page and is left out.
  const sidebarMode = window.matchMedia('(min-width: 1280px) and (hover: hover) and (pointer: fine)');
  function glBars() {
    const out = [];
    const nav = document.getElementById('mainNavigation'), top = document.getElementById('appHeader');
    if (nav && sidebarMode.matches && !nav.classList.contains('fl-lens-on')) out.push(nav);
    if (top && scrollY <= 2 && !top.classList.contains('fl-lens-on') && !top.classList.contains('fl-bar-clear')) out.push(top);
    return out;
  }
  const rects = new Float32Array(MAXN * 4), rads = new Float32Array(MAXN);
  function glDraw() {
    GL.raf = 0;
    if (!GL.on || !GL.img || document.hidden) return;
    const gl = GL.gl, cv = GL.cv, W = innerWidth, H = innerHeight, k = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
    gl.viewport(0, 0, cv.width, cv.height);
    // The scene's own motion (ui-comfort.css: scroll drift translate + scale; the entry fade) is read back so the bent
    // band matches the picture under it.
    const st = sceneStyle();
    const tr = (st.translate && st.translate !== 'none' ? st.translate : '0 0').split(/\s+/).map(parseFloat);
    let sc = st.scale && st.scale !== 'none' ? parseFloat(st.scale) : 1, ex = 0, ey = 0;
    const mt = /matrix\(([^)]+)\)/.exec(st.transform || '');
    if (mt) { const v = mt[1].split(',').map(parseFloat); sc *= v[0]; ex = v[4]; ey = v[5]; }
    const tx = (tr[0] || 0) + ex, ty = (tr[1] || 0) + ey;
    // screen = centre + T + s·(scene − centre)  →  pass scene = (screen − off) / s with off = centre·(1 − s) + T
    gl.uniform4f(GL.u.xf, W / 2 * (1 - sc) + tx, H / 2 * (1 - sc) + ty, sc, 0);
    let n = 0;
    const list = GL.cards.concat(glBars());
    for (let i = 0; i < list.length && n < MAXN; i++) {
      const el = list[i], r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > H || r.width < 2 || r.height < 2) continue;
      rects.set([r.left, r.top, r.width, r.height], n * 4);
      rads[n] = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.width / 2, r.height / 2); n++;
    }
    gl.uniform2f(GL.u.res, W, H); gl.uniform1f(GL.u.dpr, k); gl.uniform1f(GL.u.n2, shapeN);
    gl.uniform1f(GL.u.alpha, Math.max(0, Math.min(1, parseFloat(st.opacity) || 0)));
    gl.uniform4fv(GL.u.rect, rects); gl.uniform1fv(GL.u.rad, rads); gl.uniform1i(GL.u.n, n);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (performance.now() < GL.until) GL.raf = requestAnimationFrame(glDraw);
  }
  // Draw now and keep drawing for `ms` (scrolling, a page's entry fade, a card opening).
  function glKick(ms = 250) {
    if (!GL.on) return;
    GL.until = Math.max(GL.until, performance.now() + ms);
    if (!GL.raf) GL.raf = requestAnimationFrame(glDraw);
  }
  function glSync() {
    const url = glWanted();
    if (!url) { glOff(); return; }
    if (!GL.cv && !glInit()) { GL.lost = true; glOff(); return; }
    if (url !== GL.scene || !GL.img || GL.img.w !== innerWidth || GL.img.h !== innerHeight) { GL.scene = url; GL.img = null; glTexture(url); return; }
    GL.on = true; glClass(true); GL.cv.style.display = '';
    glCards(); glKick(700);
  }
  addEventListener('scroll', () => glKick(), {passive: true});
  let glResize = 0;
  addEventListener('resize', () => { clearTimeout(glResize); glResize = setTimeout(glSync, 150); glKick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) glKick(); });
  document.addEventListener('toggle', () => { glCards(); glKick(400); }, true);
  [reduceTransparency, contrastMore].forEach(q => q.addEventListener?.('change', glSync));
  // the site's own 減少透明度 switch (g3n-rt) and high contrast turn the canvas off; only those changes matter here
  let glRt = root.classList.contains('g3n-rt');
  new MutationObserver(() => { const rt = root.classList.contains('g3n-rt'); if (rt !== glRt) { glRt = rt; glSync(); } }).observe(root, {attributes: true, attributeFilter: ['class']});
  window.g3Glass = {sync: glSync, kick: glKick, state: () => ({on: GL.on, cards: GL.cards.length, lost: GL.lost})};

  let queued = false;
  function pass() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; footer(); frost(); pills(); words(document.body); glSync(); });
  }
  new MutationObserver(pass).observe(document.body, {attributes: true, attributeFilter: ['data-page']});
  const ready = () => { pass(); setTimeout(pass, 600); setTimeout(pass, 2000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  addEventListener('load', pass);
  if (reduceMotion.matches) root.classList.add('g3n-still');
})();
