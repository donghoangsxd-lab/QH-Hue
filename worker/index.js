// Proxy /api sang Cloud Run và file >25 MiB sang GCS, có cache biên.
// Đường tĩnh khác vẫn do asset phục vụ (run_worker_first không gọi file này).
import { cacheControlFor, edgeCacheable } from '../config/gcsCachePolicy.mjs';
import { resolveMaplibreGcsAuth } from './gcsReaderAuth.js';

const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const LARGE = new Set(['data/gba/buildings.pmtiles']);
const GCS_MAX = 2000;
/** MapLibre PMTiles: pan/zoom nhanh ~vài trăm Range/phút; 1200 chừa dư, vẫn cắt bot kéo tile. */
const GCS_MAPLIBRE_MAX = 1200;
const WINDOW_MS = 60 * 1000;
const STORE_MAX = 8_000_000;
const apiHits = new Map();
const gcsHits = new Map();

const BOT_UA_RE = /(?:^|[\s\/(])(?:curl|wget|python-requests|python-urllib|Go-http-client|scrapy|httpie|libwww-perl|okhttp|node-fetch|undici|axios\/)|HeadlessChrome|Java\/\d|bot\b|spider\b|crawler\b/i;

export function allow(store, key, now, max, windowMs) {
  const list = (store.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    store.set(key, list);
    return false;
  }
  list.push(now);
  if (store.size > 5000) store.clear();
  store.set(key, list);
  return true;
}

/** Binding CF Rate Limiting nếu có; không thì Map trong bộ nhớ (local/CI). */
export async function allowRate(limiter, store, key, now, max, windowMs) {
  if (limiter && typeof limiter.limit === 'function') {
    try {
      const out = await limiter.limit({ key: String(key || 'unknown') });
      return !!(out && out.success);
    } catch (e) {
      // Binding lỗi → fallback Map, không mở cổng.
    }
  }
  return allow(store, key, now, max, windowMs);
}

export function apiMax(url) {
  const u = new URL(url, 'https://qh-hue.example/');
  if (u.pathname === '/api/pmtilesRange') return 2000;
  if (u.pathname === '/api/osmClip') return 300;
  const action = u.searchParams.get('action') || '';
  if (action === 'getSatTile' || action === 'getPopRasterTile') return 2000;
  return 600;
}

export function apiRateBinding(env, url) {
  const max = apiMax(url);
  if (!env) return null;
  if (max >= 2000) return env.RATE_API_TILE || null;
  if (max <= 300) return env.RATE_API_OSM || null;
  return env.RATE_API || null;
}

export function gcsRateBinding(env, objectName) {
  if (!env) return null;
  if (String(objectName || '').startsWith('maplibre/')) return env.RATE_GCS_MAPLIBRE || null;
  return env.RATE_GCS || null;
}

export function gcsMaxFor(objectName) {
  return String(objectName || '').startsWith('maplibre/') ? GCS_MAPLIBRE_MAX : GCS_MAX;
}

export function isKnownBotUa(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua) return false;
  return BOT_UA_RE.test(ua);
}

export function hasAllowedAppReferrer(origin, referer, requestHost) {
  const host = String(requestHost || '').toLowerCase();
  if (!host) return false;
  for (const raw of [origin, referer]) {
    if (!raw) continue;
    try {
      const u = new URL(String(raw));
      if (u.hostname.toLowerCase() === host) return true;
    } catch (e) { /* bỏ URL hỏng */ }
  }
  return false;
}

/**
 * Chặn bot rẻ trên /gcs/maplibre/*: không Origin/Referer cùng host worker VÀ UA bot/scraper.
 * Không chặn cùng-origin app; không coi Range là lý do chặn (app PMTiles dùng Range + Origin).
 */
export function shouldBlockMaplibreBot({ objectName, origin, referer, userAgent, requestHost }) {
  if (!String(objectName || '').startsWith('maplibre/')) return false;
  if (hasAllowedAppReferrer(origin, referer, requestHost)) return false;
  return isKnownBotUa(userAgent);
}

export function routeKind(pathname) {
  const path = String(pathname || '');
  if (path === '/api' || path.startsWith('/api/')) return 'api';
  if (path === '/gcs' || path.startsWith('/gcs/')) return 'gcs';
  // Proxy ô raster gisHue (QHC 1/25.000) — MapLibre cần ACAO; Leaflet không.
  if (path === '/gis-hue' || path.startsWith('/gis-hue/')) return 'gis-hue';
  if (LARGE.has(path.replace(/^\//, ''))) return 'large';
  return 'asset';
}

const GIS_HUE_HOST = 'https://gissonganh.hue.gov.vn';
/** Chỉ tile PNG dưới /gservices/rest/maps/… — chặn path traversal. */
export function gisHueUpstreamPath(pathname) {
  let raw = String(pathname || '').replace(/^\/gis-hue\/?/, '');
  if (!raw || raw.includes('..') || raw.includes('\\') || raw.includes('\0')) return '';
  try { raw = raw.split('/').map((p) => decodeURIComponent(p)).join('/'); } catch { return ''; }
  if (!raw.startsWith('gservices/rest/maps/')) return '';
  if (!/\.png$/i.test(raw)) return '';
  return raw;
}

async function proxyGisHue(request, ctx, env) {
  const url = new URL(request.url);
  const rel = gisHueUpstreamPath(url.pathname);
  if (!rel) return new Response('Not found', { status: 404 });
  const now = Date.now();
  const ip = clientIp(request);
  const ok = await allowRate(env?.RATE_GCS, gcsHits, `gis:${ip}`, now, 600, WINDOW_MS);
  if (!ok) return limited('Quá nhiều ô gisHue — thử lại sau.');
  const target = `${GIS_HUE_HOST}/${rel}`;
  const cache = caches?.default;
  const cacheKey = new Request(new URL(url.pathname, url.origin), { method: 'GET' });
  if (cache && request.method === 'GET') {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) {
      const h = new Headers(hit.headers);
      stampCache(h, 'HIT');
      cors(h);
      return new Response(hit.body, { status: hit.status, headers: h });
    }
  }
  let res;
  try {
    res = await fetch(target, {
      method: 'GET',
      headers: { accept: 'image/png,*/*', 'user-agent': 'qh-hue-gis-hue-proxy/1' }
    });
  } catch (err) {
    return new Response(`gisHue upstream error: ${err?.message || err}`, { status: 502 });
  }
  if (!res.ok && res.status >= 500) {
    return new Response(`gisHue upstream ${res.status}`, { status: 502 });
  }
  const outHeaders = new Headers();
  outHeaders.set('content-type', res.headers.get('content-type') || 'image/png');
  const len = res.headers.get('content-length');
  if (len) outHeaders.set('content-length', len);
  outHeaders.set('cache-control', 'public, max-age=86400');
  stampCache(outHeaders, cache ? 'MISS' : 'BYPASS');
  cors(outHeaders);
  const out = new Response(request.method === 'HEAD' ? null : res.body, {
    status: res.status,
    headers: outHeaders
  });
  if (cache && ctx?.waitUntil && res.status === 200) {
    ctx.waitUntil(cache.put(cacheKey, out.clone()).catch(() => {}));
  }
  return out;
}

export function objectNameFromPath(pathname, kind) {
  if (kind === 'large') return 'gba/buildings.pmtiles';
  let raw = String(pathname || '').replace(/^\/gcs\/?/, '');
  if (!raw || raw.includes('..') || raw.includes('\\') || raw.includes('\0')) return '';
  try { raw = raw.split('/').map((part) => decodeURIComponent(part)).join('/'); } catch (e) { return ''; }
  if (!raw || raw.startsWith('/') || raw.includes('..')) return '';
  if (raw === 'cho-duyet' || raw.startsWith('cho-duyet/')) return '';
  if (raw === 'projects/_pdf-in' || raw.startsWith('projects/_pdf-in/')) return '';
  if (raw === 'quyet-dinh-cho.pdf' || raw.endsWith('/quyet-dinh-cho.pdf')) return '';
  return raw;
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || 'unknown';
}

function limited(message) {
  return new Response(JSON.stringify({ error: true, message }), {
    status: 429,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      'retry-after': '60'
    }
  });
}

function cors(headers) {
  headers.set('access-control-allow-origin', '*');
  headers.set('access-control-expose-headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag, Cache-Control, cf-cache-status, x-qh-cache');
  return headers;
}

// Chỉ nhận một đoạn đóng bytes=start-end, không quá STORE_MAX. bytes=0- và nhiều đoạn không lưu.
export function normalizeByteRange(range) {
  const text = String(range || '').trim();
  if (!text) return '';
  const m = /^bytes=(\d+)-(\d+)$/i.exec(text);
  if (!m) return '';
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return '';
  const span = end - start + 1;
  if (span <= 0 || span > STORE_MAX) return '';
  return `bytes=${start}-${end}`;
}

// Khóa = đường dẫn + ?v= (nếu có) + khoảng byte đã chuẩn hóa. Tham số khác không tách cache.
export function gcsCacheUrl(requestUrl, normalizedRange) {
  const url = new URL(requestUrl);
  const key = new URL(`${url.origin}${url.pathname}`);
  const version = url.searchParams.get('v');
  if (version) key.searchParams.set('v', version);
  if (normalizedRange) key.searchParams.set('__range', normalizedRange);
  return key.toString();
}

function stampCache(headers, state) {
  // CDN không gắn HIT cho phản hồi 206. Worker tự ghi; x-qh-cache phòng khi mép gỡ cf-cache-status.
  headers.set('cf-cache-status', state);
  headers.set('x-qh-cache', state);
  return headers;
}

async function sleepMs(ms) {
  if (typeof scheduler !== 'undefined' && typeof scheduler.wait === 'function') {
    await scheduler.wait(ms);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function jsonGatewayError(status, message) {
  return new Response(JSON.stringify({ error: true, message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

// Cloud Run min-instances=0: lần gọi đầu sau khi ngủ hay trả 502/503 HTML. Đọc body HTML → JSON để UI hiện được.
async function asJsonIfGatewayError(res) {
  if (res.status < 502 || res.status > 504) return res;
  const type = String(res.headers.get('content-type') || '');
  if (type.includes('application/json')) return res;
  let snippet = '';
  try { snippet = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 160); } catch (e) { snippet = ''; }
  let why = snippet || 'Cloud Run chưa kịp trả lời (cold start hoặc quá tải)';
  if (/ie\d+\s+oldie|\boldie\b|<!doctype html>/i.test(snippet)) {
    why = 'Apps Script trả HTML (GAS_BASE_URL trên Cloud Run lệch URL /exec, hoặc Deploy sai). Manage deployments → Edit → New version; đối chiếu GAS_BASE_URL với Web app URL.';
  }
  return jsonGatewayError(res.status, `Cổng API ${res.status}: ${why}`);
}

export async function proxyApi(request, env, ctx, now = Date.now()) {
  if (request.method !== 'OPTIONS') {
    const ok = await allowRate(
      apiRateBinding(env, request.url),
      apiHits,
      clientIp(request),
      now,
      apiMax(request.url),
      WINDOW_MS
    );
    if (!ok) return limited('Quá nhiều yêu cầu, vui lòng chậm lại');
  }
  const upstream = String((env && env.API_UPSTREAM) || '').trim().replace(/\/$/, '');
  if (!upstream) {
    return jsonGatewayError(503, 'Chưa đặt API_UPSTREAM (URL Cloud Run, không có dấu / cuối)');
  }
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, upstream);
  const headers = new Headers(request.headers);
  headers.delete('host');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  const method = request.method;
  const hasBody = method !== 'GET' && method !== 'HEAD';
  // Giữ body để retry 1 lần khi Cloud Run cold start trả 502/503/504
  const bodyBuf = hasBody ? await request.arrayBuffer() : null;
  const makeUpstream = () => new Request(target.toString(), {
    method,
    headers,
    body: bodyBuf,
    redirect: 'manual'
  });
  const cacheable = method === 'GET' && !request.headers.get('range') && !request.headers.get('authorization');
  const cache = cacheable && typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(makeUpstream());
    if (hit) return hit;
  }
  let res;
  try {
    res = await fetch(makeUpstream());
    if (res.status >= 502 && res.status <= 504) {
      await sleepMs(2000);
      res = await fetch(makeUpstream());
    }
  } catch (err) {
    return jsonGatewayError(502, 'Không gọi được API');
  }
  res = await asJsonIfGatewayError(res);
  const cc = res.headers.get('cache-control') || '';
  const shared = /s-maxage=\d+/.test(cc) && !/no-store|private/i.test(cc);
  if (cache && res.ok && shared && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(makeUpstream(), res.clone()));
  return res;
}

function fromCache(hit) {
  const partial = hit.headers.get('x-stored-status') === '206';
  const headers = cors(new Headers());
  const type = hit.headers.get('content-type');
  if (type) headers.set('content-type', type);
  const len = hit.headers.get('content-length');
  if (len) headers.set('content-length', len);
  const cc = hit.headers.get('cache-control');
  if (cc) headers.set('cache-control', cc);
  headers.set('accept-ranges', 'bytes');
  if (partial) headers.set('content-range', hit.headers.get('x-content-range') || '');
  stampCache(headers, 'HIT');
  return new Response(hit.body, { status: partial ? 206 : (hit.status || 200), headers });
}

async function remember(cache, key, res) {
  if (res.status === 206) {
    const headers = {
      'content-type': res.headers.get('content-type') || 'application/octet-stream',
      'cache-control': res.headers.get('cache-control') || '',
      'x-content-range': res.headers.get('content-range') || '',
      'x-stored-status': '206'
    };
    const len = res.headers.get('content-length');
    if (len) headers['content-length'] = len;
    await cache.put(key, new Response(res.body, { status: 200, headers }));
    return;
  }
  if (res.status === 200) await cache.put(key, res);
}

export async function proxyGcs(request, ctx, objectName, now = Date.now(), env = null) {
  if (request.method === 'OPTIONS') {
    const headers = cors(new Headers());
    headers.set('access-control-allow-methods', 'GET, HEAD');
    headers.set('access-control-allow-headers', 'Range');
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { 'cache-control': 'no-store' } });
  }
  if (!objectName) return new Response('Đường dẫn không hợp lệ', { status: 400, headers: { 'cache-control': 'no-store' } });
  let requestHost = '';
  try { requestHost = new URL(request.url).hostname; } catch (e) { requestHost = ''; }
  if (shouldBlockMaplibreBot({
    objectName,
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    userAgent: request.headers.get('user-agent'),
    requestHost
  })) {
    return new Response(JSON.stringify({ error: true, message: 'Từ chối truy cập' }), {
      status: 403,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
  }
  const policy = cacheControlFor(objectName) || 'public, max-age=3600';
  const rawRange = request.headers.get('range');
  const normalized = rawRange ? normalizeByteRange(rawRange) : '';
  const cacheableRange = !rawRange || !!normalized;
  const cache = edgeCacheable(policy) && request.method === 'GET' && cacheableRange && typeof caches !== 'undefined'
    ? caches.default
    : null;
  const cacheKey = cache ? new Request(gcsCacheUrl(request.url, normalized), { method: 'GET' }) : null;
  if (cache && cacheKey) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return fromCache(hit);
    } catch (e) { /* biên lỗi thì đọc GCS */ }
  }
  const ip = clientIp(request);
  const rateKey = String(objectName).startsWith('maplibre/') ? `ml:${ip}` : `gcs:${ip}`;
  const ok = await allowRate(
    gcsRateBinding(env, objectName),
    gcsHits,
    rateKey,
    now,
    gcsMaxFor(objectName),
    WINDOW_MS
  );
  if (!ok) return limited('Quá nhiều ô bản đồ, vui lòng chậm lại');
  const target = GCS + objectName.split('/').map((part) => encodeURIComponent(part)).join('/');
  const headers = new Headers();
  if (rawRange) headers.set('range', normalized || rawRange);
  // maplibre/: khi GCS_MAPLIBRE_AUTH=1 + secret → Bearer SA; thiếu secret → công khai + warn.
  // Không bao giờ đưa token/signed URL ra trình duyệt (chỉ gắn khi Worker gọi GCS).
  try {
    const auth = await resolveMaplibreGcsAuth(env, objectName);
    for (const [k, v] of Object.entries(auth.headers || {})) headers.set(k, v);
  } catch (err) {
    return new Response(JSON.stringify({
      error: true,
      message: 'Không lấy được quyền đọc maplibre từ GCS'
    }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
  }
  let res;
  try {
    res = await fetch(target, { method: request.method, headers });
  } catch (err) {
    return new Response(JSON.stringify({ error: true, message: 'Không đọc được bucket' }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
  }
  const outHeaders = new Headers();
  const type = res.headers.get('content-type');
  if (type) outHeaders.set('content-type', type);
  const len = res.headers.get('content-length');
  if (len) outHeaders.set('content-length', len);
  const contentRange = res.headers.get('content-range');
  if (contentRange) outHeaders.set('content-range', contentRange);
  outHeaders.set('accept-ranges', 'bytes');
  outHeaders.set('cache-control', (res.status === 200 || res.status === 206) ? policy : 'no-store');
  stampCache(outHeaders, cache ? 'MISS' : 'BYPASS');
  cors(outHeaders);
  const out = new Response(request.method === 'HEAD' ? null : res.body, { status: res.status, headers: outHeaders });
  const size = Number(len || 0);
  const store = cache && Number.isFinite(size) && size > 0 && size <= STORE_MAX && (res.status === 206 || res.status === 200);
  if (store && ctx && ctx.waitUntil) ctx.waitUntil(remember(cache, cacheKey, out.clone()).catch(() => {}));
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const kind = routeKind(url.pathname);
    if (kind === 'asset') return env.ASSETS.fetch(request);
    if (kind === 'api') return proxyApi(request, env, ctx);
    if (kind === 'gis-hue') return proxyGisHue(request, ctx, env);
    return proxyGcs(request, ctx, objectNameFromPath(url.pathname, kind), Date.now(), env);
  }
};
