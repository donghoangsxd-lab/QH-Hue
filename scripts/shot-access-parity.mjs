/**
 * Parity screenshot: Tiếp cận hạ tầng (chuột phải + toolbar inspect)
 *   MapLibre vs Leaflet, view HT và QH.
 *
 * Điểm cố định: giữa TP Huế 16.4674, 107.5905 (z14).
 * Script FAIL nếu card «MẬT ĐỘ HẠ TẦNG» không xuất hiện.
 *
 *   BASE_URL=http://127.0.0.1:8787 node scripts/shot-access-parity.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'access-parity');
fs.mkdirSync(OUT, { recursive: true });

const TEST_LAT = 16.4674;
const TEST_LNG = 107.5905;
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

// Điểm hạ tầng fake gần test-point (16.4674, 107.5905), bán kính 500m
// Dùng để card hiện coverage thực tế (HT: 3/10, QH: 6/10 nhóm)
const FAKE_HT = [
  { id: 'HT001', lat: 16.470, lng: 107.591, type: '1-CV', status: true, radius: 500, name: 'Công viên Thành Nội test', sizeHT: 25000, sizeQH: 25000, planChange: 'keep' },
  { id: 'HT002', lat: 16.465, lng: 107.593, type: '4-TH', status: true, radius: 500, name: 'TH Phú Hội test', sizeHT: 1200, sizeQH: 1500, planChange: 'keep' },
  { id: 'HT003', lat: 16.467, lng: 107.595, type: '9-TM', status: true, radius: 500, name: 'Chợ Đông Ba test', sizeHT: 800, sizeQH: 900, planChange: 'keep' },
];
// Điểm mới trong QH: thêm vào getPlanScenarioList() → QH có 6/10 nhóm
const FAKE_QH = [
  { id: 'QH001', lat: 16.468, lng: 107.589, type: '3-MN', status: true, radius: 500, name: 'MN Vĩnh Ninh QH test', sizeHT: 0, sizeQH: 500, planChange: 'new', scenario: 'QH' },
  { id: 'QH002', lat: 16.466, lng: 107.594, type: '7-YT', status: true, radius: 1000, name: 'TYT Phú Hội QH test', sizeHT: 0, sizeQH: 300, planChange: 'new', scenario: 'QH' },
  { id: 'QH003', lat: 16.469, lng: 107.591, type: '5-THCS', status: true, radius: 500, name: 'THCS Hương Long QH test', sizeHT: 0, sizeQH: 1000, planChange: 'new', scenario: 'QH' },
];

let base = process.env.BASE_URL || '';
let server = null;
if (!base) {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ rawDataList: FAKE_HT, planDataList: FAKE_QH, qhApplied: true }));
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
  try {
    const playwrightDir = path.join(local, 'ms-playwright');
    if (fs.existsSync(playwrightDir)) {
      for (const entry of fs.readdirSync(playwrightDir).sort().reverse().filter(n => n.startsWith('chromium-'))) {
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
    '--no-sandbox', '--disable-setuid-sandbox',
    '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist',
    '--enable-accelerated-2d-canvas', '--enable-gpu-rasterization',
    '--disable-dev-shm-usage', '--disable-gpu-sandbox',
    '--allow-insecure-localhost'
  ]
});

// ---- Helper: tính pixel điểm test trong container ----
async function getTestPointPixel(page, engine) {
  return page.evaluate(({ lat, lng, eng }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map;
      if (!m) return null;
      const pt = m.project([lng, lat]);
      const c = m.getContainer();
      const rect = c.getBoundingClientRect();
      return { x: Math.round(rect.left + pt.x), y: Math.round(rect.top + pt.y) };
    }
    // Leaflet: truy cập từ container
    const cont = document.getElementById('map');
    if (!cont) return null;
    // Leaflet gắn internal vào container._leaflet_map hoặc L.map instance
    // Tìm theo prototype chain
    let lmap = null;
    for (const key of Object.keys(cont)) {
      const val = cont[key];
      if (val && typeof val.latLngToContainerPoint === 'function') { lmap = val; break; }
    }
    if (!lmap) {
      // Fallback: trung tâm container
      const rect = cont.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    }
    const pt = lmap.latLngToContainerPoint([lat, lng]);
    const rect = cont.getBoundingClientRect();
    return { x: Math.round(rect.left + pt.x), y: Math.round(rect.top + pt.y) };
  }, { lat: TEST_LAT, lng: TEST_LNG, eng: engine });
}

// ---- Helper: fitBounds ----
async function fitBbox(page, engine) {
  const [w, s, e, n] = BBOX;
  await page.evaluate(({ w, s, e, n, pad, eng }) => {
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds?.([[w, s], [e, n]], { padding: pad, animate: false, duration: 0 });
    } else {
      // Leaflet: tìm qua container
      const cont = document.getElementById('map');
      if (!cont) return;
      let lmap = null;
      for (const key of Object.keys(cont)) {
        const val = cont[key];
        if (val && typeof val.fitBounds === 'function' && typeof val.latLngToContainerPoint === 'function') {
          lmap = val; break;
        }
      }
      if (lmap && window.L) {
        lmap.fitBounds(window.L.latLngBounds([s, w], [n, e]), { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom], animate: false });
      }
    }
  }, { w, s, e, n, pad: PAD, eng: engine });
  await page.waitForTimeout(1500);
}

// ---- Helper: chờ map idle ----
async function waitMapIdle(page, engine, ms = 3000) {
  if (engine === 'maplibre') {
    await page.evaluate((timeout) => {
      const ml = window.__maplibreProto?.map;
      if (!ml) return new Promise(r => setTimeout(r, 600));
      if (ml.loaded() && !ml.isMoving()) return;
      return new Promise((r) => { const t = setTimeout(r, timeout); ml.once('idle', () => { clearTimeout(t); r(); }); });
    }, ms);
  }
  await page.waitForTimeout(500);
}

// ---- Helper: đóng intro ----
async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.querySelectorAll('[class*="intro"]').forEach(el => { if (el.id !== 'btnInspectMode') el.remove(); });
    document.body.classList.remove('intro-open', 'overview-open');
    document.querySelectorAll('.qh-toast, #appToast').forEach(el => {
      el.style.opacity = '0'; el.style.pointerEvents = 'none';
    });
  });
  await page.waitForTimeout(200);
}

// ---- Helper: đọc text card ----
async function extractCardText(page, engine) {
  return page.evaluate((eng) => {
    const sel = eng === 'maplibre'
      ? '#maplibreInspectPanel.is-open'
      : '.inspect-popup.dock-card, .leaflet-popup.inspect-popup';
    const el = document.querySelector(sel);
    if (!el) return null;
    return el.innerText || el.textContent || '';
  }, engine);
}

// ========== Main per-scenario ==========
async function runScenario(engine, viewMode) {
  const name = `${engine}-${viewMode}`;
  console.log(`\n=== ${name} ===`);

  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

  // Lắng nghe lỗi từ console
  const consoleErrors = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') {
      consoleErrors.push(text);
      console.log(`  [browser-err] ${text.substring(0, 120)}`);
    }
  });
  page.on('pageerror', (err) => {
    const text = String(err);
    consoleErrors.push(text);
    console.log(`  [pageerror] ${text.substring(0, 120)}`);
  });

  // Inject localStorage trước khi load
  await page.addInitScript((eng) => {
    try {
      localStorage.setItem('qhhue_map_engine', eng === 'maplibre' ? 'maplibre' : 'leaflet');
      localStorage.setItem('qhhue_intro_off', '1');
    } catch { /* */ }
  }, engine);

  // ?m=ht / ?m=qh → applyViewLink() trong viewLink.js xử lý khi khởi tạo
  const viewParam = viewMode === 'ht' ? 'm=ht' : 'm=qh';
  const qs = engine === 'leaflet'
    ? `engine=leaflet&ll=${TEST_LAT},${TEST_LNG},14&${viewParam}`
    : `engine=maplibre&ll=${TEST_LAT},${TEST_LNG},14&${viewParam}`;

  await page.goto(`${base}/?${qs}`, { waitUntil: 'domcontentloaded', timeout: 120000 });

  // Kiểm tra WebGL
  const webglOk = await page.evaluate(() => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); }
    catch { return false; }
  });
  console.log(`  webgl: ${webglOk ? 'OK' : 'FAIL'}`);
  if (!webglOk && engine === 'maplibre') {
    await page.close();
    throw new Error(`${name}: WebGL không khả dụng`);
  }

  // Chờ engine boot
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => window.__maplibreContext != null && window.__maplibreProto?.map != null,
      null, { timeout: 90000 }
    );
  } else {
    // Leaflet: chờ container + map
    await page.waitForFunction(
      () => {
        const cont = document.getElementById('map');
        if (!cont) return false;
        for (const key of Object.keys(cont)) {
          const v = cont[key];
          if (v && typeof v.latLngToContainerPoint === 'function') return true;
        }
        return document.querySelector('.leaflet-container') != null;
      },
      null, { timeout: 60000 }
    );
  }
  await page.waitForTimeout(3000);
  await prep(page);

  // View mode đã được khởi tạo qua URL param (?m=ht hoặc ?m=qh → applyViewLink)
  // Chờ app xử lý xong, xác nhận view mode đúng
  await page.waitForTimeout(1500);
  const actualMode = await page.evaluate(() => {
    // getViewMode() từ planMap.js — kiểm tra qua DOM nếu có indicator
    const btn = document.getElementById('btnViewModeToggle') || document.querySelector('[data-view]');
    if (btn) return btn.dataset.view || 'unknown';
    // Fallback: kiểm body class
    if (document.body.classList.contains('view-ht')) return 'HT';
    if (document.body.classList.contains('view-qh')) return 'QH';
    return 'default-qh';
  });
  console.log(`  view mode: ${actualMode} (expected: ${viewMode.toUpperCase()})`);
  await prep(page);

  // fitBounds
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 2000);
  await prep(page);

  // Chụp ảnh "before"
  await page.screenshot({ path: path.join(OUT, `${name}-before.png`) });
  console.log(`  saved: ${name}-before.png`);

  // ============================================================
  // --- Chuột phải → context menu → Tiếp cận hạ tầng ---
  // ============================================================
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 1500);

  // Tính pixel của điểm test
  let pixel = await getTestPointPixel(page, engine);
  if (!pixel) {
    // Fallback: trung tâm màn hình
    const mapRect = await page.evaluate(() => {
      const el = document.querySelector('.maplibregl-canvas-container, .leaflet-container, #map');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });
    pixel = mapRect || { x: 700, y: 450 };
    console.log(`  pixel fallback: ${JSON.stringify(pixel)}`);
  } else {
    console.log(`  pixel: ${JSON.stringify(pixel)}`);
  }

  // Right-click tại điểm test
  await page.mouse.click(pixel.x, pixel.y, { button: 'right' });
  await page.waitForTimeout(400);

  // Chờ context menu xuất hiện
  let menuVisible = false;
  try {
    await page.waitForSelector('.map-ctx-menu', { timeout: 5000 });
    menuVisible = true;
    console.log('  context menu: OK');
  } catch {
    console.log('  context menu: NOT FOUND — chup trang thai hien tai');
  }

  // Chụp ảnh menu (ngay cả khi không thấy menu)
  await page.screenshot({ path: path.join(OUT, `${name}-menu.png`) });
  console.log(`  saved: ${name}-menu.png`);

  if (!menuVisible) {
    await page.close();
    throw new Error(`${name}: Context menu không xuất hiện sau right-click`);
  }

  // Click nút "Tiếp cận hạ tầng" / "access"
  const accessClicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.map-ctx-menu button[data-act="access"], .map-ctx-menu [data-act="access"]')]
      .find(b => b);
    if (btn) { btn.click(); return 'clicked'; }
    // Fallback text search
    const byText = [...document.querySelectorAll('.map-ctx-menu button')]
      .find(b => /ti[eê]p c[aâ]n|h[aạ] t[aầ]ng/i.test(b.textContent || ''));
    if (byText) { byText.click(); return 'clicked-by-text'; }
    return 'not-found';
  });
  console.log(`  access button: ${accessClicked}`);

  if (accessClicked === 'not-found') {
    await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
    await page.close();
    throw new Error(`${name}: Không tìm thấy nút Tiếp cận hạ tầng trong context menu`);
  }

  // Chờ card xuất hiện với text assertion
  const CARD_SEL = engine === 'maplibre'
    ? '#maplibreInspectPanel.is-open'
    : '.inspect-popup.dock-card, .leaflet-popup.inspect-popup, .dock-card.inspect-popup';

  let cardText = null;
  try {
    await page.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const txt = el.innerText || el.textContent || '';
      return /MẬT ĐỘ HẠ TẦNG/.test(txt);
    }, CARD_SEL, { timeout: 12000 });
    cardText = await extractCardText(page, engine);
    console.log(`  card: OK — "${cardText?.substring(0, 60).replace(/\n/g, ' ').trim()}"...`);
  } catch {
    // Thu thập debug info trước khi fail
    const debugState = await page.evaluate((sel) => ({
      panelInDom: !!document.getElementById('maplibreInspectPanel'),
      panelIsOpen: !!document.querySelector('#maplibreInspectPanel.is-open'),
      anyCard: !!document.querySelector(sel),
      ctxMenuGone: !document.querySelector('.map-ctx-menu'),
      bodyClass: document.body.className.substring(0, 60),
      glErrors: window.__lastGlInspectError || null
    }), CARD_SEL);
    console.log(`  card DEBUG:`, JSON.stringify(debugState));
    console.log(`  console errors so far:`, consoleErrors.slice(-3));
    await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
    await page.close();
    throw new Error(`${name}: Card MẬT ĐỘ HẠ TẦNG không xuất hiện sau 12s`);
  }

  // fitBounds lại để ảnh đẹp
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 2000);
  await page.waitForTimeout(300);
  await prep(page);
  await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
  console.log(`  saved: ${name}-ctx.png`);

  // ============================================================
  // --- Toolbar inspect mode ---
  // ============================================================

  // Đóng card cũ
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      document.querySelector('#maplibreInspectPanel .leaflet-popup-close-button')?.click();
    } else {
      try { window.__closeInspectLeaflet?.(); } catch { /* */ }
      document.querySelector('.leaflet-popup-close-button, .inspect-popup .leaflet-popup-close-btn')?.click();
    }
  }, engine);
  await page.waitForTimeout(500);

  // Bật inspect mode
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 1000);

  const btnClicked = await page.evaluate(() => {
    const btn = document.getElementById('btnInspectMode');
    if (btn) { btn.click(); return 'clicked'; }
    return 'not-found';
  });
  console.log(`  btnInspectMode: ${btnClicked}`);

  if (btnClicked === 'not-found') {
    await page.close();
    throw new Error(`${name}: Không tìm thấy nút btnInspectMode`);
  }

  await page.waitForTimeout(300);

  // Tính lại pixel (map có thể đã thay đổi sau fitBounds)
  let pixel2 = await getTestPointPixel(page, engine);
  if (!pixel2) pixel2 = pixel;
  console.log(`  toolbar pixel: ${JSON.stringify(pixel2)}`);

  // Click trái trên bản đồ
  await page.mouse.click(pixel2.x, pixel2.y, { button: 'left' });
  await page.waitForTimeout(400);

  // Chờ card
  let cardText2 = null;
  try {
    await page.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const txt = el.innerText || el.textContent || '';
      return /MẬT ĐỘ HẠ TẦNG/.test(txt);
    }, CARD_SEL, { timeout: 12000 });
    cardText2 = await extractCardText(page, engine);
    console.log(`  toolbar card: OK — "${cardText2?.substring(0, 60).replace(/\n/g, ' ').trim()}"...`);
  } catch {
    const debugState = await page.evaluate((sel) => ({
      panelInDom: !!document.getElementById('maplibreInspectPanel'),
      panelIsOpen: !!document.querySelector('#maplibreInspectPanel.is-open'),
      anyCard: !!document.querySelector(sel),
      inspectOn: document.body.classList.contains('inspect-on'),
      bodyClass: document.body.className.substring(0, 60),
    }), CARD_SEL);
    console.log(`  toolbar DEBUG:`, JSON.stringify(debugState));
    console.log(`  console errors so far:`, consoleErrors.slice(-3));
    await page.screenshot({ path: path.join(OUT, `${name}-toolbar.png`) });
    await page.close();
    throw new Error(`${name} toolbar: Card MẬT ĐỘ HẠ TẦNG không xuất hiện`);
  }

  // fitBounds lại
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 2000);
  await page.waitForTimeout(300);
  await prep(page);
  await page.screenshot({ path: path.join(OUT, `${name}-toolbar.png`) });
  console.log(`  saved: ${name}-toolbar.png`);

  // Báo console errors (lọc bỏ 403 / GSI)
  const realErrors = consoleErrors.filter(e => !/403|GSI_LOGGER|favicon|COOKIES|webgl/i.test(e));
  if (realErrors.length) {
    console.warn(`  browser errors (${name}):`, realErrors.slice(0, 3));
  } else {
    console.log(`  console: OK`);
  }

  await page.close();
  return {
    name,
    cardTextCtx: cardText,
    cardTextToolbar: cardText2,
    consoleErrors: realErrors
  };
}

// ========== MD5 check ==========
function md5(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    return crypto.createHash('md5').update(buf).digest('hex');
  } catch { return null; }
}

// ========== Main ==========
const results = [];
const failedScenarios = [];

for (const engine of ['maplibre', 'leaflet']) {
  for (const view of ['ht', 'qh']) {
    try {
      const r = await runScenario(engine, view);
      results.push(r);
    } catch (err) {
      console.error(`FAIL ${engine}-${view}: ${err.message}`);
      failedScenarios.push({ name: `${engine}-${view}`, error: err.message });
      // Tiếp tục scenario khác
    }
  }
}

await browser.close();
if (server) server.close();

// ========== MD5 parity check ==========
// Yêu cầu chính: MapLibre HT và QH phải có card KHÁC NHAU
// (Leaflet HT/QH có thể giống nhau vì single-map mode dùng targetMap === planMap để xác định isPlan)
const shotFiles = fs.readdirSync(OUT).filter(f => f.endsWith('.png'));

const parityPairs = [
  ['maplibre-ht-ctx.png', 'maplibre-qh-ctx.png', 'MapLibre ctx HT vs QH'],
  ['maplibre-ht-toolbar.png', 'maplibre-qh-toolbar.png', 'MapLibre toolbar HT vs QH'],
];
const parityFails = [];
console.log('\n=== Parity MD5 ===');
for (const [a, b, label] of parityPairs) {
  const ha = md5(path.join(OUT, a));
  const hb = md5(path.join(OUT, b));
  if (!ha || !hb) { console.log(`  SKIP: ${label} (file thiếu)`); continue; }
  if (ha === hb) {
    console.error(`  FAIL: ${label} — ${a} == ${b} (card giống hệt nhau!)`);
    parityFails.push(`${label}: ${a} == ${b}`);
  } else {
    console.log(`  OK: ${label}`);
  }
}

// Warn (không fail) nếu các ảnh khác trùng
const md5Map = {};
const dupes = [];
for (const f of shotFiles) {
  const hash = md5(path.join(OUT, f));
  if (md5Map[hash]) {
    dupes.push(`${f} == ${md5Map[hash]}`);
  } else {
    md5Map[hash] = f;
  }
}
if (dupes.length) {
  console.log('\nINFO duplicate screenshots (xem report để hiểu lý do):');
  dupes.forEach(d => console.log(' ', d));
}

// ========== Report JSON ==========
function extractSections(text) {
  if (!text) return {};
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const out = {};
  let cur = null;
  for (const line of lines) {
    if (/^\d+\.\s+/.test(line) || /MẬT ĐỘ|Tiếp cận|Chưa tiếp cận|Thay đổi|Đường đi/i.test(line)) {
      cur = line.substring(0, 50);
      out[cur] = [];
    } else if (cur) {
      out[cur].push(line.substring(0, 80));
    }
  }
  return out;
}

function extractCenterZoom(page) {
  // placeholder - sẽ điền từ page khi render
  return {};
}

const report = {
  generated: new Date().toISOString(),
  testPoint: { lat: TEST_LAT, lng: TEST_LNG },
  bbox: BBOX,
  scenarios: results.map(r => ({
    name: r.name,
    ctx: extractSections(r.cardTextCtx),
    toolbar: extractSections(r.cardTextToolbar),
    errors: r.consoleErrors
  })),
  failed: failedScenarios,
  parityFails,
  infoDupes: dupes,
  screenshots: shotFiles
};

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log('\nReport:', path.join(OUT, 'report.json'));

// ========== Kết quả ==========
console.log('\n=== Kết quả ===');
results.forEach(r => {
  const ok = r.consoleErrors.length === 0;
  console.log(`  ${ok ? 'OK' : 'WARN'}: ${r.name}`);
});
failedScenarios.forEach(f => console.error(`  FAIL: ${f.name} — ${f.error.substring(0, 80)}`));
if (parityFails.length) {
  console.error(`\nFAIL: Parity không đạt — MapLibre HT/QH card giống nhau`);
  parityFails.forEach(p => console.error(' ', p));
  process.exit(1);
}
if (failedScenarios.length) {
  console.error(`\nFAIL: ${failedScenarios.length} scenario không hoàn thành`);
  process.exit(1);
}

console.log(`\nẢnh lưu tại: ${OUT}`);
console.log(`Tọa độ: ${TEST_LAT}, ${TEST_LNG}`);
