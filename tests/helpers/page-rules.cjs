// The rules every page keeps at every width, checked together in one visit (ui-responsive.cjs). PO-322: each of these used to
// open the whole site again in its own test. Where each came from:
//   joined   ui-joined-cards    no page paints a background behind a row of separate cards (they read as one joined bar)
//   dupes    ui-g3-dupes        no 「X（X）」 and no header row with the same name in two cells side by side
//   codes    ui-g3-codes        every advanced code opens a detail or sits in a chart; never the code and its Chinese name together
//   eyebrows ui-ki-regressions  WO15-B3 / WO15-D4: English eyebrows are no pills, share one ink, and keep a gap above their title
const assert = require('node:assert/strict');
const PAGE_HELPERS = () => {
  window.__ki = {
    // opts.anyOpacity: a section that has not faded in yet (scroll reveal starts at opacity 0) still counts as drawn.
    drawn(el, opts = {}) {
      if (!el || !el.getClientRects().length) return null;
      let r = el.getBoundingClientRect();
      let box = {left: r.left, top: r.top, right: r.right, bottom: r.bottom};
      for (let x = el; x && x !== document.documentElement; x = x.parentElement) {
        const s = getComputedStyle(x);
        if (s.display === 'none' || s.visibility === 'hidden' || (+s.opacity === 0 && !opts.anyOpacity)) return null;
        if (/^inset\(50%/.test(s.clipPath)) return null;
        if (x !== el && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) {
          const a = x.getBoundingClientRect();
          box = {left: Math.max(box.left, a.left), top: Math.max(box.top, a.top), right: Math.min(box.right, a.right), bottom: Math.min(box.bottom, a.bottom)};
        }
        if (box.right - box.left < 2 || box.bottom - box.top < 2) return null;
      }
      return {...box, width: box.right - box.left, height: box.bottom - box.top};
    },
    // Han runs (two or more characters in a row) whose characters land on more than one line.
    splitRuns(el) {
      const out = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (const m of n.nodeValue.matchAll(/\p{Script=Han}{2,}/gu)) {
          const tops = new Set();
          for (let i = 0; i < m[0].length; i++) {
            const rg = document.createRange(); rg.setStart(n, m.index + i); rg.setEnd(n, m.index + i + 1);
            const rr = rg.getClientRects()[0]; if (rr && rr.width) tops.add(Math.round(rr.top / 4));
          }
          if (tops.size > 1) out.push(m[0]);
        }
      }
      return out;
    },
    family: el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim(),
    overlap: (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5
  };
};

const readPage = () => {
  const joined = (() => {
    const painted = el => { const s = getComputedStyle(el); return s.backgroundImage !== 'none' || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent'); };
    const card = el => { const s = getComputedStyle(el); return painted(el) && parseFloat(s.borderTopLeftRadius) >= 8 && el.offsetWidth > 60 && el.offsetHeight > 40; };
    const out = [];
    document.querySelectorAll('main *').forEach(el => {
      if (!el.offsetParent || !painted(el) || el.matches('button, input, select, table, tr, td, th, canvas, svg *')) return;
      const kids = [...el.children].filter(k => k.offsetParent && k.offsetHeight > 0);
      if (kids.length < 2 || !kids.every(card)) return;
      const s = getComputedStyle(el);
      const pad = Math.max(parseFloat(s.paddingTop), parseFloat(s.paddingLeft));
      if (pad <= 6) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ').slice(0, 4).join('.')} kids=${kids.length} pad=${pad}`);
    });
    return out;
  })();
  const dupes = (() => {
    const out = {notes: [], heads: []};
    const shown = el => el && el.getClientRects().length && !el.closest('[hidden], script, style');
    // a short label and the bracket after it are often two elements (「界外三振<span class=ui-note>(界外三振)</span>」): the
    // text checked is the line as read, the innerText of the text's parent and grandparent when short
    const lines = new Set();
    const tw = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) {
      if (!shown(n.parentElement) || !n.textContent.trim()) continue;
      [n.parentElement, n.parentElement.parentElement].forEach(el => { const t = el && el.innerText; if (t && t.length < 90 && !t.includes('\n')) lines.add(t); });
    }
    for (const s of lines) {
      s.replace(/[（(]([^()（）]+)[)）]/g, (m, inner, at) => {
        const said = inner.replace(/\s+/g, '');
        if (said.length > 1 && s.slice(0, at).replace(/\s+/g, '').endsWith(said)) out.notes.push(s.trim().slice(0, 60));
        return m;
      });
    }
    document.querySelectorAll('main thead tr, main [role="row"]').forEach(tr => {
      const cells = [...tr.children].filter(shown).map(c => c.textContent.replace(/\s+/g, '').trim());
      cells.forEach((c, i) => { if (c && i && c === cells[i - 1]) out.heads.push(cells.join('|').slice(0, 80)); });
    });
    return out;
  })();
  const codes = (() => {
    const CODE = /(^|[^A-Za-z0-9])(wOBA\+|wRC\+|OPS\+|OPS|ISO|BABIP|WHIP|FIP)(?![A-Za-z0-9+])/;
    const ZH = /綜合打擊指數|得分創造指數|攻擊指數|整體攻擊(?!力)|長打力|每局被上壘|獨立防禦率/;
    const out = {bare: [], zh: [], pair: [], codes: 0};
    const tw = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) {
      const el = n.parentElement;
      if (!el || el.closest('script, style, #panelGlossary, .ui-touch-detail, [data-sb-v2]') || !el.getClientRects().length || el.closest('[hidden]')) continue;
      const s = n.textContent.replace(/\s+/g, ' ').trim();
      if (!s) continue;
      if (CODE.test(s)) { out.codes++; if (!el.closest('abbr.g3-code, [data-touch-detail], option, select, svg')) out.bare.push(s.slice(0, 60)); }
      if (ZH.test(s)) out.zh.push(s.slice(0, 60));
      if (/(OPS\+?|ISO|BABIP|wOBA\+|wRC\+|WHIP|FIP)\s*[（(][^)）]*(攻擊|長打力|安打率|綜合|得分創造|被上壘|防禦率)/.test(s)) out.pair.push(s.slice(0, 60));
    }
    return out;
  })();
  const EYEBROWS = () => {
    const cls = 'span.rounded-full.font-mono.font-bold.text-xs[class*="px-2.5"][class*="-500/"]';
    // Every eyebrow in the site (index.html, team-insights.js) is this markup; ui-comfort.js styles exactly this selector.
    const byCls = new Set(document.querySelectorAll(cls));
    const list = [...byCls];
    return list.map(e => {
      const d = __ki.drawn(e, {anyOpacity: true}), src = byCls.has(e) ? 'cls' : `${e.tagName.toLowerCase()}.${String(e.className).split(' ').slice(0, 3).join('.')}`;
      if (!d) return {text: e.textContent.trim(), drawn: false, src};
      const cs = getComputedStyle(e);
      const bgAlpha = (() => { const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/); if (!m) return 0; const p = m[1].split(',').map(Number); return p.length > 3 ? p[3] : 1; })();
      const borders = ['Top', 'Right', 'Bottom', 'Left'].filter(k => parseFloat(cs[`border${k}Width`]) > 0 && !/rgba\([^)]*,\s*0\)$|transparent/.test(cs[`border${k}Color`]));
      const head = [...e.parentElement.children].find(c => c !== e && /^H[1-6]$/.test(c.tagName) && __ki.drawn(c, {anyOpacity: true}));
      const h = head && __ki.drawn(head, {anyOpacity: true});
      return {text: e.textContent.trim(), drawn: true, src, color: cs.color, bgAlpha, bgImage: cs.backgroundImage, borders,
        head: head ? head.textContent.trim().slice(0, 20) : '', gap: h ? Math.round((h.top - d.bottom) * 10) / 10 : null, sameLine: h ? (d.top < h.bottom - 1 && d.bottom > h.top + 1) : false};
    });
  };
  return {joined, dupes, codes, eyebrows: EYEBROWS()};
};
// Resolves once the page has stopped changing for 350 ms (at least 450 ms, at most 2 s after the switch).
const settled = page => page.evaluate(() => new Promise(done => {
  const from = performance.now(); let last = from;
  const seen = new MutationObserver(() => { last = performance.now(); });
  seen.observe(document.querySelector('main'), {childList: true, characterData: true, subtree: true});
  const timer = setInterval(() => { const now = performance.now(); if ((now - from > 450 && now - last > 350) || now - from > 2000) { clearInterval(timer); seen.disconnect(); done(); } }, 50);
}));

// Pages where the codes rule applies (the glossary and the change log explain the names on purpose).
const CODE_PAGES = ['Overview', 'Analytics', 'Pitching', 'Records', 'Profile', 'Leaderboard', 'Compare', 'Health', 'Lineup', 'Games'];
const DUPE_PAGES = [...CODE_PAGES, 'Glossary', 'Changelog'];

function checkPage(found, name, width) {
  assert.deepEqual(found.joined, [], `${name}@${width}: cards joined into one bar`);
  if (DUPE_PAGES.includes(name)) {
    assert.deepEqual(found.dupes.notes, [], `${name}@${width}: no name repeats itself 「X（X）」`);
    assert.deepEqual(found.dupes.heads, [], `${name}@${width}: no header twice side by side`);
  }
  if (CODE_PAGES.includes(name)) {
    assert.deepEqual(found.codes.bare, [], `${name}@${width}: every code shown opens a detail or sits in a chart`);
    assert.deepEqual(found.codes.zh, [], `${name}@${width}: the Chinese names of the eight codes stay in the glossary and the detail`);
    assert.deepEqual(found.codes.pair, [], `${name}@${width}: one name per place`);
  }
}

// After every page at one width: rules that compare pages with each other. visited = [{name, found}]
function checkWidth(visited, width) {
  const shown = visited.filter(v => CODE_PAGES.includes(v.name)).reduce((n, v) => n + v.found.codes.codes, 0);
  assert.ok(shown > 20, `codes are shown at ${width} (${shown})`);
  const b3 = 'test_ki_wo15_b3_eyebrow_not_colored_pill', d4 = 'test_ki_wo15_d4_leaderboard_eyebrow_spacing';
  const all = visited.flatMap(v => v.found.eyebrows.map(e => ({tab: v.name, ...e}))), drawn = all.filter(e => e.drawn);
  // B3: no pill (no fill, no frame), one quiet ink for all of them, and never on the title's line. Phones hide the eyebrows.
  assert.ok(drawn.length >= (width === 1440 ? 2 : 0), `${b3}: eyebrows found at ${width} (${drawn.length} drawn of ${all.length})`);
  assert.deepEqual(drawn.filter(e => e.bgAlpha > 0.02 || e.bgImage !== 'none' || e.borders.length).map(e => `${e.tab} ${e.text}`), [], `${b3}: no eyebrow is a filled or framed pill at ${width}`);
  const inks = [...new Set(drawn.map(e => e.color))];
  assert.ok(inks.length <= 1, `${b3}: every eyebrow uses one ink, not a colour per section, at ${width} (${inks.join(' | ')})`);
  assert.deepEqual(drawn.filter(e => e.sameLine).map(e => `${e.tab} ${e.text}`), [], `${b3}: no eyebrow shares a line with its title at ${width}`);
  // D4: an eyebrow over a title (LEADERBOARD in particular) never touches it.
  assert.deepEqual(drawn.filter(e => e.head && !(e.gap >= 4)).map(e => `${e.tab} ${e.text} gap ${e.gap}`), [], `${d4}: every eyebrow keeps a gap (>= 4 px) above its title at ${width}`);
  return {codes: shown, eyebrows: drawn.length};
}
module.exports = {PAGE_HELPERS, readPage, settled, checkPage, checkWidth};
