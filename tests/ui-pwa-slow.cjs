// WO-03 B8: the installed site opens from its verified snapshot even when the network is slow. The service worker
// fetches the kill switch and the live page together and waits at most 3 s; past that the snapshot opens as the
// offline shell (with its notice), and on a normal network the full page (not the offline shell) opens as before.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';
const appUrl = `${url}/baseball-stats/`;
const output = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'baseball-ui-qa');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  fs.mkdirSync(output, {recursive: true});
  const context = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'baseball-pwa-slow-')), {
    channel: 'chrome', headless: true, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true
  });
  const result = {};
  try {
    await context.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, route => route.abort());
    let delay = 0;
    let workerFetches = 0;
    // Only the worker's own requests for the live page and the kill switch are slowed (the page's requests are not).
    await context.route(/\/baseball-stats\/(index\.html|app-config\.js)$/, async route => {
      if (route.request().serviceWorker()) workerFetches++;
      if (delay && route.request().serviceWorker()) await wait(delay);
      await route.continue().catch(() => {});
    });
    const page = await context.newPage();
    await page.goto(`${appUrl}?pwa`);
    await page.waitForFunction(() => navigator.serviceWorker.controller || window.__pwaRegistration?.active, null, {timeout: 30000});
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {timeout: 20000});

    // Normal network: the full page, not the offline shell.
    let t0 = Date.now();
    await page.reload({waitUntil: 'domcontentloaded'});
    result.normalMs = Date.now() - t0;
    assert.notEqual(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, 'normal network opens the full page');
    assert.ok(workerFetches > 0, 'the worker fetched the live page through the network');

    // Network slower than the limit: the snapshot opens within about 3 s as the offline shell, with its notice.
    delay = 8000;
    t0 = Date.now();
    await page.reload({waitUntil: 'domcontentloaded', timeout: 15000});
    result.slowMs = Date.now() - t0;
    assert.ok(result.slowMs < 5500, `slow network: page opened after ${result.slowMs} ms (limit 3 s plus load)`);
    assert.equal(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, 'slow network: credential-free offline shell');
    await page.waitForSelector('#uiOfflineBar', {timeout: 10000});
    assert.match(await page.locator('#uiOfflineBar').innerText(), /離線中/);
    await page.screenshot({path: path.join(output, 'pwa-slow-390.png')});

    // Back to normal: the next open is the full page again.
    delay = 0;
    await page.reload({waitUntil: 'domcontentloaded'});
    assert.notEqual(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, 'after the network recovers, the full page opens');

    // WO-05 B8-4 (AC-12) 1: the live page answers 404 (the site was unavailable): the snapshot opens as the offline shell.
    // Then the site is back but the CDN still serves its cached 404 at the usual address (2026-11-24 on PO's Android).
    // One tap on the notice's retry must bring back the normal page, without reinstalling.
    let down = false;
    let stale404 = false;
    const freshAsks = [];
    await context.route(/\/baseball-stats\/index\.html(\?.*)?$/, async route => {
      const asked = new URL(route.request().url());
      if (asked.searchParams.has('fresh')) freshAsks.push(route.request().serviceWorker() ? 'worker' : 'page');
      if (down || (stale404 && !asked.search)) return route.fulfill({status: 404, contentType: 'text/html', body: '<h1>404</h1>'});
      return route.fallback();
    });
    down = true;
    await page.reload({waitUntil: 'domcontentloaded'});
    assert.equal(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, '404: the snapshot opens as the offline shell');
    await page.waitForSelector('#uiOfflineBar [data-act="retry"]', {timeout: 10000});
    // Retry while the site is still down: no reload into the same shell; the notice says it is still unreachable.
    await page.click('#uiOfflineBar [data-act="retry"]');
    await page.waitForFunction(() => /仍連不上/.test(document.getElementById('uiOfflineBar')?.innerText || ''), null, {timeout: 20000});
    assert.equal(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, 'still down: stays on the offline shell');
    down = false;
    stale404 = true;
    await Promise.all([page.waitForEvent('load', {timeout: 30000}), page.click('#uiOfflineBar [data-act="retry"]')]);
    result.retry = {freshAsks: freshAsks.slice()};
    assert.notEqual(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, 'site back (CDN still 404 at the usual address): one retry opens the normal page');
    assert.equal(await page.locator('#uiOfflineBar').count(), 0, 'site back: no offline notice');
    assert.ok(freshAsks.includes('worker'), 'the worker asked an uncached address');
    stale404 = false;

    // WO-05 B8-4 (AC-12) 2: a slow connection (4G). The server answers within the worker's 3 s but the page takes more
    // than 3 s to arrive: this is not offline, the full page must open (sw.js liveText: 3 s for the headers, 15 s in all).
    // WO-07 G2: this used DevTools "Slow 4G" (562.5 ms latency, 1.6 Mbps × 0.9). After the app script moved out of
    // index.html into app-*.js the page is ~208 KB instead of ~633 KB and arrived in ~2 s, so the case was no longer
    // exercised. The profile now follows the size of what it throttles, so a page that grows or shrinks still tests the
    // same path: headers after a fixed 1 s (2 s margin to the 3 s cut-off) and each body spread over ~5 s
    // (bandwidth = body bytes ÷ 5 s), about 6 s in all. The measured sizes and times go into the result (slow4gProfile).
    const SLOW_LATENCY_MS = 1000, SLOW_BODY_MS = 5000;
    result.slow4gProfile = [];
    const throttle = http.createServer((req, res) => {
      const asked = Date.now();
      setTimeout(() => {
        http.get(new URL(req.url, url), upstream => {
          res.writeHead(upstream.statusCode, {'Content-Type': upstream.headers['content-type'] || 'application/octet-stream', 'Cache-Control': 'no-store'});
          const headerMs = Date.now() - asked;
          const chunks = [];
          upstream.on('data', chunk => chunks.push(chunk));
          upstream.on('end', () => {
            const body = Buffer.concat(chunks);
            const step = 16384;
            const bytesPerSecond = body.length / (SLOW_BODY_MS / 1000);
            let at = 0;
            // Each piece waits for its own size at that rate, so a body of any size (even a tiny one) ends after ~5 s.
            const send = () => {
              if (at >= body.length) {
                result.slow4gProfile.push({path: new URL(req.url, url).pathname, bytes: body.length, kbps: Math.round(bytesPerSecond * 8 / 1000), headerMs, totalMs: Date.now() - asked});
                return res.end();
              }
              const piece = body.subarray(at, at + step);
              at += piece.length;
              setTimeout(() => { res.write(piece); send(); }, piece.length / bytesPerSecond * 1000);
            };
            send();
          });
        }).on('error', () => res.destroy());
      }, SLOW_LATENCY_MS);
    });
    await new Promise(resolve => throttle.listen(0, '127.0.0.1', resolve));
    const throttleOrigin = `http://127.0.0.1:${throttle.address().port}`;
    let slow4g = false;
    await context.route(/\/baseball-stats\/(index\.html|app-config\.js)(\?.*)?$/, route => {
      if (!slow4g || !route.request().serviceWorker()) return route.fallback();
      const asked = new URL(route.request().url());
      return route.continue({url: throttleOrigin + asked.pathname.replace(/^\/baseball-stats/, '') + asked.search});
    });
    try {
      slow4g = true;
      t0 = Date.now();
      await page.reload({waitUntil: 'domcontentloaded', timeout: 30000});
      result.slow4gMs = Date.now() - t0;
      assert.ok(result.slow4gMs > 3000, `slow 4G really took longer than 3 s (${result.slow4gMs} ms)`);
      assert.notEqual(await page.evaluate(() => window.BASEBALL_OFFLINE_SHELL), true, 'slow 4G: the full page opens, not the offline shell');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('#uiOfflineBar').count(), 0, 'slow 4G: no offline notice');
      await page.screenshot({path: path.join(output, 'pwa-slow4g-390.png')});
    } finally {
      slow4g = false;
      throttle.close();
    }
  } finally {
    await context.close();
  }
  console.log(JSON.stringify({passed: true, ...result}));
})().catch(error => { console.error(error); process.exit(1); });
