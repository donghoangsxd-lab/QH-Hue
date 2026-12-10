/**
 * Ảnh chứng minh Lớp nền / môi trường MapLibre ↔ Leaflet (cùng fitBounds).
 * Lưu docs/screenshots/lop-nen-layers/
 *
 *   node scripts/shot-lop-nen-layers.mjs
 *   SOAK_ONLY=1 node scripts/shot-lop-nen-layers.mjs   # chỉ soak 4 phút Thửa+GBA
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

const PNG1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function proxyGcs(gcsUrl, req, res) {
  const headers = {};
  if (req.headers.range) headers.Range = req.headers.range;
  https.get(gcsUrl, { headers }, (up) => {
    const out = {
      'content-type': up.headers['content-type'] || 'application/octet-stream',
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=3600'
    };
    if (up.headers['content-range']) out['content-range'] = up.headers['content-range'];
    if (up.headers['content-length']) out['content-length'] = up.headers['content-length'];
    res.writeHead(up.statusCode || 200, out);
    up.pipe(res);
  }).on('error', (err) => {
    res.writeHead(502);
    res.end(String(err.message));
  });
}

let port = 0;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/proxy/cadastre.pmtiles') return proxyGcs(GCS.cadastre, req, res);
  if (url.pathname === '/proxy/gba.pmtiles') return proxyGcs(GCS.gba, req, res);

  if (url.pathname.startsWith('/api/')) {
    const action = url.searchParams.get('action') || '';
    if (action === 'getSatTile' || action === 'getHillshade') {
      res.writeHead(200, { 'content-type': 'image/png', 'access-control-allow-origin': '*' });
      res.end(PNG1x1);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    const tileUrl = `http://127.0.0.1:${port}/api/gee?action=getSatTile&z={z}&x={x}&y={y}`;
    if (action === 'getCadastreInfo') {
      res.end(JSON.stringify({ pmtiles: `http://127.0.0.1:${port}/proxy/cadastre.pmtiles`, year: 2016 }));
      return;
    }
    if (action === 'getGbaInfo') {
      res.end(JSON.stringify({
        pmtiles: `http://127.0.0.1:${port}/proxy/gba.pmtiles`,
        agg: '/data/gba/agg.json'
      }));
      return;
    }
    if (action === 'getOsmOpen') {
      res.end(JSON.stringify({
        geojson: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { group: 'rail', name: 'ĐS', kind: 'rail', lengthKm: 1, lat: 16.4637, lng: 107.585 },
              geometry: { type: 'LineString', coordinates: [[107.58, 16.46], [107.59, 16.47]] }
            },
            {
              type: 'Feature',
              properties: { group: 'water', name: 'Sông', kind: 'river', lengthKm: 1, lat: 16.46, lng: 107.58 },
              geometry: { type: 'LineString', coordinates: [[107.57, 16.455], [107.59, 16.465]] }
            }
          ]
        }
      }));
      return;
    }
    if (action === 'getDrainage') {
      res.end(JSON.stringify({
        type: 'Topology',
        transform: { scale: [0.0001, 0.0001], translate: [107.57, 16.45] },
        arcs: [[[0, 0], [80, 60], [160, 100]]],
        objects: { data: { type: 'GeometryCollection', geometries: [{ type: 'LineString', arcs: [0], properties: { m: 8 } }] } }
      }));
      return;
    }
    if (action === 'getDemTile' || action === 'getPopRasterTile' || action === 'getSatMeta') {
      res.end(JSON.stringify({ urlFormat: tileUrl, legend: { color: '#38bdf8', min: 0, max: 1, palette: ['#fff', '#0f0'] }, max: 10 }));
      return;
    }
    if (action === 'getMainRoads') {
      res.end(JSON.stringify({ lines: [[[16.4637, 107.585], [16.47, 107.59]]] }));
      return;
    }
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

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const local = process.env.LOCALAPPDATA || '';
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

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: findChrome(),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

/** Thuận Hóa / trung tâm — cùng khung hai engine. */
const BBOX = { w: 107.575, s: 16.455, e: 107.595, n: 16.475 };
const PAD = 40;

async function closeIntro(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #overviewPanel, #whatsNewPanel, #maplibreProtoBar, .toast').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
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

async function fitMl(page, zHint) {
  await page.evaluate(({ w, s, e, n, pad, zHint: z }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    map.fitBounds([[w, s], [e, n]], { padding: pad, duration: 0, essential: true, maxZoom: z || 18 });
  }, { ...BBOX, pad: PAD, zHint });
  await page.waitForTimeout(1000);
  try {
    await page.waitForFunction(() => {
      const map = window.__maplibreProto?.map;
      return map && !map.isMoving?.();
    }, null, { timeout: 10000 });
  } catch { /* */ }
  await page.waitForTimeout(500);
}

async function fitLf(page, zHint) {
  await page.evaluate(async ({ w, s, e, n, pad, zHint: z }) => {
    const { map } = await import('./js/mapEngine.js');
    const Lref = window.L;
    if (!map || !Lref) throw new Error('leaflet missing');
    map.fitBounds(Lref.latLngBounds([s, w], [n, e]), {
      padding: [pad, pad],
      animate: false,
      maxZoom: z || 18
    });
  }, { ...BBOX, pad: PAD, zHint });
  await page.waitForTimeout(1200);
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
  await page.waitForTimeout(800);
}

async function shot(page, name) {
  await page.locator('#map').screenshot({ path: path.join(outDir, name) });
}

async function crop(page, name, size = 320) {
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

const LAYERS = [
  { id: 'chk_violate', key: 'violate', pane: 'base', z: 16, wait: 4000 },
  { id: 'chk_cadastre', key: 'cadastre', pane: 'base', z: 16, wait: 8000 },
  { id: 'chk_gba', key: 'gba', pane: 'base', z: 15, wait: 8000 },
  { id: 'chk_osmRail', key: 'osm-rail', pane: 'base', z: 13, wait: 2500, prep: async (p) => setChk(p, 'chk_roads', true) },
  { id: 'chk_drainage', key: 'drainage', pane: 'env', z: 13, wait: 2500 },
  { id: 'chk_terrain', key: 'terrain', pane: 'env', z: 12, wait: 3000 },
  { id: 'chk_newdev', key: 'newdev', pane: 'base', z: 13, wait: 3000 }
];

async function runEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${base}/?engine=${engine}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreAxes, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        return !!(map && document.querySelector('#map.leaflet-container'));
      } catch { return false; }
    }, null, { timeout: 120000 });
  }
  await page.waitForTimeout(1500);
  await closeIntro(page);
  const tag = engine === 'maplibre' ? 'ml' : 'lf';

  for (const layer of LAYERS) {
    if (layer.pane === 'env') await openEnv(page);
    else await openBase(page);
    if (layer.prep) await layer.prep(page);
    if (engine === 'maplibre') await fitMl(page, layer.z);
    else await fitLf(page, layer.z);
    // tắt lớp khác
    for (const other of LAYERS) {
      if (other.id !== layer.id) await setChk(page, other.id, false);
    }
    await setChk(page, 'chk_bound', false);
    await setChk(page, layer.id, true);
    await page.waitForTimeout(layer.wait);
    if (engine === 'maplibre') await fitMl(page, layer.z);
    else await fitLf(page, layer.z);
    await page.waitForTimeout(800);
    await shot(page, `${tag}-${layer.key}.png`);
    await crop(page, `${tag}-${layer.key}-crop.png`);
    await setChk(page, layer.id, false);
    console.log('shot', tag, layer.key);
  }
  await page.close();
}

async function soak() {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 120000 });
  await closeIntro(page);
  await openBase(page);
  await fitMl(page, 15);
  await setChk(page, 'chk_cadastre', true);
  await setChk(page, 'chk_gba', true);
  await page.waitForTimeout(5000);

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
}

const soakOnly = process.env.SOAK_ONLY === '1';
if (!soakOnly) {
  const only = (process.env.SHOT_ENGINE || '').toLowerCase();
  if (only !== 'leaflet') await runEngine('maplibre');
  if (only !== 'maplibre') await runEngine('leaflet');
}
await soak();

await browser.close();
server.close();
console.log('done', outDir);
console.log(fs.readdirSync(outDir).join('\n'));
