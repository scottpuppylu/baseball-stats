// Isolated preview only: WO-20 G3 round 2 (G3_VERIFY 2, 總監 12/19). A name never repeats itself on screen: no 「X（X）」
// (a bracket that only says the words just before it), and no table whose header row has the same name in two cells side by
// side (the scoreboard's two 「安打」).
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const PAGES = ['Overview', 'Analytics', 'Pitching', 'Records', 'Profile', 'Leaderboard', 'Compare', 'Health', 'Lineup', 'Games', 'Glossary', 'Changelog'];

async function scan(page) {
  return page.evaluate(() => {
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
  });
}

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  const results = [];
  try {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({viewport: {width, height: 900}, isMobile: width < 768, hasTouch: width < 1200});
      await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => d.dismiss());
      await page.goto(url + '/');
      await page.waitForFunction(() => typeof allLogs !== 'undefined' && allLogs.length && !document.documentElement.classList.contains('fl-booting'), null, {timeout: 60000});
      const fails = [];
      for (const p of PAGES) {
        await page.evaluate(t => new Promise(r => { if (window.uiNavigation?.openPage) uiNavigation.openPage(t); else switchMainTab('tab' + t); setTimeout(r, 1500); }), p);
        const found = await scan(page);
        found.notes.forEach(t => fails.push(`${p}@${width} 「X（X）」: ${t}`));
        found.heads.forEach(t => fails.push(`${p}@${width} header twice: ${t}`));
      }
      assert.deepEqual(fails, [], 'no name repeats itself');
      assert.deepEqual(errors, []);
      results.push({width, passed: true});
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(error => { console.error(error); process.exit(1); });
