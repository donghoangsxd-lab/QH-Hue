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

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{"ok":true,"stub":true}');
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
  await page.waitForFunction(() => {
    if (window.__qhMapEngine === 'leaflet' || window.__qhMapEngine === 'maplibre') return true;
    if (window.__maplibreProto?.map) return true;
    if (document.querySelector('#map.leaflet-container')) return true;
    return false;
  }, null, { timeout }).catch(() => {});
  await page.waitForTimeout(800);
  return page.evaluate(() => {
    const mapEl = document.getElementById('map');
    const leaflet = !!(mapEl?.classList?.contains('leaflet-container'));
    const maplibre = !!(
      window.__maplibreProto?.map
      || document.documentElement.dataset.engine === 'maplibre'
      || window.__qhMapEngine === 'maplibre'
    );
    return {
      engine: window.__qhMapEngine || (maplibre ? 'maplibre' : leaflet ? 'leaflet' : 'unknown'),
      preferred: window.__qhMapEnginePreferred || null,
      leaflet,
      maplibre,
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
    await page.addInitScript(() => {
      try {
        localStorage.setItem('qhhue_intro_off', '1');
        localStorage.removeItem('qhhue_map_engine');
      } catch { /* */ }
    });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const state = await waitEngine(page);
    assert.equal(state.preferred, 'maplibre', 'mặc định preferred=maplibre');
    assert.ok(
      state.engine === 'maplibre' || state.engine === 'leaflet',
      `engine phải maplibre hoặc leaflet fallback, ra ${state.engine}`
    );
    if (state.engine === 'maplibre') {
      assert.ok(state.maplibre, 'mặc định MapLibre phải gắn proto/canvas');
      assert.equal(state.protoBar, false, 'ẩn thanh wiring khi không ?debug=1');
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
