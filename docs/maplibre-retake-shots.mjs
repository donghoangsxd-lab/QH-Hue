// Chụp cặp Leaflet/MapLibre cùng `ll=lat,lng,z` + diff % pixel; ghi fallback + key→axis.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { PNG } = createRequire(import.meta.url)('pngjs');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step1');
fs.mkdirSync(OUT, { recursive: true });

// Cùng tâm/zoom — URL `ll` (viewLink Leaflet + boot MapLibre).
const VIEWS = [
  { name: 'z14', lat: 16.4625, lng: 107.5865, z: 14 },
  { name: 'z17', lat: 16.4625, lng: 107.5865, z: 17 },
  { name: 'z18', lat: 16.4688, lng: 107.5848, z: 18 }
];

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.pbf': 'application/x-protobuf', '.pmtiles': 'application/octet-stream',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'
};

function startServer() {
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
      res.writeHead(404); res.end('nf'); return;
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
    res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch {
    const mod = await import('playwright');
    return mod.chromium;
  }
}

function llQuery({ lat, lng, z }) {
  return `ll=${lat},${lng},${z}`;
}

async function newPage(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    try {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    } catch { /* */ }
  });
  return page;
}

async function hideChrome(page) {
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) { ov.hidden = true; ov.classList.remove('is-open'); }
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll(
      '.engine-notice, #engineNotice, [data-engine-notice], .map-status, #mapStatus'
    ).forEach((el) => { el.style.display = 'none'; });
    // Banner giữa màn (prototype notice)
    document.querySelectorAll('body > div').forEach((el) => {
      const t = el.textContent || '';
      if (/MapLibre prototype|BẢN ĐỒ QUY HOẠCH/.test(t) && el.querySelector('button') == null) {
        if (el.id === 'maplibreProtoBar') return;
        if ((el.style?.position === 'fixed' || getComputedStyle(el).position === 'fixed')
          && t.length < 200) el.style.display = 'none';
      }
    });
  });
}

function diffPct(pathA, pathB) {
  const a = PNG.sync.read(fs.readFileSync(pathA));
  const b = PNG.sync.read(fs.readFileSync(pathB));
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  let diff = 0;
  let n = 0;
  const thr = 28;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * a.width + x) * 4;
      const j = (y * b.width + x) * 4;
      const d = Math.abs(a.data[i] - b.data[j])
        + Math.abs(a.data[i + 1] - b.data[j + 1])
        + Math.abs(a.data[i + 2] - b.data[j + 2]);
      n += 1;
      if (d > thr) diff += 1;
    }
  }
  return Math.round((1000 * diff) / Math.max(1, n)) / 10;
}

async function shotMapLibre(browser, base, view, fileName) {
  const page = await newPage(browser);
  const q = `engine=maplibre&${llQuery(view)}`;
  await page.goto(`${base}/?${q}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await hideChrome(page);
  const stats = await page.evaluate(async ({ lat, lng, z }) => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [lng, lat], zoom: z });
    await new Promise((r) => map.once('idle', r));
    window.__maplibreProto.paintInfo?.resync?.();
    await new Promise((r) => setTimeout(r, 600));
    await new Promise((r) => map.once('idle', r));
    return {
      center: [map.getCenter().lng, map.getCenter().lat],
      zoom: map.getZoom(),
      symbology: window.__maplibreSymbology || null,
      viewport: window.__maplibreViewportSymbology || null
    };
  }, view);
  await page.screenshot({ path: path.join(OUT, fileName), fullPage: false });
  await page.close();
  return stats;
}

async function shotLeaflet(browser, base, view, fileName) {
  const page = await newPage(browser);
  // Chỉ ll= — setLevel/chk trong page để tránh viewLink tắt lớp.
  const q = llQuery(view);
  await page.goto(`${base}/?${q}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(5000);
  await hideChrome(page);
  await page.evaluate(async ({ lat, lng, z }) => {
    const { setLevel } = await import('./js/mapLevel.js');
    const { setLotOpacity } = await import('./js/tt16Symbols.js');
    const mod = await import('./js/mapEngine.js');
    const m = mod.map;
    try { setLotOpacity(0.5); } catch { /* */ }
    try { setLevel('qhpk', { keepView: true }); } catch { /* */ }
    const chk = document.getElementById('chk_projects');
    if (chk) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (m) m.setView([lat, lng], z, { animate: false });
  }, view);
  // Chờ pane tile QHPK có canvas
  try {
    await page.waitForFunction(() => {
      const panes = document.querySelectorAll('.leaflet-pane canvas, .qhpk-tile-fill canvas, canvas');
      return panes.length > 2;
    }, null, { timeout: 20000 });
  } catch { /* */ }
  await page.waitForTimeout(8000);
  await page.evaluate(({ lat, lng, z }) => import('./js/mapEngine.js').then((mod) => {
    mod.map?.setView([lat, lng], z, { animate: false });
  }), view);
  await page.waitForTimeout(2500);
  const cam = await page.evaluate(() => import('./js/mapEngine.js').then((mod) => {
    const map = mod.map;
    if (!map) return null;
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng, z: map.getZoom() };
  }));
  await hideChrome(page);
  await page.screenshot({ path: path.join(OUT, fileName), fullPage: false });
  await page.close();
  return cam;
}

async function main() {
  let pngjsOk = true;
  try {
    await import('pngjs');
  } catch {
    pngjsOk = false;
  }

  const server = await startServer();
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const chromium = await loadChromium();
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  const report = { takenAt: new Date().toISOString(), views: {}, diffs: {} };

  try {
    for (const view of VIEWS) {
      const mlName = view.name === 'z18'
        ? 'maplibre-z18-pattern-crop.png'
        : `maplibre-${view.name}-${view.name === 'z14' ? 'solid' : 'pattern'}.png`;
      const lfName = view.name === 'z18'
        ? 'leaflet-z18-pattern-crop.png'
        : `leaflet-${view.name}-${view.name === 'z14' ? 'solid' : 'pattern'}.png`;

      const ml = await shotMapLibre(browser, base, view, mlName);
      const lf = await shotLeaflet(browser, base, view, lfName);
      let diff = null;
      if (pngjsOk) {
        try {
          diff = diffPct(path.join(OUT, mlName), path.join(OUT, lfName));
        } catch (e) {
          diff = { error: String(e) };
        }
      }
      report.views[view.name] = {
        ll: `${view.lat},${view.lng},${view.z}`,
        maplibre: ml,
        leaflet: lf,
        files: { maplibre: mlName, leaflet: lfName }
      };
      report.diffs[view.name] = diff;
      console.log(view.name, 'diff%', diff, 'fallback', ml.viewport?.fallbackPct);
    }

    const prevPath = path.join(OUT, 'metrics.json');
    const prev = fs.existsSync(prevPath) ? JSON.parse(fs.readFileSync(prevPath, 'utf8')) : {};
    fs.writeFileSync(prevPath, JSON.stringify({
      ...prev,
      retake: report,
      fallback: Object.fromEntries(
        Object.entries(report.views).map(([k, v]) => [k, v.maplibre?.viewport || v.maplibre?.symbology])
      ),
      diffs: report.diffs,
      note: 'Retake: vector pattern layers (no GeoJSON clip); road no hatch; opacity LOT_FILL×slider; ll= shared camera.'
    }, null, 2));
    console.log(JSON.stringify({ diffs: report.diffs, fallback: report.views }, null, 2).slice(0, 4000));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
