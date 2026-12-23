// Bộ nhớ trình duyệt: tách vỏ trang và dữ liệu.
// SHELL_CACHE gắn SHELL_V — đổi bản vỏ thì activate xóa cache vỏ cũ.
// DATA_CACHE cố định theo DATA_SCHEMA — giữ khi bump SHELL_V.
// Cache-first DATA chỉ cho URL có ?v= (hash manifest). Không ?v= → network-first.
// Đổi ?v= cùng pathname → xóa bản cũ khỏi DATA_CACHE (kèm Range).
// dataManifest.js / data-manifest.json: network-first (không cache-first).
// Asset Cloudflare có thể trả 200 cả file cho Range: SW cắt 206; giữ bản đủ ≤ WHOLE_MAX (LRU CAP).
// Không giữ /api, không giữ đăng nhập Google.
const SHELL_V = '20261223z11';

const SHELL_CACHE = 'qh-hue-' + SHELL_V;const DATA_SCHEMA = 'v1';const DATA_CACHE = 'qh-hue-data-' + DATA_SCHEMA;
const CAP = 150 * 1024 * 1024;
// Đủ cho mọi lô QHC/QHPK/QHCT trong asset (max ~5,3 MiB); tránh tải lại cả file mỗi lần Range.
const WHOLE_MAX = 6 * 1024 * 1024;
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const INDEX_URL = 'https://qh-cache.invalid/index';

let gate = Promise.resolve();
function locked(fn) {
  const run = gate.then(fn, fn);
  gate = run.then(() => {}, () => {});
  return run;
}

function parsed(url) {
  try { return new URL(url); } catch (e) { return null; }
}

function blocked(url) {
  const u = parsed(url);
  if (!u) return true;
  const h = u.hostname;
  if (h === 'accounts.google.com' || h === 'apis.google.com' || h === 'www.googleapis.com') return true;
  if (h === 'oauth2.googleapis.com' || h === 'earthengine.googleapis.com') return true;
  if (h === 'script.google.com' || h === 'script.googleusercontent.com') return true;
  if (h.endsWith('.run.app')) return true;
  if (u.origin === self.location.origin && u.pathname.startsWith('/api/')) return true;
  return false;
}

// PMTiles có hash nội dung ngay trong tên file (vd buildings-vt-d75e395a.pmtiles): đổi dữ liệu = đổi tên.
function hashedName(url) {
  const u = parsed(url);
  return !!(u && /[.-][0-9a-f]{8,}\.pmtiles$/i.test(u.pathname));
}

/** Dữ liệu bất biến theo nội dung: có ?v= (hash manifest) hoặc tên file chứa hash. */
function cacheFirstData(url) {
  return versioned(url) || hashedName(url);
}

function versioned(url) {
  const u = parsed(url);
  return !!(u && u.searchParams.has('v'));
}

function versionOf(url) {
  const u = parsed(url);
  return u ? (u.searchParams.get('v') || '') : '';
}

function pathKey(url) {
  const u = parsed(url);
  return u ? u.origin + u.pathname : '';
}

/** Manifest hash: luôn lấy mạng, không cache-first (tránh hash cũ sau rebuild). */
function isDataManifest(url) {
  const u = parsed(url);
  if (!u || u.origin !== self.location.origin) return false;
  return /\/data\/data-manifest\.json$/i.test(u.pathname)
    || /\/js\/dataManifest\.js$/i.test(u.pathname);
}

function shell(url) {
  const u = parsed(url);
  if (!u || u.origin !== self.location.origin) return false;
  if (isDataManifest(url)) return false;
  if (u.pathname === '/' || u.pathname === '/phan-tich-3d') return true;
  return /\.(html|js|mjs|css|webmanifest)$/.test(u.pathname);
}

function localData(url) {
  const u = parsed(url);
  return !!(u && u.origin === self.location.origin && u.pathname.startsWith('/data/'));
}

function cdnShell(url) {
  const u = parsed(url);
  if (!u) return false;
  if (u.hostname === 'unpkg.com' && u.pathname.startsWith('/leaflet@')) return true;
  if (u.hostname === 'cdn.jsdelivr.net') return true;
  return false;
}

function pmtilesUrl(url) {
  const u = parsed(url);
  return !!(u && /\.pmtiles$/i.test(u.pathname));
}

function isShellAsset(url) {
  return shell(url) || cdnShell(url);
}

function cacheNameFor(url) {
  return isShellAsset(url) ? SHELL_CACHE : DATA_CACHE;
}

const flying = new Map();
function fetchShared(request) {
  const key = rangeKey(request);
  let pending = flying.get(key);
  if (!pending) {
    pending = fetch(request).finally(() => { flying.delete(key); });
    flying.set(key, pending);
  }
  return pending.then((res) => res.clone());
}

function hugeTiles(url) {
  return url.includes('/gba/buildings.pmtiles');
}

function cacheable(url) {
  if (blocked(url)) return false;
  if (isDataManifest(url)) return true;
  if (shell(url) || localData(url) || cdnShell(url)) return true;
  if (hugeTiles(url)) return true;
  if (url.startsWith(GCS)) return true;
  // Proxy /gcs/ cùng origin (PMTiles quy hoạch, chân công trình GBA trên GCS).
  try { const u = new URL(url); if (u.origin === self.location.origin && u.pathname.startsWith('/gcs/')) return true; } catch (e) { /* bỏ */ }
  return false;
}

function pinOf(url) {
  return isShellAsset(url);
}

function longLived(res) {
  const cc = res.headers.get('cache-control') || '';
  const m = /max-age=(\d+)/.exec(cc);
  return !!(m && Number(m[1]) >= 86400);
}

function rangeKey(request) {
  const range = request.headers.get('range');
  if (!range) return request.url;
  const url = request.url + (request.url.includes('?') ? '&' : '?') + 'qh-range=' + encodeURIComponent(range);
  return url;
}

function cacheHeaders(fromCache) {
  return fromCache ? { 'X-QH-Cache': 'sw' } : {};
}

function partial(buf, contentRange, contentType, fromCache) {
  return new Response(buf, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': contentType || 'application/octet-stream',
      'Content-Length': String(buf.byteLength),
      'Content-Range': contentRange,
      'Accept-Ranges': 'bytes',
      ...cacheHeaders(fromCache)
    }
  });
}

function sliceRange(buf, range, contentType, fromCache) {
  const total = buf.byteLength;
  const m = /^bytes=(\d+)-(\d*)$/i.exec(range || '');
  if (!m) {
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType || 'application/octet-stream',
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        ...cacheHeaders(fromCache)
      }
    });
  }
  const start = Number(m[1]);
  let end = m[2] === '' ? total - 1 : Number(m[2]);
  if (!Number.isFinite(start) || start >= total) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  }
  end = Math.min(end, total - 1);
  const body = buf.slice(start, end + 1);
  return partial(body, `bytes ${start}-${end}/${total}`, contentType, fromCache);
}

async function readIndex(cache) {
  const hit = await cache.match(INDEX_URL);
  if (!hit) return [];
  try {
    const doc = await hit.json();
    return Array.isArray(doc.items) ? doc.items : [];
  } catch (e) { return []; }
}

async function writeIndex(cache, items) {
  await cache.put(INDEX_URL, new Response(JSON.stringify({ items }), {
    headers: { 'Content-Type': 'application/json' }
  }));
}

async function remember(cache, key, bytes, pin) {
  await locked(async () => {
    const items = (await readIndex(cache)).filter((it) => it.key !== key && it.key !== INDEX_URL);
    items.push({ key, bytes: bytes || 0, at: Date.now(), pin: !!pin });
    let total = items.reduce((sum, it) => sum + (it.bytes || 0), 0);
    items.sort((a, b) => a.at - b.at);
    const drop = [];
    while (total > CAP) {
      const idx = items.findIndex((it) => !it.pin);
      if (idx < 0) break;
      total -= items[idx].bytes || 0;
      drop.push(items[idx].key);
      items.splice(idx, 1);
    }
    await Promise.all(drop.map((k) => cache.delete(k)));
    await writeIndex(cache, items);
  });
}

async function touch(cache, key) {
  await locked(async () => {
    const items = await readIndex(cache);
    const hit = items.find((it) => it.key === key);
    if (!hit) return;
    hit.at = Date.now();
    await writeIndex(cache, items);
  });
}

/** Khi ?v= đổi: xóa mọi entry cùng pathname (kể cả qh-range) phiên bản khác. */
async function purgeOtherVersions(cache, url) {
  const path = pathKey(url);
  const ver = versionOf(url);
  if (!path || !ver) return;
  await locked(async () => {
    const reqs = await cache.keys();
    const drop = [];
    for (const req of reqs) {
      if (req.url === INDEX_URL) continue;
      if (pathKey(req.url) !== path) continue;
      if (versionOf(req.url) === ver) continue;
      drop.push(req.url);
    }
    if (!drop.length) return;
    await Promise.all(drop.map((k) => cache.delete(k)));
    const items = (await readIndex(cache)).filter((it) => !drop.includes(it.key));
    await writeIndex(cache, items);
  });
}

function storedResponse(buf, headers, markCache) {
  const type = headers.get('content-type') || 'application/octet-stream';
  const out = new Headers();
  out.set('Content-Type', type);
  out.set('Content-Length', String(buf.byteLength));
  const cc = headers.get('cache-control');
  if (cc) out.set('Cache-Control', cc);
  if (markCache) out.set('X-QH-Cache', 'sw');
  return new Response(buf, { status: 200, headers: out });
}

function keepCacheName(key) {
  return key === SHELL_CACHE || key === DATA_CACHE;
}

// Bản mới KHÔNG tự chiếm trang: chờ ở trạng thái waiting tới khi người dùng bấm «Tải lại»
// trên banner (trang gửi qh-skip-waiting). Lần cài đầu (chưa có SW) trình duyệt tự activate.
self.addEventListener('install', () => {});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'qh-skip-waiting') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !keepCacheName(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
    const pages = await self.clients.matchAll({ type: 'window' });
    pages.forEach((page) => page.postMessage({ type: 'qh-shell', v: SHELL_V }));
  })());
});

// Soak/diag: entries DATA_CACHE + flying (fetchShared) — không giữ Response ngoài Map.
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'qh-diag' || !event.ports || !event.ports[0]) return;
  const port = event.ports[0];
  (async () => {
    let dataEntries = 0;
    let dataBytes = 0;
    try {
      const cache = await caches.open(DATA_CACHE);
      const keys = await cache.keys();
      dataEntries = keys.length;
      for (const req of keys) {
        const res = await cache.match(req);
        if (!res) continue;
        const cl = Number(res.headers.get('content-length') || 0);
        if (cl > 0) dataBytes += cl;
      }
    } catch (e) { /* bỏ */ }
    port.postMessage({
      flying: flying.size,
      dataCache: DATA_CACHE,
      shellCache: SHELL_CACHE,
      dataEntries,
      dataBytes
    });
  })();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !cacheable(request.url)) return;
  event.respondWith(serve(request));
});

async function putVersioned(cache, url, buf, headers, pin) {
  if (!cacheFirstData(url)) return;
  if (versioned(url)) await purgeOtherVersions(cache, url);
  await cache.put(url, storedResponse(buf, headers, true));
  await remember(cache, url, buf.byteLength, !!pin);
}

async function servePmtiles(cache, request) {
  // Chỉ cache-first khi có ?v=; không phiên bản → network-first, không ghi DATA_CACHE.
  const canCache = cacheFirstData(request.url);
  const range = request.headers.get('range');
  if (!range) {
    if (canCache) {
      const hit = await cache.match(request.url);
      if (hit) {
        touch(cache, request.url);
        return hit;
      }
    }
    const res = await fetchShared(request);
    if (!res.ok || res.type === 'opaque' || res.type === 'opaqueredirect') return res;
    const buf = await res.arrayBuffer();
    if (canCache && buf.byteLength && buf.byteLength <= WHOLE_MAX) {
      try { await putVersioned(cache, request.url, buf, res.headers, false); }
      catch (e) { /* quota */ }
    }
    return storedResponse(buf, res.headers, false);
  }
  if (canCache) {
    const ranged = rangeKey(request);
    const hit = await cache.match(ranged);
    if (hit) {
      touch(cache, ranged);
      const contentRange = hit.headers.get('x-content-range');
      if (contentRange) return partial(await hit.arrayBuffer(), contentRange, hit.headers.get('content-type'), true);
      return hit;
    }
    const full = await cache.match(request.url);
    if (full) {
      touch(cache, request.url);
      return sliceRange(await full.arrayBuffer(), range, full.headers.get('content-type'), true);
    }
  }
  const res = await fetchShared(request);
  if (res.type === 'opaque' || res.type === 'opaqueredirect') return res;
  if (res.status === 206) {
    if (canCache) return cacheRange(cache, request, range, res);
    return res;
  }
  if (!res.ok) return res;
  const buf = await res.arrayBuffer();
  const type = res.headers.get('content-type') || 'application/octet-stream';
  if (canCache && buf.byteLength && buf.byteLength <= WHOLE_MAX) {
    try { await putVersioned(cache, request.url, buf, res.headers, false); }
    catch (e) { /* quota */ }
  }
  return sliceRange(buf, range, type, false);
}

async function serveNetworkFirst(request) {
  return fetch(request);
}

async function serve(request) {
  if (isDataManifest(request.url)) return serveNetworkFirst(request);

  const cache = await caches.open(cacheNameFor(request.url));
  const range = request.headers.get('range');
  if (hugeTiles(request.url) && !range) return fetch(request);
  if (pmtilesUrl(request.url)) return servePmtiles(cache, request);

  // Dữ liệu / GCS không ?v=: network-first — tránh stale vĩnh viễn trong DATA_CACHE.
  // Nhược điểm: mỗi lần mở trang trả phí mạng cho file chưa gắn hash manifest.
  if (!isShellAsset(request.url) && !cacheFirstData(request.url)) {
    return serveNetworkFirst(request);
  }

  if (!range) {
    const hit = await cache.match(request);
    if (hit) {
      touch(cache, request.url);
      return hit;
    }
  } else {
    const hit = await cache.match(rangeKey(request));
    if (hit) {
      touch(cache, rangeKey(request));
      const contentRange = hit.headers.get('x-content-range');
      if (contentRange) return partial(await hit.arrayBuffer(), contentRange, hit.headers.get('content-type'), true);
      return hit;
    }
    const full = await cache.match(request.url);
    if (full) {
      touch(cache, request.url);
      return sliceRange(await full.arrayBuffer(), range, full.headers.get('content-type'), true);
    }
  }

  const res = await fetch(request);
  if (res.type === 'opaqueredirect') return res;
  if (res.type === 'opaque') {
    if (pinOf(request.url)) {
      try {
        await cache.put(range ? rangeKey(request) : request.url, res.clone());
        await remember(cache, range ? rangeKey(request) : request.url, 0, true);
      } catch (e) { /* quota */ }
    }
    return res;
  }
  const keep = pinOf(request.url) || cacheFirstData(request.url) || longLived(res);
  if (!keep) return res;
  if (res.status === 206) return cacheRange(cache, request, range, res);
  if (!res.ok) return res;
  const buf = await res.clone().arrayBuffer();
  const total = Number((res.headers.get('content-range') || '').split('/')[1]) || buf.byteLength;
  if (range && total > 0 && total <= WHOLE_MAX && cacheFirstData(request.url)) {
    try {
      const full = await fetch(new Request(request.url, { method: 'GET' }));
      if (full.ok && full.status !== 206) {
        const all = await full.arrayBuffer();
        if (all.byteLength <= WHOLE_MAX) {
          await putVersioned(cache, request.url, all, full.headers, pinOf(request.url));
          return sliceRange(all, range, full.headers.get('content-type'), false);
        }
      }
    } catch (e) { /* giữ bản Range */ }
  }
  if (buf.byteLength && buf.byteLength <= CAP) {
    try {
      if (cacheFirstData(request.url) && !pinOf(request.url)) {
        await putVersioned(cache, request.url, buf, res.headers, false);
      } else {
        await cache.put(request.url, storedResponse(buf, res.headers, true));
        await remember(cache, request.url, buf.byteLength, pinOf(request.url));
      }
    } catch (e) { /* quota */ }
  }
  return res;
}

async function cacheRange(cache, request, range, res) {
  const contentRange = res.headers.get('content-range');
  const body = res.status === 206 ? res : null;
  if (res.status === 206 && contentRange && cacheFirstData(request.url)) {
    try {
      await purgeOtherVersions(cache, request.url);
      const stored = new Response(res.clone().body, {
        status: 200,
        headers: {
          'Content-Type': res.headers.get('content-type') || 'application/octet-stream',
          'X-Content-Range': contentRange,
          'X-QH-Cache': 'sw'
        }
      });
      const key = rangeKey(request);
      await cache.put(key, stored);
      const len = Number(res.headers.get('content-length')) || 0;
      await remember(cache, key, len, false);
    } catch (e) { /* quota */ }
    return res;
  }
  if (body) return body;
  if (range && res.ok) {
    const buf = await res.clone().arrayBuffer();
    return sliceRange(buf, range, res.headers.get('content-type'));
  }
  return res;
}
