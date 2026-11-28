// Filled automatically from file contents by scripts/build-pwa.cjs. No credential is embedded here.
const RELEASE = null; // generated-release
const VERSION = RELEASE && RELEASE.version;
const CACHE = `tkaero-shell-${VERSION}`;
let disabled = false;
const scope = () => new URL(self.registration.scope);
const absolute = file => new URL(file, scope()).href;
const declaration = /const GITHUB_TOKEN = [^;\r\n]*;/g;
async function offlinePage(response) {
  const html = await response.text();
  if ((html.match(declaration) || []).length !== 1) throw new Error('Unrecognized offline shell; refused to cache');
  return new Response(html.replace(declaration, "const GITHUB_TOKEN = ''; window.BASEBALL_OFFLINE_SHELL = true;"), {
    headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}
  });
}
// WO-05 B8-4: a network read for page opening. It waits at most 3 s for the server to answer, so offline or a dead link
// still opens the snapshot quickly; once the server has answered, a slow connection (4G) gets up to 15 s in all to
// deliver the body instead of being taken for offline.
async function liveText(url) {
  const controller = new AbortController();
  const started = Date.now();
  let timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(url, {cache: 'no-store', signal: controller.signal});
    clearTimeout(timer);
    if (!response.ok) return {ok: false, status: response.status};
    timer = setTimeout(() => controller.abort(), Math.max(0, 15000 - (Date.now() - started)));
    return {ok: true, text: await response.text()};
  } finally { clearTimeout(timer); }
}
async function verified(response, hash) {
  if (!response.ok || response.type === 'opaque') throw new Error('Release resource unavailable');
  const bytes = await response.clone().arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
  if (digest !== hash) throw new Error('Release resource integrity mismatch');
  return response;
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (!RELEASE) throw new Error('Release must be built before deployment');
    try {
      const cache = await caches.open(CACHE);
      // Files that did not change are taken from a release already complete on this device (checked against this
      // release's hash, so a stale copy is never reused); only the rest are downloaded, several at a time. A release
      // usually changes a few scripts, so the update is ready in seconds instead of re-downloading every file.
      const installed = [];
      for (const key of await caches.keys()) {
        if (!key.startsWith('tkaero-shell-') || key === CACHE) continue;
        const old = await caches.open(key);
        if (await old.match(absolute('__complete'))) installed.push(old);
      }
      const reuse = async entry => {
        if (entry.file === 'index.html') return null; // stored rewritten for offline use, always fetched fresh
        for (const old of installed) {
          const hit = await old.match(absolute(entry.url));
          if (hit) { try { return await verified(hit, entry.sha256); } catch (_) { /* changed: download it */ } }
        }
        return null;
      };
      const store = async entry => {
        const kept = await reuse(entry);
        if (kept) return cache.put(absolute(entry.url), kept);
        const response = await verified(await fetch(absolute(entry.url), {cache: 'no-store'}), entry.sha256);
        await cache.put(absolute(entry.url), entry.file === 'index.html' ? await offlinePage(response) : response);
      };
      const queue = RELEASE.files.slice();
      await Promise.all(Array.from({length: 6}, async () => { while (queue.length) await store(queue.shift()); }));
      await cache.put(absolute('__complete'), new Response(VERSION));
    } catch (error) { await caches.delete(CACHE); throw error; }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (!key.startsWith('tkaero-shell-') || key === CACHE) continue;
      const complete = await (await caches.open(key)).match(absolute('__complete'));
      // Another installer can be downloading while this waiting release is accepted. Do not erase its staging cache.
      if (complete || !/^tkaero-shell-[a-f0-9]{24}$/.test(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
// Legacy clients lack the operation guard: close/reopen them after saving; never honor unguarded SKIP_WAITING.
self.addEventListener('message', event => {
  if (event.data?.type !== 'ACTIVATE_RELEASE' || !event.source) return;
  event.waitUntil((async () => {
    const clients = (await self.clients.matchAll({type: 'window', includeUncontrolled: true})).filter(client => client.url.startsWith(scope().href));
    const states = await Promise.all(clients.map(client => new Promise(resolve => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); resolve(false); }, 3000);
      channel.port1.onmessage = answer => { clearTimeout(timer); channel.port1.close(); resolve(answer.data?.safe === true); };
      client.postMessage({type: 'CHECK_UPDATE_SAFETY'}, [channel.port2]);
    })));
    if (states.length && states.every(Boolean)) {
      event.source.postMessage({type: 'RELEASE_ACTIVATING'});
      await self.skipWaiting();
    } else event.source.postMessage({type: 'RELEASE_BLOCKED'});
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !RELEASE) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scope().pathname)) return;
  const file = url.pathname.slice(scope().pathname.length);
  if (file.startsWith('data/') || file.startsWith('api/') || url.searchParams.has('auth_code')) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      // WO-03 B8: stale-while-revalidate. The page is this worker's verified snapshot (stale); the kill switch and the
      // live page's public declaration are fetched at the same time, not one after the other. A server that does not
      // answer within 3 s opens the snapshot as the offline shell (its notice offers a retry); WO-05 B8-4: a server
      // that answers but sends slowly (4G) is waited for (liveText). New releases are checked by pwa.js as before.
      const killSwitch = (async () => {
        try {
          const config = await liveText(absolute('app-config.js'));
          if (config.ok && /^\s*serviceWorker:\s*false\b/m.test(config.text)) {
            disabled = true;
            await (await caches.open(CACHE)).put(absolute('__pwa_disabled'), new Response('1'));
            return true;
          }
        } catch (_) { /* keep installed snapshot */ }
        return false;
      })();
      // Restore only the original public declaration, in memory. Never cache the live page or credential.
      const liveDeclaration = (async () => {
        try {
          let live = await liveText(absolute('index.html'));
          // WO-05 B8-4: a CDN can keep serving an error it cached for this exact address (a 404 from while the site was
          // unavailable) after the site is back. Ask once more at an address it has never cached, so a recovered site
          // opens normally instead of the offline shell, and the notice's retry works without reinstalling.
          if (!live.ok) live = await liveText(absolute(`index.html?fresh=${Date.now()}`));
          if (!live.ok) return null;
          const matches = live.text.match(declaration);
          return matches?.length === 1 ? matches[0] : null; // unrecognized live page: offline shell
        } catch (_) { return null; } // offline, or no answer within 3 s
      })();
      const [off, live, cached] = await Promise.all([killSwitch, liveDeclaration, caches.open(CACHE).then(cache => cache.match(absolute('index.html')))]);
      if (off) return fetch(request, {cache: 'no-store'});
      if (!cached) return new Response('離線版本不完整，請連線後重新開啟。', {status: 503});
      // HTML/JS/CSS always come from this worker's complete verified snapshot, even during a new deployment.
      if (!live) return cached;
      const html = (await cached.text()).replace("const GITHUB_TOKEN = ''; window.BASEBALL_OFFLINE_SHELL = true;", () => live);
      return new Response(html, {headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}});
    })());
    return;
  }
  const entry = RELEASE.files.find(entry => entry.file === file && entry.file !== 'index.html');
  if (!entry) return;
  event.respondWith((async () => {
    // A deployed kill switch must also bypass old resource hashes, including after worker process eviction.
    if (disabled || await (await caches.open(CACHE)).match(absolute('__pwa_disabled'))) return fetch(request, {cache: 'no-store'});
    // Fail closed rather than silently substituting new JS for a still-open old document.
    if (url.searchParams.has('v') && url.searchParams.get('v') !== new URL(entry.url, scope()).searchParams.get('v')) return new Response('此分頁版本已更新，請儲存後重新開啟。', {status: 409});
    return await (await caches.open(CACHE)).match(absolute(entry.url)) || new Response('程式快取不完整，請連線後重開。', {status: 503});
  })());
});
