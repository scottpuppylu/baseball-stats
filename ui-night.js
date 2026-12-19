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
    [/RC\/3/g, '每三出局得分創造']
  ];
  // A short form in brackets after a name or a number: 「整體攻擊 (OPS)」→「整體攻擊」, 「.350 (AVG)」→「.350」.
  const BRACKETED = /\s*[（(]\s*[A-Za-z][A-Za-z0-9+%/\-–.,·・ ]*[)）]/g;
  // …and inside a Chinese bracket: 「（不保送比例，ZCR）」→「（不保送比例）」, 「(FKR，只描述…」→「(只描述…」.
  const TAIL = /[，,、]\s*[A-Za-z][A-Za-z0-9%/+]*\s*(?=[)）])/g;
  const HEAD = /([（(])\s*[A-Za-z][A-Za-z0-9%/+]*\s*[，,]\s*/g;
  // A label written only in capital English (LEADERBOARD, PITCHER ROSTER & METRICS) is decoration: it is taken away.
  const CAPS = /^[A-Z][A-Z0-9 &·/\-]{3,}$/;
  const WORDS = {
    'OPS+': '攻擊指數', 'wOBA+': '加權攻擊指數', 'wRC+': '得分創造指數', 'BB%': '保送率', 'K%': '三振率',
    OPS: '整體攻擊', wOBA: '加權上壘率', AVG: '打擊率', OBP: '上壘率', SLG: '長打率', ISO: '長打力', BABIP: '場內安打率',
    RC: '得分創造', BB: '保送', SO: '三振', HR: '全壘打', RBI: '打點', PA: '打席', AB: '打數', SF: '高飛犧牲打', SH: '犧牲短打',
    'GO%': '滾地出局比例', 'GO/AO': '滾飛比', DP: '雙殺', MVP: '最有價值球員', MLB: '美國職棒', XBH: '長打',
    DH: '指定打擊', ERA: '自責分率', WHIP: '每局被上壘', IP: '局數', FIP: '獨立防禦率', H2H: '對戰',
    '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外野', CF: '中外野', RF: '右外野', vs: '對', VS: '對', K: '三振'
  };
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
  function zh(text, pos) {
    if (!/[A-Za-z]/.test(text)) return text;
    const bare = text.trim();
    if (ALONE[bare]) return text.replace(bare, ALONE[bare]);
    let out = text;
    PHRASES.forEach(([re, to]) => { out = out.replace(re, to); });
    if (CAPS.test(out.trim()) && !WORDS[out.trim()]) return '';
    out = out.replace(BRACKETED, '').replace(TAIL, '').replace(HEAD, '$1');
    // 「SS 游擊」: a code followed by its own Chinese name keeps only the name
    // (only when the Chinese that follows is that code's own name: 「DH 制」 keeps its code and becomes 「指定打擊制」)
    out = out.replace(/(^|[^A-Za-z0-9])(P|C|1B|2B|3B|SS|LF|CF|RF|SF|RC|LC|DH|EH)\s+(?=[\u3400-\u9fff])/g, (m, lead, code, at, str) =>
      (OWN[code] || []).some(n => str.startsWith(n, at + m.length)) ? lead : m);
    out = out.replace(TOKEN, (m, lead, word) => lead + ((pos && POS[word]) || WORDS[word]));
    // a translated code that was spaced off from the Chinese after it joins it: 「指定打擊 制」→「指定打擊制」
    Object.values(WORDS).concat(Object.values(POS)).forEach(w => { if (out.includes(w + ' ')) out = out.split(w + ' ').map((part, i, all) => i < all.length - 1 && /^[\u3400-\u9fff]/.test(all[i + 1]) ? part + w : part + (i < all.length - 1 ? w + ' ' : '')).join(''); });
    return out.replace(/([\u3400-\u9fff]{2,5})\s+\1(?![\u3400-\u9fff])/g, '$1');
  }
  function words(scope) {
    if (!scope || scope.nodeType !== 1 || scope.closest?.(SKIP)) return;
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement && !n.parentElement.closest(SKIP) && /[A-Za-z]/.test(n.nodeValue)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    });
    const change = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const to = zh(n.nodeValue, Boolean(n.parentElement.closest(POS_SCOPE)));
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
  new MutationObserver(list => list.forEach(m => {
    if (m.type === 'characterData') queueWords(m.target);
    else m.addedNodes.forEach(n => queueWords(n));
  })).observe(document.body, {childList: true, subtree: true, characterData: true});
  window.g3Words = {zh, words};

  let queued = false;
  function pass() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; footer(); frost(); pills(); words(document.body); });
  }
  new MutationObserver(pass).observe(document.body, {attributes: true, attributeFilter: ['data-page']});
  const ready = () => { pass(); setTimeout(pass, 600); setTimeout(pass, 2000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  addEventListener('load', pass);
  if (reduceMotion.matches) root.classList.add('g3n-still');
})();
