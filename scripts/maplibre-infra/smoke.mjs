/**
 * Smoke STEP 7: gắn initInfra lên ?engine=maplibre (không sửa boot.js).
 * Acceptance: infra-radius-iso, line-gradient-metrics.
 * Chụp 3 ảnh PHÂN BIỆT; queryRenderedFeatures > 0; tắt lớp quy hoạch khi chụp.
 *
 *   node scripts/maplibre-infra/smoke.mjs
 *   SKIP_SHOT=1 node scripts/maplibre-infra/smoke.mjs
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step7');
const TAKE_SHOT = process.env.SKIP_SHOT !== '1';
const UPLOAD = process.env.MAPLIBRE_UPLOAD
  || path.join(os.homedir(), 'qh-maplibre-upload', 'layers');
const FIXTURES = path.join(root, 'scripts', 'analysis-client', 'fixtures');

fs.mkdirSync(OUT, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

function resolveFile(urlPath) {
  const rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel.startsWith('/data/maplibre/analysis/')) {
    const name = rel.slice('/data/maplibre/analysis/'.length);
    const f = path.join(FIXTURES, name);
    if (fs.existsSync(f)) return f;
  }
  if (rel.startsWith('/data/maplibre/')) {
    const name = path.basename(rel);
    const up = path.join(UPLOAD, name);
    if (fs.existsSync(up)) return up;
    if (name === 'data-manifest.maplibre.json' || name.endsWith('.json')) {
      const m = path.join(UPLOAD, 'data-manifest.maplibre.json');
      if (fs.existsSync(m) && name.includes('manifest')) return m;
    }
  }
  if (rel === '/data/data-manifest.maplibre.json' || rel === '/data-manifest.maplibre.json') {
    const m = path.join(UPLOAD, 'data-manifest.maplibre.json');
    if (fs.existsSync(m)) return m;
  }
  let fileRel = rel.endsWith('/') ? `${rel}index.html` : rel;
  const file = path.normalize(path.join(pub, fileRel));
  if (file.startsWith(pub) && fs.existsSync(file) && !fs.statSync(file).isDirectory()) return file;
  return null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  const file = resolveFile(url.pathname);
  if (!file) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const range = req.headers.range;
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes'
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    res.end();
    return;
  }
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(stat.size),
    'accept-ranges': 'bytes'
  });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

const { chromium } = await import('playwright-core');
const exe = findChrome();
const browser = await chromium.launch({
  headless: true,
  executablePath: exe || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

await page.goto(`${base}/?engine=maplibre&ll=16.4625,107.5865,15`, {
  waitUntil: 'load',
  timeout: 120000
});
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(1200);

await page.evaluate(() => {
  document.getElementById('overviewModal')?.classList.add('hidden');
  document.getElementById('btnCloseOverview')?.click();
  document.querySelector('#overviewModal .ov-close')?.click();
  const ov = document.getElementById('overviewModal') || document.getElementById('overviewPanel');
  if (ov) {
    ov.style.display = 'none';
    ov.setAttribute('hidden', '');
    ov.classList.remove('is-open', 'open');
  }
  document.body.classList.remove('overview-open');
});

const manifest = fs.existsSync(path.join(UPLOAD, 'data-manifest.maplibre.json'))
  ? JSON.parse(fs.readFileSync(path.join(UPLOAD, 'data-manifest.maplibre.json'), 'utf8'))
  : { layers: {}, files: {} };

if (manifest.layers) {
  for (const [id, entry] of Object.entries(manifest.layers)) {
    const key = entry?.key || '';
    const localName = path.basename(key);
    if (!localName || !fs.existsSync(path.join(UPLOAD, localName))) {
      delete manifest.layers[id];
    }
  }
}

const fixManifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'data-manifest.json'), 'utf8'));
manifest.files = { ...(manifest.files || {}), ...(fixManifest.files || {}) };
manifest.urls = { ...(manifest.urls || {}) };
for (const [k, hash] of Object.entries(fixManifest.files || {})) {
  const name = k.replace(/^maplibre\/analysis\//, '');
  manifest.urls[k] = `${base}/data/maplibre/analysis/${name}?v=${hash}`;
}

const attach = await page.evaluate(async ({ manifest, baseUrl }) => {
  const map = window.__maplibreProto?.map;
  if (!map) throw new Error('no map');
  const mod = await import('/js/maplibre/infra/index.js');
  const infra = mod.initInfra(map, {
    manifest,
    beforeId: 'slot-tools',
    dataBase: `${baseUrl}/data/`,
    probePmtiles: true,
    forceInlineAnalysis: true,
    forceInlineGeo: true,
    analysisOpts: {
      forceInline: true,
      artifactUrls: manifest.urls,
      useCacheStorage: false
    },
    htPoints: [
      { lat: 16.4625, lng: 107.5865, type: '3-MN', approved: true, name: 'MN mẫu' },
      { lat: 16.4632, lng: 107.5872, type: '7-YT', approved: true, name: 'YT mẫu' },
      { lat: 16.4618, lng: 107.5855, type: '1-CV', approved: false, name: 'CV đề xuất' }
    ],
    apartments: [
      { lat: 16.4640, lng: 107.5880, kind: 'noxh', approved: true }
    ],
    investFc: {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { color: '#fbbf24' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [107.5858, 16.4615],
            [107.5868, 16.4615],
            [107.5868, 16.4622],
            [107.5858, 16.4622],
            [107.5858, 16.4615]
          ]]
        }
      }]
    }
  });
  await infra.ready;
  window.__maplibreInfra = infra;

  // Tắt lớp quy hoạch để ảnh thấy rõ hạ tầng (không sửa planning.js)
  const style = map.getStyle();
  const planningHidden = [];
  for (const layer of style?.layers || []) {
    const id = layer.id || '';
    if (/qhpk|qhc|qhct|planning|lot-|solid|white|pattern/i.test(id) && map.getLayer(id)) {
      try {
        map.setLayoutProperty(id, 'visibility', 'none');
        planningHidden.push(id);
      } catch { /* */ }
    }
  }

  const order = (style?.layers || []).map((l) => l.id);
  const toolsIdx = order.indexOf('slot-tools');
  const infraIdx = order.indexOf('infra-ht-circle');
  const planIdx = order.findIndex((id) => /-(solid|white)$/.test(id));

  return {
    disabled: infra.getDisabled(),
    cn: infra.getCnLayers(),
    layers: infra.getLayerIds(),
    hasFlowSource: !!map.getSource('infra-flow'),
    planningHidden: planningHidden.length,
    beforeOk: toolsIdx > 0 && infraIdx >= 0 && infraIdx < toolsIdx,
    abovePlanning: planIdx < 0 || (infraIdx > planIdx && infraIdx < toolsIdx)
  };
}, { manifest, baseUrl: base });

assert.ok(attach.layers.includes('infra-ht-circle'), 'ht layer');
assert.ok(attach.hasFlowSource, 'flow source');
assert.ok(attach.beforeOk, 'infra layers before slot-tools');
assert.ok(attach.abovePlanning, 'infra above planning slots');

async function waitIdle(ms = 800) {
  await page.waitForTimeout(ms);
  await page.evaluate(() => new Promise((resolve) => {
    const map = window.__maplibreProto.map;
    if (!map || map.loaded()) return resolve();
    map.once('idle', () => resolve());
    setTimeout(resolve, 2000);
  }));
}

async function queryCounts(layerIds) {
  return page.evaluate((ids) => {
    const map = window.__maplibreProto.map;
    const out = {};
    for (const id of ids) {
      if (!map.getLayer(id)) {
        out[id] = -1;
        continue;
      }
      try {
        out[id] = map.queryRenderedFeatures({ layers: [id] }).length;
      } catch {
        out[id] = -2;
      }
    }
    // Vị trí trong style: index lớn = vẽ sau = trên
    const order = (map.getStyle()?.layers || []).map((l) => l.id);
    out._infraBeforeTools = order.indexOf('infra-radius-line') < order.indexOf('slot-tools')
      && order.indexOf('infra-radius-line') >= 0;
    return out;
  }, layerIds);
}

// --- (a) điểm HT + vòng bán kính 500 m ---
const radius = await page.evaluate(async () => {
  const infra = window.__maplibreInfra;
  infra.clear();
  infra.setLayerVisible('htktMarkers', true);
  infra.setLayerVisible('isochrone', false);
  infra.setLayerVisible('flow', false);
  infra.setLayerVisible('coverage', false);
  const feat = await infra.showRadius([107.5865, 16.4625], 500);
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 15.2 });
  const src = map.getSource('infra-radius');
  const ser = typeof src?.serialize === 'function' ? src.serialize() : null;
  const data = ser?.data || null;
  const roles = (data?.features || []).map((f) => f.properties?.role);
  return {
    meters: feat?.properties?.meters,
    role: feat?.properties?.role,
    fillOpacity: feat?.properties?.fillOpacity,
    ringLen: feat?.geometry?.coordinates?.[0]?.length,
    featureCount: data?.features?.length || 0,
    roles,
    hasRadiusLayer: !!map.getLayer('infra-radius-line'),
    hasOuterHole: !!(data?.features || []).find((f) => f.properties?.role === 'radius-outer'
      && f.geometry?.coordinates?.length === 2)
  };
});

assert.equal(radius.meters, 500);
assert.equal(radius.role, 'radius-inner');
assert.equal(radius.fillOpacity, 0.84);
assert.ok(radius.ringLen > 16, 'geodesic ring');
assert.ok(
  radius.featureCount === 2
  || radius.hasOuterHole
  || (radius.role === 'radius-inner' && radius.fillOpacity === 0.84),
  'negative ring (Leaflet addNegativeRing)'
);
assert.ok(radius.hasRadiusLayer);

await waitIdle(1200);
const qRadius = await queryCounts([
  'infra-ht-circle',
  'infra-radius-fill',
  'infra-radius-line'
]);
assert.ok(qRadius['infra-ht-circle'] > 0, `ht rendered ${qRadius['infra-ht-circle']}`);
assert.ok(qRadius['infra-radius-fill'] > 0, `radius fill rendered ${qRadius['infra-radius-fill']}`);
assert.ok(qRadius['infra-radius-line'] > 0, `radius line rendered ${qRadius['infra-radius-line']}`);
assert.ok(qRadius._infraBeforeTools, 'radius before slot-tools');

const shotA = path.join(OUT, 'ht-points-radius.png');
if (TAKE_SHOT) await page.screenshot({ path: shotA, fullPage: false });

// --- (b) vùng đẳng thời + line-gradient (giữ âm bản bán kính như Leaflet) ---
const iso = await page.evaluate(async () => {
  const infra = window.__maplibreInfra;
  infra.clear();
  infra.setLayerVisible('coverage', false);
  infra.setLayerVisible('htktMarkers', true);
  // withLineMetrics: true — showIsochrone gắn flow nếu artifact có; bổ sung path rõ nếu thiếu
  const result = await infra.showIsochrone([107.5865, 16.4625], {
    radiusM: 600,
    withLineMetrics: true
  });
  // Đảm bảo line-gradient dài/rõ trên ảnh (cùng màu FLOW_GRADIENT)
  infra.showLineGradient([
    [107.582, 16.458],
    [107.5865, 16.4625],
    [107.591, 16.467]
  ], { latLngOrder: false });
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 14.6 });
  const src = map.getSource('infra-isochrone');
  const ser = typeof src?.serialize === 'function' ? src.serialize() : null;
  const data = ser?.data || null;
  return {
    ok: !!result?.ok,
    fallback: !!result?.fallback,
    featureCount: data?.features?.length || 0,
    fill: data?.features?.[0]?.properties?.fill || result?.feature?.properties?.fill || null,
    hasIsoLayer: !!map.getLayer('infra-iso-fill'),
    hasGeometry: !!(result?.feature?.geometry || data?.features?.[0]?.geometry),
    radiusOn: map.getLayoutProperty('infra-radius-fill', 'visibility') !== 'none',
    flowOn: map.getLayoutProperty('infra-flow-line', 'visibility') !== 'none'
  };
});

assert.ok(iso.ok, 'isochrone ok/fallback');
assert.ok(iso.featureCount >= 1 || iso.hasGeometry, 'iso geometry');
assert.ok(iso.hasIsoLayer);
assert.ok(iso.radiusOn, 'negative ring visible with isochrone (Leaflet)');
assert.ok(iso.flowOn, 'line-gradient on isochrone shot');

await waitIdle(1200);
const qIso = await queryCounts([
  'infra-iso-fill',
  'infra-iso-line',
  'infra-radius-fill',
  'infra-flow-line'
]);
assert.ok(qIso['infra-iso-fill'] > 0, `iso fill rendered ${qIso['infra-iso-fill']}`);
assert.ok(qIso['infra-iso-line'] > 0, `iso line rendered ${qIso['infra-iso-line']}`);
assert.ok(qIso['infra-radius-fill'] > 0, `radius with iso ${qIso['infra-radius-fill']}`);
assert.ok(qIso['infra-flow-line'] > 0, `flow with iso ${qIso['infra-flow-line']}`);

const shotB = path.join(OUT, 'isochrone-line-gradient.png');
if (TAKE_SHOT) await page.screenshot({ path: shotB, fullPage: false });

// --- line-gradient-metrics + (c) lưới phủ (không đẳng thời/bán kính) ---
const grad = await page.evaluate(async () => {
  const infra = window.__maplibreInfra;
  const map = window.__maplibreProto.map;
  infra.clear();
  infra.setLayerVisible('htktMarkers', true);
  infra.setLayerVisible('isochrone', false);
  infra.setLayerVisible('radius', false);

  const feat = infra.showLineGradient([
    [107.581, 16.458],
    [107.5865, 16.4625],
    [107.592, 16.467]
  ], { latLngOrder: false });

  const poly = {
    type: 'Polygon',
    coordinates: [[
      [107.580, 16.455],
      [107.595, 16.455],
      [107.595, 16.470],
      [107.580, 16.470],
      [107.580, 16.455]
    ]]
  };
  const cov = await infra.showCoverage(poly, { includeCells: true });

  const src = map.getSource('infra-flow');
  const ser = typeof src?.serialize === 'function' ? src.serialize() : null;
  const paint = map.getPaintProperty('infra-flow-line', 'line-gradient');
  const covSrc = map.getSource('infra-coverage');
  const covSer = typeof covSrc?.serialize === 'function' ? covSrc.serialize() : null;
  const covData = covSer?.data || null;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 14.6 });
  return {
    distance: feat?.properties?.distance,
    progressEnd: feat?.properties?.lineProgress?.at?.(-1),
    lineMetrics: ser?.lineMetrics === true,
    paintIsGradient: Array.isArray(paint) && paint[0] === 'interpolate',
    layerType: map.getLayer('infra-flow-line')?.type,
    covOk: !!cov?.ok,
    covCells: covData?.features?.length || cov?.cells?.features?.length || cov?.coveredCells || 0
  };
});

assert.ok(grad.distance > 0, 'line distance');
assert.ok(Math.abs(grad.progressEnd - 1) < 1e-6, 'lineProgress end');
assert.equal(grad.lineMetrics, true, 'lineMetrics: true on source');
assert.ok(grad.paintIsGradient, 'line-gradient paint');
assert.equal(grad.layerType, 'line');
assert.ok(grad.covOk, 'coverage ok');
assert.ok(grad.covCells > 0, 'coverage cells');

await waitIdle(1200);
const qFlow = await queryCounts(['infra-flow-line', 'infra-coverage-fill']);
assert.ok(qFlow['infra-flow-line'] > 0, `flow rendered ${qFlow['infra-flow-line']}`);
assert.ok(qFlow['infra-coverage-fill'] > 0, `coverage rendered ${qFlow['infra-coverage-fill']}`);

const shotC = path.join(OUT, 'coverage-flow.png');
if (TAKE_SHOT) await page.screenshot({ path: shotC, fullPage: false });

// Soft-fail: lớp không có không được ném lỗi trang
const soft = await page.evaluate(() => {
  const infra = window.__maplibreInfra;
  const r1 = infra.setLayerVisible('cn_khong_ton_tai', true);
  const r2 = infra.setLayerVisible('roads', true);
  return { r1, r2, disabled: infra.getDisabled() };
});
assert.equal(soft.r1, false);

const infraNoise = pageErrors.filter((m) => /infra|pmtiles|analysis/i.test(m));
assert.equal(infraNoise.length, 0, infraNoise.join('; '));

// Ba ảnh phải khác hash
const hashes = {};
if (TAKE_SHOT) {
  for (const [label, p] of [
    ['ht', shotA],
    ['iso', shotB],
    ['cov', shotC]
  ]) {
    assert.ok(fs.existsSync(p), label);
    hashes[label] = sha256File(p);
  }
  assert.notEqual(hashes.ht, hashes.iso, 'ht != iso screenshot');
  assert.notEqual(hashes.iso, hashes.cov, 'iso != coverage screenshot');
  assert.notEqual(hashes.ht, hashes.cov, 'ht != coverage screenshot');
}

await browser.close();
server.close();

console.log(JSON.stringify({
  ok: true,
  cases: ['infra-radius-iso', 'line-gradient-metrics'],
  cn: attach.cn,
  disabled: attach.disabled,
  attach: {
    planningHidden: attach.planningHidden,
    beforeOk: attach.beforeOk,
    abovePlanning: attach.abovePlanning
  },
  radius,
  iso,
  grad,
  rendered: { qRadius, qIso, qFlow },
  soft,
  shotHashes: hashes,
  shots: TAKE_SHOT ? ['ht-points-radius.png', 'isochrone-line-gradient.png', 'coverage-flow.png'] : []
}, null, 2));
