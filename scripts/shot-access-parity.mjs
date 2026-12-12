/**
 * Parity screenshot: Tiếp cận hạ tầng (chuột phải + toolbar inspect)
 *   MapLibre vs Leaflet, view HT và QH.
 *
 * Điểm cố định: giữa TP Huế 16.4674, 107.5905 (z14).
 * Cùng fitBounds bbox + padding, không ẩn lớp.
 * Ảnh vào docs/screenshots/access-parity/.
 *
 *   BASE_URL=http://127.0.0.1:8787 node scripts/shot-access-parity.mjs
 *
 * Nếu không có BASE_URL thì dùng static server cục bộ (stubbed API).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'access-parity');
fs.mkdirSync(OUT, { recursive: true });

// Điểm tra cứu: giữa TP Huế
const TEST_LAT = 16.4674;
const TEST_LNG = 107.5905;
// bbox rộng để thấy vòng bán kính 1000 m
const BBOX = [107.572, 16.449, 107.611, 16.486];
const PAD = { top: 50, bottom: 50, left: 300, right: 60 };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.gz': 'application/gzip',
  '.bin': 'application/octet-stream'
};

// Dùng BASE_URL nếu có, ngược lại tự khởi static server
let base = process.env.BASE_URL || '';
let server = null;

if (!base) {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('nf'); return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  console.log('static server', base);
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  // Thêm mọi phiên bản chromium đã cài bởi Playwright (chrome-win64 hoặc chrome-win)
  try {
    const playwrightDir = path.join(local, 'ms-playwright');
    if (fs.existsSync(playwrightDir)) {
      for (const entry of fs.readdirSync(playwrightDir).filter(n => n.startsWith('chromium-'))) {
        for (const sub of ['chrome-win64', 'chrome-win']) {
          candidates.push(path.join(playwrightDir, entry, sub, 'chrome.exe'));
        }
      }
    }
  } catch { /* */ }
  for (const c of candidates.filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = await import('playwright-core');
const exePath = chromePath();
console.log('chrome:', exePath || '(playwright default)');
const browser = await chromium.launch({
  headless: true,
  executablePath: exePath || undefined,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--enable-accelerated-2d-canvas',
    '--enable-gpu-rasterization',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--enable-features=Vulkan',
    '--allow-insecure-localhost'
  ]
});

async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.querySelectorAll('.qh-toast, #appToast').forEach((el) => {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    });
  });
  await page.waitForTimeout(200);
}

async function waitMapIdle(page, ms = 2500) {
  await page.evaluate(async (timeout) => {
    const ml = window.__maplibreProto?.map;
    if (ml) {
      if (ml.loaded() && !ml.isMoving()) return;
      await new Promise((r) => { const t = setTimeout(r, timeout); ml.once('idle', () => { clearTimeout(t); r(); }); });
      return;
    }
    await new Promise((r) => setTimeout(r, 600));
  }, ms);
  await page.waitForTimeout(500);
}

async function fitBbox(page, bbox, engine) {
  const [w, s, e, n] = bbox;
  await page.evaluate(({ w, s, e, n, pad, eng }) => {
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds?.([[w, s], [e, n]], { padding: pad, animate: false, duration: 0 });
    } else {
      const Lmap = window.map || window.__qhParityMap;
      if (Lmap?.fitBounds && window.L) {
        Lmap.fitBounds(window.L.latLngBounds([s, w], [n, e]), { padding: [pad.top, pad.left], animate: false });
      }
    }
  }, { w, s, e, n, pad: PAD, eng: engine });
  await waitMapIdle(page, 1200);
}

async function triggerContextMenuAccess(page, engine) {
  // Kích chuột phải qua map API rồi click nút Tiếp cận hạ tầng
  const fired = await page.evaluate(async ({ lat, lng, eng }) => {
    try {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto?.map;
        if (!map) return 'no-map';
        const pt = map.project([lng, lat]);
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        const clientX = rect.left + pt.x;
        const clientY = rect.top + pt.y;
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY });
        container.dispatchEvent(ev);
      } else {
        const Lmap = window.map || window.__qhParityMap;
        if (!Lmap) return 'no-map';
        const pt = Lmap.latLngToContainerPoint([lat, lng]);
        const container = Lmap.getContainer();
        const rect = container.getBoundingClientRect();
        const clientX = rect.left + pt.x;
        const clientY = rect.top + pt.y;
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY });
        container.dispatchEvent(ev);
      }
      return 'ok';
    } catch (err) {
      return String(err);
    }
  }, { lat: TEST_LAT, lng: TEST_LNG, eng: engine });
  console.log('contextmenu fired', engine, fired);
  await page.waitForTimeout(500);

  // Nhấn nút "Tiếp cận hạ tầng" trong context menu
  const clicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.ctx-btn, [data-act="access"], button, .ctx-menu button')]
      .find((b) => /ti[eê]p c[aâ]n|h[aạ] t[aầ]ng/i.test(b.textContent || ''));
    if (btn) { btn.click(); return 'clicked'; }
    return 'not-found';
  });
  console.log('access button', engine, clicked);
  await page.waitForTimeout(400);
}

async function triggerToolbarInspect(page, engine) {
  // Bấm nút btnInspectMode, sau đó click điểm trên bản đồ
  await page.evaluate(({ lat, lng, eng }) => {
    const btn = document.getElementById('btnInspectMode');
    if (btn) btn.click();
    // Click lên bản đồ sau khi bật inspect mode
    setTimeout(() => {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto?.map;
        if (!map) return;
        const pt = map.project([lng, lat]);
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        const ev = new MouseEvent('click', { bubbles: true, cancelable: true,
          clientX: rect.left + pt.x, clientY: rect.top + pt.y });
        container.dispatchEvent(ev);
      } else {
        const Lmap = window.map || window.__qhParityMap;
        if (!Lmap) return;
        const pt = Lmap.latLngToContainerPoint([lat, lng]);
        const c = Lmap.getContainer();
        const rect = c.getBoundingClientRect();
        c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true,
          clientX: rect.left + pt.x, clientY: rect.top + pt.y }));
      }
    }, 150);
  }, { lat: TEST_LAT, lng: TEST_LNG, eng: engine });
  await page.waitForTimeout(1800);
}

async function waitInspectCard(page) {
  // Chờ card xuất hiện (inspect-popup hoặc maplibreInspectPanel)
  try {
    await page.waitForFunction(() => {
      const lf = document.querySelector('.leaflet-popup.inspect-popup, .inspect-popup.dock-card');
      const ml = document.querySelector('#maplibreInspectPanel.is-open');
      return lf || ml;
    }, { timeout: 8000 });
  } catch {
    console.warn('inspect card not found in time');
  }
  await page.waitForTimeout(2500); // chờ route tải
}

async function checkConsoleErrors(page) {
  const errs = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errs.push(msg.text());
  });
  return () => errs.filter(e => !/favicon|webgl|COOKIES/i.test(e));
}

// ============================== Chụp từng engine ==============================

async function runEngine(engine, viewMode) {
  const name = `${engine}-${viewMode}`;
  console.log(`\n=== ${name} ===`);

  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  // Thêm ?engine= rõ ràng cho cả hai engine để không phụ thuộc vào default
  const qs = engine === 'leaflet'
    ? `engine=leaflet&ll=${TEST_LAT},${TEST_LNG},14`
    : `engine=maplibre&ll=${TEST_LAT},${TEST_LNG},14`;

  // Inject localStorage ngay trước khi trang load — đảm bảo engine được chọn đúng
  await page.addInitScript((eng) => {
    try {
      if (eng === 'maplibre') localStorage.setItem('qhhue_map_engine', 'maplibre');
      localStorage.setItem('qhhue_intro_off', '1');
    } catch { /* */ }
  }, engine);

  await page.goto(`${base}/?${qs}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  // Log network errors để debug
  page.on('requestfailed', (req) => {
    if (/maplibre|pmtiles/i.test(req.url())) {
      console.warn('  network fail:', req.url().substring(0, 80), req.failure()?.errorText);
    }
  });
  // Log JS console errors sớm
  page.on('pageerror', (err) => console.warn('  pageerror:', String(err).substring(0, 120)));

  // Kiểm tra WebGL trong browser
  const webglOk = await page.evaluate(() => {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
      return !!gl;
    } catch { return false; }
  });
  console.log('  webgl:', webglOk ? 'OK' : 'NOT AVAILABLE');

  // Chờ app.js DOMContentLoaded handler để xem __qhMapEngine
  await page.waitForTimeout(5000);
  const engineState = await page.evaluate(() => ({
    readyState: document.readyState,
    preferred: window.__qhMapEnginePreferred ?? 'NOT_SET',
    engine: window.__qhMapEngine ?? 'NOT_SET',
    maplibregl: typeof window.maplibregl,
    proto: typeof window.__maplibreProto,
    leafletMap: typeof window.map,
    bottomWired: typeof window.__qhBottomPanelWired,
    scripts: document.querySelectorAll('script').length
  }));
  console.log('  engine state after 5s:', JSON.stringify(engineState));

  // Đóng intro overlay ngay sau khi DOM load — TRƯỚC khi chờ maplibre
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    const intro = document.getElementById('introOverlay') || document.querySelector('.intro-overlay, [id*="intro"]');
    if (intro) intro.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    // Kích hoạt MapLibre boot nếu đang chờ intro
    document.dispatchEvent(new Event('intro-dismissed'));
    window.__introShown = false;
    window.__skipIntro = true;
  });

  if (engine === 'maplibre') {
    // Chờ bản đồ GL canvas; infra/context có thể load sau
    await page.waitForFunction(
      () => {
        const ml = window.__maplibreProto?.map || window.maplibregl?.Map;
        const canvas = document.querySelector('.maplibregl-canvas, .mapboxgl-canvas');
        return !!(ml || canvas);
      },
      null, { timeout: 90000 }
    ).catch(async () => {
      const info = await page.evaluate(() => ({
        title: document.title,
        bodyClass: document.body.className,
        canvasClasses: [...document.querySelectorAll('canvas')].map(c => c.className || c.id).slice(0, 8),
        scripts: [...document.querySelectorAll('script[src]')].map(s => s.src.replace(/^https?:\/\/[^/]+/, '')).slice(0, 8),
        maplibreOnWindow: typeof window.maplibregl,
        protoMap: typeof window.__maplibreProto,
        err: window.__maplibreBootError || null
      })).catch(() => ({}));
      console.warn('  GL canvas timeout — debug:', JSON.stringify(info));
    });
    // Chờ thêm để wireBoot + infra hoàn tất (tối đa 30 s, không throw)
    await page.waitForFunction(
      () => window.__maplibreContext != null || window.__maplibreInfra != null,
      null, { timeout: 30000 }
    ).catch(() => console.warn('  infra/context chưa sẵn — tiếp tục'));
  } else {
    await page.waitForFunction(
      () => document.querySelector('.leaflet-container') && window.map,
      null, { timeout: 60000 }
    );
  }
  await page.waitForTimeout(5000);
  await prep(page);

  // Chuyển view HT / QH
  if (viewMode === 'qh') {
    await page.evaluate(() => {
      const btn = document.getElementById('btnQH') || document.querySelector('[data-view="QH"], .btn-ht-qh.qh');
      if (btn) { btn.click(); return; }
      // Thử setViewMode trực tiếp
      try { window.__planMap?.setViewMode?.('QH'); } catch { /* */ }
    });
    await page.waitForTimeout(1000);
    await prep(page);
  }

  await fitBbox(page, BBOX, engine);
  await prep(page);
  await page.screenshot({ path: path.join(OUT, `${name}-before.png`) });
  console.log(`  saved: ${name}-before.png`);

  // --- Chuột phải → Tiếp cận hạ tầng ---
  await fitBbox(page, BBOX, engine);
  await triggerContextMenuAccess(page, engine);
  await waitInspectCard(page);
  await fitBbox(page, BBOX, engine);
  await page.waitForTimeout(500);
  await prep(page);
  await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
  console.log(`  saved: ${name}-ctx.png`);

  // Đóng card
  await page.evaluate(() => {
    document.querySelector('#maplibreInspectPanel .leaflet-popup-close-button, .inspect-popup .leaflet-popup-close-button, .inspect-popup .leaflet-popup-close-btn')?.click();
    // Leaflet: đóng popup
    try { window.map?.closePopup?.(); } catch { /* */ }
  });
  await page.waitForTimeout(600);

  // --- Toolbar inspect mode ---
  await fitBbox(page, BBOX, engine);
  await triggerToolbarInspect(page, engine);
  await waitInspectCard(page);
  await fitBbox(page, BBOX, engine);
  await page.waitForTimeout(500);
  await prep(page);
  await page.screenshot({ path: path.join(OUT, `${name}-toolbar.png`) });
  console.log(`  saved: ${name}-toolbar.png`);

  // Báo console errors (không throw để script không dừng)
  const errs = errors.filter(e => !/favicon|ERR_FILE_NOT_FOUND|COOKIES|webgl|JSHINT/i.test(e));
  if (errs.length) {
    console.warn(`  console errors (${name}):`, errs.slice(0, 5));
  } else {
    console.log(`  console: clean`);
  }

  await page.close();
  return { name, errors: errs };
}

const results = [];
for (const engine of ['maplibre', 'leaflet']) {
  for (const view of ['ht', 'qh']) {
    try {
      const r = await runEngine(engine, view);
      results.push(r);
    } catch (err) {
      console.error(`FAIL ${engine}-${view}:`, err.message);
      results.push({ name: `${engine}-${view}`, errors: [err.message], failed: true });
    }
  }
}

await browser.close();
if (server) server.close();

console.log('\n=== Kết quả ===');
const hasError = results.some(r => r.failed || r.errors.length > 0);
results.forEach(r => {
  const mark = r.failed ? 'FAIL' : r.errors.length ? 'WARN' : 'OK';
  console.log(`  ${mark}: ${r.name}${r.errors.length ? ' — ' + r.errors[0].substring(0, 80) : ''}`);
});
console.log(`\nẢnh lưu tại: ${OUT}`);
if (hasError) process.exit(1);
