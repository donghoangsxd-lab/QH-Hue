/**
 * Đọc GCS maplibre/ bằng service account (JWT RS256 → OAuth access token).
 * Worker tự gắn Authorization khi gọi storage.googleapis.com; không bao giờ
 * trả signed URL / token cho trình duyệt.
 *
 * Bật: env.GCS_MAPLIBRE_AUTH === '1' và secret GCS_READER_SA_JSON.
 * Thiếu secret → fallback đọc công khai + console.warn (không vỡ production).
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/devstorage.read_only';
/** Làm mới trước khi hết hạn (giây). */
const EXPIRY_SKEW_S = 60;
const JWT_TTL_S = 3600;

/** Cache token trong isolate Worker (module scope). */
let tokenCache = { accessToken: '', expiresAtMs: 0 };
let warnedMissingSecret = false;

export function resetGcsReaderAuthCache() {
  tokenCache = { accessToken: '', expiresAtMs: 0 };
  warnedMissingSecret = false;
}

export function maplibreAuthWanted(env) {
  return String((env && env.GCS_MAPLIBRE_AUTH) || '').trim() === '1';
}

export function isMaplibreObject(objectName) {
  return String(objectName || '').startsWith('maplibre/');
}

function b64urlFromBytes(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64urlFromJson(obj) {
  return b64urlFromBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

export function parseServiceAccountJson(raw) {
  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) throw new Error('GCS_READER_SA_JSON rỗng');
  let sa;
  try {
    sa = JSON.parse(text);
  } catch (e) {
    throw new Error('GCS_READER_SA_JSON không phải JSON hợp lệ');
  }
  if (!sa || typeof sa !== 'object') throw new Error('GCS_READER_SA_JSON sai kiểu');
  const clientEmail = String(sa.client_email || '').trim();
  const privateKey = String(sa.private_key || '').trim();
  if (!clientEmail || !clientEmail.includes('@')) throw new Error('Thiếu client_email trong SA JSON');
  if (!privateKey.includes('PRIVATE KEY')) throw new Error('Thiếu private_key PEM trong SA JSON');
  return { clientEmail, privateKey, tokenUri: String(sa.token_uri || TOKEN_URL).trim() || TOKEN_URL };
}

function pemToPkcs8(pem) {
  const b64 = String(pem)
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export async function importSaPrivateKey(pem) {
  return crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(pem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

/** Ký JWT assertion (RS256) cho Google OAuth. nowSec cho phép test cố định thời gian. */
export async function signServiceAccountJwt(sa, { nowSec = Math.floor(Date.now() / 1000), scope = SCOPE } = {}) {
  const header = b64urlFromJson({ alg: 'RS256', typ: 'JWT' });
  const payload = b64urlFromJson({
    iss: sa.clientEmail,
    sub: sa.clientEmail,
    aud: sa.tokenUri || TOKEN_URL,
    iat: nowSec,
    exp: nowSec + JWT_TTL_S,
    scope
  });
  const signingInput = `${header}.${payload}`;
  const key = await importSaPrivateKey(sa.privateKey);
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${b64urlFromBytes(sig)}`;
}

export async function exchangeJwtForAccessToken(jwt, tokenUri = TOKEN_URL, fetchImpl = fetch, nowMs = Date.now()) {
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: jwt
  });
  const res = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`OAuth token không phải JSON (HTTP ${res.status})`);
  }
  if (!res.ok || !data.access_token) {
    const why = data.error_description || data.error || text.slice(0, 120);
    throw new Error(`OAuth token lỗi HTTP ${res.status}: ${why}`);
  }
  const expiresIn = Number(data.expires_in);
  const ttlSec = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : JWT_TTL_S;
  return {
    accessToken: String(data.access_token),
    expiresAtMs: nowMs + ttlSec * 1000
  };
}

/**
 * Lấy access token (cache tới gần hết hạn).
 * fetchImpl / nowMs chỉ cho unit test.
 */
export async function getGcsAccessToken(saJson, { fetchImpl = fetch, nowMs = Date.now(), forceRefresh = false } = {}) {
  if (!forceRefresh && tokenCache.accessToken && nowMs < tokenCache.expiresAtMs - EXPIRY_SKEW_S * 1000) {
    return tokenCache.accessToken;
  }
  const sa = parseServiceAccountJson(saJson);
  const jwt = await signServiceAccountJwt(sa, { nowSec: Math.floor(nowMs / 1000) });
  const got = await exchangeJwtForAccessToken(jwt, sa.tokenUri, fetchImpl, nowMs);
  tokenCache = { accessToken: got.accessToken, expiresAtMs: got.expiresAtMs };
  return tokenCache.accessToken;
}

/**
 * Header Authorization cho object maplibre khi auth bật.
 * Trả { mode: 'bearer'|'public'|'skip', headers }.
 * mode public = auth bật nhưng thiếu secret (fallback).
 * mode skip = không phải maplibre hoặc auth tắt.
 */
export async function resolveMaplibreGcsAuth(env, objectName, opts = {}) {
  if (!isMaplibreObject(objectName)) return { mode: 'skip', headers: {} };
  if (!maplibreAuthWanted(env)) return { mode: 'skip', headers: {} };
  const saJson = env && env.GCS_READER_SA_JSON;
  if (!saJson || !String(saJson).trim()) {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        '[gcs-maplibre] GCS_MAPLIBRE_AUTH=1 nhưng thiếu secret GCS_READER_SA_JSON — fallback đọc công khai'
      );
    }
    return { mode: 'public', headers: {} };
  }
  const token = await getGcsAccessToken(saJson, opts);
  return { mode: 'bearer', headers: { Authorization: `Bearer ${token}` } };
}
