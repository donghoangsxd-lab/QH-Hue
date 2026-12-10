/**
 * Ảnh chứng minh panel dưới MapLibre ↔ Leaflet (cùng fitBounds).
 * Lưu docs/screenshots/bottom-panel/ (JPEG, tổng ≤ 3 MB).
 *
 *   node scripts/shot-bottom-panel.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/bottom-panel');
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

const sampleWard = {
  data: [{
    Ten_Phuong: 'Phường Thuận Hóa',
    Dan_So_Vector: 12000,
    Dan_So_QH: 15000,
    Dien_Tich_Km2: 2.4,
    Cov_HT: { '1-CV': 42, '3-MN': 55 },
    Cov_QH: { '1-CV': 60, '3-MN': 70 },
    Scale_HT: { '1-CV': 80, '3-MN': 90 },
    Scale_QH: { '1-CV': 95, '3-MN': 100 }
  }],
  network: null
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    if (url.searchParams.get('action') === 'getWardStats') {
      res.end(JSON.stringify(sampleWard));
      return;
    }
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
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
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const { chromium } = await import('playwright-core');
const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeDirs = fs.existsSync(pwRoot)
  ? fs.readdirSync(pwRoot).filter((d) => /^chromium-\d+/.test(d)).sort()
  : [];
const last = chromeDirs.at(-1);
const exePath = last
  ? [path.join(pwRoot, last, 'chrome-win64', 'chrome.exe'), path.join(pwRoot, last, 'chrome-win', 'chrome.exe')]
    .find((p) => fs.existsSync(p))
  : undefined;

const CITY = { w: 107.034, s: 15.995, e: 108.195, n: 16.743 };
const PAD = { top: 48, bottom: 220, left: 320, right: 72 };

async function fitSame(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(({ city, pad }) => {
      const map = window.__maplibreProto?.map;
      if (!map?.fitBounds) throw new Error('no gl map');
      map.fitBounds([[city.w, city.s], [city.e, city.n]], { padding: pad, duration: 0, essential: true });
    }, { city: CITY, pad: PAD });
  } else {
    await page.evaluate(async ({ city, pad }) => {
      const { map } = await import('./js/mapEngine.js');
      const Lref = window.L;
      if (!map || !Lref) throw new Error('leaflet map missing');
      map.fitBounds(Lref.latLngBounds([city.s, city.w], [city.n, city.e]), {
        paddingTopLeft: [pad.left, pad.top],
        paddingBottomRight: [pad.right, pad.bottom],
        animate: false
      });
    }, { city: CITY, pad: PAD });
  }
  await page.waitForTimeout(900);
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnCloseOverview')?.click();
    document.querySelector('#overviewPanel button.ov-close, #overviewPanel [data-ov-close]')?.click();
    document.getElementById('whatsNewClose')?.click();
  });
  await page.waitForTimeout(300);
}

async function openBottom(page) {
  await page.evaluate(() => document.getElementById('btnExpandBottomPanel')?.click());
  await page.waitForFunction(() => !document.body.classList.contains('bottom-collapsed'), null, { timeout: 10000 });
  await page.waitForTimeout(1200);
}

async function shot(page, name) {
  const file = path.join(outDir, `${name}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 62, fullPage: false });
  return file;
}

async function shotCrop(page, sel, name) {
  const loc = page.locator(sel).first();
  if (!(await loc.count())) return null;
  const file = path.join(outDir, `${name}.jpg`);
  await loc.screenshot({ path: file, type: 'jpeg', quality: 70 });
  return file;
}

async function runEngine(engine) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: exePath
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const q = engine === 'leaflet' ? '?engine=leaflet' : '';
  await page.goto(`${base}/${q}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(
    (want) => window.__qhMapEngine === want,
    engine,
    { timeout: 90000 }
  );
  await page.waitForTimeout(engine === 'maplibre' ? 7000 : 5000);
  await closeIntro(page);
  await openBottom(page);
  await fitSame(page, engine);
  const tag = engine === 'maplibre' ? 'ml' : 'lf';
  await shot(page, `${tag}-panel-stats`);
  await shotCrop(page, '#bottomPanel', `${tag}-panel-crop`);
  await shotCrop(page, '.bp-part1', `${tag}-pie-crop`);
  await shotCrop(page, '#cityChartView, #infraChart', `${tag}-chart-crop`);

  // Catalog + dashboard (trục B)
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', { detail: { id: 'quyhoach', openPanel: true, keepCamera: true } }));
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => document.getElementById('btnOpenCatalogPlan')?.click());
  await page.waitForTimeout(1000);
  await shot(page, `${tag}-catalog`);
  await shotCrop(page, '#catalogTableHost', `${tag}-catalog-crop`);
  await page.evaluate(() => document.getElementById('btnOpenPlanDashboard')?.click());
  await page.waitForTimeout(800);
  await shot(page, `${tag}-dashboard`);
  await shotCrop(page, '#planDashModal', `${tag}-dashboard-crop`);
  await page.evaluate(() => {
    document.getElementById('btnPlanDashClose')?.click();
    document.getElementById('btnCatalogClose')?.click();
  });

  await browser.close();
}

await runEngine('maplibre');
await runEngine('leaflet');

const files = fs.readdirSync(outDir).filter((f) => f.endsWith('.jpg'));
let total = 0;
for (const f of files) total += fs.statSync(path.join(outDir, f)).size;
console.log('shots', files.length, 'bytes', total, 'MB', (total / 1048576).toFixed(2));
if (total > 3 * 1048576) {
  console.warn('Tổng ảnh > 3 MB — hạ quality và chụp lại nếu cần.');
}
server.close();
console.log('shot-bottom-panel ok →', outDir);
