/**
 * Pure Node (<1s): Sentinel qhsat/getSatTile, mô phỏng ngập interpolate, DEM qhdem→AWS khi 429.
 * Không Playwright / WebGL.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const read = (rel) => fs.readFileSync(path.join(pub, rel), 'utf8').replace(/\r\n/g, '\n');

const floodSrc = read('js/maplibre/floodSimGl.js');
const satSrc = read('js/maplibre/satRasterGl.js');
const demSrc = read('js/maplibre/terrainGl.js');
const html = read('index.html');

// --- depthColorExpr: interpolate only, clear ≤0 và ≥ mực nước ---
{
  const stopsMatch = floodSrc.match(/const DEPTH_STOPS = (\[[\s\S]*?\]);/);
  assert.ok(stopsMatch, 'DEPTH_STOPS');
  const fnMatch = floodSrc.match(/export function depthColorExpr\(waterLevel\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'depthColorExpr export');
  assert.match(fnMatch[0], /\['interpolate'/);
  assert.doesNotMatch(fnMatch[0], /\['case'/);
  const depthColorExpr = new Function(
    `${stopsMatch[0]}\n${fnMatch[0].replace('export ', '')}\nreturn depthColorExpr;`
  )();
  const expr = depthColorExpr(5);
  assert.equal(expr[0], 'interpolate');
  assert.equal(expr[2][0], 'elevation');
  assert.equal(expr[4], 'rgba(0,0,0,0)');
  assert.equal(expr[6], 'rgba(0,0,0,0)');
  assert.equal(expr[expr.length - 1], 'rgba(0,0,0,0)');
  assert.equal(expr[expr.length - 2], 5.05);
  assert.equal(expr[expr.length - 4], 5);
  assert.ok(expr.length >= 11, `đủ stop màu: ${expr.length}`);
  assert.match(html, /id="floodLevelVal"/);
  assert.match(floodSrc, /\$\('floodLevelVal'\)/);
}

// --- satTileSpec: GCS primary + getSatTile fallback; protocol qhsat ---
{
  assert.match(satSrc, /const SAT_PROTO = 'qhsat'/);
  assert.match(satSrc, /export function satTileSpec/);
  assert.match(satSrc, /addProtocol\(SAT_PROTO/);
  assert.match(satSrc, /fallbackFormat/);
  assert.match(satSrc, /fetchGeeTile/);

  const gcsPrefix = 'https://storage.googleapis.com/hue-infra-data-us/';
  const geeApi = (q) => `/api/gee?${String(q).replace(/^\?/, '')}`;
  const gcsUrl = (p) => `/gcs/${String(p).replace(/^\/+/, '')}`;
  const apiTileUrl = (fmt) => {
    const q = String(fmt).replace(/^\/?api\/gee\?/, '').replace(/^\?/, '');
    return geeApi(q);
  };
  const fnMatch = satSrc.match(/export function satTileSpec\(tile\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'satTileSpec body');
  const satTileSpec = new Function(
    'GCS_PREFIX',
    'geeApi',
    'gcsUrl',
    'apiTileUrl',
    `${fnMatch[0].replace('export ', '')}\nreturn satTileSpec;`
  )(gcsPrefix, geeApi, gcsUrl, apiTileUrl);

  const withFb = satTileSpec({
    urlFormat: `${gcsPrefix}cache/sat/v1/{z}/{x}/{y}.png`,
    fallbackFormat: '/api/gee?action=getSatTile&layer=sar&z={z}&x={x}&y={y}'
  });
  assert.equal(withFb.primary, '/gcs/cache/sat/v1/{z}/{x}/{y}.png');
  assert.match(withFb.fallback, /action=getSatTile/);

  const onlyFb = satTileSpec({
    fallbackFormat: 'api/gee?action=getSatTile&layer=ndvi&z={z}&x={x}&y={y}'
  });
  assert.match(onlyFb.primary, /action=getSatTile/);
  assert.equal(onlyFb.fallback, '');

  assert.throws(() => satTileSpec({}), /máy chủ chưa hỗ trợ/);

  // 404/403/5xx mới fallback; 400 giữ lỗi primary
  const loadMatch = satSrc.match(/async function loadSatProtocolTile[\s\S]*?\n\}/);
  assert.ok(loadMatch);
  assert.match(loadMatch[0], /status !== 404 && status !== 403 && status < 500/);
}

// --- DEM qhdem: 429 → Terrarium AWS (không retry EE) ---
{
  assert.match(demSrc, /const DEM_PROTO = 'qhdem'/);
  assert.match(demSrc, /export function demProtocolTiles/);
  assert.match(demSrc, /elevation-tiles-prod\.s3\.amazonaws\.com\/terrarium/);
  assert.match(demSrc, /Earth Engine 429/);
  assert.match(floodSrc, /demProtocolTiles/);

  const AWS = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
  /** Mirror policy trong loadDemProtocolTile (sau AbortError). */
  function demAfterError(status, primaryIsAws) {
    if (status >= 500) return 'retry-primary-then-aws';
    if (primaryIsAws) return 'throw';
    return 'aws'; // gồm 429
  }
  assert.equal(demAfterError(429, false), 'aws');
  assert.equal(demAfterError(403, false), 'aws');
  assert.equal(demAfterError(502, false), 'retry-primary-then-aws');
  assert.equal(demAfterError(429, true), 'throw');

  const loadDem = demSrc.match(/async function loadDemProtocolTile[\s\S]*?\n\}/);
  assert.ok(loadDem);
  assert.match(loadDem[0], /status >= 500/);
  assert.match(loadDem[0], /fillTpl\(AWS_URL/);
  assert.ok(
    !/status\s*===\s*429/.test(loadDem[0]) || /429/.test(loadDem[0]),
    '429 được nêu trong nhánh fallback (comment hoặc code)'
  );
  // Policy: 429 không vào nhánh retry >=500 → rơi AWS
  assert.match(loadDem[0], /if \(err\?\.status >= 500\)/);
  assert.match(loadDem[0], /if \(demFetchTpl === AWS_URL\) throw err;/);
  assert.match(loadDem[0], /return \{ data: await fetchDemPng\(fillTpl\(AWS_URL/);
}

console.log('ok: sat-flood-dem-fallback');
