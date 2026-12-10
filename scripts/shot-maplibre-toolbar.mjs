/**
 * Chụp kiểm chứng hotfix thanh công cụ MapLibre.
 * Đóng Giới thiệu, ẩn toast/debug. Crop 3 màu phác thảo + vài nút đã sửa.
 *
 *   node scripts/shot-maplibre-toolbar.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-toolbar');
fs.mkdirSync(OUT, { recursive: true });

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
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

async function prep(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #whatsNewPanel, #maplibreProtoBar, .toast, .qh-toast, [id*="toast"]').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.waitForTimeout(400);
}

async function shotEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const qs = engine === 'leaflet'
    ? 'engine=leaflet&ll=16.463,107.585,15'
    : 'engine=maplibre&ll=16.463,107.585,15';
  await page.goto(`${base}/?${qs}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreTools, null, { timeout: 90000 });
  } else {
    await page.waitForFunction(() => document.querySelector('.leaflet-container'), null, { timeout: 90000 });
  }
  await page.waitForTimeout(1200);
  await prep(page);

  await page.screenshot({ path: path.join(OUT, `${engine}-toolbar-full.png`), fullPage: false });

  if (engine === 'maplibre') {
    await page.evaluate(() => {
      document.getElementById('btnSketch')?.click();
    });
    await page.waitForTimeout(300);

    const colors = [
      ['#f43f5e', 'red'],
      ['#22c55e', 'green'],
      ['#3b82f6', 'blue']
    ];
    let i = 0;
    for (const [color, name] of colors) {
      await page.evaluate(async ([c, idx]) => {
        const t = window.__maplibreTools;
        const map = window.__maplibreProto.map;
        const center = map.getCenter();
        t.setPaintStyle({ color: c, weight: 5 });
        t.activate('sketch-line');
        const dy = (idx - 1) * 0.003;
        await t.__testClick(center.lng - 0.006, center.lat + dy);
        await t.__testClick(center.lng + 0.006, center.lat + dy);
        await t.__testFinish();
      }, [color, i]);
      i += 1;
      await page.waitForTimeout(200);
    }
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-sketch-3colors.png') });

    // Crop vùng giữa bản đồ
    const box = await page.evaluate(() => {
      const map = document.getElementById('map');
      const r = map.getBoundingClientRect();
      return { x: r.x + r.width * 0.25, y: r.y + r.height * 0.25, width: r.width * 0.5, height: r.height * 0.5 };
    });
    await page.screenshot({
      path: path.join(OUT, 'maplibre-sketch-3colors-crop.png'),
      clip: {
        x: Math.max(0, box.x),
        y: Math.max(0, box.y),
        width: Math.min(700, box.width),
        height: Math.min(500, box.height)
      }
    });

    // Palette mở
    await page.locator('#sketchPalette').screenshot({ path: path.join(OUT, 'maplibre-sketch-palette.png') }).catch(() => {});

    // Measure
    await page.evaluate(async () => {
      const t = window.__maplibreTools;
      t.clearItems();
      const c = window.__maplibreProto.map.getCenter();
      t.activate('measure-distance');
      await t.__testClick(c.lng - 0.008, c.lat - 0.004);
      await t.__testClick(c.lng + 0.008, c.lat + 0.004);
      await t.__testFinish();
    });
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-measure.png') });

    // Print preview
    await page.evaluate(() => document.getElementById('btnPrintA3')?.click());
    await page.waitForTimeout(400);
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-print-preview.png') });
    await page.evaluate(() => {
      const p = document.getElementById('printPreview');
      if (p) p.hidden = true;
      document.body.classList.remove('print-preview-on');
    });

    // Share — chụp sau khi có ll trên URL (toast ẩn)
    await page.evaluate(() => document.getElementById('btnShareView')?.click());
    await page.waitForTimeout(200);
    await prep(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-share-url.png') });
  }

  await page.close();
}

try {
  await shotEngine('maplibre');
  await shotEngine('leaflet');
  console.log('shots →', OUT);
  console.log(fs.readdirSync(OUT).join('\n'));
} finally {
  await browser.close().catch(() => {});
  server.close();
}
