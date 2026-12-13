// DD-32 tab-open measurement (WO-28 G3 tool, moved into the repo by WO-17 G2 / WO13-R11): first open of a main tab
// (fresh page each run), BASE vs current, interleaved. Normally started through tests/perf/run.cjs (one line).
// Conditions (WO-13 BASELINE / DD-32): Chrome (channel 'chrome', headless), 390x844, DPR 2, isMobile+hasTouch,
// /?tabs&motion, GitHub hosts aborted, CPU throttle via CDP only during the measured open (setup at 1x).
// Per run: click the tab's nav button (#btnTab...) inside the page -> measure
//   clickMs   synchronous time of the click handler (switch + render)
//   visMs     first frame where the page's first visible section shows painted content (in view, opacity > 0.05)
//   readyMs   content visible AND stable: all in-view pieces at full opacity, no entrance pending, and the panel's DOM
//             has not changed for 500 ms (ready = the later of the last panel mutation and the last not-settled frame)
//   loafN / loafSumB / loafMaxB / loafMaxD   long-animation-frames from the click to ready+500 ms
//   ltN / ltSum                              long tasks in the same window
// Usage: node tests/perf/tabload.cjs --out raw.json --reps 20 --cpu 6 --tabs Records,Profile --ports <basePort>,<curPort>
// Frame rate: headless Chrome paces requestAnimationFrame at 60 Hz (checked in run.cjs: fps is written to the summary).
const fs = require('node:fs');
const {chromium} = require('playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'raw.json'), REPS = +arg('reps', 15), CPU = +arg('cpu', 6);
const TABS = arg('tabs', 'Records').split(','), [PB, PC] = arg('ports', '54483,54484').split(',');
const VERS = [['base', PB], ['cur', PC]];

const INSTR = () => {
  const M = window.__pm = {loaf: [], lt: []};
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) M.loaf.push({s: e.startTime, d: e.duration, b: e.blockingDuration, sc: [...(e.scripts || [])].sort((a, b) => b.duration - a.duration).slice(0, 3).map(x => `${(x.sourceURL || '').split('/').pop()}:${x.sourceFunctionName || x.invoker || ''}:${Math.round(x.duration)}`)}); }).observe({type: 'long-animation-frame', buffered: true}); } catch (e) {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) M.lt.push({s: e.startTime, d: e.duration}); }).observe({type: 'longtask', buffered: true}); } catch (e) {}
};

// Runs in the page: click the nav button, then watch frames until the panel is visible and stable.
const MEASURE = ({tab, maxMs}) => new Promise(resolve => {
  const panel = () => document.getElementById('panel' + tab);
  const btn = document.getElementById('btnTab' + tab);
  const opacityOf = el => { let o = 1; for (let x = el; x && x !== document.body; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o; };
  let lastMut = 0, mo = null;
  const state = () => {
    const p = panel();
    if (!p || p.classList.contains('hidden') || !p.getClientRects().length) return {vis: false, settled: false};
    const secs = [...p.querySelectorAll('section')].filter(s => !s.parentElement.closest('section') && s.getClientRects().length);
    const root = secs[0] || p;
    if (typeof root.checkVisibility === 'function' && !root.checkVisibility({contentVisibilityAuto: true})) return {vis: false, settled: false};
    const pieces = [...root.querySelectorAll('h2, h3, h4, [data-record-card], .grid > div, ol, ul, canvas, table, p')].filter(e => e.getClientRects().length);
    const inView = pieces.filter(e => { const b = e.getBoundingClientRect(); return b.bottom > 60 && b.top < innerHeight - 60 && b.height > 0; });
    if (!inView.length) return {vis: false, settled: false, n: 0};
    const ops = inView.map(opacityOf);
    const vis = ops.some(o => o > 0.05);
    const pending = [...root.querySelectorAll('[data-fl-enter]')].some(e => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; });
    return {vis, settled: vis && !pending && ops.every(o => o > 0.99), n: inView.length};
  };
  // The click runs as an ordinary task (setTimeout), so long-animation-frame attributes it like a real tap.
  setTimeout(() => {
    const t0 = performance.now();
    // Watch the target panel only (other pages / the clock do not count as "this page still changing").
    const watch = () => { const p = panel(); if (p && !mo) { mo = new MutationObserver(() => { lastMut = performance.now(); }); mo.observe(p, {subtree: true, childList: true, attributes: true, characterData: true}); } };
    watch();
    btn.click();
    const clickMs = performance.now() - t0;
    watch();
    let visSeen = null, visMs = null, lastUnsettled = clickMs, frames = 0, lastN = 0, pendingSettle = false;
    const tick = () => {
      const now = performance.now(); frames++;
      const t = now - t0;
      // A state seen in frame N's callback is on screen by frame N+1's callback.
      if (visSeen != null && visMs == null) visMs = t;
      if (pendingSettle) { lastUnsettled = t; pendingSettle = false; }
      const s = state();
      lastN = s.n || lastN;
      if (s.vis && visSeen == null) visSeen = t;
      if (!s.settled) pendingSettle = true;
      const mut = lastMut ? lastMut - t0 : 0;
      const ready = Math.max(lastUnsettled, mut);
      if ((visMs != null && !pendingSettle && t - ready >= 500) || t > maxMs) {
        if (mo) mo.disconnect();
        window.__win = {t0, end: t0 + ready + 500};
        resolve({clickMs: +clickMs.toFixed(1), visMs: visMs == null ? null : +visMs.toFixed(1), readyMs: +ready.toFixed(1), timeout: t > maxMs, lastMutMs: +mut.toFixed(1), frames, inView: lastN});
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, 0);
});

const LONGFRAMES = () => {
  const {t0, end} = window.__win;
  const lo = window.__pm.loaf.filter(e => e.s + e.d >= t0 && e.s <= end);
  const lt = window.__pm.lt.filter(e => e.s + e.d >= t0 && e.s <= end);
  const top = [...lo].sort((a, b) => b.b - a.b)[0];
  return {loafN: lo.length, loafSumB: Math.round(lo.reduce((a, e) => a + e.b, 0)), loafMaxB: lo.length ? Math.round(Math.max(...lo.map(e => e.b))) : 0, loafMaxD: lo.length ? Math.round(Math.max(...lo.map(e => e.d))) : 0,
    loafTop: top ? top.sc.join(' | ') : '', ltN: lt.length, ltSum: Math.round(lt.reduce((a, e) => a + e.d, 0)), ltMax: lt.length ? Math.round(Math.max(...lt.map(e => e.d))) : 0};
};

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const rows = [];
  const errors = [];
  for (let rep = 0; rep < REPS; rep++) {
    for (const tab of TABS) {
      const order = rep % 2 ? [...VERS].reverse() : VERS; // alternate which version goes first
      for (const [ver, port] of order) {
        const ctx = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
        await ctx.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, r => r.abort());
        await ctx.addInitScript(INSTR);
        const page = await ctx.newPage();
        page.on('pageerror', e => errors.push(`${ver}/${tab}: ${String(e).slice(0, 160)}`));
        const cdp = await ctx.newCDPSession(page);
        try {
          await page.goto(`http://127.0.0.1:${port}/?tabs&motion`);
          await page.waitForFunction(() => window.teamRecords && !document.documentElement.classList.contains('fl-booting') && !(document.getElementById('syncStatusBadge')?.textContent || '').includes('連線同步中'), null, {timeout: 60000});
          await page.waitForTimeout(1500);
          await cdp.send('Emulation.setCPUThrottlingRate', {rate: CPU});
          const r = await page.evaluate(MEASURE, {tab, maxMs: 15000});
          await page.waitForTimeout(1000); // let the performance observers deliver
          await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
          Object.assign(r, await page.evaluate(LONGFRAMES));
          rows.push({rep, tab, ver, cpu: CPU, ...r});
          console.log(JSON.stringify(rows[rows.length - 1]));
        } catch (e) { errors.push(`${ver}/${tab}/rep${rep}: ${String(e).slice(0, 200)}`); console.error(ver, tab, rep, String(e).slice(0, 200)); }
        await ctx.close();
      }
    }
    fs.writeFileSync(OUT, JSON.stringify({cpu: CPU, reps: REPS, tabs: TABS, rows, errors}, null, 1));
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
