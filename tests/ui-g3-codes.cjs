// Isolated preview only: WO-20 G3 round 2 (總監 on PO-292, 12/19). The advanced numbers keep their codes on screen
// (OPS, OPS+, wOBA+, wRC+, ISO, WHIP, FIP); every code shown has a detail (a tap opens it, first line = the Chinese
// name) or sits in a chart or a chart's picker; the Chinese names of those codes are left only in the glossary and in the
// detail itself; one place never says both (「OPS（整體攻擊）」). Common names stay Chinese (打擊率, 上壘率, 長打率…).
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const PAGES = ['Overview', 'Analytics', 'Pitching', 'Records', 'Profile', 'Leaderboard', 'Compare', 'Health', 'Lineup', 'Games'];
const ZH_NAME = {'OPS': '整體攻擊', 'OPS+': '攻擊指數', 'wOBA+': '綜合打擊指數', 'wRC+': '得分創造指數', 'ISO': '長打力',
  'BABIP': '場內安打率', 'WHIP': '每局被上壘', 'FIP': '獨立防禦率'};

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
      let shown = 0;
      for (const p of PAGES) {
        await page.evaluate(t => new Promise(r => { if (window.uiNavigation?.openPage) uiNavigation.openPage(t); else switchMainTab('tab' + t); setTimeout(r, 1500); }), p);
        const found = await page.evaluate(() => {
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
        });
        assert.deepEqual(found.bare, [], `${p}@${width}: every code shown opens a detail or sits in a chart`);
        assert.deepEqual(found.zh, [], `${p}@${width}: the Chinese names of the eight codes stay in the glossary and the detail`);
        assert.deepEqual(found.pair, [], `${p}@${width}: one name per place`);
        shown += found.codes;
      }
      assert.ok(shown > 20, `codes are shown (${shown})`);
      // A tap on a code opens its detail; the first line starts with the Chinese name.
      await page.evaluate(t => new Promise(r => { if (window.uiNavigation?.openPage) uiNavigation.openPage(t); else switchMainTab('tab' + t); setTimeout(r, 1500); }), 'Profile');
      const codes = await page.evaluate(() => [...new Set([...document.querySelectorAll('main abbr.g3-code')].filter(a => a.getClientRects().length).map(a => a.textContent))]);
      assert.ok(codes.includes('OPS+') && codes.includes('ISO'), `the profile shows OPS+ and ISO as codes (${codes})`);
      for (const code of codes) {
        const first = await page.evaluate(c => {
          const tag = [...document.querySelectorAll('main abbr.g3-code')].find(a => a.getClientRects().length && a.textContent === c);
          tag.scrollIntoView({block: 'center'}); tag.click();
          const text = document.querySelector('.ui-touch-detail span')?.textContent || '';
          window.uiTouchDetail?.close();
          return text.split('\n')[0];
        }, code);
        assert.ok(first.startsWith(ZH_NAME[code]) || first.startsWith(`${code}（${ZH_NAME[code]}`), `${code}: the detail starts with ${ZH_NAME[code]} (got 「${first}」)`);
      }
      // The radar's axis names are the same codes.
      const axes = await page.evaluate(() => (window.Chart && Chart.getChart(document.getElementById('radarChart'))?.data.labels || []).map(l => [].concat(l)[0])); // G3 round 2 (G3_VERIFY 3): each label is [axis name, value line…]
      assert.ok(axes.includes('ISO') && axes.includes('場內安打率'), `radar axes use the codes (${axes})`);
      assert.deepEqual(errors, []);
      results.push({width, codes: shown, tapped: codes.length, passed: true});
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({passed: results.length, results}));
})().catch(error => { console.error(error); process.exit(1); });
