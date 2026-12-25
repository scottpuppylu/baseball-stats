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
    foot.querySelector('button').addEventListener('click', () => {
      window.uiNavigation?.openPage?.('Changelog') || window.switchMainTab?.('tabChangelog');
      const list = document.querySelector('#panelChangelog [data-versions]');
      if (list) window.uiSections?.show?.(list);
    });
    // After <main>, not inside it: pages built later by script are appended to <main> (ui-comfort.js keeps the old
    // weights line last there), so a line inside it could end up above a page's own content.
    const main = document.querySelector('#appWorkspace > main');
    if (main) main.after(foot); else document.body.append(foot);
  }

  // ───────── Capsules (PO-285): every pressable control in a page is a full capsule ─────────
  // A control counts when it draws a shape of its own (a fill, a frame or a shadow) and is control-sized (24–56 tall, under
  // 420 wide); plain text links and table rows stay as they are. The 場記 scorer is never touched. Reads first, then writes.
  function pills(first) {
    if (document.body.dataset.page === 'Scorebook') return;
    // On a page switch the sections more than a screen down wait one more frame: Chromium has not laid them out yet
    // (content-visibility), and reading a button there laid the whole page out a second time (WO-18).
    const below = new Set();
    if (first === true) document.querySelectorAll('main > [id^="panel"]:not(.hidden) > section').forEach(s => { if (s.getBoundingClientRect().top > innerHeight * 1.2) below.add(s); });
    if (below.size) requestAnimationFrame(() => setTimeout(pills, 0));
    const seen = [...document.querySelectorAll('main :is(button, select, [role="button"], [role="tab"]):not([data-g3p])')]
      .filter(el => !el.closest('[data-sb-v2], svg, table, .fl-bare-x, .v2r-qx, .fl-point-close') && !el.closest('details:not([open])') && !(below.size && below.has(el.closest('main > [id^="panel"] > section'))));
    const marks = seen.map(el => {
      if (!el.offsetParent) return null;
      const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      const shape = (c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent') || c.backgroundImage !== 'none'
        || parseFloat(c.borderTopWidth) > 0 && c.borderTopColor !== 'rgba(0, 0, 0, 0)' || c.boxShadow !== 'none';
      return r.height >= 24 && r.height <= 56 && r.width < 420 && shape ? 1 : 0;
    });
    seen.forEach((el, i) => { if (marks[i] === null) return; el.dataset.g3p = marks[i]; if (marks[i]) el.classList.add('g3-pill'); });
  }

  // What waits inside a closed box is looked at when the box opens (WO-18: measuring it laid the closed box out).
  new MutationObserver(records => { if (records.some(r => r.target.open && r.target.closest('main'))) pills(); })
    .observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});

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
  const KEEP_RE = /估計得分指數|估計得分|打席才列入|項已下架|得分指數|打擊率|上壘率|長打率|打席數|清空選取/g;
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
      acceptNode: n => ((/[A-Za-z]/.test(n.nodeValue) || CODE_NAME_RE.test(n.nodeValue)) && n.parentElement && !n.parentElement.closest(SKIP) && !n.parentElement.closest('abbr.g3-code')) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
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
      // WO-18: a node inside another queued node is read with it, not a second time.
      const set = new Set(list), inside = n => { for (let up = n.parentNode; up; up = up.parentNode) if (set.has(up)) return true; return false; };
      list.forEach(n => {
        if (!n.isConnected || inside(n)) return;
        const el = n.nodeType === 1 ? n : n.nodeType === 3 ? n.parentElement : null; // a comment holds no words
        // WO-29: every new order also redraws the full lineup table; while its box is closed nobody reads it, so its words wait.
        const shut = el?.closest('#luAll:not([open])');
        if (shut && !el.closest('summary')) { shut.dataset.unread = '1'; return; }
        if (!el) return;
        const page = el.closest(ASLEEP);
        if (page) readLater(page); else awake(el).forEach(words);
      });
    });
  }
  // WO-18: only the page on screen is read before it paints. The other pages are read one at a time once the browser is idle,
  // or right away when one of them is opened first (ui-comfort.js asks before it names the page's tabs).
  const ASLEEP = 'main > [id^="panel"].hidden';
  const awake = el => (el.matches(ASLEEP) ? [] : el.querySelector(ASLEEP) ? [...el.children].flatMap(awake) : [el]);
  const unread = new Set();
  let idleSet = false;
  const idle = window.requestIdleCallback ? fn => requestIdleCallback(fn, {timeout: 4000}) : fn => setTimeout(fn, 300);
  function readLater(page) {
    unread.add(page);
    if (idleSet) return;
    idleSet = true;
    idle(() => {
      idleSet = false;
      const [next] = unread;
      if (!next) return;
      window.flReadPage(next);
      const [more] = unread;
      if (more) readLater(more);
    });
  }
  document.getElementById('luAll')?.addEventListener('toggle', event => {
    if (event.target.id === 'luAll' && event.target.open && event.target.dataset.unread) { delete event.target.dataset.unread; words(event.target); }
  });
  window.flReadPage = page => { if (unread.delete(page)) words(page); };
  // Read in the switch itself, so a page never shows its unread words for a frame.
  window.siteHooks?.after('switchMainTab', 'night-words', () => { const page = document.querySelector('main > [id^="panel"]:not(.hidden)'); if (page) window.flReadPage(page); });
  let cardsLater = 0; // cards built later by a page's script join the canvas list (debounced)
  new MutationObserver(list => {
    let added = false;
    list.forEach(m => {
      if (m.type === 'characterData') queueWords(m.target);
      else m.addedNodes.forEach(n => { queueWords(n); if (n.nodeType === 1 && n.tagName !== 'CANVAS') added = true; });
    });
    if (added) { clearTimeout(cardsLater); cardsLater = setTimeout(barBands, 120); }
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
  let edgeTimer = 0;
  addEventListener('resize', () => { clearTimeout(edgeTimer); edgeTimer = setTimeout(edgeFit, 150); });

  let queued = false, whole = true;
  // The start-up passes read the whole document. A page change reads the page being shown: text added or changed anywhere
  // later is already queued by the observer above (WO-18: 14 pages of text were read again on every switch).
  function pass(page) {
    if (page !== true) whole = true;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      const scope = whole ? document.body : document.querySelector('main > [id^="panel"]:not(.hidden)') || document.body;
      if (whole) document.querySelectorAll(ASLEEP).forEach(readLater);
      queued = whole = false; footer(); pills(true); awake(scope).forEach(words); edgeFit(); sbFade(); railShow();
    });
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
  new MutationObserver(() => pass(true)).observe(document.body, {attributes: true, attributeFilter: ['data-page']});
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
    // The option's words turn into their code (「OPS+」) a moment after the first paint, so the heading follows them.
    new MutationObserver(() => lbDup()).observe(lbSelect, {childList: true, subtree: true, characterData: true});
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
