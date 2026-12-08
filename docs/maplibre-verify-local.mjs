// Xác minh local STEP 1 (không nằm trong scripts/).
// Chạy: node --max-old-space-size=4096 docs/maplibre-verify-local.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step1');
fs.mkdirSync(OUT, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.woff2': 'font/woff2'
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

const CENTER = { lng: 107.5865, lat: 16.4625 };

async function newPage(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    try {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    } catch { /* */ }
  });
  return page;
}

async function shotMapLibre(browser, base, zoom, name) {
  const page = await newPage(browser);
  await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) ov.hidden = true;
  });
  const metrics = await page.evaluate(async ({ lng, lat, zoom }) => {
    const map = window.__maplibreProto.map;
    const t0 = performance.now();
    map.jumpTo({ center: [lng, lat], zoom });
    await new Promise((r) => map.once('idle', r));
    return {
      ms: Math.round(performance.now() - t0),
      afterLoad: window.__maplibreMetrics?.afterLoad || null
    };
  }, { ...CENTER, zoom });
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  await page.close();
  return metrics;
}

async function shotLeaflet(browser, base, zoom, name) {
  const page = await newPage(browser);
  await page.goto(`${base}/`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) ov.hidden = true;
  });
  await page.evaluate(async ({ lng, lat, zoom }) => {
    const mod = await import('./js/mapEngine.js');
    const m = mod.map;
    if (!m) return;
    m.setView([lat, lng], zoom, { animate: false });
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, { ...CENTER, zoom });
  await page.waitForTimeout(8000);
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
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--js-flags=--expose-gc']
  });

  const report = { base, metrics: {}, soak: null, print: null, errors: [] };

  try {
    report.metrics.z14 = await shotMapLibre(browser, base, 14, 'maplibre-z14-solid.png');
    report.metrics.z17 = await shotMapLibre(browser, base, 17, 'maplibre-z17-pattern.png');
    try {
      await shotLeaflet(browser, base, 14, 'leaflet-z14-solid.png');
      await shotLeaflet(browser, base, 17, 'leaflet-z17-pattern.png');
    } catch (e) {
      report.errors.push('leaflet-shot: ' + e);
    }

    const page = await newPage(browser);
    page.on('pageerror', (e) => report.errors.push(String(e)));
    await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
    await page.evaluate(() => {
      const ov = document.getElementById('overviewPanel');
      if (ov) ov.hidden = true;
    });

    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
      await new Promise((r) => map.once('idle', r));
      const p = map.project([107.5865, 16.4625]);
      map.fire('click', {
        lngLat: { lng: 107.5865, lat: 16.4625 },
        point: p,
        originalEvent: { preventDefault() {} }
      });
    });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT, 'maplibre-popup.png'), fullPage: false });

    // A3: tải về qua download event (tránh chuyển byte[] qua evaluate → OOM)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 180000 }),
      page.evaluate(async () => {
        const { downloadA3Png } = await import('./js/maplibre/printA3.js');
        const { loadMapLibreLibs } = await import('./js/maplibre/loadLibs.js');
        const libs = await loadMapLibreLibs();
        const result = await downloadA3Png(libs.maplibregl, libs.Protocol, {
          center: [107.5865, 16.4625],
          zoom: 15
        });
        window.__maplibrePrintMeta = {
          maxTextureSize: result.maxTextureSize,
          pixelRatio: result.pixelRatio,
          cssSize: result.cssSize,
          canvasSize: result.canvasSize,
          bytes: result.blob?.size || 0,
          removed: true
        };
      })
    ]);
    await download.saveAs(path.join(OUT, 'maplibre-a3.png'));
    report.print = await page.evaluate(() => window.__maplibrePrintMeta);

    report.soak = await page.evaluate(async () => {
      const { runSoak, soakGrowth } = await import('./js/maplibre/metrics.js');
      const samples = await runSoak(window.__maplibreProto.map, {
        durationMs: 5 * 60 * 1000,
        intervalMs: 30 * 1000,
        center: window.__maplibreProto.map.getCenter()
      });
      return { samples, growth: soakGrowth(samples) };
    });
    await page.close();

    fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
