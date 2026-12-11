/**
 * Ảnh chứng minh Lớp nền / môi trường MapLibre ↔ Leaflet.
 * Tắt mọi lớp quy hoạch, nền vệ tinh, cùng tâm + cùng zoom, chỉ 1 lớp.
 * Thửa/GBA: proxy PMTiles GCS thật. DEM: fallback AWS (không stub 1×1).
 * Sat/pop/drainage/arrows: proxy API production.
 *
 *   node scripts/shot-lop-nen-layers.mjs
 *   SOAK_ONLY=1 node scripts/shot-lop-nen-layers.mjs
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/lop-nen-layers');
fs.mkdirSync(outDir, { recursive: true });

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

const GCS = {
  cadastre: 'https://storage.googleapis.com/hue-infra-data-us/cadastre/thuadat-2016.pmtiles',
  gba: 'https://storage.googleapis.com/hue-infra-data-us/gba/buildings.pmtiles'
};
const GCS_BUCKET = 'https://storage.googleapis.com/hue-infra-data-us/';
const PROD_API = 'https://qh-hue.donghoangsxd.workers.dev/api/gee';
const AWS_DEM = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';

/**
 * Cùng tâm cho cả hai engine. Thửa: khu dân cư có lưới thửa rõ (không khách sạn/sông).
 * Thoát nước/GBA/violate: gần trung tâm có mạng dòng + dấu chân.
 *
 * Zoom: số trong LAYERS là zoom Leaflet. MapLibre cùng khung vệ tinh = Leaflet − 1
 * (googleRasterTiles.js / flyToVisibleGl: tileSize 256 → coveringZoom ≈ mapZoom+1).
 */
const CENTER = { lng: 107.5832, lat: 16.4588 };
const VIEWPORT = { width: 1400, height: 900 };
const CROP_SIZE = 360;

function engineZoom(engine, leafletZoom) {
  const z = Number(leafletZoom);
  if (engine === 'maplibre') return Math.max(0, z - 1);
  return z;
}

function proxyHttps(targetUrl, req, res) {
  const headers = { 'user-agent': 'qh-hue-shot/1' };
  if (req.headers.range) headers.Range = req.headers.range;
  if (req.headers.accept) headers.Accept = req.headers.accept;
  const upReq = https.get(targetUrl, { headers, timeout: 20000 }, (up) => {
    const out = {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag',
      'cache-control': up.headers['cache-control'] || 'public, max-age=300'
    };
    if (up.headers['content-type']) out['content-type'] = up.headers['content-type'];
    if (up.headers['accept-ranges']) out['accept-ranges'] = up.headers['accept-ranges'];
    if (up.headers['content-range']) out['content-range'] = up.headers['content-range'];
    if (up.headers['content-length']) out['content-length'] = up.headers['content-length'];
    if (up.headers.etag) out.etag = up.headers.etag;
    res.writeHead(up.statusCode || 200, out);
    up.pipe(res);
  });
  upReq.on('timeout', () => {
    upReq.destroy();
    if (!res.headersSent) res.writeHead(504, { 'content-type': 'text/plain' });
    res.end('proxy timeout');
  });
  upReq.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(String(err.message));
  });
}

let port = 0;
const gcsStats = { cadastre: { ok: 0, fail: 0 }, gba: { ok: 0, fail: 0 } };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');

  if (url.pathname === '/proxy/cadastre.pmtiles') {
    proxyHttps(GCS.cadastre, req, res);
    return;
  }
  if (url.pathname === '/proxy/gba.pmtiles') {
    proxyHttps(GCS.gba, req, res);
    return;
  }

  // /gcs/* → GCS (CORS cùng origin cho MapLibre WebGL sat/pop tiles).
  if (url.pathname.startsWith('/gcs/')) {
    const objectPath = decodeURIComponent(url.pathname.slice('/gcs/'.length));
    proxyHttps(GCS_BUCKET + objectPath, req, res);
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    const action = url.searchParams.get('action') || '';

    // DEM: trả AWS terrarium — tránh stub PNG 1×1 làm color-relief đỏ/cam toàn màn.
    if (action === 'getDemTile') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ urlFormat: AWS_DEM, source: 'aws-terrarium-shot' }));
      return;
    }

    if (action === 'getCadastreInfo') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({
        pmtiles: `http://127.0.0.1:${port}/proxy/cadastre.pmtiles`,
        year: 2016
      }));
      return;
    }
    if (action === 'getGbaInfo') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({
        // /gcs/ cùng origin — khớp production Worker + cadastreGl.
        pmtiles: `http://127.0.0.1:${port}/gcs/gba/buildings.pmtiles`,
        agg: 'https://storage.googleapis.com/hue-infra-data-us/gba/agg.json'
      }));
      return;
    }

    // getSatMeta: rewrite GCS → /gcs/ cùng origin (MapLibre cần CORS).
    if (action === 'getSatMeta' || action === 'getPopRasterTile') {
      https.get(`${PROD_API}?${url.searchParams.toString()}`, { timeout: 25000 }, (up) => {
        let body = '';
        up.setEncoding('utf8');
        up.on('data', (c) => { body += c; });
        up.on('end', () => {
          try {
            const j = JSON.parse(body);
            if (typeof j.urlFormat === 'string' && j.urlFormat.startsWith(GCS_BUCKET)) {
              j.urlFormat = `/gcs/${j.urlFormat.slice(GCS_BUCKET.length)}`;
            }
            if (typeof j.fallbackFormat === 'string' && j.fallbackFormat.startsWith('/api/gee')) {
              j.fallbackFormat = j.fallbackFormat; // giữ relative — cùng origin shot server
            }
            res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
            res.end(JSON.stringify(j));
          } catch {
            res.writeHead(up.statusCode || 502, { 'content-type': 'application/json' });
            res.end(body || '{}');
          }
        });
      }).on('error', (err) => {
        res.writeHead(502);
        res.end(JSON.stringify({ error: true, message: String(err.message) }));
      });
      return;
    }

    if (/^(getSatTile|getDrainage|getDrainArrows|getOsmOpen|getHillshade)$/.test(action)) {
      const qs = url.searchParams.toString();
      proxyHttps(`${PROD_API}?${qs}`, req, res);
      return;
    }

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
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const stat = fs.statSync(file);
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
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
port = server.address().port;
const base = `http://127.0.0.1:${port}`;

// Probe GCS trước khi chụp
async function probeGcs() {
  const report = {};
  for (const [key, u] of Object.entries(GCS)) {
    try {
      const ok = await new Promise((resolve) => {
        https.get(u, { method: 'HEAD', headers: { Range: 'bytes=0-7' } }, (res) => {
          report[key] = { status: res.statusCode, length: res.headers['content-length'] || null };
          resolve(res.statusCode === 200 || res.statusCode === 206);
          res.resume();
        }).on('error', (err) => {
          report[key] = { error: err.message };
          resolve(false);
        });
      });
      if (!ok) console.warn('GCS unreadable', key, report[key]);
    } catch (e) {
      report[key] = { error: String(e.message || e) };
    }
  }
  fs.writeFileSync(path.join(outDir, 'gcs-probe.json'), JSON.stringify(report, null, 2));
  return report;
}

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const tries = [
    () => import('playwright-core'),
    () => import('playwright'),
    () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => import(pathToFileURL(path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js')).href)
  ];
  for (const t of tries) {
    try { return await t(); } catch { /* */ }
  }
  throw new Error('playwright missing');
}

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

const gcsProbe = await probeGcs();
console.log('gcs-probe', gcsProbe);

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: findChrome(),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

const ALL_LAYER_CHKS = [
  'chk_violate', 'chk_cadastre', 'chk_gba', 'chk_osmRail', 'chk_osmWater', 'chk_roads',
  'chk_pop', 'chk_newdev', 'chk_terrain', 'chk_hillshade', 'chk_drainage', 'chk_bound',
  'chk_projects', 'chk_qh756', 'chk_qhct', 'chk_qhc25'
];

/** zoom = Leaflet. ML dùng zoom−1. Thửa L18; GBA L17; violate L16; … */
const LAYERS_ALL = [
  { id: 'chk_cadastre', key: 'cadastre', pane: 'base', zoom: 18, wait: 14000, needGcs: 'cadastre' },
  { id: 'chk_gba', key: 'gba', pane: 'base', zoom: 17, wait: 12000, needGcs: 'gba' },
  { id: 'chk_pop', key: 'pop', pane: 'base', zoom: 14, wait: 7000 },
  { id: 'chk_newdev', key: 'newdev', pane: 'base', zoom: 13, wait: 12000 },
  { id: 'chk_terrain', key: 'terrain', pane: 'env', zoom: 12, wait: 5000 },
  { id: 'chk_drainage', key: 'drainage', pane: 'env', zoom: 15, wait: 12000 },
  { id: 'chk_violate', key: 'violate', pane: 'base', zoom: 16, wait: 9000 },
  { id: 'chk_osmRail', key: 'osm-rail', pane: 'base', zoom: 13, wait: 4000, prep: async (p) => setChk(p, 'chk_roads', true) }
];
const ONLY_KEYS = new Set(
  String(process.env.SHOT_KEYS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);
const LAYERS = ONLY_KEYS.size
  ? LAYERS_ALL.filter((l) => ONLY_KEYS.has(l.key))
  : LAYERS_ALL;

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.setItem('qh_whats_new_seen', '1');
    } catch { /* */ }
    document.querySelectorAll(
      '#introOverlay button, #introOverlay .intro-close, #introOverlay [data-intro-close], #btnIntroClose, .intro-skip, .intro-done'
    ).forEach((btn) => {
      try { btn.click(); } catch { /* */ }
    });
    document.querySelectorAll(
      '.ov-root, #overviewPanel, #whatsNewPanel, #maplibreProtoBar, .toast, #introOverlay, #helpOverlay'
    ).forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
      el.remove?.();
    });
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function setSatellite(page) {
  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (sel) {
      sel.value = 'google';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreBasemap?.setBasemap?.('google');
  });
}

/** Rời trục quy hoạch → tắt QHC/QHPK; sang kiến trúc để không bật pie HTXH. */
async function leavePlanning(page, engine) {
  await page.evaluate(async (eng) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(120);
    document.querySelector('#layerMagMenu [data-mag-go="kientruc"]')?.click?.();
    await sleep(500);
    if (eng === 'maplibre') {
      try { await window.__maplibreAxes?.syncAxisLayers?.('kientruc'); } catch { /* */ }
      const info = window.__maplibreProto?.paintInfo;
      try {
        for (const slug of ['qhc_10000', 'qhpk_2000', 'qhct_500', 'ranh_do_an']) {
          info?.setPlanVisible?.(slug, false);
        }
        info?.clearSchemeVisibility?.();
      } catch { /* */ }
      try {
        const api = window.__maplibreInfra || window.__maplibreProto?.infraApi;
        for (const id of ['infra-ht-circle', 'infra-ht-pending', 'infra-heatmap']) {
          api?.setLayerVisible?.(id, false);
        }
      } catch { /* */ }
    } else {
      // Leaflet: tắt mọi checkbox đồ án / HT đang bật
      document.querySelectorAll('#schemeList input[type=checkbox], #planStaticRows input[type=checkbox]').forEach((el) => {
        if (el.checked) {
          el.checked = false;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    }
  }, engine);
  await page.waitForTimeout(400);
}

async function openBase(page) {
  await page.evaluate(() => {
    document.getElementById('btnDockBase')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisBaseFold');
    if (fold) fold.hidden = false;
  });
}

async function openEnv(page) {
  await page.evaluate(() => {
    document.getElementById('btnDockEnv')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisEnvFold');
    if (fold) fold.hidden = false;
  });
}

async function setView(page, engine, leafletZoom) {
  const zoom = engineZoom(engine, leafletZoom);
  const want = { ...CENTER, zoom, leafletZoom };
  if (engine === 'maplibre') {
    await page.evaluate(({ lng, lat, zoom: z }) => {
      const map = window.__maplibreProto?.map;
      if (!map) throw new Error('no ml map');
      map.jumpTo({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 });
    }, want);
  } else {
    await page.evaluate(async ({ lng, lat, zoom: z }) => {
      const { map } = await import('./js/mapEngine.js');
      if (!map?.setView) throw new Error('no lf map');
      map.setView([lat, lng], z, { animate: false });
      if (map.setBearing) map.setBearing(0);
      window.__leafletMap = map;
    }, want);
  }
  await page.waitForTimeout(500);
  try {
    await page.waitForFunction((eng) => {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto?.map;
        return map && !map.isMoving?.() && !map.isZooming?.();
      }
      return true;
    }, engine, { timeout: 8000 });
  } catch { /* */ }
  // Ép lại lần 2 — tránh layer fitBounds/fly làm lệch khung.
  if (engine === 'maplibre') {
    await page.evaluate(({ lng, lat, zoom: z }) => {
      window.__maplibreProto?.map?.jumpTo?.({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 });
    }, want);
  } else {
    await page.evaluate(({ lng, lat, zoom: z }) => {
      window.__leafletMap?.setView?.([lat, lng], z, { animate: false });
    }, want);
  }
  await page.waitForTimeout(300);
}

async function setChk(page, id, on) {
  await page.evaluate(({ id: chk, on: want }) => {
    const el = document.getElementById(chk);
    if (!el) return;
    if (el.checked !== want) {
      el.checked = want;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, { id, on });
}

async function allLayersOff(page) {
  for (const id of ALL_LAYER_CHKS) await setChk(page, id, false);
  await page.waitForTimeout(200);
}

/** Ẩn marker HT / nhãn để crop chỉ còn lớp đang test + nền vệ tinh. */
async function hideClutter(page, engine) {
  await page.evaluate((eng) => {
    document.getElementById('btnWardNames')?.classList.remove('active');
    document.querySelectorAll(
      '.leaflet-marker-icon, .leaflet-tooltip, .leaflet-marker-pane, .maplibregl-marker, .ht-pie, .cluster-pie, #htPieCanvas'
    ).forEach((el) => { el.style.display = 'none'; el.hidden = true; });
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      const api = window.__maplibreInfra || window.__maplibreProto?.infraApi;
      try { api?.setLayerVisible?.('infra-ht-circle', false); } catch { /* */ }
      try { api?.setLayerVisible?.('infra-ht-pending', false); } catch { /* */ }
      try { api?.setLayerVisible?.('infra-heatmap', false); } catch { /* */ }
      try { api?.setLayerVisible?.('infra-apartment', false); } catch { /* */ }
      try { window.__maplibreHtPie?.setVisible?.(false); } catch { /* */ }
      const layers = map?.getStyle?.()?.layers || [];
      for (const layer of layers) {
        const id = layer.id || '';
        const hide = layer.type === 'symbol'
          || layer.type === 'fill-extrusion'
          || /^(infra-ht|infra-apartment|infra-heatmap|overlay-admin|overlay-urban|ht-pie|pie-|bldg-)/.test(id)
          || /label|marker|pie/i.test(id);
        // Giữ nhãn basemap-sat / slot nếu có; giữ GBA 2D (fill/outline/label), ẩn extrusion 3D.
        if (!hide || /basemap|slot-|env-|base-cadastre|base-gba|base-pop|base-newdev|base-violate|base-osm|terrain-/.test(id)) {
          continue;
        }
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
    }
  }, engine);
}

async function waitLayerReady(page, engine, layer) {
  await page.waitForTimeout(layer.wait);
  if (engine !== 'maplibre') return { feats: null };
  if (layer.key === 'gba') {
    // Pitch 0: ẩn extrusion 3D, ép GBA 2D sync trước khi đếm feat.
    await page.evaluate(() => {
      try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
      try {
        if (window.__maplibreBuildings3d) window.__maplibreBuildings3d.pitchMode = false;
      } catch { /* */ }
      try { window.__maplibreGba?.setVisible?.(true); } catch { /* */ }
      try { window.__maplibreGba?.sync?.(); } catch { /* */ }
    });
    for (let i = 0; i < 8; i++) {
      const n = await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (!map?.getLayer?.('base-gba-fill')) return -1;
        try { window.__maplibreGba?.sync?.(); } catch { /* */ }
        try {
          return (map.queryRenderedFeatures({ layers: ['base-gba-fill'] }) || []).length;
        } catch { return 0; }
      });
      if (n > 0) break;
      await page.waitForTimeout(800);
    }
  }
  // Không await map.idle (có thể treo khi tile production chậm).
  const info = await page.evaluate((key) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { feats: -1 };
    const ids = {
      cadastre: ['base-cadastre-fill'],
      gba: ['base-gba-fill', 'base-gba-outline', 'base-gba-missing-fill', 'base-gba-label'],
      drainage: ['env-drainage-line', 'env-drainage-arrow-body', 'env-drainage-arrow-head'],
      terrain: ['terrain-dem-fill'],
      newdev: ['base-newdev-raster'],
      pop: ['base-pop-raster'],
      violate: ['base-violate-point'],
      'osm-rail': ['base-osm-rail']
    }[key] || [];
    let feats = 0;
    for (const id of ids) {
      if (!map.getLayer?.(id)) continue;
      try {
        const f = map.queryRenderedFeatures({ layers: [id] }) || [];
        feats += f.length;
      } catch { /* */ }
    }
    const c = map.getCenter?.();
    return {
      feats,
      zoom: map.getZoom?.(),
      lng: c?.lng,
      lat: c?.lat,
      layerOn: ids.filter((id) => map.getLayer?.(id) && map.getLayoutProperty?.(id, 'visibility') !== 'none')
    };
  }, layer.key);
  return info;
}

async function shot(page, name) {
  await page.locator('#map').screenshot({ path: path.join(outDir, name) });
}

async function crop(page, name, size = CROP_SIZE) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return;
  await page.screenshot({
    path: path.join(outDir, name),
    clip: {
      x: box.x + box.width / 2 - size / 2,
      y: box.y + box.height / 2 - size / 2,
      width: size,
      height: size
    }
  });
}

const shotMeta = [];

async function runEngine(engine) {
  const page = await browser.newPage({ viewport: VIEWPORT });
  await page.goto(`${base}/?engine=${engine}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreAxes, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        window.__leafletMap = map;
        return !!(map && document.querySelector('#map.leaflet-container'));
      } catch { return false; }
    }, null, { timeout: 120000 });
  }
  await page.waitForTimeout(2000);
  await closeIntro(page);
  await leavePlanning(page, engine);
  await setSatellite(page);
  const tag = engine === 'maplibre' ? 'ml' : 'lf';

  for (const layer of LAYERS) {
    if (layer.needGcs) {
      const p = gcsProbe[layer.needGcs];
      if (p?.error || (p?.status && p.status >= 400)) {
        console.warn('skip', tag, layer.key, 'GCS unreadable', p);
        shotMeta.push({ engine: tag, key: layer.key, skipped: 'gcs', probe: p });
        continue;
      }
    }
    if (layer.pane === 'env') await openEnv(page);
    else await openBase(page);
    await allLayersOff(page);
    await setView(page, engine, layer.zoom);
    if (layer.prep) await layer.prep(page);
    await setChk(page, layer.id, true);
    const ready = await waitLayerReady(page, engine, layer);
    // Ép lại cùng tâm/zoom sau khi layer load (tránh fitBounds lệch).
    await setView(page, engine, layer.zoom);
    if (engine === 'maplibre') {
      try {
        await page.evaluate(async (key) => {
          if (key === 'drainage') await window.__maplibreDrainage?.refreshArrows?.();
          if (key === 'violate') window.__maplibreViolate?.sync?.();
          if (key === 'gba') window.__maplibreGba?.sync?.();
          if (key === 'cadastre') {
            window.__maplibreProto?.map?.fire?.('idle');
          }
        }, layer.key);
      } catch { /* */ }
      await page.waitForTimeout(
        layer.key === 'drainage' || layer.key === 'cadastre' || layer.key === 'gba' ? 2500 : 600
      );
    } else {
      // Leaflet: kích redraw canvas sau jump
      try {
        await page.evaluate(() => {
          const map = window.__leafletMap;
          map?.fire?.('moveend');
          map?.invalidateSize?.(false);
        });
      } catch { /* */ }
      await page.waitForTimeout(800);
    }
    await hideClutter(page, engine);
    await shot(page, `${tag}-${layer.key}.png`);
    await crop(page, `${tag}-${layer.key}-crop.png`);
    const view = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto?.map;
        const c = map?.getCenter?.();
        return { zoom: map?.getZoom?.(), lng: c?.lng, lat: c?.lat };
      }
      const map = window.__leafletMap;
      const c = map?.getCenter?.();
      return { zoom: map?.getZoom?.(), lng: c?.lng, lat: c?.lat };
    }, engine);
    shotMeta.push({
      engine: tag,
      key: layer.key,
      leafletZoom: layer.zoom,
      engineZoom: engineZoom(engine, layer.zoom),
      view,
      ready
    });
    console.log('shot', tag, layer.key, 'L', layer.zoom, 'engZ', view?.zoom, 'feats', ready?.feats);
    await setChk(page, layer.id, false);
  }
  await page.close();
}

async function soak() {
  const page = await browser.newPage({ viewport: VIEWPORT });
  await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 120000 });
  await closeIntro(page);
  await leavePlanning(page, 'maplibre');
  await openBase(page);
  await setView(page, 'maplibre', 16);
  await setChk(page, 'chk_cadastre', true);
  await setChk(page, 'chk_gba', true);
  await page.waitForTimeout(6000);

  const heap0 = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : null));
  const t0 = Date.now();
  const SOAK_MS = Number(process.env.SOAK_MS) || 4 * 60 * 1000;
  const pathPts = [
    [107.58, 16.46], [107.60, 16.47], [107.57, 16.48], [107.59, 16.455], [107.585, 16.4637]
  ];
  let i = 0;
  while (Date.now() - t0 < SOAK_MS) {
    const [lng, lat] = pathPts[i % pathPts.length];
    const z = 14 + (i % 3);
    await page.evaluate(({ lng, lat, z }) => {
      window.__maplibreProto?.map?.easeTo?.({ center: [lng, lat], zoom: z, duration: 400 });
    }, { lng, lat, z });
    await page.waitForTimeout(1200);
    i += 1;
  }
  const heap1 = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : null));
  const report = {
    soakMs: SOAK_MS,
    steps: i,
    heapStart: heap0,
    heapEnd: heap1,
    heapDeltaPct: heap0 && heap1 ? Math.round((heap1 - heap0) / heap0 * 1000) / 10 : null
  };
  fs.writeFileSync(path.join(outDir, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log('soak', report);
  await page.close();
  return report;
}

const soakOnly = process.env.SOAK_ONLY === '1';
if (!soakOnly) {
  const only = (process.env.SHOT_ENGINE || '').toLowerCase();
  if (only !== 'leaflet') await runEngine('maplibre');
  if (only !== 'maplibre') await runEngine('leaflet');
  fs.writeFileSync(path.join(outDir, 'shot-meta.json'), JSON.stringify(shotMeta, null, 2));
  // review-after: cặp LF/ML cùng center+zoom
  const pairs = {};
  for (const row of shotMeta) {
    const k = row.key;
    if (!pairs[k]) pairs[k] = {};
    pairs[k][row.engine] = {
      zoom: row.view?.zoom,
      leafletZoom: row.leafletZoom,
      lng: row.view?.lng,
      lat: row.view?.lat,
      feats: row.ready?.feats ?? null,
      skipped: row.skipped || null
    };
  }
  const review = {
    center: CENTER,
    viewport: VIEWPORT,
    cropSize: CROP_SIZE,
    zoomRule: 'MapLibre = Leaflet − 1 (cùng khung vệ tinh tileSize 256)',
    layers: LAYERS.map((l) => ({ key: l.key, leafletZoom: l.zoom, maplibreZoom: l.zoom - 1, id: l.id })),
    pairs,
    sameFrame: Object.fromEntries(Object.entries(pairs).map(([k, p]) => {
      const ml = p.ml;
      const lf = p.lf;
      if (!ml || !lf) return [k, { ok: false, reason: 'missing engine' }];
      // Cùng khung: LF.z ≈ ML.z + 1; tâm lệch ≤ 1e-4° (~11 m, Leaflet projection).
      const zoomOk = Math.abs((lf.zoom ?? 0) - ((ml.zoom ?? 0) + 1)) < 0.05
        || Math.abs((lf.leafletZoom ?? 0) - (ml.leafletZoom ?? -1)) < 0.05;
      const ok = zoomOk
        && Math.abs((ml.lng ?? 0) - (lf.lng ?? 0)) < 1e-4
        && Math.abs((ml.lat ?? 0) - (lf.lat ?? 0)) < 1e-4;
      return [k, { ok, ml, lf }];
    }))
  };
  fs.writeFileSync(path.join(outDir, 'review-after.json'), JSON.stringify(review, null, 2));
  console.log('review-after sameFrame', review.sameFrame);
}
const soakReport = process.env.SKIP_SOAK === '1' ? null : await soak();

await browser.close();
server.close();
console.log('done', outDir);
console.log('gcsStats', gcsStats);
console.log(fs.readdirSync(outDir).join('\n'));
if (soakReport?.heapDeltaPct != null && soakReport.heapDeltaPct > 20) {
  console.error('SOAK HEAP > 20%', soakReport.heapDeltaPct);
  process.exitCode = 1;
}
