/**
 * Smoke STEP 7: gắn initInfra lên ?engine=maplibre (không sửa boot.js).
 * Acceptance: infra-radius-iso, line-gradient-metrics.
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
  // Artifact analysis fixtures
  if (rel.startsWith('/data/maplibre/analysis/')) {
    const name = rel.slice('/data/maplibre/analysis/'.length);
    const f = path.join(FIXTURES, name);
    if (fs.existsSync(f)) return f;
  }
  // Local upload PMTiles (không commit)
  if (rel.startsWith('/data/maplibre/')) {
    const name = path.basename(rel);
    const up = path.join(UPLOAD, name);
    if (fs.existsSync(up)) return up;
    // manifest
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

// Chỉ giữ layer có file local — thiếu thì không đưa vào manifest (tắt êm, không 404 console)
if (manifest.layers) {
  for (const [id, entry] of Object.entries(manifest.layers)) {
    const key = entry?.key || '';
    const localName = path.basename(key);
    if (!localName || !fs.existsSync(path.join(UPLOAD, localName))) {
      delete manifest.layers[id];
    }
  }
}

// Gắn fixture analysis vào manifest.files nếu thiếu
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
  return {
    disabled: infra.getDisabled(),
    cn: infra.getCnLayers(),
    layers: infra.getLayerIds(),
    hasFlowSource: !!map.getSource('infra-flow'),
    lineMetrics: map.getSource('infra-flow')?.serializer
      ? true
      : !!(map.getSource('infra-flow') && map.getLayer('infra-flow-line'))
  };
}, { manifest, baseUrl: base });

assert.ok(attach.layers.includes('infra-ht-circle'), 'ht layer');
assert.ok(attach.hasFlowSource, 'flow source');

// --- infra-radius-iso ---
const radius = await page.evaluate(async () => {
  const infra = window.__maplibreInfra;
  const feat = await infra.showRadius([107.5865, 16.4625], 500);
  const iso = await infra.showIsochrone([107.5865, 16.4625], { radiusM: 600, withLineMetrics: true });
  infra.setLayerVisible('htktMarkers', true);
  infra.setLayerVisible('invest', true);
  // Bật CN nếu có
  for (const id of infra.getCnLayers()) infra.setLayerVisible(id, true);
  const map = window.__maplibreProto.map;
  const flowData = map.getSource('infra-flow')?._data || map.getSource('infra-flow')?.serialize?.()?.data;
  return {
    meters: feat?.properties?.meters,
    ringLen: feat?.geometry?.coordinates?.[0]?.length,
    isoOk: !!iso?.ok,
    isoFallback: !!iso?.fallback,
    hasIsoLayer: !!map.getLayer('infra-iso-fill'),
    hasRadiusLayer: !!map.getLayer('infra-radius-line'),
    flowFeatures: flowData?.features?.length || 0,
    lineProgress: flowData?.features?.[0]?.properties?.lineProgress || null
  };
});

assert.equal(radius.meters, 500);
assert.ok(radius.ringLen > 16, 'geodesic ring');
assert.ok(radius.isoOk, 'isochrone ok/fallback');
assert.ok(radius.hasIsoLayer && radius.hasRadiusLayer);

await page.evaluate(() => {
  window.__maplibreProto.map.jumpTo({ center: [107.5865, 16.4625], zoom: 16 });
});
await page.waitForTimeout(1000);
if (TAKE_SHOT) {
  await page.screenshot({
    path: path.join(OUT, 'ht-points-radius.png'),
    fullPage: false
  });
}

// --- line-gradient-metrics ---
const grad = await page.evaluate(async () => {
  const infra = window.__maplibreInfra;
  const map = window.__maplibreProto.map;
  const feat = infra.showLineGradient([
    [107.584, 16.461],
    [107.5865, 16.4625],
    [107.589, 16.464]
  ], { latLngOrder: false });
  // Kiểm tra source khai báo lineMetrics
  const src = map.getSource('infra-flow');
  const ser = typeof src?.serialize === 'function' ? src.serialize() : null;
  const paint = map.getPaintProperty('infra-flow-line', 'line-gradient');
  return {
    distance: feat?.properties?.distance,
    progressEnd: feat?.properties?.lineProgress?.at?.(-1),
    lineMetrics: ser?.lineMetrics === true,
    paintIsGradient: Array.isArray(paint) && paint[0] === 'interpolate',
    layerType: map.getLayer('infra-flow-line')?.type
  };
});

assert.ok(grad.distance > 0, 'line distance');
assert.ok(Math.abs(grad.progressEnd - 1) < 1e-6, 'lineProgress end');
assert.equal(grad.lineMetrics, true, 'lineMetrics: true on source');
assert.ok(grad.paintIsGradient, 'line-gradient paint');
assert.equal(grad.layerType, 'line');

await page.waitForTimeout(600);
if (TAKE_SHOT) {
  await page.screenshot({
    path: path.join(OUT, 'isochrone-line-gradient.png'),
    fullPage: false
  });
  await page.screenshot({
    path: path.join(OUT, 'coverage-flow.png'),
    fullPage: false
  });
}

// Soft-fail: lớp không có không được ném lỗi trang
const soft = await page.evaluate(() => {
  const infra = window.__maplibreInfra;
  const r1 = infra.setLayerVisible('cn_khong_ton_tai', true);
  const r2 = infra.setLayerVisible('roads', true);
  return { r1, r2, disabled: infra.getDisabled() };
});
assert.equal(soft.r1, false);

// Không có pageerror nghiêm trọng từ infra
const infraNoise = pageErrors.filter((m) => /infra|pmtiles|analysis/i.test(m));
assert.equal(infraNoise.length, 0, infraNoise.join('; '));

await browser.close();
server.close();

console.log(JSON.stringify({
  ok: true,
  cases: ['infra-radius-iso', 'line-gradient-metrics'],
  cn: attach.cn,
  disabled: attach.disabled,
  radius,
  grad,
  soft,
  shots: TAKE_SHOT ? ['ht-points-radius.png', 'isochrone-line-gradient.png', 'coverage-flow.png'] : []
}, null, 2));
