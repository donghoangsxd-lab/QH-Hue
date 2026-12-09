/**
 * Unit: JWT RS256 SA → cache token, fallback thiếu secret, bot maplibre vẫn 403.
 * Khóa RSA tự sinh trong test — không dùng secret production.
 */
import assert from 'node:assert/strict';
import { generateKeyPairSync, createPublicKey, verify as verifySig } from 'node:crypto';
import {
  parseServiceAccountJson,
  signServiceAccountJwt,
  getGcsAccessToken,
  resolveMaplibreGcsAuth,
  resetGcsReaderAuthCache,
  maplibreAuthWanted,
  isMaplibreObject
} from '../worker/gcsReaderAuth.js';
import { proxyGcs, shouldBlockMaplibreBot } from '../worker/index.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicExponent: 0x10001
});
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

const SA_JSON = JSON.stringify({
  type: 'service_account',
  project_id: 'test-qh-hue',
  private_key_id: 'test-key',
  private_key: privatePem,
  client_email: 'qh-hue-gcs-maplibre-reader@test-qh-hue.iam.gserviceaccount.com',
  client_id: '1234567890',
  token_uri: 'https://oauth2.googleapis.com/token'
});

assert.equal(maplibreAuthWanted({ GCS_MAPLIBRE_AUTH: '1' }), true);
assert.equal(maplibreAuthWanted({ GCS_MAPLIBRE_AUTH: '0' }), false);
assert.equal(maplibreAuthWanted({}), false);
assert.equal(isMaplibreObject('maplibre/roads.abc.pmtiles'), true);
assert.equal(isMaplibreObject('gba/buildings.pmtiles'), false);

const sa = parseServiceAccountJson(SA_JSON);
assert.equal(sa.clientEmail, 'qh-hue-gcs-maplibre-reader@test-qh-hue.iam.gserviceaccount.com');
assert.throws(() => parseServiceAccountJson(''), /rỗng/);
assert.throws(() => parseServiceAccountJson('{'), /JSON/);
assert.throws(() => parseServiceAccountJson('{"client_email":"reader@test.iam.gserviceaccount.com"}'), /private_key/);

const nowSec = 1_700_000_000;
const jwt = await signServiceAccountJwt(sa, { nowSec });
const parts = jwt.split('.');
assert.equal(parts.length, 3);
const [h, p, s] = parts;
const header = JSON.parse(Buffer.from(h.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
const payload = JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
assert.equal(header.alg, 'RS256');
assert.equal(payload.iss, sa.clientEmail);
assert.equal(payload.iat, nowSec);
assert.equal(payload.exp, nowSec + 3600);
assert.match(payload.scope, /devstorage\.read_only/);

const sigBuf = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const okSig = verifySig(
  'RSA-SHA256',
  Buffer.from(`${h}.${p}`),
  createPublicKey(publicPem),
  sigBuf
);
assert.equal(okSig, true, 'chữ ký JWT phải khớp khóa test');

resetGcsReaderAuthCache();
let tokenPosts = 0;
const fakeFetch = async (url, init) => {
  assert.match(String(url), /oauth2\.googleapis\.com\/token/);
  assert.equal(init.method, 'POST');
  const body = String(init.body || '');
  assert.match(body, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
  assert.match(body, /assertion=/);
  tokenPosts += 1;
  return new Response(JSON.stringify({
    access_token: `tok-${tokenPosts}`,
    expires_in: 3600,
    token_type: 'Bearer'
  }), { status: 200, headers: { 'content-type': 'application/json' } });
};

const t0 = nowSec * 1000;
const tok1 = await getGcsAccessToken(SA_JSON, { fetchImpl: fakeFetch, nowMs: t0 });
assert.equal(tok1, 'tok-1');
assert.equal(tokenPosts, 1);
const tok2 = await getGcsAccessToken(SA_JSON, { fetchImpl: fakeFetch, nowMs: t0 + 1000 });
assert.equal(tok2, 'tok-1', 'cache tái sử dụng token');
assert.equal(tokenPosts, 1);
const tok3 = await getGcsAccessToken(SA_JSON, {
  fetchImpl: fakeFetch,
  nowMs: t0 + 3600 * 1000 - 30_000,
  forceRefresh: false
});
assert.equal(tok3, 'tok-2', 'gần hết hạn → làm mới');
assert.equal(tokenPosts, 2);

resetGcsReaderAuthCache();
const warns = [];
const prevWarn = console.warn;
console.warn = (...args) => { warns.push(args.join(' ')); };

const skip = await resolveMaplibreGcsAuth({ GCS_MAPLIBRE_AUTH: '0' }, 'maplibre/x.pmtiles');
assert.equal(skip.mode, 'skip');
assert.equal(skip.headers.Authorization, undefined);

const other = await resolveMaplibreGcsAuth({ GCS_MAPLIBRE_AUTH: '1', GCS_READER_SA_JSON: SA_JSON }, 'gba/x.pmtiles');
assert.equal(other.mode, 'skip');

const missing = await resolveMaplibreGcsAuth({ GCS_MAPLIBRE_AUTH: '1' }, 'maplibre/x.pmtiles');
assert.equal(missing.mode, 'public');
assert.equal(missing.headers.Authorization, undefined);
assert.match(warns.join('\n'), /GCS_READER_SA_JSON/);

const bearer = await resolveMaplibreGcsAuth(
  { GCS_MAPLIBRE_AUTH: '1', GCS_READER_SA_JSON: SA_JSON },
  'maplibre/x.pmtiles',
  { fetchImpl: fakeFetch, nowMs: t0 + 10_000_000 }
);
assert.equal(bearer.mode, 'bearer');
assert.match(bearer.headers.Authorization, /^Bearer tok-/);

console.warn = prevWarn;

// proxyGcs: thiếu secret → vẫn fetch công khai; có secret → Bearer; bot → 403 trước auth.
const prevFetch = globalThis.fetch;
const prevCaches = globalThis.caches;
globalThis.caches = undefined;
const gcsFetches = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes('oauth2.googleapis.com')) {
    return fakeFetch(u, init);
  }
  const h = init && init.headers;
  const auth = h && h.get ? h.get('authorization') : '';
  const range = h && h.get ? h.get('range') : '';
  gcsFetches.push({ url: u, auth: auth || '', range: range || '' });
  return new Response(new Uint8Array(16), {
    status: 206,
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': '16',
      'content-range': 'bytes 0-15/99',
      'accept-ranges': 'bytes'
    }
  });
};

function drainCtx() {
  const jobs = [];
  return { waitUntil(p) { jobs.push(p); }, done: () => Promise.all(jobs) };
}

assert.equal(shouldBlockMaplibreBot({
  objectName: 'maplibre/qhc.pmtiles',
  origin: null,
  referer: null,
  userAgent: 'curl/8.5.0',
  requestHost: 'qh-hue.donghoangsxd.workers.dev'
}), true);

const botDenied = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/qhc.pmtiles', {
    headers: {
      'cf-connecting-ip': '198.51.100.1',
      'user-agent': 'curl/8.5.0',
      range: 'bytes=0-15'
    }
  }),
  drainCtx(),
  'maplibre/qhc.pmtiles',
  Date.now(),
  { GCS_MAPLIBRE_AUTH: '1', GCS_READER_SA_JSON: SA_JSON }
);
assert.equal(botDenied.status, 403);
assert.equal(gcsFetches.length, 0, 'bot bị chặn trước khi gọi GCS');

resetGcsReaderAuthCache();
gcsFetches.length = 0;
const fallback = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/qhc.pmtiles', {
    headers: {
      'cf-connecting-ip': '198.51.100.2',
      origin: 'https://qh-hue.donghoangsxd.workers.dev',
      range: 'bytes=0-15'
    }
  }),
  drainCtx(),
  'maplibre/qhc.pmtiles',
  Date.now(),
  { GCS_MAPLIBRE_AUTH: '1' }
);
assert.equal(fallback.status, 206);
assert.equal(gcsFetches.length, 1);
assert.equal(gcsFetches[0].auth, '', 'thiếu secret → không gắn Bearer');

resetGcsReaderAuthCache();
gcsFetches.length = 0;
tokenPosts = 0;
const authed = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/maplibre/qhc.pmtiles', {
    headers: {
      'cf-connecting-ip': '198.51.100.3',
      origin: 'https://qh-hue.donghoangsxd.workers.dev',
      range: 'bytes=0-15'
    }
  }),
  drainCtx(),
  'maplibre/qhc.pmtiles',
  Date.now(),
  { GCS_MAPLIBRE_AUTH: '1', GCS_READER_SA_JSON: SA_JSON }
);
assert.equal(authed.status, 206);
assert.equal(gcsFetches.length, 1);
assert.match(gcsFetches[0].auth, /^Bearer tok-/);
assert.equal(gcsFetches[0].range, 'bytes=0-15');
const outAuth = authed.headers.get('authorization');
assert.equal(outAuth, null, 'không lộ Bearer ra trình duyệt');

const nonMl = await proxyGcs(
  new Request('https://qh-hue.donghoangsxd.workers.dev/gcs/roads/v2/x.bin', {
    headers: { 'cf-connecting-ip': '198.51.100.4', range: 'bytes=0-15' }
  }),
  drainCtx(),
  'roads/v2/x.bin',
  Date.now(),
  { GCS_MAPLIBRE_AUTH: '1', GCS_READER_SA_JSON: SA_JSON }
);
assert.equal(nonMl.status, 206);
assert.equal(gcsFetches[gcsFetches.length - 1].auth, '', 'prefix khác không gắn SA');

globalThis.fetch = prevFetch;
globalThis.caches = prevCaches;

console.log('test-gcs-maplibre-auth ok');
