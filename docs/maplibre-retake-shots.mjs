// Chụp lại cặp Leaflet/MapLibre cùng tâm/zoom + crop pattern 2×; ghi % fallback.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step1');
fs.mkdirSync(OUT, { recursive: true });

const CENTER = { lng: 107.5865, lat: 16.4625 };
// Cận hoa văn (đất hỗn hợp / ở) trong Kinh thành — cùng khung hai engine.
const CROP = { lng: 107.5848, lat: 16.4688, zoom: 18.2 };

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
  });
}

async function shotMapLibre(browser, base, { lng, lat, zoom }, name) {
  const page = await newPage(browser);
  await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await hideChrome(page);
  const stats = await page.evaluate(async ({ lng, lat, zoom }) => {
    const map = window.__maplibreProto.map;
    const paintInfo = window.__maplibreProto.paintInfo;
    const t0 = performance.now();
    map.jumpTo({ center: [lng, lat], zoom });
    await new Promise((r) => map.once('idle', r));
    paintInfo?.resync?.();
    await new Promise((r) => setTimeout(r, 400));
    await new Promise((r) => map.once('idle', r));
    return {
      ms: Math.round(performance.now() - t0),
      afterLoad: window.__maplibreMetrics?.afterLoad || null,
      symbology: window.__maplibreSymbology || null,
      viewport: window.__maplibreViewportSymbology || null,
      center: [map.getCenter().lng, map.getCenter().lat],
      zoom: map.getZoom()
    };
  }, { lng, lat, zoom });
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  await page.close();
  return stats;
}

async function shotLeaflet(browser, base, { lng, lat, zoom }, name) {
  const page = await newPage(browser);
  await page.goto(`${base}/`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(2500);
  await hideChrome(page);
  await page.evaluate(async ({ lng, lat, zoom }) => {
    const mod = await import('./js/mapEngine.js');
    const m = mod.map;
    if (!m) return;
    // Trục Quy hoạch + cấp QHPK
    const axis = document.querySelector('[data-axis="qh"], #axisQh, button[data-panel="qh"]');
    axis?.click?.();
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    m.setView([lat, lng], zoom, { animate: false });
  }, { lng, lat, zoom });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  await page.close();
}

async function main() {
  const server = await startServer();
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const chromium = await loadChromium();
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  const report = {
    center: CENTER,
    crop: CROP,
    takenAt: new Date().toISOString(),
    metrics: {},
    fallback: {}
  };

  try {
    report.metrics.z14 = await shotMapLibre(browser, base, { ...CENTER, zoom: 14 }, 'maplibre-z14-solid.png');
    report.fallback.z14 = report.metrics.z14.viewport || report.metrics.z14.symbology;

    report.metrics.z17 = await shotMapLibre(browser, base, { ...CENTER, zoom: 17 }, 'maplibre-z17-pattern.png');
    report.fallback.z17 = report.metrics.z17.viewport || report.metrics.z17.symbology;

    report.metrics.crop = await shotMapLibre(browser, base, CROP, 'maplibre-z18-pattern-crop.png');
    report.fallback.crop = report.metrics.crop.viewport || report.metrics.crop.symbology;

    await shotLeaflet(browser, base, { ...CENTER, zoom: 14 }, 'leaflet-z14-solid.png');
    await shotLeaflet(browser, base, { ...CENTER, zoom: 17 }, 'leaflet-z17-pattern.png');
    await shotLeaflet(browser, base, CROP, 'leaflet-z18-pattern-crop.png');

    // Popup nhanh
    const page = await newPage(browser);
    await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
    await hideChrome(page);
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
      await new Promise((r) => map.once('idle', r));
      window.__maplibreProto.paintInfo?.resync?.();
      const p = map.project([107.5848, 16.4688]);
      map.fire('click', {
        lngLat: { lng: 107.5848, lat: 16.4688 },
        point: p,
        originalEvent: { preventDefault() {} }
      });
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, 'maplibre-popup.png'), fullPage: false });
    await page.close();

    const prevPath = path.join(OUT, 'metrics.json');
    const prev = fs.existsSync(prevPath) ? JSON.parse(fs.readFileSync(prevPath, 'utf8')) : {};
    const merged = {
      ...prev,
      ...report,
      metrics: {
        ...(prev.metrics || {}),
        ...report.metrics,
        note: 'Retake sau fix setFeatureState sourceLayer + landPatternKey; soak/A3 giữ lần trước nếu có.'
      },
      fallback: report.fallback
    };
    fs.writeFileSync(prevPath, JSON.stringify(merged, null, 2));
    console.log(JSON.stringify({
      fallback: report.fallback,
      z14ms: report.metrics.z14?.ms,
      z17ms: report.metrics.z17?.ms,
      cropMs: report.metrics.crop?.ms
    }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
