/**
 * Chụp LF/ML cùng khung CAD preview + review DXF (CB-138).
 * Đóng Giới thiệu; fitBounds cùng bbox + padding; đo bề ngang đối tượng ≤5%.
 *
 *   node scripts/maplibre-cad-dxf/shot-cad-dxf.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'cad-dxf-maplibre');

const SAMPLE = {
  type: 'Polygon',
  coordinates: [[
    [107.5785, 16.4655],
    [107.5815, 16.4655],
    [107.5815, 16.4680],
    [107.5785, 16.4680],
    [107.5785, 16.4655]
  ]]
};
const BBOX = [107.5785, 16.4655, 107.5815, 16.4680];
const PAD = { top: 48, bottom: 48, left: 48, right: 48 };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pbf': 'application/x-protobuf'
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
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
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch {
    const mod = await import('playwright');
    return mod.chromium || mod.default.chromium;
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('intro-open', 'overview-open');
    document.body.classList.add('right-collapsed', 'bottom-collapsed');
    document.querySelector('.overview-backdrop')?.remove();
    document.getElementById('introOverlay')?.remove();
  });
}

async function waitMapIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(async () => {
      try {
        const me = await import('./js/mapEngine.js');
        if (me.map) {
          window.__leafletMap = me.map;
          return true;
        }
      } catch { /* */ }
      return !!(window.L && document.querySelector('#map.leaflet-container'));
    }, null, { timeout: 120000 });
  }
  await page.waitForTimeout(800);
}

async function resolveLeafletMap(page) {
  await page.evaluate(async () => {
    const me = await import('./js/mapEngine.js');
    if (me.map) window.__leafletMap = me.map;
  });
}

async function syncFrameMl(page, targetWidth = null) {
  return page.evaluate(async ({ bbox, pad, targetWidth: tw }) => {
    const map = window.__maplibreProto.map;
    try { map.stop(); } catch { /* */ }
    map.resize();
    const center = [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
    const measure = () => {
      const midLat = (bbox[1] + bbox[3]) / 2;
      return Math.abs(map.project([bbox[2], midLat]).x - map.project([bbox[0], midLat]).x);
    };
    // Ưu tiên cameraForBounds; nếu bề ngang < 20px thì quét zoom tới khớp Leaflet.
    let cam = map.cameraForBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], {
      padding: pad,
      maxZoom: 18
    });
    let zoom = cam?.zoom ?? 16;
    let c = cam?.center || center;
    map.jumpTo({ center: c, zoom, pitch: 0, bearing: 0 });
    await new Promise((r) => map.once('idle', r));
    let w = measure();
    if (w < 20 || (tw && Math.abs(w - tw) / tw > 0.05)) {
      // Khóa tâm bbox, chỉnh zoom để bề ngang ≈ target (hoặc ≥ 200px).
      const want = tw && tw > 50 ? tw : 560;
      let lo = 10;
      let hi = 18;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        map.jumpTo({ center, zoom: mid, pitch: 0, bearing: 0 });
        await new Promise((r) => map.once('idle', r));
        w = measure();
        if (w < want) lo = mid;
        else hi = mid;
      }
      zoom = (lo + hi) / 2;
      map.jumpTo({ center, zoom, pitch: 0, bearing: 0 });
      await new Promise((r) => map.once('idle', r));
      w = measure();
    }
    // Chặn boot ghi đè
    map.__cadShotZoom = zoom;
    map.__cadShotCenter = center;
    if (!map.__cadShotGuard) {
      map.__cadShotGuard = true;
      map.on('moveend', () => {
        if (Math.abs(map.getZoom() - map.__cadShotZoom) > 0.08) {
          map.jumpTo({ center: map.__cadShotCenter, zoom: map.__cadShotZoom, pitch: 0, bearing: 0 });
        }
      });
    }
    await new Promise((r) => setTimeout(r, 300));
    return { widthPx: measure(), zoom: map.getZoom() };
  }, { bbox: BBOX, pad: PAD, targetWidth });
}

async function syncFrameLf(page) {
  await resolveLeafletMap(page);
  return page.evaluate(({ bbox, pad }) => {
    const m = window.__leafletMap;
    if (!m?.fitBounds) throw new Error('Khong tim thay Leaflet map');
    m.invalidateSize({ animate: false });
    m.fitBounds([[bbox[1], bbox[0]], [bbox[3], bbox[2]]], {
      paddingTopLeft: [pad.left, pad.top],
      paddingBottomRight: [pad.right, pad.bottom],
      maxZoom: 18,
      animate: false
    });
    const sw = m.latLngToContainerPoint([bbox[1], bbox[0]]);
    const ne = m.latLngToContainerPoint([bbox[1], bbox[2]]);
    return { widthPx: Math.abs(ne.x - sw.x), zoom: m.getZoom() };
  }, { bbox: BBOX, pad: PAD });
}

async function paintCadMl(page, targetWidth = null) {
  await page.evaluate(async ({ sample }) => {
    const mod = await import('./js/maplibre/cadPreviewGl.js');
    mod.drawCadPreviewGl({
      parcels: [{
        src: 'demo-1', ward: 'Thuận Hóa', lat: 16.46675, lng: 107.58,
        polygons: [sample.coordinates], type: '1-CV', layer: 'CX'
      }],
      boundary: sample,
      stamps: [{ id: 's1', lat: 16.46675, lng: 107.58 }],
      stampPick: 's1',
      pendingStampIds: ['s1'],
      tipOf: () => 'Lô demo CAD',
      colorOf: () => '#22c55e',
      isPoint: () => false,
      stampTipOf: () => 'Tem KH',
      fit: false,
      handlers: {}
    });
  }, { sample: SAMPLE });
  return syncFrameMl(page, targetWidth);
}

async function paintCadLf(page) {
  await resolveLeafletMap(page);
  await page.evaluate(({ sample }) => {
    const m = window.__leafletMap;
    if (window.__cadShotLayer) {
      try { m.removeLayer(window.__cadShotLayer); } catch { /* */ }
    }
    const g = L.featureGroup();
    g.addLayer(L.geoJSON(sample, {
      style: { color: '#e879f9', weight: 3, fillColor: '#22c55e', fillOpacity: 0.35 }
    }));
    g.addLayer(L.circleMarker([16.46675, 107.58], {
      radius: 9, color: '#fff', weight: 1.5, fillColor: '#f472b6', fillOpacity: 0.95
    }));
    g.addTo(m);
    window.__cadShotLayer = g;
  }, { sample: SAMPLE });
  return syncFrameLf(page);
}

async function paintReviewMl(page, targetWidth = null) {
  await page.evaluate(async ({ sample }) => {
    const mod = await import('./js/maplibre/projectReviewGl.js');
    const lot = {
      id: 'rv-1', phase: 'QH', landKey: 'CX', layer: 'CX',
      name: 'Công viên demo', polygons: [sample.coordinates],
      lat: 16.46675, lng: 107.58, role: 'land'
    };
    mod.drawReviewPhaseGl('QH', {
      show: true,
      compareOn: false,
      lots: [lot],
      geometryOf: (l) => ({ type: 'Polygon', coordinates: l.polygons[0] }),
      styleOf: () => ({ color: '#16a34a', fillColor: '#86efac', fillOpacity: 0.45, weight: 2 }),
      tipOf: () => 'Lô thẩm định demo',
      pinOf: (l) => ({ lat: l.lat, lng: l.lng }),
      groupShown: () => true,
      ringOn: () => false,
      focusMatch: () => false,
      handlers: {}
    });
  }, { sample: SAMPLE });
  return syncFrameMl(page, targetWidth);
}

async function paintReviewLf(page) {
  await resolveLeafletMap(page);
  await page.evaluate(({ sample }) => {
    const m = window.__leafletMap;
    if (window.__revShotLayer) try { m.removeLayer(window.__revShotLayer); } catch { /* */ }
    const g = L.featureGroup();
    g.addLayer(L.geoJSON(sample, {
      style: { color: '#16a34a', weight: 2, fillColor: '#86efac', fillOpacity: 0.45 }
    }));
    g.addTo(m);
    window.__revShotLayer = g;
  }, { sample: SAMPLE });
  return syncFrameLf(page);
}

async function shotOne(browser, port, engine, name, paintFn) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const q = engine === 'leaflet' ? '?engine=leaflet' : '?engine=maplibre';
  await page.goto(`http://127.0.0.1:${port}/${q}&intro=0`, { waitUntil: 'load', timeout: 120000 });
  await closeIntro(page);
  await waitMapIdle(page, engine);
  await closeIntro(page);
  const metrics = await paintFn(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
  const box = await page.locator('#map').boundingBox();
  if (box) {
    await page.screenshot({
      path: path.join(OUT, `${name}-crop.png`),
      clip: {
        x: Math.max(0, box.x + box.width * 0.25),
        y: Math.max(0, box.y + box.height * 0.25),
        width: Math.min(box.width * 0.5, 640),
        height: Math.min(box.height * 0.5, 400)
      }
    });
  }
  await page.close();
  return metrics;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await startStaticServer();
  const chromium = await loadChromium();
  const chromePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : undefined);
  const browser = await chromium.launch({
    headless: true,
    executablePath: chromePath && fs.existsSync(chromePath) ? chromePath : undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  try {
    // Leaflet trước để lấy bề ngang mục tiêu; MapLibre khóa cùng khung bằng chỉnh zoom.
    const lfCad = await shotOne(browser, port, 'leaflet', '01-cad-preview-lf', paintCadLf);
    const mlCad = await shotOne(browser, port, 'maplibre', '01-cad-preview-ml', (p) => paintCadMl(p, lfCad.widthPx));
    const lfRev = await shotOne(browser, port, 'leaflet', '02-review-dxf-lf', paintReviewLf);
    const mlRev = await shotOne(browser, port, 'maplibre', '02-review-dxf-ml', (p) => paintReviewMl(p, lfRev.widthPx));

    const report = {
      cad: { ml: mlCad?.widthPx, lf: lfCad?.widthPx },
      review: { ml: mlRev?.widthPx, lf: lfRev?.widthPx }
    };
    function check(label, a, b) {
      if (!(a > 0 && b > 0)) throw new Error(`${label}: thieu so do ml=${a} lf=${b}`);
      const pct = Math.abs(a - b) / Math.max(a, b) * 100;
      assert.ok(pct <= 5, `${label} lech ${pct.toFixed(2)}% > 5% (ml=${a}, lf=${b})`);
      return `${label}: lech ${pct.toFixed(2)}% (ml=${a.toFixed(1)}, lf=${b.toFixed(1)})`;
    }
    const lines = [
      check('cad-preview', report.cad.ml, report.cad.lf),
      check('review-dxf', report.review.ml, report.review.lf)
    ];
    fs.writeFileSync(path.join(OUT, 'parity.json'), JSON.stringify({ report, lines }, null, 2));
    console.log(lines.join('\n'));
    console.log('shots →', OUT);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
