/**
 * Acceptance bước 13: engine-flag + webgl-fallback.
 * - resolvePreferredEngine: mặc định maplibre; ?engine=leaflet; URL thắng localStorage
 * - Playwright: ?engine=leaflet → Leaflet; stub không WebGL → Leaflet + lõi UI
 * - Mặc định (không param) → MapLibre khi WebGL còn; không thì Leaflet
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  resolvePreferredEngine,
  maplibreDebugEnabled,
  DEFAULT_MAP_ENGINE,
  MAP_ENGINE_STORAGE_KEY
} from '../public/js/mapEngineFlag.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

assert.equal(DEFAULT_MAP_ENGINE, 'maplibre');

// Hotfix: slider 0 (nền trắng hoa văn) không được làm tô đặc lô = 0.
{
  globalThis.window = globalThis.window || {
    dispatchEvent() {},
    addEventListener() {},
    removeEventListener() {}
  };
  const { setLotOpacity, LOT_SLIDER_DEFAULT, LOT_FILL_FULL, getLotOpacity } = await import(
    '../public/js/tt16Symbols.js'
  );
  const { lotFillOpacity } = await import('../public/js/maplibre/symbology.js');
  const prev = getLotOpacity();
  setLotOpacity(0);
  assert.ok(lotFillOpacity() > 0, `lotFillOpacity() khi slider=0 phải > 0 (got ${lotFillOpacity()})`);
  assert.equal(
    lotFillOpacity(),
    LOT_FILL_FULL * LOT_SLIDER_DEFAULT,
    'slider 0 → tô đặc = LOT_FILL_FULL × LOT_SLIDER_DEFAULT'
  );
  setLotOpacity(prev);
}
assert.match(read('public/js/maplibre/symbology.js'), /s <= 0 \? LOT_SLIDER_DEFAULT/);
assert.equal(resolvePreferredEngine({ search: '', storageGet: () => null }), 'maplibre');
assert.equal(resolvePreferredEngine({ search: '?', storageGet: () => null }), 'maplibre');
assert.equal(resolvePreferredEngine({ search: '?engine=leaflet', storageGet: () => null }), 'leaflet');
assert.equal(resolvePreferredEngine({ search: '?engine=maplibre', storageGet: () => null }), 'maplibre');
assert.equal(
  resolvePreferredEngine({ search: '?engine=leaflet', storageGet: () => 'maplibre' }),
  'leaflet',
  'URL thắng localStorage'
);
assert.equal(
  resolvePreferredEngine({ search: '', storageGet: () => 'leaflet' }),
  'leaflet',
  'localStorage khi không có URL'
);
assert.equal(maplibreDebugEnabled(''), false);
assert.equal(maplibreDebugEnabled('?debug=1'), true);
assert.equal(maplibreDebugEnabled('?engine=maplibre&debug=1'), true);

const appSrc = read('public/js/app.js');
assert.match(appSrc, /mapEngineFlag\.js/);
assert.match(appSrc, /resolvePreferredEngine/);
assert.match(appSrc, /preferred === 'maplibre'/);
assert.match(appSrc, /await loadCatalog\(\)/, 'MapLibre boot phải nạp state.projectCatalog');
assert.doesNotMatch(appSrc, /get\('engine'\) === 'maplibre'/);

const bootSrc = read('public/js/maplibre/boot.js');
assert.match(bootSrc, /maplibreDebugEnabled/);
assert.match(bootSrc, /webglcontextlost/);
assert.match(bootSrc, /if \(maplibreDebugEnabled\(\)\)/);
assert.match(bootSrc, /bootAxesUi\(\{ map, paintInfo, plans \}\)/, 'boot gọi bootAxesUi (cold-open QHC+ranh+khung)');
assert.match(bootSrc, /bootAxesUi-timeout-40s/, 'bootAxesUi có trần 40s — không treo local thiếu GCS');

const axisSrc = read('public/js/maplibre/axisLayers.js');
assert.match(axisSrc, /ensureQhc25Vision/, 'MapLibre phải có lớp vision QHC25');
assert.match(axisSrc, /axis-qhc25-vision-fill/);
assert.match(axisSrc, /ensureQh756Sdd/, 'MapLibre phải có lớp QH756 SDD');
assert.match(axisSrc, /axis-qh756-sdd-fill/);
assert.match(axisSrc, /ensureQhc10CatalogRanh/, 'MapLibre QHC10 phải có ranh catalog polygon');
assert.match(axisSrc, /axis-qhc10-catalog-ranh-line/);
assert.match(axisSrc, /#ef4444/, 'QHC10 ranh đỏ như Leaflet');
assert.match(axisSrc, /axis-qhc25-vision-line-dash/, 'QHC25 ranh L=r có lớp nét đứt');
assert.match(
  axisSrc,
  /12, \['\*', \['coalesce', \['get', '_lineW'\], 1\.5\], 0\.45\]/,
  'QHC25 vision line-width scale mảnh hơn Leaflet weight thô (z12×0.45)'
);
assert.match(read('public/js/legendPanel.js'), /PHASE_BORDER = \['chk_qhc10'/, 'Viền giai đoạn không gồm QHC25');
assert.match(read('public/js/maplibre/tt16PatternsGl.js'), /hatchTileCanvas/, 'TT16 sprite hatch (nền alpha=0)');
assert.match(read('public/js/maplibre/planning.js'), /roadLotStyle/, 'GT MapLibre ghi chú parity Leaflet roadLotStyle');
assert.match(
  read('public/js/maplibre/planning.js'),
  /outlineInk\(paint\)/,
  'Viền lô qua outlineInk (chặn nét gần trắng mép tile)'
);
assert.match(
  read('public/js/maplibre/planning.js'),
  /không #ffffee/,
  'Lớp *-white không dùng #ffffee (tránh seam trắng)'
);
assert.doesNotMatch(
  read('public/js/maplibre/planning.js'),
  /LOAI_TRANSPORT, 0/,
  'GT không ép fill-opacity 0 (trong suốt + viền trắng ảo)'
);
assert.match(axisSrc, /_lineSolid/, 'vision enrich gắn cờ nét liền/đứt');
assert.match(axisSrc, /buildQhc10RanhFeatures/);
{
  const planSrc = read('public/js/maplibre/planning.js');
  // Nét ranh nay vẽ từ GeoJSON LineString (qhpkRanhGl.js / axisLayers.js), không còn line trên PMTiles ranh_do_an.
  const qhpkRanhSrc = read('public/js/maplibre/qhpkRanhGl.js');
  assert.match(qhpkRanhSrc, /color: '#ef4444'/, 'ranh đồ án QHPK MapLibre đỏ OUTLINE_QHPK');
  assert.match(qhpkRanhSrc, /8 \/ 4, 4 \/ 4, 1 \/ 4, 4 \/ 4/, 'ranh QHPK dash «8 4 1 4» / width ~4 (WebGL)');
  assert.match(qhpkRanhSrc, /weight: 4,/, 'ranh QHPK line-width 4 dày hơn Leaflet weight 3');
  assert.doesNotMatch(
    planSrc.slice(planSrc.indexOf('export function applyRanhCapStyle'), planSrc.indexOf('export function applyRanhCapStyle') + 1200),
    /line-color', '#f59e0b'/,
    'applyRanhCapStyle không còn cam liền cho QHPK'
  );
}
assert.match(bootSrc, /bindMapLibreContextMenu/, 'boot MapLibre gắn menu chuột phải');
assert.match(read('public/js/maplibre/contextMenuGl.js'), /initMapContext/, 'contextMenuGl ủy quyền mapContext');
assert.match(axisSrc, /fill-outline-color': 'rgba\(0,0,0,0\)'/, 'QH756 tắt fill-outline (tránh khung mép tile)');
assert.match(axisSrc, /fill-antialias': false/, 'QH756 tắt antialias để tránh đường tối');
assert.match(axisSrc, /buildQh756OutlineFc|axis-qh756-sdd-outline/, 'QH756 viền từ outline GeoJSON gốc');
assert.match(axisSrc, /QH756_OUTLINE_MIN_Z|minzoom: QH756_OUTLINE_MIN_Z/, 'QH756 line chỉ từ z11');
assert.match(read('public/js/maplibre/qh756Pick.js'), /axis-qh756-sdd-fill/, 'qh756Pick cho click');
assert.match(read('public/js/maplibre/lots/index.js'), /QH756_PICK_LAYERS/, 'lots nối QH756 pick');
assert.match(axisSrc, /getZoom\(\) < 10/, 'QHC10 kẹp zoom ≥ 10 để có tile fill');
{
  const i = axisSrc.indexOf('function buildQhc10RanhFeatures');
  const chunk = i >= 0 ? axisSrc.slice(i, i + 1400) : '';
  assert.ok(chunk, 'có buildQhc10RanhFeatures');
  assert.doesNotMatch(chunk, /bboxPolygon\(row\.bbox\)/, 'QHC10 overview không fallback bbox');
}
{
  const man = read('public/js/maplibre/manifestPlans.js');
  assert.match(man, /minzoom: 8/, 'QHC10 fill minzoom 8 cho overview');
  const i = man.indexOf("key: 'qhc_10000'");
  const chunk = i >= 0 ? man.slice(i, i + 500) : '';
  // Exclusive 19: còn hiện z nguyên 18 (overzoom); hatch z≥15 (QHC_10000_PATTERN_ZOOM).
  assert.match(chunk, /maxzoom:\s*19/, 'QHC10 maxzoom 19 (exclusive) để còn z18 + hatch z≥15');
}
assert.match(read('public/js/maplibre/planning.js'), /patZ \+ 2/, 'pat maxzoom > pattern zoom');
assert.match(read('public/js/maplibre/planning.js'), /QHC_10000_PATTERN_ZOOM\s*=\s*15/);
assert.match(read('public/js/maplibre/planning.js'), /QHC25_PICK_LAYERS/, 'planningQueryLayers gồm QHC25 vision');
assert.match(read('public/js/maplibre/lots/index.js'), /planningQueryLayers\(\)/, 'lots resolveLayers sống, không snapshot');
assert.match(read('public/js/maplibre/axisLayers.js'), /cap: 'qhc25'/, 'vision feature gắn cap qhc25 để pick');
assert.match(read('public/js/maplibre/schemeBridgeGl.js'), /initSchemeBridgeGl/);
assert.match(read('public/js/maplibre/axesUi.js'), /initSchemeBridgeGl/);
{
  const gba = read('public/js/gbaVersion.js');
  const shellM = gba.match(/SHELL_V\s*=\s*'([^']+)'/);
  assert.ok(shellM, 'gbaVersion.js phải có SHELL_V');
  const shellV = shellM[1];
  assert.ok(read('public/index.html').includes(shellV), `index.html phải chứa SHELL_V=${shellV}`);
  assert.ok(read('public/sw.js').includes(shellV), `sw.js phải chứa SHELL_V=${shellV}`);
}

const pageSrc = read('tests/parity/lib/page.mjs');
assert.match(pageSrc, /engine === 'leaflet'\) u\.searchParams\.set\('engine', 'leaflet'\)/);
assert.match(pageSrc, /raw === 'leaflet' \|\| raw === 'maplibre'/);

const mime = (p) => {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.woff2')) return 'font/woff2';
  return 'application/octet-stream';
};

/** Proxy đọc /gcs/maplibre/* từ production (Class B) — chỉ để assert lô PMTiles local. */
const GCS_UPSTREAM = 'https://qh-hue.donghoangsxd.workers.dev';

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{"ok":true,"stub":true}');
    return;
  }
  if (url.pathname.startsWith('/gcs/maplibre/')) {
    const upstream = `${GCS_UPSTREAM}${url.pathname}${url.search}`;
    const headers = {};
    if (req.headers.range) headers.range = req.headers.range;
    fetch(upstream, { headers })
      .then(async (r) => {
        const buf = Buffer.from(await r.arrayBuffer());
        const out = { 'content-type': r.headers.get('content-type') || 'application/octet-stream' };
        const cr = r.headers.get('content-range');
        if (cr) out['content-range'] = cr;
        const cl = r.headers.get('content-length');
        if (cl) out['content-length'] = cl;
        if (r.headers.get('accept-ranges')) out['accept-ranges'] = r.headers.get('accept-ranges');
        res.writeHead(r.status, out);
        res.end(buf);
      })
      .catch(() => {
        res.writeHead(502);
        res.end('gcs proxy fail');
      });
    return;
  }
  let rel = url.pathname === '/' ? 'public/index.html' : path.join('public', url.pathname.replace(/^\//, ''));
  rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(root, rel);
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': mime(file) });
    res.end(buf);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function waitEngine(page, { timeout = 90000 } = {}) {
  await page.waitForSelector('#map', { timeout: 60000 }).catch(() => {});
  // Chờ engine THẬT sự sẵn (map instance hoặc Leaflet DOM) —
  // không tin __qhMapEngine='maplibre' sớm trước tryBootMapLibre (app.js set trước boot).
  await page.waitForFunction(() => {
    if (window.__maplibreProto?.map) return true;
    if (window.__qhMapEngine === 'leaflet') return true;
    if (document.querySelector('#map.leaflet-container')) return true;
    return false;
  }, null, { timeout }).catch(() => {});
  await page.waitForTimeout(800);
  return page.evaluate(() => {
    const mapEl = document.getElementById('map');
    const leaflet = !!(mapEl?.classList?.contains('leaflet-container'));
    const hasMlMap = !!window.__maplibreProto?.map;
    const maplibre = hasMlMap;
    const engine = hasMlMap
      ? 'maplibre'
      : (leaflet || window.__qhMapEngine === 'leaflet')
        ? 'leaflet'
        : (window.__qhMapEngine || 'unknown');
    return {
      engine,
      preferred: window.__qhMapEnginePreferred || null,
      leaflet,
      maplibre,
      hasMlMap,
      protoBar: !!document.getElementById('maplibreProtoBar'),
      layerMag: !!document.getElementById('layerMag'),
      dockLegend: !!document.getElementById('btnDockLegend'),
      dockBase: !!document.getElementById('btnDockBase'),
      dockEnv: !!document.getElementById('btnDockEnv'),
      titles: !!document.getElementById('layerMagTrack')
    };
  });
}

function assertCoreUi(state, label) {
  assert.ok(state.layerMag, `${label}: thiếu #layerMag`);
  assert.ok(state.dockLegend, `${label}: thiếu #btnDockLegend`);
  assert.ok(state.dockBase, `${label}: thiếu #btnDockBase`);
  assert.ok(state.dockEnv, `${label}: thiếu #btnDockEnv`);
  assert.ok(state.titles, `${label}: thiếu #layerMagTrack`);
}

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox']
});

try {
  // engine-flag: ?engine=leaflet
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript((key) => {
      try {
        localStorage.setItem('qhhue_intro_off', '1');
        localStorage.setItem(key, 'maplibre');
      } catch { /* */ }
    }, MAP_ENGINE_STORAGE_KEY);
    await page.goto(`${base}/?engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const state = await waitEngine(page);
    assert.equal(state.preferred, 'leaflet', 'URL leaflet phải thắng storage');
    assert.equal(state.engine, 'leaflet', '?engine=leaflet → Leaflet');
    assert.ok(state.leaflet, 'leaflet-container');
    assert.equal(state.protoBar, false, 'không thanh debug khi không ?debug=1');
    assertCoreUi(state, 'engine=leaflet');
    await page.close();
  }

  // engine-flag: mặc định (không param) — MapLibre nếu WebGL/CDN ok, không thì Leaflet
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(120000);
    await page.addInitScript(() => {
      try {
        localStorage.setItem('qhhue_intro_off', '1');
        localStorage.removeItem('qhhue_map_engine');
      } catch { /* */ }
    });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    let state = await waitEngine(page, { timeout: 120000 });
    // Một lần tải lại nếu boot MapLibre treo (flake CI: preferred=maplibre nhưng chưa có map).
    if (state.engine === 'unknown' || (state.preferred === 'maplibre' && !state.hasMlMap && !state.leaflet)) {
      await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      state = await waitEngine(page, { timeout: 120000 });
    }
    assert.equal(state.preferred, 'maplibre', 'mặc định preferred=maplibre');
    assert.ok(
      state.engine === 'maplibre' || state.engine === 'leaflet',
      `engine phải maplibre hoặc leaflet fallback, ra ${state.engine}`
    );
    if (state.engine === 'maplibre') {
      assert.ok(state.hasMlMap, 'mặc định MapLibre phải gắn proto/canvas');
      assert.equal(state.protoBar, false, 'ẩn thanh wiring khi không ?debug=1');
      // Cold-open parity Leaflet: QHC25 vision + ranh phường + khung CITY_BOUNDS.
      const layersReady = await page.waitForFunction(() => {
        const map = window.__maplibreProto?.map;
        if (!map?.getLayer) return false;
        const vis = (id) => {
          try {
            if (!map.getLayer(id)) return false;
            return map.getLayoutProperty(id, 'visibility') !== 'none';
          } catch { return false; }
        };
        if (!vis('axis-qhc25-vision-fill') || !vis('overlay-admin-line')) return false;
        if (!window.__maplibreAxes?.fitCityFrameGl) return false;
        return true;
      }, null, { timeout: 120000 }).then(() => true).catch(() => false);
      assert.ok(layersReady, 'default MapLibre: QHC vision + ranh phường phải hiện sau boot');
      await page.evaluate(() => new Promise((resolve) => {
        const map = window.__maplibreProto?.map;
        if (!map) return resolve();
        const t = setTimeout(resolve, 8000);
        try {
          map.once('idle', () => { clearTimeout(t); resolve(); });
        } catch {
          clearTimeout(t);
          resolve();
        }
      }));
      const cold = await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (!map) return { ok: false };
        const vis = (id) => {
          try {
            if (!map.getLayer(id)) return false;
            return map.getLayoutProperty(id, 'visibility') !== 'none';
          } catch { return false; }
        };
        const canvas = map.getCanvas?.();
        const w = canvas?.width || 800;
        const h = canvas?.height || 600;
        const qRendered = (layers) => {
          try {
            return map.queryRenderedFeatures([[0, 0], [w, h]], { layers }).length;
          } catch { return 0; }
        };
        const visionLayers = [
          'axis-qhc25-vision-fill',
          'axis-qhc25-vision-water',
          'axis-qhc25-vision-green'
        ].filter((id) => map.getLayer(id));
        const c = map.getCenter?.();
        return {
          ok: true,
          visionVis: vis('axis-qhc25-vision-fill'),
          boundVis: vis('overlay-admin-line'),
          visionN: qRendered(visionLayers),
          boundN: qRendered(['overlay-admin-line'].filter((id) => map.getLayer(id))),
          lat: c?.lat ?? null,
          lng: c?.lng ?? null,
          zoom: map.getZoom?.() ?? null
        };
      });
      assert.ok(cold.ok, 'default MapLibre: có map');
      assert.equal(cold.visionVis, true, 'default MapLibre: layer QHC vision visible');
      assert.equal(cold.boundVis, true, 'default MapLibre: layer ranh phường visible');
      assert.ok(cold.visionN > 0, `default MapLibre: QHC vision có feature render (n=${cold.visionN})`);
      assert.ok(cold.boundN > 0, `default MapLibre: ranh phường có feature render (n=${cold.boundN})`);
      // Khớp khung Leaflet centerOnCity (CITY_CENTER ≈ 16.4637, 107.5905; fit CITY_BOUNDS → z≈9–11).
      assert.ok(Number.isFinite(cold.lat) && Number.isFinite(cold.lng), 'default MapLibre: có center');
      assert.ok(Math.abs(cold.lat - 16.4637) < 0.35, `default MapLibre: lat lệch CITY_CENTER (${cold.lat})`);
      assert.ok(Math.abs(cold.lng - 107.5905) < 0.55, `default MapLibre: lng lệch CITY_CENTER (${cold.lng})`);
      assert.ok(cold.zoom >= 8 && cold.zoom <= 11.5, `default MapLibre: zoom khung thành phố (${cold.zoom})`);

      // Hotfix trục B: QH756 / QHC10 / QHPK / QHCT — lô + click ranh.
      const planProbe = await page.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const map = window.__maplibreProto?.map;
        const axes = window.__maplibreAxes;
        if (!map || !axes?.syncAxisLayers) return { ok: false, reason: 'no-map' };
        const canvas = map.getCanvas?.();
        const w = canvas?.width || 800;
        const h = canvas?.height || 600;
        const q = (layers) => {
          try {
            const live = (layers || []).filter((id) => map.getLayer(id));
            if (!live.length) return 0;
            return map.queryRenderedFeatures([[0, 0], [w, h]], { layers: live }).length;
          } catch { return 0; }
        };
        const lotLayers = () => (map.getStyle()?.layers || [])
          .map((l) => l.id)
          .filter((id) => /plan-(qhc_10000|qhpk_2000|qhct_500)-(solid|white)$/.test(id)
            || /plan-(qhc_10000|qhpk_2000|qhct_500)-pat-/.test(id));
        const waitIdle = () => new Promise((resolve) => {
          const t = setTimeout(resolve, 5000);
          try { map.once('idle', () => { clearTimeout(t); resolve(); }); }
          catch { clearTimeout(t); resolve(); }
        });

        const syncLevel = async (level) => {
          let rep = null;
          for (let i = 0; i < 6; i += 1) {
            rep = await axes.syncAxisLayers('quyhoach', { level });
            if (!rep?.stale) break;
            await sleep(400);
          }
          await waitIdle();
          return rep;
        };

        // (a) QH756 — zoom nội thành để GeoJSON kịp tô (khung tỉnh z~9 đôi khi 0 trước idle).
        await syncLevel('qh756');
        try { map.jumpTo({ center: [107.59, 16.46], zoom: 11 }); } catch { /* */ }
        await waitIdle();
        const qh756Layers = ['axis-qh756-sdd-fill', 'axis-qh756-sdd-line']
          .filter((id) => map.getLayer(id));
        let qh756N = q(qh756Layers);
        if (!(qh756N > 0)) {
          await sleep(1500);
          await waitIdle();
          qh756N = q(qh756Layers);
        }
        const qh756Chk = !!document.getElementById('chk_qh756')?.checked;
        const qh756Row = !!document.getElementById('qh756Row');

        // (b) QHC 1/10.000 — overview ranh catalog polygon (không bbox cam), rồi 1 đồ án → lô
        await syncLevel('qhc10');
        try { map.jumpTo({ center: [107.7, 16.35], zoom: 9.5 }); } catch { /* */ }
        await waitIdle();
        const qhcCatalogLayers = [
          'axis-qhc10-catalog-ranh-fill',
          'axis-qhc10-catalog-ranh-line'
        ].filter((id) => map.getLayer(id));
        let qhcCatalogN = q(qhcCatalogLayers);
        if (!(qhcCatalogN > 0)) {
          await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true);
          await sleep(800);
          await waitIdle();
          qhcCatalogN = q(qhcCatalogLayers);
        }
        const qhcCatalogCount = window.__maplibreAxes?.countQhc10RanhProjects?.()?.n || 0;
        const qhcSlug = 'qhc-chan-may-lang-co-a44cfad0';
        try {
          window.__maplibreSchemeBridge?.setSchemeLotsGl?.(qhcSlug, true, {
            exclusive: true, zoom: true, level: 'qhc10'
          });
        } catch { /* */ }
        await sleep(800);
        await waitIdle();
        const qhcLotN = q(lotLayers().filter((id) => id.includes('qhc_10000')));
        const qhcRanhN = qhcCatalogN || q([
          'axis-qhc10-catalog-ranh-line',
          'plan-ranh_do_an-ranh',
          'plan-ranh_do_an-ranh-fill'
        ].filter((id) => map.getLayer(id)));

        // (c) QHPK — chọn từ danh sách (bridge) + đếm lô
        await syncLevel('qhpk');
        const qhpkSlug = 'qhpk-kim-long-b479902d';
        try {
          window.__maplibreSchemeBridge?.setSchemeLotsGl?.(qhpkSlug, true, {
            exclusive: true, zoom: true, level: 'qhpk'
          });
        } catch { /* */ }
        await sleep(1000);
        await waitIdle();
        const qhpkLotN = q(lotLayers().filter((id) => id.includes('qhpk_2000')));

        // (d) QHCT — click ranh → chọn
        await syncLevel('qhct');
        const ranhFill = 'axis-qhct-catalog-ranh-fill';
        let qhctClick = { ok: false };
        if (map.getLayer(ranhFill)) {
          const feats = map.queryRenderedFeatures([[0, 0], [w, h]], { layers: [ranhFill] });
          const f = feats.find((x) => x?.properties?.slug || x?.properties?.ma_do_an);
          if (f?.geometry) {
            let lng; let lat;
            try {
              const g = f.geometry;
              const c = g.type === 'Polygon' ? g.coordinates[0][0]
                : g.type === 'MultiPolygon' ? g.coordinates[0][0][0]
                  : null;
              if (c) { lng = c[0]; lat = c[1]; }
            } catch { /* */ }
            if (Number.isFinite(lng) && Number.isFinite(lat)) {
              const pt = map.project([lng, lat]);
              map.fire('click', {
                lngLat: { lng, lat },
                point: pt,
                originalEvent: {
                  preventDefault() {},
                  stopPropagation() {},
                  stopImmediatePropagation() {}
                }
              });
              await sleep(600);
              // QHCT lots minzoom 14 — đảm bảo đủ gần sau fitBounds.
              try {
                if (map.getZoom() < 14.5) {
                  map.jumpTo({ center: [lng, lat], zoom: 15 });
                }
              } catch { /* */ }
              await sleep(800);
              await waitIdle();
              let lotN = q(lotLayers().filter((id) => id.includes('qhct_500')));
              if (!(lotN > 0)) {
                const slug = window.__maplibreSchemeBridge?.selectedSchemeSlug?.();
                if (slug) {
                  window.__maplibreSchemeBridge.setSchemeLotsGl(slug, true, {
                    exclusive: true, zoom: false, level: 'qhct'
                  });
                  await sleep(500);
                  await waitIdle();
                  lotN = q(lotLayers().filter((id) => id.includes('qhct_500')));
                }
              }
              qhctClick = {
                ok: true,
                selected: window.__maplibreSchemeBridge?.selectedSchemeSlug?.() || null,
                lotN,
                picked: !!document.querySelector('#projectList .project-row.is-picked')
              };
            }
          }
        }

        const qhcSrc = !!map.getSource('plan-qhc_10000');
        const qhpkSrc = !!map.getSource('plan-qhpk_2000');
        const qhctSrc = !!map.getSource('plan-qhct_500');

        return {
          ok: true,
          qh756N,
          qh756Chk,
          qh756Row,
          qhcLotN,
          qhcRanhN,
          qhcCatalogN,
          qhcCatalogCount,
          qhpkLotN,
          qhctClick,
          qhcSrc,
          qhpkSrc,
          qhctSrc,
          bridge: !!window.__maplibreSchemeBridge
        };
      });
      assert.ok(planProbe.ok, 'planProbe MapLibre chạy được');
      assert.ok(planProbe.bridge, 'schemeBridge đã gắn');
      assert.ok(planProbe.qh756Row, 'QH756: có hàng #qh756Row');
      assert.ok(planProbe.qh756N > 0, `QH756: >0 feature render (n=${planProbe.qh756N})`);
      assert.ok(planProbe.qhcSrc, 'QHC10: nguồn plan-qhc_10000 đã mount');
      assert.ok(
        planProbe.qhcCatalogCount > 0 || planProbe.qhcCatalogN > 0,
        `QHC10 overview: >0 ranh catalog polygon (count=${planProbe.qhcCatalogCount}, render=${planProbe.qhcCatalogN})`
      );
      assert.ok(planProbe.qhcLotN > 1, `QHC10: >1 feature lô (n=${planProbe.qhcLotN}, ranh=${planProbe.qhcRanhN})`);
      assert.ok(planProbe.qhpkSrc, 'QHPK: nguồn plan-qhpk_2000 đã mount');
      assert.ok(planProbe.qhpkLotN > 0, `QHPK: >0 feature lô sau chọn (n=${planProbe.qhpkLotN})`);
      if (planProbe.qhctClick?.ok) {
        assert.ok(planProbe.qhctClick.selected, `QHCT click ranh phải chọn slug (got ${planProbe.qhctClick.selected})`);
        assert.ok(
          planProbe.qhctClick.lotN > 0 || planProbe.qhctClick.picked,
          `QHCT sau click: lô hoặc dòng is-picked (lotN=${planProbe.qhctClick.lotN})`
        );
      }
    } else {
      assert.ok(state.leaflet, 'fallback Leaflet khi không boot được MapLibre');
    }
    assertCoreUi(state, 'default');
    await page.close();
  }

  // debug bar chỉ với ?debug=1 (và boot MapLibre thành công)
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    await page.goto(`${base}/?engine=maplibre&debug=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const state = await waitEngine(page);
    if (state.engine === 'maplibre') {
      assert.equal(state.protoBar, true, '?debug=1 hiện thanh MapLibre wiring');
    }
    await page.close();
  }

  // webgl-fallback: stub getContext WebGL → Leaflet + core-ui
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      try {
        localStorage.setItem('qhhue_intro_off', '1');
        localStorage.removeItem('qhhue_map_engine');
      } catch { /* */ }
      const proto = HTMLCanvasElement.prototype;
      const orig = proto.getContext;
      proto.getContext = function getContext(type, attrs) {
        const t = String(type || '').toLowerCase();
        if (t === 'webgl' || t === 'webgl2' || t === 'experimental-webgl') return null;
        return orig.call(this, type, attrs);
      };
    });
    await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const state = await waitEngine(page);
    assert.equal(state.engine, 'leaflet', 'không WebGL → Leaflet');
    assert.ok(state.leaflet, 'leaflet-container sau fallback');
    assert.equal(state.maplibre, false, 'không để MapLibre treo');
    assert.equal(state.protoBar, false);
    assertCoreUi(state, 'webgl-fallback');
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
}

console.log('engine-flag + webgl-fallback ok');
