// WO-20 G3 (PO-260/261, PO-266/267/268): the parts of the shared upgrade that need script — the one-line footer (審查 01,
// 91), Chinese labels on screen (審查 05), the reduce-transparency switch and the frosted-glass mark on tall list cards
// (GLASS_RESEARCH S5). The site's own design stays (PO-268); this file only answers listed problems.
(function () {
  'use strict';
  const root = document.documentElement;
  // PO 2026-12-20: Windows Chrome reports 減少透明度 whenever the Windows 透明效果 display switch is off (a look setting,
  // not an accessibility choice), which opened the site on the solid fallback. Only Apple systems follow that query.
  const winOS = /Windows/i.test(navigator.userAgent);
  root.classList.toggle('fl-os-win', winOS);
  if (!root.classList.contains('g3n')) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduceTransparency = window.matchMedia('(prefers-reduced-transparency: reduce)');

  // PO-266: the site keeps its own night sky (the per-page star and planet pictures, ui-theme.css). Direction A's aurora
  // sky is not used; the glass shows the picture's own bright spots, planet and nebula through it.

  // ───────── Reduce transparency: frostier, darker glass (system switch) ─────────
  const rtOn = () => !winOS && reduceTransparency.matches;
  const syncTransparency = () => root.classList.toggle('g3n-rt', rtOn());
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
      .filter(el => !el.closest('[data-sb-v2], svg, table, .fl-bare-x, .v2r-qx, .fl-point-close'));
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
    [/落點 x /g, '落點橫向位置 '], [/約多 X 支/g, '約多幾支'],
    // the version history (changelog.js) names tools, fonts and file types: said in plain Chinese on screen
    [/Ctrl\s*[＋+]\s*K/g, '快捷鍵'], [/SF Pro/g, '蘋果系統字'], [/Inter(?=\s*[＋+])/g, '無襯線西文字'], [/Source Serif 4\s*/g, ''],
    [/思源宋體 Black/g, '思源宋體特粗'], [/\s*[（(]R\/3出局[)）]/g, ''],
    [/「Flight」/g, '「飛行」'], [/(\d+)\s*px/g, '$1 像素']
  ];
  // A short form in brackets after a name or a number: 「整體攻擊 (OPS)」→「整體攻擊」, 「.350 (AVG)」→「.350」.
  const BRACKETED = /\s*[（(]\s*[A-Za-z][A-Za-z0-9+%/\-–.,·・ ]*[)）]/g;
  // …and inside a Chinese bracket: 「（不保送比例，ZCR）」→「（不保送比例）」, 「(FKR，只描述…」→「(只描述…」.
  const TAIL = /[，,、]\s*[A-Za-z][A-Za-z0-9%/+]*\s*(?=[)）])/g;
  const HEAD = /([（(])\s*[A-Za-z][A-Za-z0-9%/+]*\s*[，,]\s*/g;
  // A label written only in capital English (LEADERBOARD, PITCHER ROSTER & METRICS) is decoration: it is taken away.
  const CAPS = /^[A-Z][A-Z0-9 &·/\-]{3,}$/;
  const WORDS = {
    // (G3 round 2, 總監 on PO-292: OPS, OPS+, wOBA+, wRC+, ISO, BABIP, WHIP and FIP are shown as their codes — see CODES below.)
    'BB%': '保送率', 'K%': '三振率',
    wOBA: '加權上壘率', AVG: '打擊率', OBP: '上壘率', SLG: '長打率',
    RC: '預估創造得分', BB: '保送', SO: '三振', HR: '全壘打', RBI: '打點', PA: '打席', AB: '打數', SF: '高飛犧牲打', SH: '犧牲短打',
    'GO%': '滾地出局比例', 'GO/AO': '滾飛比', DP: '雙殺', MVP: '最有價值球員', MLB: '美國職棒', XBH: '長打',
    DH: '指定打擊', ERA: '自責分率', IP: '局數', H2H: '對戰',
    '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外野', CF: '中外野', RF: '右外野', K: '三振',
    // WO-20 G3 (PO-264): formula and changelog short forms
    '1H': '一安', '2H': '二安', '3H': '三安', GO: '滾地出局', FO: '飛球出局', AO: '飛球出局', TB: '壘打數', BF: '面對打者數',
    BIP: '打進場球數', SecA: '次級打擊率', ZCR: '控球', FKR: '界外三振占比', Outs: '出局數', PR: '隊內名次比例',
    'LD%': '平飛比例', 'GB%': '滾地比例', 'FB%': '高飛比例', 'PU%': '內野高飛比例', 'Pull%': '拉打比例', 'Center%': '中間比例',
    App: '應用程式', GitHub: '雲端倉庫', Android: '安卓手機', iPhone: '蘋果手機', iPad: '蘋果平板', Safari: '蘋果瀏覽器',
    'Oppo%': '推打比例', 'Contact%': '沒被三振的打數比例',
    // (Retired metrics are written in Chinese in changelog.js itself: wo24-spec item 7 keeps their names out of page code.)
    'Out%': '出局率',
    LO: '平飛出局', Statcast: '擊球追蹤', IG: '社群', AE: '航太', Apple: '蘋果', Mac: '蘋果電腦', iOS: '蘋果系統', Chrome: '谷歌瀏覽器',
    IndexedDB: '瀏覽器資料庫', CSV: '試算表檔', PNG: '圖檔', CPU: '處理器', Tailwind: '樣式框架'
  };
  // In the glossary and the paper-record form a single letter inside a formula is a stat: 「H = 一安 + …」, 「R/3」.
  const GLOSS = {H: '安打', R: '失分', E: '失誤', P: '投手', C: '捕手'};
  const GLOSS_TOKEN = new RegExp('(^|[^A-Za-z0-9])(' + Object.keys(GLOSS).join('|') + ')(?![A-Za-z0-9])', 'g');
  const GLOSS_SCOPE = '#panelGlossary, #addLogForm';
  // Single letters only when they are the whole label (a table head 「R」, a key 「H」).
  const ALONE = {R: '得分', H: '安打', E: '失誤', C: '捕手', P: '投手'};
  const TOKEN = new RegExp('(^|[^A-Za-z0-9])(' + Object.keys(WORDS).sort((a, b) => b.length - a.length)
    .map(w => w.replace(/[+%]/g, '\\$&')).join('|') + ')(?![A-Za-z0-9])', 'g');
  // The live scorer ([data-sb-v2]) and the review's record form (.v2r-pa-form, the same scorebook-input.js keypad and
  // field) are left exactly as they are: their labels are the values the scorer records and taps on (ui-v2-parity,
  // ui-wo21a-scorer-parity, ui-wo21a-review-input guard them), and PO rules keep 場記 free of display-layer changes.
  const SKIP = 'script, style, textarea, input, code, pre, [data-g3-raw], [contenteditable="true"], [data-sb-v2], .v2r-pa-form';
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
    if (CAPS.test(out.trim()) && !WORDS[out.trim()] && !/^(BABIP|WHIP)$/.test(out.trim())) return ''; // a kept code is not decoration
    out = out.replace(BRACKETED, m => /\s[+\-−×÷*/]\s/.test(m) ? m : '') /* a formula's own brackets stay: 「(H + BB) × TB」 */.replace(TAIL, '').replace(HEAD, '$1');
    // 「SS 游擊」: a code followed by its own Chinese name keeps only the name
    // (only when the Chinese that follows is that code's own name: 「DH 制」 keeps its code and becomes 「指定打擊制」)
    out = out.replace(/(^|[^A-Za-z0-9])(P|C|1B|2B|3B|SS|LF|CF|RF|SF|RC|LC|DH|EH)\s+(?=[\u3400-\u9fff])/g, (m, lead, code, at, str) =>
      (OWN[code] || []).some(n => str.startsWith(n, at + m.length)) ? lead : m);
    out = out.replace(TOKEN, (m, lead, word) => lead + ((pos && POS[word]) || WORDS[word]));
    if (gloss) out = out.replace(GLOSS_TOKEN, (m, lead, word) => lead + GLOSS[word]);
    // a translated code that was spaced off from the Chinese after it joins it: 「指定打擊 制」→「指定打擊制」
    Object.values(WORDS).concat(Object.values(POS)).forEach(w => { if (out.includes(w + ' ')) out = out.split(w + ' ').map((part, i, all) => i < all.length - 1 && /^[\u3400-\u9fff]/.test(all[i + 1]) ? part + w : part + (i < all.length - 1 ? w + ' ' : '')).join(''); });
    // G3 round 2 (G3_VERIFY 9): a code dropped from between two Chinese words leaves its space (「不選 MVP」→「不選 最有價值球員」,
    // 「打席 (PA) 與 打數」→「打席 與 打數」); Chinese words do not take a space between them.
    return out.replace(/([\u3400-\u9fff]{2,5})\s+\1(?![\u3400-\u9fff])/g, '$1').replace(/([\u3400-\u9fff])[ \u00a0]+(?=[\u3400-\u9fff])/g, '$1');
  }
  // WO-20 G3 round 2 (總監 on PO-292, 12/19): the advanced numbers keep their codes on screen — teammates know 「OPS」, not a
  // made-up Chinese name. The page scripts write the Chinese names; this layer shows the code instead, and every code becomes
  // a tap target whose detail starts with the Chinese name (ui-comfort.js [data-touch-detail]). Common names with an everyday
  // Chinese word (打擊率, 上壘率, 長打率, 保送率, 三振率, 自責分率, counts) stay Chinese. The glossary and the detail layer itself
  // keep the Chinese names (the detail's first line is the name). One name per place: 「OPS（整體攻擊）」 never appears.
  const CODES = [['綜合打擊指數', 'wOBA+'], ['得分創造指數', 'wRC+'], ['攻擊指數', 'OPS+'], ['整體攻擊(?![力])', 'OPS'], ['長打力', 'ISO'],
    ['每局被上壘', 'WHIP'], ['獨立防禦率', 'FIP']];
  // PO-314 (12/24): 場內安打率 shows its Chinese name everywhere (it was the code BABIP).
  const CODE_DETAIL = {
    'OPS': '整體攻擊：上壘率＋長打率', 'OPS+': '攻擊指數：自己的 OPS ÷ 全隊 OPS × 100，100＝隊平均',
    'wOBA+': '綜合打擊指數：自己的加權上壘率 ÷ 全隊加權上壘率 × 100，100＝隊平均', 'wRC+': '得分創造指數',
    'ISO': '長打力：長打率 − 打擊率', 'BABIP': '場內安打率：打進場內的球（不含全壘打）變安打的比例',
    'WHIP': '每局被上壘：每局被打安打加保送的人數', 'FIP': '獨立防禦率：只看全壘打、保送、三振'
  };
  const CODE_NAME_RE = new RegExp(CODES.map(c => c[0]).join('|'));
  const CODE_RE = /(^|[^A-Za-z0-9])(wOBA\+|wRC\+|OPS\+|OPS|ISO|BABIP|WHIP|FIP)(?![A-Za-z0-9+])/g;
  const CODE_KEEP_ZH = '#panelGlossary, .ui-touch-detail, [data-g3-zh]';
  const CODE_NO_TAP = 'option, select, svg, button, summary, a, label, [data-touch-detail], [data-record-player], abbr.g3-code, title';
  function codes(text) {
    let out = text;
    CODES.forEach(([zhName, code]) => { out = out.replace(new RegExp(zhName, 'g'), code); });
    if (out === text) return text;
    out = out.replace(/([\u3400-\u9fff])(wOBA\+|wRC\+|OPS\+|OPS|ISO|BABIP|WHIP|FIP)/g, '$1 $2')
      .replace(/(wOBA\+|wRC\+|OPS\+|OPS|ISO|BABIP|WHIP|FIP)(?=[\u3400-\u9fff])/g, '$1 ')
      .replace(/(wOBA\+|wRC\+|OPS\+|OPS|ISO|BABIP|WHIP|FIP)\s*[（(]\s*\1\s*[)）]/g, '$1')
      .replace(/(wOBA\+|wRC\+|OPS\+|OPS|ISO|BABIP|WHIP|FIP) \1(?![A-Za-z0-9+])/g, '$1');
    return out;
  }
  // The tap layer uses the page's codes too; the first of each keeps its Chinese name in brackets: 「OPS+（攻擊指數）194」.
  window.g3Detail = text => {
    let out = String(text || '');
    const names = [];
    CODES.forEach(([zhName, code]) => {
      if (code === 'wRC+') return;
      let first = true;
      out = out.replace(new RegExp(`${zhName}(?:\\s*[（(]${code.replace('+', '\\+')}[)）])?`, 'g'), m => {
        if (!first) return code;
        first = false; names.push(`${code}（${m.replace(/\s*[（(].*$/, '')}）`);
        return `\u0001${names.length - 1}\u0002`;
      });
    });
    return out.replace(/\u0001(\d+)\u0002/g, (m, i) => names[i]).replace(/([\u3400-\u9fff])(?=(?:wOBA|OPS|ISO|WHIP|FIP))/g, '$1 ').replace(/(OPS|ISO|WHIP|FIP|\+)(?=[\u3400-\u9fff])/g, '$1 ');
  };
  window.g3Codes = codes; // canvas labels (radar axes) are drawn by the page script, not text nodes
  function codeTaps(scope) {
    if (!scope || scope.nodeType !== 1 || scope.closest?.(SKIP) || scope.closest?.(CODE_KEEP_ZH) || scope.closest?.(CODE_NO_TAP)) return;
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: n => { const el = n.parentElement; CODE_RE.lastIndex = 0;
        return el && CODE_RE.test(n.nodeValue) && !el.closest(SKIP) && !el.closest(CODE_KEEP_ZH) && !el.closest(CODE_NO_TAP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
    });
    const list = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) list.push(n);
    list.forEach(n => {
      const frag = document.createDocumentFragment(); let last = 0; const v = n.nodeValue;
      v.replace(CODE_RE, (m, lead, code, at) => {
        const start = at + lead.length;
        frag.append(v.slice(last, start));
        const tag = document.createElement('abbr');
        tag.className = 'g3-code'; tag.textContent = code; tag.tabIndex = 0; tag.setAttribute('role', 'button');
        tag.dataset.touchDetail = CODE_DETAIL[code]; tag.dataset.touchDetailLabel = '關閉說明';
        frag.append(tag); last = start + code.length; return m;
      });
      frag.append(v.slice(last));
      n.replaceWith(frag);
    });
  }
  // G3 round 2 (G3_VERIFY 7): a few phrases read wrong when a line ends inside them (「打擊／率」「滿 20 打席才／列入」
  // 「名次／先不排」「4 項已／下架」「估計得／分指數」); each is wrapped whole in a no-break span. The text stays the same.
  const KEEP_RE = /估計得分指數|估計得分|打席才列入|名次先不排|項已下架|得分指數|打擊率|上壘率|長打率|打席數|清空選取/g;
  function keepTogether(scope) {
    if (!scope || scope.nodeType !== 1 || scope.closest?.(SKIP)) return;
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: n => { const el = n.parentElement; KEEP_RE.lastIndex = 0;
        return el && n.nodeValue.length > 3 && KEEP_RE.test(n.nodeValue) && !el.closest(SKIP) && !el.closest('.ui-nobr, .g3-keep, abbr, svg, option, select, title') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
    });
    const list = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) list.push(n);
    list.forEach(n => {
      const frag = document.createDocumentFragment(); let last = 0; const v = n.nodeValue;
      v.replace(KEEP_RE, (m, at) => {
        frag.append(v.slice(last, at));
        const keep = document.createElement('span'); keep.className = 'g3-keep'; keep.textContent = m;
        frag.append(keep); last = at + m.length; return m;
      });
      frag.append(v.slice(last));
      n.replaceWith(frag);
    });
  }
  // G3 round 2 (G3_VERIFY 2): once a code is translated, 「界外三振 (界外K)」 reads 「界外三振 (界外三振)」; a bracket that
  // only repeats the words just before it is dropped.
  function sameNote(text) {
    return text.replace(/\s*[（(]([^()（）]+)[)）]/g, (m, inner, at, str) => {
      const said = inner.replace(/\s+/g, ''); return said && str.slice(0, at).replace(/\s+/g, '').endsWith(said) ? '' : m;
    });
  }
  function words(scope) {
    if (!scope || scope.nodeType !== 1 || scope.closest?.(SKIP)) return;
    // WO-20 G3 (PO-264): the glossary's 「英文：」 and 「縮寫：」 lines only spell the English; they are not shown.
    scope.querySelectorAll?.('.fl-more-body > p > span.text-slate-400:first-child').forEach(k => {
      if (/^(英文|縮寫)：$/.test(k.textContent.trim())) k.parentElement.hidden = true;
    });
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement && !n.parentElement.closest(SKIP) && !n.parentElement.closest('abbr.g3-code') && (/[A-Za-z]/.test(n.nodeValue) || CODE_NAME_RE.test(n.nodeValue))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    });
    const change = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      let to = /[A-Za-z]/.test(n.nodeValue) ? zh(n.nodeValue, Boolean(n.parentElement.closest(POS_SCOPE)), Boolean(n.parentElement.closest(GLOSS_SCOPE))) : n.nodeValue;
      if (!n.parentElement.closest(CODE_KEEP_ZH)) to = codes(to);
      if (to !== n.nodeValue) to = sameNote(to);
      if (to !== n.nodeValue) change.push([n, to]);
    }
    change.forEach(([n, to]) => {
      n.nodeValue = to;
      // a pill that held only an English label goes away with it
      const box = n.parentElement;
      if (!to.trim() && box && !box.textContent.trim() && !box.querySelector('img, svg, canvas, input, button')) box.hidden = true;
      // PO-292: a bracketed note that now says the same as its label (「三振率（三振率）」) is dropped: one name, one place
      const holder = box && (box.classList.contains('ui-note') ? box.parentElement : box.closest('.ui-note-holder'));
      const note = holder && holder.querySelector(':scope > .ui-note');
      if (note) {
        const own = [...holder.childNodes].filter(c => c !== note).map(c => c.textContent).join('').trim();
        if (own && note.textContent.replace(/[（）()\s]/g, '') === own.replace(/\s+/g, '')) note.hidden = true; // 「每 3 出局估計得分」 has spaces
      }
    });
    // the note may be marked (.ui-note, ui-comfort.js) after its words were translated: look again at every shown note
    const near = scope.closest?.('.ui-note-holder')?.parentElement || scope; // a note made later from translated text
    near.querySelectorAll?.('.ui-note-holder > .ui-note:not([hidden])').forEach(note => {
      const own = [...note.parentElement.childNodes].filter(c => c !== note).map(c => c.textContent).join('').replace(/\s+/g, '');
      if (own && note.textContent.replace(/[（）()\s]/g, '') === own) note.hidden = true;
    });
    codeTaps(scope);
    keepTogether(scope);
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

  // ───────── Card glass: R2-B whole-card lens (out/WO-20/GLASS_RESEARCH_R2.md §6/§7, glass-r2/r2-gl.js; 總監 12/19 adopted R2-B) ─────────
  // One fixed WebGL canvas sits between the page's scene picture (body::before, ui-theme.css) and the page. For every glass
  // card, number tile and resting bar on screen it draws the whole glass body over the scene: no blur (PO-289), the
  // scene bent toward the centre by a convex superellipse rim refracted by Snell's law (IOR 1.5), a colour split that
  // grows with the bend (red ×.92, blue ×1.08), a +6 % white lift with saturation ×1.25, a dim that appears only where the
  // scene under the glass is bright (cap .40; the larger of the local five-point average and the whole card's 90th
  // percentile, so one bright corner never leaves light text on a bright patch), a highlight that runs round the edge
  // with the light turning as the card moves up the screen, and a thin Fresnel edge. The card itself draws no fill (CSS:
  // the 1 px rim and the text shadow). Outside the glass the canvas is clear, so the real scene shows. Off — the cards
  // fall back to R2-A (pure CSS: white lift, the same adaptive dim from a small brightness grid, a 10 px bright band) —
  // with no WebGL, a lost context, no scene picture (home, 場記), "reduce transparency" or "increase contrast".
  const CARD_SEL = 'main section:not(.grid), main section.grid > div, #teamSummaryCards > div';
  const contrastMore = window.matchMedia('(prefers-contrast: more)');
  const GL = {cv: null, gl: null, u: null, tex: null, scene: '', img: null, cards: [], rad: new Map(), on: false, lost: false, until: 0, raf: 0, grid: null, gw: 72, gh: 0, gk: 1};
  let MAXN = 32;
  const shapeN = window.CSS?.supports?.('corner-shape', 'superellipse(1.5)') ? Math.pow(2, 1.5) : 2; // superellipse(K): |x|^(2^K)
  // the rim profile (kube.io): height h(x) = ⁴√(1 − (1 − x)⁴), the ray refracted at its slope; normalised to a peak of 1
  const IOR = 1.5;
  const r2prof = x => { x = Math.max(1e-4, Math.min(1, x)); const a = 1 - Math.pow(1 - x, 4), h = Math.pow(a, .25), s = Math.pow(1 - x, 3) * Math.pow(Math.max(a, 1e-6), -.75); const t1 = Math.atan(s), t2 = Math.asin(Math.sin(t1) / IOR); return Math.tan(t1 - t2) * h; };
  let DMAX = 0; for (let i = 1; i <= 400; i++) DMAX = Math.max(DMAX, r2prof(i / 400));
  function glInit() {
    const cv = document.createElement('canvas');
    cv.className = 'g3-gl-canvas'; cv.setAttribute('aria-hidden', 'true');
    // ?pdb=1 keeps the drawing buffer so WebKit screenshots can capture the canvas (research §7-7); off for visitors
    const gl = cv.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: /[?&]pdb=1/.test(location.search)});
    if (!gl) return false;
    // two vec4 per glass; keep 16 vectors for the rest
    MAXN = Math.max(8, Math.min(32, Math.floor(((gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) || 64) - 16) / 2)));
    const vs = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
    const fs = `precision highp float;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uDpr; uniform vec4 uXf; uniform float uAlpha; uniform float uN2; uniform float uDmax;
uniform vec4 uRect[${MAXN}]; uniform vec4 uPar[${MAXN}]; uniform int uN;
vec3 sc(vec2 p){ vec2 q = (p - uXf.xy) / uXf.z; return texture2D(uTex, clamp(q / uRes, 0., 1.)).rgb; }
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
float prof(float x){
  x = clamp(x, 1e-4, 1.); float a = 1. - pow(1. - x, 4.); float h = pow(a, .25);
  float s = pow(1. - x, 3.) * pow(max(a, 1e-6), -.75); float t1 = atan(s); float t2 = asin(sin(t1) / 1.5);
  return tan(t1 - t2) * h / uDmax; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y*uDpr - gl_FragCoord.y)/uDpr;
  vec4 outc = vec4(0.);
  for (int i = 0; i < ${MAXN}; i++) {
    if (i >= uN) break;
    vec4 r = uRect[i]; vec4 pr = uPar[i];
    float rad = pr.x, bez = abs(pr.y), ang = pr.z, l90 = pr.w;
    float S = bez * (pr.y < 0. ? 1. : .9); // bars bend a full band, cards .9 of it
    vec2 hw = r.zw*.5, c = r.xy + hw, q = abs(p - c) - (hw - rad);
    vec2 qp = max(q, 0.);
    float len = pow(pow(qp.x, uN2) + pow(qp.y, uN2), 1./uN2);
    float sd = len + min(max(q.x, q.y), 0.) - rad;
    if (sd < 0.) {
      vec2 g2 = vec2(pow(qp.x, uN2 - 1.), pow(qp.y, uN2 - 1.));
      vec2 n = (q.x > 0. && q.y > 0.) ? normalize(g2)*sign(p - c) : (q.x > q.y ? vec2(sign(p.x - c.x), 0.) : vec2(0., sign(p.y - c.y)));
      float x = clamp(-sd/bez, 0., 1.);
      float d = x < 1. ? prof(x) : 0.;
      vec2 o = n * d * S; // sample toward the centre: a convex rim magnifies and bends
      vec3 g = vec3(sc(p - o*.92).r, sc(p - o).g, sc(p - o*1.08).b);
      float la = (lum(sc(p + vec2(28., 0.))) + lum(sc(p - vec2(28., 0.))) + lum(sc(p + vec2(0., 28.))) + lum(sc(p - vec2(0., 28.))) + lum(g)) / 5.;
      float dim = .40 * smoothstep(.05, .25, max(la, l90));
      float l = lum(g); g = mix(vec3(l), g, 1.25);
      g = g + (1. - g) * .06;
      g *= 1. - dim;
      vec2 L = vec2(cos(ang), sin(ang));
      float rim = pow(1. - x, 2.2);
      float sp = pow(max(dot(n, L), 0.), 5.) * .42 + pow(max(dot(n, -L), 0.), 5.) * .18;
      float fr = smoothstep(3.5, 0., -sd);
      vec3 refl = sc(p + n * 10.) * 1.6 + .10;
      g += vec3(1.) * sp * rim;
      g = mix(g, refl, fr * .35);
      float a = clamp(-sd, 0., 1.) * uAlpha;
      outc = vec4(clamp(g, 0., 1.) * a, a);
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
      GL.u = {res: U('uRes'), dpr: U('uDpr'), xf: U('uXf'), alpha: U('uAlpha'), n2: U('uN2'), rect: U('uRect'), par: U('uPar'), n: U('uN')};
      gl.uniform1f(U('uDmax'), DMAX);
      GL.tex = gl.createTexture();
    } catch (e) { return false; }
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); GL.lost = true; glOff(); adRun(); });
    cv.addEventListener('webglcontextrestored', () => { GL.lost = false; GL.cv.remove(); GL.cv = null; GL.scene = ''; glSync(); });
    GL.cv = cv; GL.gl = gl;
    document.body.append(cv);
    return true;
  }
  const sceneStyle = () => getComputedStyle(document.body, '::before');
  // The scene picture under glass, or '' where there is none or the glass is not wanted at all (its CSS fallbacks then
  // carry the look: reduce transparency, increase contrast, high contrast, home, 場記).
  function sceneWanted() {
    if (rtOn() || root.classList.contains('g3n-rt') || contrastMore.matches || document.body.classList.contains('v2-hc')) return '';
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
  // The scene's on-screen transform (ui-comfort.css: scroll drift translate + scale; the entry fade): screen = off + s·scene.
  function sceneXf(st) {
    const W = innerWidth, H = innerHeight;
    const tr = (st.translate && st.translate !== 'none' ? st.translate : '0 0').split(/\s+/).map(parseFloat);
    let s = st.scale && st.scale !== 'none' ? parseFloat(st.scale) : 1, ex = 0, ey = 0;
    const mt = /matrix\(([^)]+)\)/.exec(st.transform || '');
    if (mt) { const v = mt[1].split(',').map(parseFloat); s *= v[0]; ex = v[4]; ey = v[5]; }
    return {x: W / 2 * (1 - s) + (tr[0] || 0) + ex, y: H / 2 * (1 - s) + (tr[1] || 0) + ey, s};
  }
  // The scene as the page paints it (cover, centred) with its veil (the first gradient of body::before), at screen size;
  // plus a 72-wide brightness grid of it (sRGB-encoded luma, the shader's own scale) for the adaptive dim.
  function sceneLoad(url) {
    const im = new Image();
    im.onload = () => {
      if (sceneWanted() !== url) return;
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
      GL.gk = GL.gw / W; GL.gh = Math.max(1, Math.ceil(H * GL.gk));
      const gc = document.createElement('canvas'); gc.width = GL.gw; gc.height = GL.gh;
      const gx = gc.getContext('2d', {willReadFrequently: true}); gx.drawImage(c2, 0, 0, GL.gw, GL.gh);
      const dd = gx.getImageData(0, 0, GL.gw, GL.gh).data, grid = new Float32Array(GL.gw * GL.gh);
      for (let i = 0; i < grid.length; i++) grid[i] = (.2126 * dd[i * 4] + .7152 * dd[i * 4 + 1] + .0722 * dd[i * 4 + 2]) / 255;
      GL.grid = grid; GL.img = {w: W, h: H};
      if (!GL.lost && (GL.cv || glInit())) {
        const gl = GL.gl; gl.bindTexture(gl.TEXTURE_2D, GL.tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c2);
        for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
        GL.on = true; glClass(true); GL.cv.style.display = '';
        glCards(); glKick(700);
      } else { GL.lost = true; glOff(); adRun(); }
    };
    im.src = url;
  }
  // The 90th-percentile scene brightness under a screen rectangle (32-bin histogram, every other grid cell); -1 = no grid.
  const hist = new Uint32Array(32);
  function p90(r, xf) {
    const g = GL.grid; if (!g) return -1;
    const k = GL.gk, W = GL.gw, Hh = GL.gh;
    const x0 = Math.max(0, Math.floor((r.left - xf.x) / xf.s * k)), x1 = Math.min(W - 1, Math.ceil((r.right - xf.x) / xf.s * k));
    const y0 = Math.max(0, Math.floor((Math.max(0, r.top) - xf.y) / xf.s * k)), y1 = Math.min(Hh - 1, Math.ceil((Math.min(innerHeight, r.bottom) - xf.y) / xf.s * k));
    hist.fill(0); let n = 0;
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { hist[Math.min(31, (g[y * W + x] * 64) | 0)]++; n++; }
    if (!n) return -1;
    let acc = 0, bin = 0; for (; bin < 32; bin++) { acc += hist[bin]; if (acc >= n * .9) break; }
    return (bin + 1) / 64;
  }
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // R2-A fallback (no canvas): each glass on screen gets --ad, the same adaptive dim as the shader (.40 × smoothstep(.05,
  // .25, 90th percentile)), quantised to .02 and written only when it changes, so scrolling restyles almost nothing.
  const adLast = new WeakMap();
  let adPend = false;
  function adRun() {
    adPend = false;
    if (GL.on || !GL.grid || !sceneWanted()) return;
    const xf = sceneXf(sceneStyle()), H = innerHeight;
    for (const el of document.querySelectorAll(CARD_SEL)) {
      const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > H || r.width < 2) continue;
      const l = p90(r, xf); if (l < 0) continue;
      const a = Math.round(.40 * smooth(.05, .25, l) * 50) / 50;
      if (adLast.get(el) !== a) { adLast.set(el, a); el.style.setProperty('--ad', String(a)); }
    }
  }
  // Top-level cards and the number tiles (a card inside a card has no glass of its own, 審查 15).
  function glCards() {
    if (!GL.on) return;
    const all = [...document.querySelectorAll(CARD_SEL)];
    const set = new Set(all);
    GL.cards = all.filter(el => !(el.parentElement && el.parentElement.closest(CARD_SEL) && set.has(el.parentElement.closest(CARD_SEL))));
    GL.rad.clear();
    document.querySelectorAll('.g3-gl-card').forEach(c => { if (!GL.cards.includes(c)) c.classList.remove('g3-gl-card'); });
    GL.cards.forEach(c => { if (!c.classList.contains('g3-gl-card')) c.classList.add('g3-gl-card'); });
  }
  // iPhone / Safari, any browser without the SVG lens (R2 §7-11, unchanged): a bar whose backdrop is only the scene — the
  // sidebar, and the top bar while the page is at the top (not the phone's full-width top bar: its square top corners
  // would draw a crease) — is drawn by the same canvas. Bars over scrolling content stay CSS with the scroll-edge fade.
  const sidebarMode = window.matchMedia('(min-width: 1280px) and (hover: hover) and (pointer: fine)');
  function glBars() {
    const out = [];
    const nav = document.getElementById('mainNavigation'), top = document.getElementById('appHeader');
    if (nav && sidebarMode.matches && !nav.classList.contains('fl-lens-on')) out.push(nav);
    if (top && innerWidth >= 768 && scrollY <= 2 && !top.classList.contains('fl-lens-on') && !top.classList.contains('fl-bar-clear')) out.push(top);
    return out;
  }
  let rects = new Float32Array(32 * 4), pars = new Float32Array(32 * 4);
  function glDraw() {
    GL.raf = 0;
    if (!GL.on || !GL.img || document.hidden) return;
    const gl = GL.gl, cv = GL.cv, W = innerWidth, H = innerHeight, k = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
    if (rects.length !== MAXN * 4) { rects = new Float32Array(MAXN * 4); pars = new Float32Array(MAXN * 4); }
    gl.viewport(0, 0, cv.width, cv.height);
    // the scene's own motion is read back so the glass bends the picture that is really under it
    const st = sceneStyle(), xf = sceneXf(st);
    gl.uniform4f(GL.u.xf, xf.x, xf.y, xf.s, 0);
    let n = 0;
    const bars = glBars(), list = GL.cards.concat(bars);
    for (let i = 0; i < list.length && n < MAXN; i++) {
      const el = list[i], r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > H || r.width < 2 || r.height < 2) continue;
      const bar = i >= GL.cards.length;
      let rr = bar ? undefined : GL.rad.get(el);
      if (rr === undefined) { rr = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; if (!bar) GL.rad.set(el, rr); }
      const rad = Math.min(rr, r.width / 2, r.height / 2), m = Math.min(r.width, r.height);
      // the rim band: cards min(half, radius·.85 + 4, 24 phone / 32 wider); tiles at most 10; bars min(half height, 34)
      let bez = bar ? Math.min(m / 2, 34) : Math.min(m / 2, rad * .85 + 4, W < 768 ? 24 : 32);
      if (!bar && el.parentElement && el.parentElement.id === 'teamSummaryCards') bez = Math.min(bez, 10); // G3_VERIFY 5: thinner rim on the number tiles (16 read as a thick bevel on phones)
      bez = Math.max(4, bez);
      // the light: top left (−125°), turned ±30° by where the glass sits on the screen, so the highlight slides round
      // the rim while scrolling; fixed with reduced motion
      const ang = (-125 + (reduceMotion.matches ? 0 : ((r.top + r.height / 2) / H - .5) * 60)) * Math.PI / 180;
      const l = p90(r, xf);
      rects.set([r.left, r.top, r.width, r.height], n * 4);
      pars.set([rad, bar ? -bez : bez, ang, l < 0 ? 0 : l], n * 4); n++;
    }
    gl.uniform2f(GL.u.res, W, H); gl.uniform1f(GL.u.dpr, k); gl.uniform1f(GL.u.n2, shapeN);
    gl.uniform1f(GL.u.alpha, Math.max(0, Math.min(1, parseFloat(st.opacity) || 0)));
    gl.uniform4fv(GL.u.rect, rects); gl.uniform4fv(GL.u.par, pars); gl.uniform1i(GL.u.n, n);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (performance.now() < GL.until) GL.raf = requestAnimationFrame(glDraw);
  }
  // Draw now and keep drawing for `ms` (scrolling, a page's entry fade, a card opening).
  function glKick(ms = 250) {
    if (!GL.on) { if (GL.grid && !adPend) { adPend = true; requestAnimationFrame(adRun); } return; }
    GL.until = Math.max(GL.until, performance.now() + ms);
    if (!GL.raf) GL.raf = requestAnimationFrame(glDraw);
  }
  function glSync() {
    edgeFit();
    const url = sceneWanted();
    if (!url) { glOff(); return; }
    if (url !== GL.scene || !GL.img || GL.img.w !== innerWidth || GL.img.h !== innerHeight) { GL.scene = url; GL.img = null; GL.grid = null; sceneLoad(url); return; }
    if (GL.lost || !GL.cv) { glOff(); adRun(); return; }
    GL.on = true; glClass(true); GL.cv.style.display = '';
    glCards(); glKick(700);
  }
  // R2 §7-2: the scroll-edge fade (ui-theme.js .fl-scroll-edge, restyled in ui-night.css as a copy of the scene) also runs
  // along the phone's tab bar: its top edge, measured on resize and page changes.
  function edgeFit() {
    const tb = document.querySelector('.ui-mobile-nav');
    const r = tb && getComputedStyle(tb).display !== 'none' ? tb.getBoundingClientRect() : null;
    const be = r && r.height > 0 && r.top < innerHeight ? Math.max(0, Math.round(innerHeight - r.top)) : 0;
    const v = be + 'px', a = be ? '.8' : '0';
    if (root.style.getPropertyValue('--g3-be') !== v) root.style.setProperty('--g3-be', v);
    if (root.style.getPropertyValue('--g3-ab') !== a) root.style.setProperty('--g3-ab', a);
  }
  // PO-328 (12/24): the bend is drawn while the page rests. A canvas drawn by script trails the page by a frame or two while it
  // scrolls (and costs a draw per frame), so it fades out as soon as the page moves and returns, redrawn, once it has settled.
  let glRest = 0;
  addEventListener('scroll', () => {
    if (!GL.on || !GL.cv) { glKick(); return; }
    if (GL.cv.style.opacity !== '0') { GL.cv.style.opacity = '0'; GL.until = 0; }
    clearTimeout(glRest); glRest = setTimeout(() => { glKick(0); requestAnimationFrame(() => { GL.cv.style.opacity = ''; }); }, 130);
  }, {passive: true});
  // The bend must sit exactly on its card: redraw when content above grows or a page's entry movement ends.
  if (window.ResizeObserver) { const main = document.querySelector('main'); if (main) new ResizeObserver(() => glKick(200)).observe(main); }
  ['transitionend', 'animationend'].forEach(t => document.addEventListener(t, e => { if (GL.on && e.target.closest?.('main')) glKick(60); }, {capture: true, passive: true}));
  let glResize = 0;
  addEventListener('resize', () => { clearTimeout(glResize); glResize = setTimeout(glSync, 150); glKick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) glKick(); });
  document.addEventListener('toggle', () => { glCards(); glKick(400); }, true);
  [reduceTransparency, contrastMore].forEach(q => q.addEventListener?.('change', glSync));
  // the site's own 減少透明度 switch (g3n-rt) and high contrast turn the canvas off; only those changes matter here
  let glRt = root.classList.contains('g3n-rt');
  new MutationObserver(() => { const rt = root.classList.contains('g3n-rt'); if (rt !== glRt) { glRt = rt; glSync(); } }).observe(root, {attributes: true, attributeFilter: ['class']});
  window.g3Glass = {sync: glSync, kick: glKick, state: () => ({on: GL.on, cards: GL.cards.length, lost: GL.lost, grid: !!GL.grid, maxn: MAXN})};

  let queued = false;
  function pass() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; footer(); frost(); pills(); words(document.body); glSync(); luMore(); sbFade(); railShow(); });
  }
  // G3 round 2 (AUDIT_1215 52): a chip row that runs past the right edge fades there, so the cut chip reads as 「more to
  // scroll」; the class is set only while there is more to the right (no :has(), one cheap read per scroll frame).
  let sbBar = null, sbQueued = false;
  const sbMark = () => {
    sbQueued = false;
    if (!sbBar) return;
    const more = sbBar.scrollWidth - sbBar.clientWidth - sbBar.scrollLeft > 4;
    if (sbBar.classList.contains('g3-sb-more') !== more) sbBar.classList.toggle('g3-sb-more', more);
  };
  const sbQueue = () => { if (!sbQueued) { sbQueued = true; requestAnimationFrame(sbMark); } };
  function sbFade() {
    const b = document.querySelector('.ui-section-bar');
    if (b && b !== sbBar) {
      sbBar = b;
      b.addEventListener('scroll', sbQueue, {passive: true});
      if ('ResizeObserver' in window) new ResizeObserver(sbQueue).observe(b);
      new MutationObserver(sbQueue).observe(b, {childList: true});
    }
    sbQueue();
  }
  // G3 round 2 (AUDIT_1215 34): the lineup's 「⋯ 更多」 shared its name with the bottom bar's 更多 and opens one item only,
  // so it reads 「建議打線」. scorebook-v2.js places it by its width: a resize asks it to measure again.
  // G3 round 2 (AUDIT_1215 90): on a short desktop window the side rail scrolls, and 參考 (指標說明／版本紀錄) sat below its
  // fold, so the open page showed no selected item. Bring the selected item into the rail's view (the rail only, not the page).
  let railPage = '';
  function railShow() {
    const nav = document.getElementById('mainNavigation');
    if (!nav || railPage === document.body.dataset.page) return;
    railPage = document.body.dataset.page || '';
    if (nav.scrollHeight <= nav.clientHeight + 1) return;
    const b = nav.querySelector('[aria-current="page"], .tab-active');
    if (!b) return;
    const n = nav.getBoundingClientRect(), r = b.getBoundingClientRect();
    if (r.bottom > n.bottom - 8) nav.scrollTop += r.bottom - n.bottom + 24;
    else if (r.top < n.top + 8) nav.scrollTop -= n.top - r.top + 24;
  }
  function luMore() {
    const m = document.querySelector('.v2lu-more');
    if (!m || m.dataset.g3Name) return;
    m.dataset.g3Name = '1';
    m.textContent = '建議打線';
    dispatchEvent(new Event('resize'));
  }
  new MutationObserver(pass).observe(document.body, {attributes: true, attributeFilter: ['data-page']});
  const ready = () => { pass(); setTimeout(pass, 600); setTimeout(pass, 2000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  addEventListener('load', pass);
  if (reduceMotion.matches) root.classList.add('g3n-still');

  // WO-20 G3 (AUDIT_1215 58): the leaderboard's last column already shows the chosen metric, so its own fixed column (打席,
  // 安打, 全壘打, 打擊率, 上壘率, 長打率, 整體攻擊 or 攻擊指數) hides while it is the one ranked. Display only.
  const lbSelect = document.getElementById('leaderboardMetricSelect');
  const lbBody = document.getElementById('leaderboardTableBody');
  if (lbSelect && lbBody) {
    const COL = {pa: 3, h: 5, hr: 6, avg: 7, obp: 8, slg: 9, ops: 10, ops_plus: 11};
    const table = lbBody.closest('table');
    // The last column's heading reads as the chosen metric (「攻擊指數」) instead of 「當前排行指標」; the heading's own text
    // stays for the column-fold ranking in ui-comfort.js (it matches header text), only the shown words change (CSS).
    const lbDup = () => {
      const c = String(COL[lbSelect.value] || 0);
      if (table.dataset.g3Dup !== c) table.dataset.g3Dup = c;
      const th = table.tHead && table.tHead.rows[0] && table.tHead.rows[0].lastElementChild;
      const opt = lbSelect.selectedOptions[0];
      const name = opt ? opt.textContent.replace(/[（(].*$/, '').trim() : '';
      if (th && name && th.dataset.g3Metric !== name) th.dataset.g3Metric = name;
      // G3 round 2: the heading's own words sit in a hidden span (a 0 px font read as tiny text to the size checks)
      if (th && !th.querySelector('.g3-th-orig')) {
        const t = [...th.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim());
        if (t) { const s = document.createElement('span'); s.className = 'g3-th-orig'; t.replaceWith(s); s.append(t); }
      }
    };
    lbSelect.addEventListener('change', lbDup);
    new MutationObserver(lbDup).observe(lbBody, {childList: true});
    lbDup();
  }
})();
