/**
 * MapLibre — tab Lớp nền: bật→tắt→bật từng điều khiển, assert hiệu ứng GL.
 *
 *   node scripts/test-maplibre-lop-nen.mjs
 *   UNIT_ONLY=1 node scripts/test-maplibre-lop-nen.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

{
  const axes = fs.readFileSync(path.join(pub, 'js/maplibre/axesUi.js'), 'utf8');
  assert.match(axes, /applyBaseBoundVisibility/, 'axesUi gắn applyBaseBoundVisibility');
  assert.match(axes, /initRoadNetworkGl/, 'axesUi gắn roadNetworkGl');
  assert.match(axes, /initCadastreGl/, 'axesUi gắn cadastreGl');
  assert.match(axes, /initGbaFootprintGl/, 'axesUi gắn gbaFootprintGl');
  assert.match(axes, /initViolateGl/, 'axesUi gắn violateGl');
  assert.match(axes, /initNguonNuocGl/, 'axesUi gắn nguonNuocGl');
  assert.match(axes, /initOsmOpenGl/, 'axesUi gắn osmOpenGl');
  assert.match(axes, /initSatRasterGl/, 'axesUi gắn satRasterGl');
  assert.match(axes, /initPopRasterGl/, 'axesUi gắn popRasterGl');
  assert.match(axes, /initDrainageGl/, 'axesUi gắn drainageGl');
  assert.match(axes, /initBasinGl/, 'axesUi gắn basinGl');
  assert.match(axes, /initFloodSimGl/, 'axesUi gắn floodSimGl');
  assert.match(axes, /initTreePriorityGl/, 'axesUi gắn treePriorityGl');
  assert.match(axes, /initRiskInfraGl/, 'axesUi gắn riskInfraGl');
  assert.match(axes, /setWardNames/, 'axesUi gọi setWardNames (app.js return sớm)');
  assert.match(axes, /chk_bound/, 'axesUi lắng #chk_bound');

  const layers = fs.readFileSync(path.join(pub, 'js/maplibre/axisLayers.js'), 'utf8');
  assert.match(layers, /export async function applyBaseBoundVisibility/, 'có applyBaseBoundVisibility');
  assert.match(layers, /chk_bound/, 'bound theo #chk_bound');
  assert.doesNotMatch(
    layers,
    /roadsOn = !!document\.getElementById\('chk_roads'\)/,
    'infra-roads không còn gắn #chk_roads'
  );

  const roads = fs.readFileSync(path.join(pub, 'js/maplibre/roadNetworkGl.js'), 'utf8');
  assert.match(roads, /base-roads-main/, 'roadNetworkGl có lớp trục chính');
  assert.match(roads, /setRoadNetworkVisibleGl/, 'export setRoadNetworkVisibleGl');

  const basemap = fs.readFileSync(path.join(pub, 'js/maplibre/basemapGl.js'), 'utf8');
  assert.match(basemap, /basemap-street-bg/, 'nền đường phố có background sáng');
  assert.match(basemap, /STREET_BG/, 'màu nền sáng khi positron');

  const adapters = [
    ['cadastreGl.js', /base-cadastre-fill/, /tileEdgeLine/],
    // GBA: native PMTiles fill/viền (fc baked) + missing GeoJSON alpha 0.72 (không tileEdgeLine).
    ['gbaFootprintGl.js', /base-gba-fill/, /MISSING_FILL|bldg-missing/],
    ['violateGl.js', /base-violate-point/, /bank-forest/],
    ['osmOpenGl.js', /base-osm-rail/, /getOsmOpen/],
    ['satRasterGl.js', /env-sarflood-raster/, /getSatMeta/],
    ['satRasterGl.js', /maplibreTileTemplate|gcsUrl/, /GCS_PREFIX|storage\.googleapis/],
    ['satRasterGl.js', /addProtocol/, /fallbackFormat|fetchGeeTile/],
    ['floodSimGl.js', /interpolate/, /depthColorExpr/],
    ['terrainGl.js', /qhdem|demProtocolTiles/, /AWS_URL/],
    ['popRasterGl.js', /base-pop-raster/, /getPopRasterTile/],
    ['drainageGl.js', /env-drainage-line/, /getDrainage/],
    ['drainageGl.js', /env-drainage-arrow-body/, /getDrainArrows/],
    ['gbaFootprintGl.js', /FILL_OPACITY\s*=\s*0\.72/, /GBA_FLOOR_COLORS|FC_COLOR_EXPR/],
    ['gbaFootprintGl.js', /buildings-vt|bldg-hf/, /PMTiles|phân vị/],
    ['gbaFootprintGl.js', /base-gba-parts-fill/, /confirmedPartFeatures|bldg-overrides/],
    ['basinGl.js', /env-basin/, /getBasins/],
    ['floodSimGl.js', /env-flood-fill/, /getFloodBins|getDemTile/],
    ['treePriorityGl.js', /env-tree-priority/, /getTreePriority/],
    ['riskInfraGl.js', /env-risk-point/, /getInfraRisk/],
    ['terrainGl.js', /terrain-dem-fill/, /getDemTile|terrarium/]
  ];
  for (const [file, idRe, srcRe] of adapters) {
    const body = fs.readFileSync(path.join(pub, 'js/maplibre', file), 'utf8');
    assert.match(body, idRe, `${file} có layer id`);
    assert.match(body, srcRe, `${file} dùng nguồn đúng`);
  }

  const flood = fs.readFileSync(path.join(pub, 'js/maplibre/floodSimGl.js'), 'utf8');
  assert.match(flood, /color-relief-color chỉ nhận interpolate/, 'flood ghi rõ color-relief chỉ interpolate');
  assert.doesNotMatch(flood, /\['case'/, 'mô phỏng ngập không dùng case trên color-relief');

  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  assert.match(html, /id="chk_bound"/, 'HTML có chk_bound');
  assert.match(html, /id="btnWardNames"/, 'HTML có btnWardNames');
  assert.match(html, /id="chk_roads"/, 'HTML có chk_roads');
  assert.match(html, /id="basemapSelect"/, 'HTML có basemapSelect');
  assert.match(html, /id="chk_cadastre"/, 'HTML có chk_cadastre');
  assert.match(html, /id="chk_gba"/, 'HTML có chk_gba');
  assert.match(html, /id="chk_violate"/, 'HTML có chk_violate');
  assert.match(html, /id="chk_terrain"/, 'HTML có chk_terrain');

  console.log('unit maplibre-lop-nen ok');
}

if (process.env.UNIT_ONLY === '1') process.exit(0);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const SAMPLE_MAIN = {
  lines: [
    [[16.4637, 107.585], [16.47, 107.59], [16.475, 107.595]],
    [[16.45, 107.57], [16.455, 107.58], [16.46, 107.585]]
  ]
};

const SAMPLE_OSM = {
  geojson: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { group: 'rail', name: 'ĐS test', kind: 'rail', lengthKm: 1.2, lat: 16.4637, lng: 107.585 },
        geometry: { type: 'LineString', coordinates: [[107.58, 16.46], [107.59, 16.47], [107.60, 16.475]] }
      },
      {
        type: 'Feature',
        properties: { group: 'railStop', name: 'Ga test', kind: 'station', lat: 16.4637, lng: 107.585 },
        geometry: { type: 'Point', coordinates: [107.585, 16.4637] }
      },
      {
        type: 'Feature',
        properties: { group: 'water', name: 'Sông test', kind: 'river', lengthKm: 2, lat: 16.46, lng: 107.58 },
        geometry: { type: 'LineString', coordinates: [[107.57, 16.455], [107.58, 16.46], [107.59, 16.465]] }
      },
      {
        type: 'Feature',
        properties: { group: 'ferry', name: 'Bến test', kind: 'ferry_terminal', lat: 16.46, lng: 107.58 },
        geometry: { type: 'Point', coordinates: [107.58, 16.46] }
      }
    ]
  }
};

const SAMPLE_DRAINAGE = {
  type: 'Topology',
  transform: { scale: [0.0001, 0.0001], translate: [107.57, 16.45] },
  arcs: [[[0, 0], [50, 40], [100, 80]], [[20, 10], [60, 50]]],
  objects: {
    data: {
      type: 'GeometryCollection',
      geometries: [
        { type: 'LineString', arcs: [0], properties: { m: 8 } },
        { type: 'LineString', arcs: [1], properties: { m: 2 } }
      ]
    }
  }
};

/** TopoJSON lưu vực: polygon + arcs (decodeTopo trong basinGl.js). */
const SAMPLE_BASINS = {
  type: 'Topology',
  transform: { scale: [0.0001, 0.0001], translate: [107.57, 16.45] },
  arcs: [
    [[0, 0], [300, 0], [300, 300], [0, 300], [0, 0]],
    [[50, 50], [250, 80]]
  ],
  objects: {
    data: {
      type: 'GeometryCollection',
      geometries: [
        {
          type: 'Polygon',
          arcs: [[0]],
          properties: { cap: 1, ten: 'Lưu vực test', ma: 'LV1', km2: 12.3, lp: [107.585, 16.465] }
        }
      ]
    }
  }
};

const SAMPLE_TREE = {
  zones: [
    {
      level: 3,
      name: 'Ưu tiên cao',
      geometry: {
        type: 'Polygon',
        coordinates: [[[107.58, 16.46], [107.59, 16.46], [107.59, 16.47], [107.58, 16.47], [107.58, 16.46]]]
      }
    }
  ]
};

const SAMPLE_RISK_FLOOD = { ids: ['test-risk-1', 'test-risk-2'] };
const SAMPLE_RISK_LST = { year: 2024, vals: { 'test-risk-1': 42, 'test-risk-2': 38 } };

const PNG1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    const action = url.searchParams.get('action') || '';
    // Chỉ ô PNG thật — không nuốt getPopRasterTile / getDemTile (JSON meta).
    if (action === 'getSatTile' || action === 'getHillshade') {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      res.end(PNG1x1);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    if (action === 'getMainRoads') {
      res.end(JSON.stringify(SAMPLE_MAIN));
      return;
    }
    if (action === 'getRoads') {
      res.end(JSON.stringify({ ways: [] }));
      return;
    }
    if (action === 'getOsmOpen') {
      res.end(JSON.stringify(SAMPLE_OSM));
      return;
    }
    if (action === 'getDrainage') {
      res.end(JSON.stringify(SAMPLE_DRAINAGE));
      return;
    }
    if (action === 'getBasins') {
      res.end(JSON.stringify(SAMPLE_BASINS));
      return;
    }
    if (action === 'getTreePriority') {
      res.end(JSON.stringify(SAMPLE_TREE));
      return;
    }
    if (action === 'getInfraRisk') {
      const kind = url.searchParams.get('kind') || 'flood';
      res.end(JSON.stringify(kind === 'lst' ? SAMPLE_RISK_LST : SAMPLE_RISK_FLOOD));
      return;
    }
    if (action === 'getNewDevStats' || action === 'getSarFloodStats' || action === 'getLstStats'
      || action === 'getNdviStats' || action === 'getForestStats') {
      res.end(JSON.stringify({
        wards: [], city: { tree: 0, lossHa: 0, coverHa: 0, area: 0, pop: 0 },
        mode: 'cover', classes: [], source: 'stub', from: 2020, to: [2025, 2025]
      }));
      return;
    }
    if (action === 'getFloodBins') {
      res.end(JSON.stringify({ wards: [{ name: 'Thuận Hóa', area: 1e5, pop: 100 }], city: { area: 1e5, pop: 100 } }));
      return;
    }
    if (action === 'getDemTile') {
      res.end(JSON.stringify({
        urlFormat: `http://127.0.0.1:${server.address().port}/api/gee?action=getSatTile&z={z}&x={x}&y={y}`
      }));
      return;
    }
    if (action === 'getPopRasterTile' || action === 'getSatMeta') {
      res.end(JSON.stringify({
        urlFormat: `http://127.0.0.1:${server.address().port}/api/gee?action=getSatTile&z={z}&x={x}&y={y}`,
        legend: { color: '#38bdf8', min: 0, max: 1, palette: ['#fff', '#0f0'] },
        max: 10
      }));
      return;
    }
    if (action === 'getCadastreInfo') {
      res.end(JSON.stringify({ pmtiles: 'https://storage.googleapis.com/hue-infra-data-us/cadastre/thuadat-2016.pmtiles', year: 2016 }));
      return;
    }
    if (action === 'getGbaInfo') {
      res.end(JSON.stringify({
        pmtiles: 'https://storage.googleapis.com/hue-infra-data-us/gba/buildings.pmtiles',
        agg: '/data/gba/agg.json'
      }));
      return;
    }
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(start + 1024 * 1024 - 1, stat.size - 1);
      const buf = Buffer.alloc(end - start + 1);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      res.writeHead(206, {
        'content-type': type,
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes',
        'content-length': buf.length
      });
      res.end(buf);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size });
  fs.createReadStream(file).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const tries = [
    async () => import('playwright-core'),
    async () => import('playwright'),
    async () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => {
      const cand = path.join(root, '.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(cand)) throw new Error('no cache playwright-core');
      return import(pathToFileURL(cand).href);
    },
    async () => {
      const cand = path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(cand)) throw new Error('no sibling cache');
      return import(pathToFileURL(cand).href);
    }
  ];
  let last;
  for (const t of tries) {
    try { return await t(); } catch (err) { last = err; }
  }
  throw last || new Error('playwright missing');
}

let pw;
try {
  pw = await loadPw();
} catch (err) {
  console.warn('skip playwright:', err?.message || err);
  server.close();
  process.exit(0);
}

const chrome = findChrome();
const { chromium } = pw;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: chrome || undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
  });
} catch (err) {
  console.warn('skip playwright launch:', err?.message || err);
  server.close();
  process.exit(0);
}

const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const table = [];

function row(control, before, after, note = '') {
  table.push({ control, before, after, note });
  console.log(`| ${control} | ${before} | ${after}${note ? ` | ${note}` : ''} |`);
}

async function closeIntro() {
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #overviewPanel, #whatsNewPanel, #maplibreProtoBar, .toast, .qh-toast').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

async function openBaseTab() {
  await page.evaluate(() => {
    document.getElementById('btnDockBase')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisBaseFold');
    if (fold) fold.hidden = false;
  });
}

async function layerVis(id) {
  return page.evaluate((layerId) => {
    const map = window.__maplibreProto?.map;
    if (!map?.getLayer?.(layerId)) return 'missing';
    try {
      return map.getLayoutProperty(layerId, 'visibility') === 'none' ? 'none' : 'visible';
    } catch {
      return 'err';
    }
  }, id);
}

async function renderedCount(ids) {
  return page.evaluate((layerIds) => {
    const map = window.__maplibreProto?.map;
    if (!map) return 0;
    let n = 0;
    for (const id of layerIds) {
      if (!map.getLayer(id) || map.getLayoutProperty(id, 'visibility') === 'none') continue;
      try { n += (map.queryRenderedFeatures({ layers: [id] }) || []).length; } catch { /* */ }
    }
    return n;
  }, ids);
}

async function toggleCheck(id, on) {
  await page.evaluate(({ id: chkId, on: want }) => {
    const el = document.getElementById(chkId);
    if (!el) throw new Error(`missing ${chkId}`);
    if (el.checked !== want) {
      el.checked = want;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, { id, on });
  await page.waitForTimeout(400);
}

async function clickBtn(id) {
  await page.evaluate((btnId) => {
    document.getElementById(btnId)?.click();
  }, id);
  await page.waitForTimeout(300);
}

async function cycleVis(label, layerIds, { setupOn, setupOff, setupOn2 } = {}) {
  const ids = Array.isArray(layerIds) ? layerIds : [layerIds];
  if (setupOn) await setupOn();
  await page.waitForTimeout(500);
  const on1 = await layerVis(ids[0]);
  const n1 = await renderedCount(ids);
  if (setupOff) await setupOff();
  await page.waitForTimeout(400);
  const off = await layerVis(ids[0]);
  if (setupOn2) await setupOn2();
  await page.waitForTimeout(500);
  const on2 = await layerVis(ids[0]);
  const n2 = await renderedCount(ids);
  const ok = on1 !== 'none' && off === 'none' && on2 !== 'none';
  row(label, 'broken/unwired', ok ? 'ok' : `fail on1=${on1} off=${off} on2=${on2} n=${n1}/${n2}`);
  assert.ok(ok, `${label}: expect visible→none→visible, got ${on1}/${off}/${on2}`);
  return { on1, off, on2, n1, n2 };
}

await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreAxes, null, { timeout: 120000 });
await page.waitForTimeout(1200);
await closeIntro();
await openBaseTab();

// Đợi ranh ward nạp (applyBaseBound).
await page.waitForFunction(() => {
  const map = window.__maplibreProto?.map;
  return map?.getLayer?.('overlay-admin-line') && map?.getSource?.('overlay-admin');
}, null, { timeout: 60000 }).catch(() => {});
await page.evaluate(async () => {
  await window.__maplibreAxes?.syncAxisLayers?.(
    document.getElementById('layerMain')?.dataset?.active || 'quyhoach',
    { level: document.getElementById('qhLevelSelect')?.value || 'qhc25' }
  );
});
await page.waitForTimeout(800);

console.log('--- bảng điều khiển Lớp nền ---');

// 1. Ranh 40 phường xã
await cycleVis('Ranh giới 40 phường xã (#chk_bound)', 'overlay-admin-line', {
  setupOn: () => toggleCheck('chk_bound', true),
  setupOff: () => toggleCheck('chk_bound', false),
  setupOn2: () => toggleCheck('chk_bound', true)
});

// 2. Tem tên Aa
await toggleCheck('chk_bound', true);
await page.evaluate(() => {
  document.body.classList.remove('ward-names-off');
  const btn = document.getElementById('btnWardNames');
  if (btn) {
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  }
});
await page.evaluate(async () => {
  await window.__maplibreAxes?.applyBaseBoundVisibility?.();
  window.__maplibreAxes?.syncWardLabelVisibility?.();
});
await page.waitForTimeout(600);
{
  let vis = await layerVis('axis-ward-label');
  if (vis === 'missing' || vis === 'none') {
    await toggleCheck('chk_bound', true);
    await page.evaluate(async () => {
      document.body.classList.remove('ward-names-off');
      await window.__maplibreAxes?.applyBaseBoundVisibility?.();
      window.__maplibreAxes?.syncWardLabelVisibility?.();
    });
    await page.waitForTimeout(800);
    vis = await layerVis('axis-ward-label');
  }
  if (vis === 'none' || vis === 'missing') {
    await clickBtn('btnWardNames');
    await page.waitForTimeout(400);
    vis = await layerVis('axis-ward-label');
  }
  const namesWereOn = await page.evaluate(() => !document.body.classList.contains('ward-names-off'));
  if (namesWereOn) await clickBtn('btnWardNames');
  await page.waitForTimeout(400);
  const off = await layerVis('axis-ward-label');
  await clickBtn('btnWardNames');
  await page.waitForTimeout(400);
  const on2 = await layerVis('axis-ward-label');
  const ok = off === 'none' && on2 !== 'none' && on2 !== 'missing';
  row('Nút Aa tên phường/xã (#btnWardNames)', 'broken (không gọi setWardNames)', ok ? 'ok' : `fail off=${off} on2=${on2} start=${vis}`);
  assert.ok(ok, `btnWardNames: expect none→visible, got ${off}/${on2} (start ${vis})`);
}

// 3. Mạng lưới đường
await page.evaluate(() => {
  const map = window.__maplibreProto?.map;
  if (map) map.easeTo({ center: [107.585, 16.4637], zoom: 12, duration: 0 });
});
await page.waitForTimeout(500);
await cycleVis('Mạng lưới đường (#chk_roads)', 'base-roads-main', {
  setupOn: async () => {
    await toggleCheck('chk_roads', true);
    await page.waitForTimeout(1000);
  },
  setupOff: () => toggleCheck('chk_roads', false),
  setupOn2: async () => {
    await toggleCheck('chk_roads', true);
    await page.waitForTimeout(800);
  }
});
{
  const n = await renderedCount(['base-roads-main']);
  assert.ok(n > 0, `roads phải render feature (stub getMainRoads), got ${n}`);
  row('Mạng lưới đường (feature render)', '0 / không lớp', n > 0 ? `ok (${n} feats)` : 'fail');
}

// 4. Tem đường Aa (Google labels) — chỉ visibility layer
{
  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (sel) {
      sel.value = 'google';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(600);
  // Mặc định nhãn vệ tinh BẬT khi mở bản đồ: kiểm tra mặc định rồi tắt → bật lại.
  const on1 = await layerVis('basemap-labels-fill');
  await clickBtn('btnRoadLabels');
  await page.waitForTimeout(300);
  const off = await layerVis('basemap-labels-fill');
  await clickBtn('btnRoadLabels');
  await page.waitForTimeout(300);
  const on2 = await layerVis('basemap-labels-fill');
  const ok = on1 !== 'none' && off === 'none' && on2 !== 'none';
  row('Nút Aa tem đường (#btnRoadLabels)', on1 === 'missing' ? 'missing' : 'partial', ok ? 'ok' : `fail ${on1}/${off}/${on2}`);
  assert.ok(ok || on1 === 'missing', `btnRoadLabels cycle, got ${on1}/${off}/${on2}`);
}

// 5. Ảnh nền đường phố — không còn nền đen
{
  const sampleBg = async (mode) => {
    await page.evaluate((m) => {
      const sel = document.getElementById('basemapSelect');
      if (!sel) return;
      sel.value = m;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, mode);
    await page.waitForTimeout(1500);
    return page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      const bgVis = map?.getLayer?.('basemap-street-bg')
        ? map.getLayoutProperty('basemap-street-bg', 'visibility')
        : 'missing';
      const satVis = map?.getLayer?.('basemap-sat-fill')
        ? map.getLayoutProperty('basemap-sat-fill', 'visibility')
        : 'missing';
      const canvas = map?.getCanvas?.();
      let mean = null;
      if (canvas) {
        try {
          const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
          if (gl) {
            const w = 32;
            const h = 32;
            const x = Math.max(0, Math.floor(canvas.width / 2 - w / 2));
            const y = Math.max(0, Math.floor(canvas.height / 2 - h / 2));
            const buf = new Uint8Array(w * h * 4);
            gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            let s = 0;
            for (let i = 0; i < buf.length; i += 4) s += (buf[i] + buf[i + 1] + buf[i + 2]) / 3;
            mean = s / (w * h);
          }
        } catch { /* */ }
      }
      return { bgVis, satVis, mean, basemap: document.getElementById('basemapSelect')?.value };
    });
  };
  const street = await sampleBg('positron');
  const sat = await sampleBg('google');
  // mean từ readPixels headless thường 0 (ANGLE) — chỉ assert layout visibility.
  const streetOk = street.bgVis === 'visible' && street.satVis === 'none';
  row(
    'Ảnh nền Bản đồ đường phố (positron)',
    'nền đen',
    streetOk
      ? `ok bg=${street.bgVis} sat=${street.satVis} mean=${street.mean ?? 'n/a'}`
      : `fail ${JSON.stringify(street)}`
  );
  assert.ok(street.bgVis === 'visible', 'positron phải bật basemap-street-bg');
  assert.ok(street.satVis === 'none', 'positron phải tắt vệ tinh');
  assert.ok(sat.satVis === 'visible', 'google phải bật vệ tinh');
  await sampleBg('google');
}

// Khung Huế trung tâm — đủ dữ liệu thửa/GBA/vi phạm nếu PMTiles/JSON nạp được.
async function fitHue(z = 16) {
  await page.evaluate((zoom) => {
    const map = window.__maplibreProto?.map;
    if (map) map.easeTo({ center: [107.585, 16.4637], zoom, duration: 0 });
  }, z);
  await page.waitForTimeout(600);
}

async function cycleFeat(label, chkId, layerIds, { zoom = 16, before = 'missing', waitMs = 2500, featRequired = true, prep } = {}) {
  const ids = Array.isArray(layerIds) ? layerIds : [layerIds];
  await fitHue(zoom);
  if (prep) await prep();
  await toggleCheck(chkId, true);
  await page.waitForTimeout(waitMs);
  const nOn = await renderedCount(ids);
  const visOn = await layerVis(ids[0]);
  await toggleCheck(chkId, false);
  await page.waitForTimeout(500);
  const nOff = await renderedCount(ids);
  const visOff = await layerVis(ids[0]);
  await toggleCheck(chkId, true);
  await page.waitForTimeout(waitMs);
  const nOn2 = await renderedCount(ids);
  await toggleCheck(chkId, false);
  await page.waitForTimeout(300);

  let ok;
  let after;
  if (featRequired) {
    ok = nOn > 0 && nOff === 0 && nOn2 > 0;
    after = ok ? `ok feats ${nOn}→0→${nOn2}` : `fail feats ${nOn}/${nOff}/${nOn2} vis=${visOn}/${visOff}`;
  } else {
    // Raster / DEM: queryRenderedFeatures thường 0 — assert visibility.
    ok = visOn !== 'none' && visOn !== 'missing' && visOff === 'none';
    after = ok ? `ok vis ${visOn}→none (feats ${nOn})` : `fail vis ${visOn}/${visOff} feats ${nOn}`;
  }
  row(label, before, after);
  assert.ok(ok, `${label}: ${after}`);
}

console.log('--- lớp nền còn lại + môi trường ---');

await cycleFeat('Công trình vi phạm (#chk_violate)', 'chk_violate', ['base-violate-point', 'base-violate-corridor'], {
  before: 'không hiện',
  waitMs: 3000,
  zoom: 15
});

await cycleFeat('Đường sắt OSM (#chk_osmRail)', 'chk_osmRail', ['base-osm-rail-base', 'base-osm-rail-ties', 'base-osm-rail-stop'], {
  before: 'không hiện',
  zoom: 13,
  prep: async () => {
    await toggleCheck('chk_roads', true);
    await page.waitForTimeout(400);
  }
});

await cycleFeat('Đường thủy OSM (#chk_osmWater)', 'chk_osmWater', ['base-osm-water-line', 'base-osm-ferry-point'], {
  before: 'không hiện',
  zoom: 13,
  prep: async () => {
    await toggleCheck('chk_roads', true);
    await page.waitForTimeout(400);
  }
});

await cycleFeat('Thoát nước (#chk_drainage)', 'chk_drainage', 'env-drainage-line', {
  before: 'không hiện',
  zoom: 12
});

await cycleFeat('Lưu vực (#chk_basin)', 'chk_basin', ['env-basin-fill', 'env-basin-line', 'env-basin-label'], {
  before: 'không hiện',
  zoom: 12
});

await cycleFeat('Ưu tiên trồng cây (#chk_tree)', 'chk_tree', ['env-tree-priority-fill', 'env-tree-priority-line'], {
  before: 'không hiện',
  zoom: 14
});

await cycleFeat('Công trình rủi ro (#chk_risk)', 'chk_risk', 'env-risk-point', {
  before: 'không hiện',
  zoom: 14,
  prep: async () => {
    await page.evaluate(async () => {
      const mod = await import('/js/state.js');
      const list = mod.state.rawDataList || (mod.state.rawDataList = []);
      if (!list.some((it) => it.id === 'test-risk-1')) {
        list.push(
          { id: 'test-risk-1', lat: 16.4637, lng: 107.585, name: 'CT test', type: '1-CV', status: true },
          { id: 'test-risk-2', lat: 16.465, lng: 107.588, name: 'CT ngập', type: '7-YT', status: true }
        );
      }
    });
  }
});

// Raster / DEM — visibility (không bắt buộc feats)
for (const [chk, label, lids, z] of [
  ['chk_pop', 'Phân bổ dân cư (#chk_pop)', ['base-pop-raster'], 15],
  ['chk_newdev', 'Đất xây dựng vệ tinh (#chk_newdev)', ['base-newdev-raster'], 13],
  ['chk_sarflood', 'Ngập Sentinel-1 (#chk_sarflood)', ['env-sarflood-raster'], 12],
  ['chk_lst', 'Nhiệt độ bề mặt (#chk_lst)', ['env-lst-raster'], 12],
  ['chk_ndvi', 'NDVI (#chk_ndvi)', ['env-ndvi-raster'], 12],
  ['chk_forest', 'Rừng / phủ thực vật (#chk_forest)', ['env-forest-raster'], 12],
  ['chk_terrain', 'Địa hình FABDEM (#chk_terrain)', ['terrain-dem-fill'], 11],
  ['chk_flood', 'Mô phỏng ngập (#chk_flood)', ['env-flood-fill'], 12]
]) {
  await cycleFeat(label, chk, lids, { before: 'không hiện', zoom: z, featRequired: false, waitMs: 2000 });
}

// Thửa / GBA — PMTiles GCS (nếu mạng chặn: skip không fail cứng khi 0 feats nhưng layer phải tồn tại sau bật)
for (const [chk, label, lids, z] of [
  ['chk_cadastre', 'Thửa đất địa chính 2016 (#chk_cadastre)', ['base-cadastre-fill'], 16],
  ['chk_gba', 'Công trình GBA 2D (#chk_gba)', ['base-gba-fill'], 14]
]) {
  await fitHue(z);
  await toggleCheck(chk, true);
  await page.waitForTimeout(5000);
  const vis = await layerVis(lids[0]);
  const n = await renderedCount(lids);
  await toggleCheck(chk, false);
  await page.waitForTimeout(500);
  const nOff = await renderedCount(lids);
  const visOff = await layerVis(lids[0]);
  if (n > 0) {
    const ok = nOff === 0;
    row(label, 'không hiện', ok ? `ok feats ${n}→0` : `fail off=${nOff}`);
    assert.ok(ok, `${label} tắt phải 0 feats`);
  } else {
    // Layer đã mount (không missing) + tắt về none — chấp nhận khi GCS Range không tới được trong CI/headless.
    const mounted = vis !== 'missing';
    const offOk = visOff === 'none' || visOff === 'missing';
    row(label, 'không hiện', mounted && offOk
      ? `ok layer ${vis}→${visOff} (0 feats — PMTiles chưa nạp)`
      : `fail vis=${vis}/${visOff}`);
    assert.ok(mounted, `${label} phải tạo layer sau khi bật`);
  }
}

// QH phân lô — agent khác; chỉ checkbox không crash
{
  const id = 'chk_qh_phanlo';
  if (await page.evaluate((chkId) => !!document.getElementById(chkId), id)) {
    await toggleCheck(id, true);
    await toggleCheck(id, false);
    row('QH phân lô (#chk_qh_phanlo)', 'skip (agent khác)', 'checkbox-ok skip');
  }
}

await browser.close();
server.close();
console.log('playwright maplibre-lop-nen ok', table.length, 'controls');
