import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  allow,
  allowRate,
  apiMax,
  gcsMaxFor,
  routeKind,
  objectNameFromPath,
  proxyApi,
  proxyGcs,
  normalizeByteRange,
  gcsCacheUrl,
  shouldBlockMaplibreBot,
  isKnownBotUa,
  hasAllowedAppReferrer
} from '../worker/index.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { allow: allowNode } = require('../services/rateWindow.js');

const store = new Map();
assert.equal(allow(store, 'a', 0, 2, 1000), true);
assert.equal(allow(store, 'a', 10, 2, 1000), true);
assert.equal(allow(store, 'a', 20, 2, 1000), false);
assert.equal(allow(store, 'a', 2000, 2, 1000), true);
const store2 = new Map();
assert.equal(allowNode(store2, 'a', 0, 2, 1000), true);
assert.equal(allowNode(store2, 'a', 10, 2, 1000), true);
assert.equal(allowNode(store2, 'a', 20, 2, 1000), false);

assert.equal(apiMax('https://qh-hue.example/api/gee?action=getWardStats'), 600);
assert.equal(apiMax('https://qh-hue.example/api/gee?action=getSatTile'), 2000);
assert.equal(apiMax('https://qh-hue.example/api/gee?action=getPopRasterTile'), 2000);
assert.equal(apiMax('https://qh-hue.example/api/osmClip?lat=16.46&lng=107.58&r=300'), 300);
assert.equal(apiMax('https://qh-hue.example/api/pmtilesRange?file=gba'), 2000);
assert.equal(gcsMaxFor('maplibre/qhc_10000.2c1f5f71f242.pmtiles'), 1200);
assert.equal(gcsMaxFor('gba/buildings.pmtiles'), 2000);
assert.equal(routeKind('/api/gee'), 'api');
assert.equal(routeKind('/gcs/cadastre/thuadat-2016.pmtiles'), 'gcs');
assert.equal(routeKind('/data/gba/buildings.pmtiles'), 'large');
assert.equal(routeKind('/js/app.js'), 'asset');
assert.equal(objectNameFromPath('/data/gba/buildings.pmtiles', 'large'), 'gba/buildings.pmtiles');
assert.equal(objectNameFromPath('/gcs/cache/sat/v1/ndvi/2020/12/1/2.png', 'gcs'), 'cache/sat/v1/ndvi/2020/12/1/2.png');
assert.equal(objectNameFromPath('/gcs/../secret', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/cho-duyet/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/cho-duyet/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/contributions/pending/aaaaaaaaaaaaaaaaaaaaaaaa/meta.json', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/usage-stats/usage.json', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/projects/_pdf-in/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/projects/do-an/quyet-dinh-cho.pdf', 'gcs'), '');
assert.equal(objectNameFromPath('/gcs/docs/614-QD-UBND.pdf', 'gcs'), 'docs/614-QD-UBND.pdf');
assert.equal(objectNameFromPath('/gcs/docs/108-QD-TTg.pdf', 'gcs'), 'docs/108-QD-TTg.pdf');

assert.equal(isKnownBotUa('curl/8.0'), true);
assert.equal(isKnownBotUa('Wget/1.21'), true);
assert.equal(isKnownBotUa('python-requests/2.31.0'), true);
assert.equal(isKnownBotUa('Go-http-client/2.0'), true);
assert.equal(isKnownBotUa('Scrapy/2.11'), true);
assert.equal(isKnownBotUa('Mozilla/5.0 HeadlessChrome/120.0'), true);
assert.equal(isKnownBotUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0'), false);
assert.equal(hasAllowedAppReferrer('https://qh-hue.donghoangsxd.workers.dev', null, 'qh-hue.donghoangsxd.workers.dev'), true);
assert.equal(hasAllowedAppReferrer(null, 'https://qh-hue.donghoangsxd.workers.dev/app', 'qh-hue.donghoangsxd.workers.dev'), true);
assert.equal(hasAllowedAppReferrer('https://evil.example', null, 'qh-hue.donghoangsxd.workers.dev'), false);
assert.equal(shouldBlockMaplibreBot({
  objectName: 'maplibre/qhc_10000.2c1f5f71f242.pmtiles',
  origin: null,
  referer: null,
  userAgent: 'curl/8.5.0',
  requestHost: 'qh-hue.donghoangsxd.workers.dev'
}), true);
assert.equal(shouldBlockMaplibreBot({
  objectName: 'maplibre/qhc_10000.2c1f5f71f242.pmtiles',
  origin: 'https://qh-hue.donghoangsxd.workers.dev',
  referer: null,
  userAgent: 'curl/8.5.0',
  requestHost: 'qh-hue.donghoangsxd.workers.dev'
}), false);
assert.equal(shouldBlockMaplibreBot({
  objectName: 'maplibre/roads.e5ccd1eefade.pmtiles',
  origin: null,
  referer: null,
  userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0.0.0',
  requestHost: 'qh-hue.donghoangsxd.workers.dev'
}), false);
assert.equal(shouldBlockMaplibreBot({
  objectName: 'gba/buildings.pmtiles',
  origin: null,
  referer: null,
  userAgent: 'curl/8.5.0',
  requestHost: 'qh-hue.donghoangsxd.workers.dev'
}), false);

const bindStore = new Map();
let bindCalls = 0;
const fakeLimiter = {
  async limit() {
    bindCalls += 1;
    return { success: bindCalls <= 2 };
  }
};
assert.equal(await allowRate(fakeLimiter, bindStore, 'ip', 0, 99, 1000), true);
assert.equal(await allowRate(fakeLimiter, bindStore, 'ip', 1, 99, 1000), true);
assert.equal(await allowRate(fakeLimiter, bindStore, 'ip', 2, 99, 1000), false);
assert.equal(bindStore.size, 0);
assert.equal(await allowRate(null, bindStore, 'ip', 0, 1, 1000), true);
assert.equal(await allowRate(null, bindStore, 'ip', 1, 1, 1000), false);

const missing = await proxyApi(new Request('https://qh-hue.example.workers.dev/api/gee'), {}, null);
assert.equal(missing.status, 503);
const body = await missing.json();
assert.match(body.message, /API_UPSTREAM/);

const src = fs.readFileSync(new URL('../public/js/phanTich3d.js', import.meta.url), 'utf8');
assert.match(src, /function directTiles/);
assert.match(src, /if \(directTiles\(\)\) return gcs/);
assert.match(src, /workers\.dev/);
assert.match(src, /data\/gba\/buildings\.pmtiles/);
const wrangler = fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
assert.match(wrangler, /"keep_vars": true/);
assert.doesNotMatch(wrangler, /run\.app/);
assert.match(wrangler, /"main": "worker\/index.js"/);
assert.match(wrangler, /\/api\/\*/);
assert.match(wrangler, /buildings\.pmtiles/);
assert.match(wrangler, /"ratelimits"/);
assert.match(wrangler, /RATE_GCS_MAPLIBRE/);
assert.match(wrangler, /"limit": 1200/);
assert.equal(fs.existsSync(new URL('../vercel.json', import.meta.url)), false);
assert.doesNotMatch(src, /vercel\.app/);
// Origin và /api/gee tách từ 7cd8c4e để gcsUrl dùng chung PROD_ORIGIN; URL runtime vẫn là worker production.
const apiJs = fs.readFileSync(new URL('../public/js/api.js', import.meta.url), 'utf8');
assert.match(apiJs, /const PROD_ORIGIN = 'https:\/\/qh-hue\.donghoangsxd\.workers\.dev'/);
assert.match(apiJs, /const PROD_GEE = `\$\{PROD_ORIGIN\}\/api\/gee`/);

assert.equal(normalizeByteRange('bytes=0-16383'), 'bytes=0-16383');
assert.equal(normalizeByteRange(' BYTES=8-15 '), 'bytes=8-15');
assert.equal(normalizeByteRange('bytes=0-'), '');
assert.equal(normalizeByteRange('bytes=5-4'), '');
assert.equal(normalizeByteRange('bytes=0-16383, 20-30'), '');
assert.equal(
  gcsCacheUrl('https://qh-hue.donghoangsxd.workers.dev/data/gba/buildings.pmtiles?x=1&v=abc', 'bytes=0-15'),
  'https://qh-hue.donghoangsxd.workers.dev/data/gba/buildings.pmtiles?v=abc&__range=bytes%3D0-15'
);

const mem = new Map();
const prevCaches = globalThis.caches;
const prevFetch = globalThis.fetch;
const fetches = [];
globalThis.caches = {
  default: {
    async match(req) {
      const hit = mem.get(req.url);
      return hit ? hit.clone() : undefined;
    },
    async put(req, res) {
      const buf = await res.arrayBuffer();
      mem.set(req.url, new Response(buf, { status: res.status, headers: res.headers }));
    }
  }
};
globalThis.fetch = async (url, init) => {
  const h = init && init.headers && init.headers.get ? init.headers : null;
  const range = h ? (h.get('range') || '') : '';
  const ae = h ? (h.get('accept-encoding') || '') : '';
  const encManual = init && init.encodeResponseBody === 'manual';
  fetches.push(`${String(url)}|${range}|ae=${ae}|enc=${encManual ? 'manual' : '-'}`);
  const m = /^bytes=(\d+)-(\d+)$/.exec(range || '');
  const start = m ? Number(m[1]) : 0;
  const end = m ? Number(m[2]) : 15;
  const len = end - start + 1;
  const gzMagic = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0x03, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  // Object .gz thường (không Content-Encoding): trả nguyên byte gzip.
  if (!m && /\.gz(\?|$)/i.test(String(url))) {
    return new Response(gzMagic, {
      status: 200,
      headers: {
        'content-type': 'application/gzip',
        'content-length': String(gzMagic.byteLength),
        etag: '"raw-gz-fixture-1"',
        'accept-ranges': 'bytes'
      }
    });
  }
  // Object giả lập đã gắn Content-Encoding gzip trên GCS (thử passthrough CE).
  const wantsGzip = !m && /gzip/i.test(ae);
  if (wantsGzip && /road-graph|precompute/i.test(String(url))) {
    return new Response(gzMagic, {
      status: 200,
      headers: {
        'content-type': 'application/octet-stream',
        'content-encoding': 'gzip',
        'content-length': String(gzMagic.byteLength),
        etag: '"gzip-fixture-1"',
        'accept-ranges': 'bytes',
        'cache-control': 'public, max-age=31536000, immutable'
      }
    });
  }
  return new Response(new Uint8Array(len), {
    status: m ? 206 : 200,
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(len),
      'content-range': m ? `bytes ${start}-${end}/99` : undefined,
      'accept-ranges': 'bytes',
      etag: m ? undefined : '"plain-1"'
    }
  });
};

function drainCtx() {
  const jobs = [];
  return {
    waitUntil(p) { jobs.push(p); },
    done: () => Promise.all(jobs)
  };
}

const WINDOW_MS_TEST = 60 * 1000;
const ip = { 'cf-connecting-ip': '203.0.113.8' };
const now = 1_700_000_000_000;
const tile = 'https://qh-hue.donghoangsxd.workers.dev/data/gba/buildings.pmtiles?v=rel-1&utm=noise';
const ctx1 = drainCtx();
const first = await proxyGcs(new Request(tile, { headers: { ...ip, range: 'bytes=0-15' } }), ctx1, 'gba/buildings.pmtiles', now);
assert.equal(first.status, 206);
assert.equal(first.headers.get('cf-cache-status'), 'MISS');
assert.equal(first.headers.get('x-qh-cache'), 'MISS');
assert.equal(first.headers.get('content-range'), 'bytes 0-15/99');
await first.arrayBuffer();
await ctx1.done();
assert.equal(fetches.length, 1);
assert.match(fetches[0], /\/gba\/buildings\.pmtiles\|bytes=0-15\|ae=\|enc=manual$/);

const second = await proxyGcs(new Request(tile, { headers: { ...ip, range: 'BYTES=0-15' } }), drainCtx(), 'gba/buildings.pmtiles', now);
assert.equal(second.status, 206);
assert.equal(second.headers.get('cf-cache-status'), 'HIT');
assert.equal(second.headers.get('x-qh-cache'), 'HIT');
assert.equal(second.headers.get('content-range'), 'bytes 0-15/99');
assert.equal(fetches.length, 1);

const otherVersion = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/data/gba/buildings.pmtiles?v=rel-2', { headers: { ...ip, range: 'bytes=0-15' } }),
  drainCtx(),
  'gba/buildings.pmtiles',
  now
);
await otherVersion.arrayBuffer();
assert.equal(otherVersion.headers.get('cf-cache-status'), 'MISS');
assert.equal(fetches.length, 2);

const cadCtx = drainCtx();
const cad = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/cadastre/thuadat-2016.pmtiles', { headers: { ...ip, range: 'bytes=100-115' } }),
  cadCtx,
  'cadastre/thuadat-2016.pmtiles',
  now
);
assert.equal(cad.headers.get('cf-cache-status'), 'MISS');
await cad.arrayBuffer();
await cadCtx.done();
const cadHit = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/cadastre/thuadat-2016.pmtiles?x=1', { headers: { ...ip, range: 'bytes=100-115' } }),
  drainCtx(),
  'cadastre/thuadat-2016.pmtiles',
  now
);
assert.equal(cadHit.headers.get('cf-cache-status'), 'HIT');
assert.equal(fetches.length, 3);

const open = await proxyGcs(
  new Request(tile, { headers: { ...ip, range: 'bytes=0-' } }),
  drainCtx(),
  'gba/buildings.pmtiles',
  now
);
assert.equal(open.headers.get('cf-cache-status'), 'BYPASS');
await open.arrayBuffer();
assert.equal(fetches.length, 4);

for (let i = 1; i <= 1996; i++) {
  const end = 20 + i;
  const miss = await proxyGcs(
    new Request(tile, { headers: { ...ip, range: `bytes=20-${end}` } }),
    drainCtx(),
    'gba/buildings.pmtiles',
    now
  );
  assert.equal(miss.status, 206);
  await miss.arrayBuffer();
}
const stillCached = await proxyGcs(new Request(tile, { headers: { ...ip, range: 'bytes=0-15' } }), drainCtx(), 'gba/buildings.pmtiles', now);
assert.equal(stillCached.status, 206);
assert.equal(stillCached.headers.get('cf-cache-status'), 'HIT');
const blocked = await proxyGcs(
  new Request(tile, { headers: { ...ip, range: 'bytes=4000-4007' } }),
  drainCtx(),
  'gba/buildings.pmtiles',
  now
);
assert.equal(blocked.status, 429);

const ipMl = { 'cf-connecting-ip': '203.0.113.90' };
const botDenied = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/qhc_10000.2c1f5f71f242.pmtiles', {
    headers: { ...ipMl, 'user-agent': 'curl/8.5.0', range: 'bytes=0-15' }
  }),
  drainCtx(),
  'maplibre/qhc_10000.2c1f5f71f242.pmtiles',
  now
);
assert.equal(botDenied.status, 403);

const appOk = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/qhc_10000.2c1f5f71f242.pmtiles', {
    headers: {
      ...ipMl,
      origin: 'https://qh-hue.donghoangsxd.workers.dev',
      'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0',
      range: 'bytes=0-15'
    }
  }),
  drainCtx(),
  'maplibre/qhc_10000.2c1f5f71f242.pmtiles',
  now
);
assert.equal(appOk.status, 206);
await appOk.arrayBuffer();

// Maplibre trần 1200 (Map fallback khi không có binding).
const ipBurst = { 'cf-connecting-ip': '203.0.113.91' };
const mlTile = 'https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/roads.e5ccd1eefade.pmtiles';
for (let i = 0; i < 1200; i++) {
  const end = 30 + i;
  const ok = await proxyGcs(
    new Request(mlTile, {
      headers: {
        ...ipBurst,
        origin: 'https://qh-hue.donghoangsxd.workers.dev',
        range: `bytes=30-${end}`
      }
    }),
    drainCtx(),
    'maplibre/roads.e5ccd1eefade.pmtiles',
    now
  );
  assert.equal(ok.status, 206, `maplibre allow #${i}`);
  await ok.arrayBuffer();
}
const mlBlocked = await proxyGcs(
  new Request(mlTile, {
    headers: {
      ...ipBurst,
      origin: 'https://qh-hue.donghoangsxd.workers.dev',
      range: 'bytes=9000-9007'
    }
  }),
  drainCtx(),
  'maplibre/roads.e5ccd1eefade.pmtiles',
  now
);
assert.equal(mlBlocked.status, 429);

// Gzip passthrough: full GET road-graph.bin → Content-Encoding + body nén + Vary; không Range AE.
// now mới để cửa sổ rate-limit trước đó không ảnh hưởng.
const nowGzip = now + WINDOW_MS_TEST;
const gzipIp = { 'cf-connecting-ip': '203.0.113.92' };
const gzipUrl = 'https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/precompute/road-graph.38578315e05d.bin?v=1';
const gzipFetchesBefore = fetches.length;
const gzipRes = await proxyGcs(
  new Request(gzipUrl, {
    headers: {
      ...gzipIp,
      origin: 'https://qh-hue.donghoangsxd.workers.dev',
      'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0',
      'accept-encoding': 'gzip, deflate, br'
    }
  }),
  drainCtx(),
  'maplibre/precompute/road-graph.38578315e05d.bin',
  nowGzip
);
assert.equal(gzipRes.status, 200);
assert.equal(gzipRes.headers.get('content-encoding'), 'gzip');
assert.equal(gzipRes.headers.get('vary'), 'Accept-Encoding');
assert.equal(gzipRes.headers.get('etag'), '"gzip-fixture-1"');
assert.equal(gzipRes.headers.get('content-length'), '20');
const gzipBody = new Uint8Array(await gzipRes.arrayBuffer());
assert.equal(gzipBody[0], 0x1f);
assert.equal(gzipBody[1], 0x8b);
assert.equal(fetches.length, gzipFetchesBefore + 1);
assert.match(fetches[fetches.length - 1], /road-graph.*\|ae=gzip, deflate, br\|enc=manual/);

// Object không nén (full GET): không Content-Encoding, vẫn Vary; Accept-Encoding vẫn forward.
const plainIp = { 'cf-connecting-ip': '203.0.113.93' };
const plainFull = await proxyGcs(
  new Request(tile, {
    headers: { ...plainIp, 'accept-encoding': 'gzip' }
  }),
  drainCtx(),
  'gba/buildings.pmtiles',
  nowGzip
);
assert.equal(plainFull.status, 200);
assert.equal(plainFull.headers.get('content-encoding'), null);
assert.equal(plainFull.headers.get('vary'), 'Accept-Encoding');
await plainFull.arrayBuffer();
assert.match(fetches[fetches.length - 1], /buildings\.pmtiles\|\|ae=gzip\|enc=manual/);

// PMTiles Range: không gửi Accept-Encoding lên GCS; không Content-Encoding về client.
const rangePm = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/cadastre/thuadat-2016.pmtiles', {
    headers: { ...plainIp, range: 'bytes=50-65', 'accept-encoding': 'gzip, br' }
  }),
  drainCtx(),
  'cadastre/thuadat-2016.pmtiles',
  nowGzip
);
assert.equal(rangePm.status, 206);
assert.equal(rangePm.headers.get('content-encoding'), null);
assert.equal(rangePm.headers.get('content-range'), 'bytes 50-65/99');
assert.equal(rangePm.headers.get('vary'), null);
await rangePm.arrayBuffer();
assert.match(fetches[fetches.length - 1], /thuadat-2016\.pmtiles\|bytes=50-65\|ae=\|enc=manual$/);

// Object .gz thường: không forward Accept-Encoding; body gzip magic; không Content-Encoding.
const rawGzIp = { 'cf-connecting-ip': '203.0.113.94' };
const rawGz = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/precompute/road-graph.aaaaaaaaaaaa.bin.gz?v=1', {
    headers: {
      ...rawGzIp,
      origin: 'https://qh-hue.donghoangsxd.workers.dev',
      'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0',
      'accept-encoding': 'gzip, br'
    }
  }),
  drainCtx(),
  'maplibre/precompute/road-graph.aaaaaaaaaaaa.bin.gz',
  nowGzip
);
assert.equal(rawGz.status, 200);
assert.equal(rawGz.headers.get('content-encoding'), null);
assert.equal(rawGz.headers.get('x-qh-cache'), 'MISS');
assert.equal(rawGz.headers.get('vary'), null);
assert.equal(rawGz.headers.get('content-type'), 'application/gzip');
assert.equal(rawGz.headers.get('content-length'), '20');
const rawGzBody = new Uint8Array(await rawGz.arrayBuffer());
assert.equal(rawGzBody[0], 0x1f);
assert.equal(rawGzBody[1], 0x8b);
assert.match(fetches[fetches.length - 1], /\.bin\.gz.*\|ae=\|enc=manual$/);

globalThis.caches = prevCaches;
globalThis.fetch = prevFetch;

console.log('test-worker ok');
