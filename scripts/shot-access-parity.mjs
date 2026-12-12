/**
 * Parity screenshot: Tiếp cận hạ tầng (Tiếp cận hạ tầng)
 *   MapLibre vs Leaflet, chế độ HT và QH.
 *
 * Dùng dữ liệu THẬT từ production — không mock, không inject.
 * Playwright intercept /api/gee → trả cache production.
 * ML: preview branch, LF: production URL.
 *
 * Điểm cố định: trung tâm TP. Huế 16.4674, 107.5905.
 * Script FAIL nếu:
 *   - Card «MẬT ĐỘ HẠ TẦNG» không xuất hiện
 *   - Tọa độ trên card lệch > 0.0002° khỏi điểm test
 *   - ML HT/QH card giống nhau (MD5)
 *   - Before/menu screenshots của HT và QH giống nhau (MD5)
 *
 *   node scripts/shot-access-parity.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const OUT = path.join(root, 'docs', 'screenshots', 'access-parity');
fs.mkdirSync(OUT, { recursive: true });

// ---- Hằng số ----
const TEST_LAT = 16.4674;
const TEST_LNG = 107.5905;
const BBOX = [107.572, 16.449, 107.611, 16.486];
const PAD  = { top: 50, bottom: 50, left: 300, right: 60 };

// Cả hai engine dùng preview nhánh (có window.__qhMap và code mới nhất)
const ML_BASE = 'https://cursor-access-parity-4680-qh-hue.donghoangsxd.workers.dev';
const LF_BASE = ML_BASE; // preview cũng có engine=leaflet

// ---- Lấy dữ liệu thật từ production (Node.js, không phải browser) ----
console.log('Fetching real infra data from production...');
let infraData = null;
try {
  const res = await fetch(`${LF_BASE}/api/gee`, { signal: AbortSignal.timeout(30000) });
  if (res.ok) {
    infraData = await res.json();
    const hn = infraData?.rawDataList?.length ?? 0;
    const qn = infraData?.planDataList?.length ?? 0;
    console.log(`  OK: ${hn} HT, ${qn} QH points`);
    if (hn === 0 && qn === 0) {
      console.warn('  WARN: data rỗng — card có thể hiện 0/10');
    }
  } else {
    console.warn(`  API trả ${res.status} — route sẽ pass-through`);
  }
} catch (err) {
  console.warn(`  Lỗi fetch: ${err.message} — sẽ dùng live API qua browser`);
}

// ---- Chrome path ----
function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  try {
    const playwrightDir = path.join(local, 'ms-playwright');
    if (fs.existsSync(playwrightDir)) {
      for (const e of fs.readdirSync(playwrightDir).sort().reverse().filter(n => n.startsWith('chromium-'))) {
        for (const sub of ['chrome-win64', 'chrome-win']) {
          candidates.push(path.join(playwrightDir, e, sub, 'chrome.exe'));
        }
      }
    }
  } catch { /* */ }
  for (const c of candidates.filter(Boolean)) if (fs.existsSync(c)) return c;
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

// ============================================================
// --- Helpers ---
// ============================================================

/** Tính pixel screen của điểm test qua API map nội bộ */
async function getTestPointPixel(page, engine) {
  return page.evaluate(({ lat, lng, eng }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreContext?.map;
      if (!m) return null;
      const pt = m.project([lng, lat]);
      const c = m.getContainer();
      const rect = c.getBoundingClientRect();
      return { x: Math.round(rect.left + pt.x), y: Math.round(rect.top + pt.y) };
    }
    // Leaflet: dùng window.__qhMap (được gán trong mapEngine.js sau L.map())
    const lmap = window.__qhMap || window.__qhParityMap;
    if (lmap && typeof lmap.latLngToContainerPoint === 'function') {
      const pt = lmap.latLngToContainerPoint([lat, lng]);
      const c = lmap.getContainer ? lmap.getContainer() : document.getElementById('map');
      const rect = c.getBoundingClientRect();
      return { x: Math.round(rect.left + pt.x), y: Math.round(rect.top + pt.y) };
    }
    // Fallback: trung tâm container
    const cont = document.getElementById('map') || document.querySelector('.leaflet-container');
    if (!cont) return null;
    const rect = cont.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  }, { lat: TEST_LAT, lng: TEST_LNG, eng: engine });
}

/** Chờ pixel ổn định (map không còn di chuyển) */
async function getStablePixel(page, engine, label) {
  for (let i = 0; i < 6; i++) {
    const p1 = await getTestPointPixel(page, engine);
    await page.waitForTimeout(350);
    const p2 = await getTestPointPixel(page, engine);
    if (p1 && p2 && Math.abs(p1.x - p2.x) <= 2 && Math.abs(p1.y - p2.y) <= 2) {
      return p2;
    }
    console.log(`  ${label} pixel lắc (${i + 1}): ${JSON.stringify(p1)} → ${JSON.stringify(p2)}`);
    await page.waitForTimeout(400 * (i + 1));
  }
  return await getTestPointPixel(page, engine);
}

/** fitBounds về BBOX */
async function fitBbox(page, engine) {
  const [w, s, e, n] = BBOX;
  await page.evaluate(({ w, s, e, n, pad, eng }) => {
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds?.([[w, s], [e, n]], { padding: pad, animate: false, duration: 0 });
    } else {
      const lmap = window.__qhMap || window.__qhParityMap;
      if (lmap && window.L) {
        lmap.fitBounds(window.L.latLngBounds([s, w], [n, e]),
          { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom], animate: false });
      }
    }
  }, { w, s, e, n, pad: PAD, eng: engine });
  await page.waitForTimeout(1200);
}

/** Chờ map idle */
async function waitMapIdle(page, engine, ms = 2500) {
  if (engine === 'maplibre') {
    await page.evaluate((timeout) => {
      const ml = window.__maplibreProto?.map;
      if (!ml || (ml.loaded() && !ml.isMoving())) return;
      return new Promise((r) => { const t = setTimeout(r, timeout); ml.once('idle', () => { clearTimeout(t); r(); }); });
    }, ms).catch(() => {});
  }
  await page.waitForTimeout(600);
}

/** Xóa overlay intro / toast */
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
  await page.waitForTimeout(150);
}

/** Mở trục D (Hạ tầng xã hội) — parity showAxis trong shot-bottom-dock-axis.mjs */
async function openHtxhAxis(page, viewMode, engine, scenarioName) {
  await page.evaluate(async () => {
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
    const cn = await import('./js/chuyenNganh.js');
    cn.showAxis?.('xahoi', { openPanel: true, url: false, keepCamera: true });
    try {
      const dock = await import('./js/bottomDockAxis.js');
      await dock.applyBottomDockAxis('xahoi', { closeCatalog: true });
    } catch { /* */ }
  });

  await page.waitForFunction(() => document.body.dataset.bottomAxis === 'xahoi', { timeout: 20000 })
    .catch(() => {});
  await page.waitForFunction(() => {
    const pane = document.getElementById('layerPaneXaHoi');
    return pane && !pane.hidden;
  }, { timeout: 15000 }).catch(() => {});

  const mode = viewMode.toUpperCase();
  await page.evaluate(async (m) => {
    const pm = await import('./js/planMap.js');
    pm.setViewMode(m);
    document.querySelector(`[data-view-mode="${m}"]`)?.click();
  }, mode);

  await page.waitForFunction((m) => {
    const btn = document.querySelector(`[data-view-mode="${m}"]`);
    return btn?.getAttribute('aria-pressed') === 'true' || btn?.classList.contains('active');
  }, mode, { timeout: 10000 }).catch(() => {});

  await page.waitForTimeout(engine === 'maplibre' ? 4000 : 2500);
  await waitMapIdle(page, engine, 3500);

  const axisDbg = await page.evaluate(() => ({
    bottomAxis: document.body.dataset.bottomAxis,
    xahoiPane: !document.getElementById('layerPaneXaHoi')?.hidden,
    qhPane: !document.getElementById('layerPaneQuyHoach')?.hidden,
    viewHt: document.querySelector('[data-view-mode="HT"]')?.getAttribute('aria-pressed'),
    viewQh: document.querySelector('[data-view-mode="QH"]')?.getAttribute('aria-pressed'),
  }));
  console.log(`  axis D: ${JSON.stringify(axisDbg)} | mode=${mode}`);
  if (axisDbg.bottomAxis !== 'xahoi') {
    throw new Error(`${scenarioName}: trục=${axisDbg.bottomAxis ?? '?'}, cần xahoi (D)`);
  }
  return 'xahoi';
}

/** Trích nội dung card */
async function extractCardText(page, engine) {
  return page.evaluate((eng) => {
    const sel = eng === 'maplibre'
      ? '#maplibreInspectPanel.is-open'
      : '.inspect-popup.dock-card, .leaflet-popup.inspect-popup, .dock-card.inspect-popup, #inspectPanel.is-open';
    const el = document.querySelector(sel);
    return el ? (el.innerText || el.textContent || '') : null;
  }, engine);
}

/** Parse "Tọa độ 16.46740, 107.59050" từ card text */
function parseCardCoord(text) {
  if (!text) return null;
  const m = text.match(/T[oọ]a\s*[dđ][oộ][^0-9]*([\d.]+)[°\s,]+([\d.]+)/i);
  if (!m) return null;
  return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
}

/** Kiểm tra tọa độ trên card, trả về {ok, msg} */
function assertCardCoord(coord, scenarioName) {
  if (!coord) {
    return { ok: false, msg: `KO đọc tọa độ từ card ${scenarioName}` };
  }
  const dLat = Math.abs(coord.lat - TEST_LAT);
  const dLng = Math.abs(coord.lng - TEST_LNG);
  if (dLat > 0.0002 || dLng > 0.0002) {
    return {
      ok: false,
      msg: `${scenarioName}: tọa độ LỆCH (${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)}) Δlat=${dLat.toFixed(5)} Δlng=${dLng.toFixed(5)} (giới hạn 0.0002°)`
    };
  }
  return { ok: true, msg: `${scenarioName}: tọa độ OK (${coord.lat.toFixed(5)}, ${coord.lng.toFixed(5)})` };
}

/** Trích số nhóm và tên công trình đầu tiên từ card text */
function extractCoverageInfo(text) {
  if (!text) return { scoreStr: 'n/a', names: [] };
  const scoreMatch = text.match(/(\d+)\s*[\/]\s*(\d+)\s*nh[oó]m/);
  const scoreStr = scoreMatch ? `${scoreMatch[1]}/${scoreMatch[2]}` : 'n/a';
  const names = [];
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    // Dòng có tên công trình (thường là dòng có ký tự hoa, không phải tiêu đề)
    if (line.length > 5 && line.length < 60 && /[A-ZÁÀẢÃẠĂẮẶẤẦẨẪẬÂÉÈẺẼẸÊẾỀỆỂỄÍÌỊỈĨÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴĐ]/.test(line)) {
      if (!/MẬT ĐỘ|nhóm|km|Tọa độ|Tiếp cận|Chưa tiếp|Thay đổi|Đường đi/i.test(line)) {
        names.push(line);
      }
    }
  }
  return { scoreStr, names: names.slice(0, 4) };
}

// ============================================================
// --- Mỗi scenario ---
// ============================================================
async function runScenario(engine, viewMode) {
  const name = `${engine}-${viewMode}`;
  console.log(`\n=== ${name} ===`);

  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const t = msg.text();
      consoleErrors.push(t);
      console.log(`  [err] ${t.substring(0, 100)}`);
    }
  });
  page.on('pageerror', err => {
    const t = String(err);
    consoleErrors.push(t);
    console.log(`  [pageerr] ${t.substring(0, 100)}`);
  });

  // Inject localStorage
  await page.addInitScript((eng) => {
    try {
      localStorage.setItem('qhhue_map_engine', eng);
      localStorage.setItem('qhhue_intro_off', '1');
    } catch { /* */ }
  }, engine === 'maplibre' ? 'maplibre' : 'leaflet');

  // Route interception: trả real data cho mọi /api/gee request
  if (infraData) {
    const body = JSON.stringify(infraData);
    await page.route('**/api/gee**', async route => {
      await route.fulfill({ status: 200, contentType: 'application/json', body });
    });
  }

  const baseUrl = engine === 'maplibre' ? ML_BASE : LF_BASE;
  const viewParam = viewMode === 'ht' ? 'm=ht' : 'm=qh';
  // debug=1 → mapEngine.js gán window.__qhMap cho LF pixel calculation
  const engineParam = engine === 'leaflet' ? 'engine=leaflet&debug=1&' : '';
  const url = `${baseUrl}/?${engineParam}ll=${TEST_LAT},${TEST_LNG},14&${viewParam}`;
  console.log(`  url: ${url}`);

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });

  // Kiểm tra WebGL
  const webglOk = await page.evaluate(() => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); }
    catch { return false; }
  });
  if (!webglOk && engine === 'maplibre') {
    await page.close();
    throw new Error(`${name}: WebGL không khả dụng`);
  }
  console.log(`  webgl: ${webglOk ? 'OK' : 'N/A (leaflet)'}`);

  // Chờ engine boot
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => window.__maplibreContext != null && window.__maplibreProto?.map != null,
      null, { timeout: 90000 }
    );
  } else {
    await page.waitForFunction(
      () => {
        const cont = document.getElementById('map');
        if (!cont) return false;
        for (const k of Object.keys(cont)) {
          if (cont[k] && typeof cont[k].latLngToContainerPoint === 'function') return true;
        }
        return document.querySelector('.leaflet-container') != null;
      },
      null, { timeout: 60000 }
    );
  }
  await page.waitForTimeout(2500);
  await prep(page);

  // == MỞ TRỤC HTXH TRƯỚC KHI CHỤP BEFORE ==
  // (đảm bảo HT/QH toggle visible và đúng mode → before screenshot khác nhau giữa HT vs QH)
  await openHtxhAxis(page, viewMode, engine, name);
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 2000);
  await prep(page);

  // === BEFORE ===
  await page.screenshot({ path: path.join(OUT, `${name}-before.png`) });
  console.log(`  saved: ${name}-before.png`);

  // ============================================================
  // --- Context menu: chuột phải → Tiếp cận hạ tầng ---
  // ============================================================
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 1500);

  // Ẩn trục QH (B) để card mở trong mapArea (không vào planInfoSlot của QH)
  // → screenshot hiện đúng trục D (HTXH)
  await page.evaluate(() => {
    document.getElementById('layerPaneQuyHoach')?.setAttribute('hidden', '');
  });
  await page.waitForTimeout(200);

  const pixel = await getStablePixel(page, engine, 'ctx');
  const clickPt = pixel || { x: 700, y: 450 };
  console.log(`  pixel: ${JSON.stringify(clickPt)}`);

  await page.mouse.click(clickPt.x, clickPt.y, { button: 'right' });
  await page.waitForTimeout(500);

  let menuVisible = false;
  try {
    await page.waitForSelector('.map-ctx-menu', { timeout: 6000 });
    menuVisible = true;
    console.log('  ctx menu: OK');
  } catch {
    console.log('  ctx menu: NOT FOUND');
  }

  await page.screenshot({ path: path.join(OUT, `${name}-menu.png`) });
  console.log(`  saved: ${name}-menu.png`);

  if (!menuVisible) {
    await page.close();
    throw new Error(`${name}: Context menu không xuất hiện sau right-click`);
  }

  const accessClicked = await page.evaluate(() => {
    const btn = document.querySelector('.map-ctx-menu [data-act="access"], .map-ctx-menu button[data-act="access"]');
    if (btn) { btn.click(); return 'data-act'; }
    const byText = [...document.querySelectorAll('.map-ctx-menu button')]
      .find(b => /ti[eê]p c[aâ]n|h[aạ] t[aầ]ng/i.test(b.textContent ?? ''));
    if (byText) { byText.click(); return 'bytext'; }
    return 'not-found';
  });
  console.log(`  access btn: ${accessClicked}`);

  if (accessClicked === 'not-found') {
    await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
    await page.close();
    throw new Error(`${name}: Không tìm thấy nút Tiếp cận hạ tầng trong ctx menu`);
  }

  const CARD_SEL = engine === 'maplibre'
    ? '#maplibreInspectPanel.is-open'
    : '.inspect-popup.dock-card, .leaflet-popup.inspect-popup, .dock-card.inspect-popup, #inspectPanel.is-open';

  let cardTextCtx = null;
  try {
    await page.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return el && /MẬT ĐỘ HẠ TẦNG/i.test(el.innerText || el.textContent || '');
    }, CARD_SEL, { timeout: 15000 });
    cardTextCtx = await extractCardText(page, engine);
    console.log(`  card: OK — "${cardTextCtx?.substring(0, 70).replace(/\n/g, ' ').trim()}"...`);
  } catch {
    const dbg = await page.evaluate(sel => ({
      inDom: !!document.getElementById('maplibreInspectPanel'),
      isOpen: !!document.querySelector('#maplibreInspectPanel.is-open'),
      anyCard: !!document.querySelector(sel),
      ctxGone: !document.querySelector('.map-ctx-menu'),
      bodyClass: document.body.className.substring(0, 60),
    }), CARD_SEL);
    console.log(`  DEBUG:`, JSON.stringify(dbg));
    await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
    await page.close();
    throw new Error(`${name}: Card MẬT ĐỘ HẠ TẦNG không xuất hiện sau 15s`);
  }

  // === Kiểm tra tọa độ trên card ===
  const coordCtx = parseCardCoord(cardTextCtx);
  const coordCheckCtx = assertCardCoord(coordCtx, `${name}-ctx`);
  console.log(`  ${coordCheckCtx.ok ? '✓' : '✗'} ${coordCheckCtx.msg}`);
  if (!coordCheckCtx.ok) {
    await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
    await page.close();
    throw new Error(coordCheckCtx.msg);
  }

  // === Chờ drawRoutesGl / drawInspectRoutes async hoàn thành ===
  // Chip markers (.ia-chip-marker) chỉ xuất hiện sau khi computeAccessRoutes + infraLotOf xong
  console.log('  waiting for chips/routes...');
  await page.waitForFunction(() => {
    return document.querySelector('.ia-chip-marker, .inspect-lot-chip') != null;
  }, null, { timeout: 12000 }).catch(() => { console.log('  chips not found (timeout) — continuing'); });
  // Chờ fitBounds animation của drawRoutesGl (600ms) + render GL/Leaflet
  await page.waitForTimeout(2500);
  await waitMapIdle(page, engine, 2000);

  const chipsCount = await page.evaluate(() =>
    document.querySelectorAll('.ia-chip-marker, .inspect-lot-chip').length
  );
  console.log(`  chips rendered: ${chipsCount}`);

  // Ẩn intro lại (có thể bật lại sau route fetch)
  await prep(page);
  // fitBbox để cả 2 engine cùng khung → screenshot có thể so sánh
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 1500);
  await page.screenshot({ path: path.join(OUT, `${name}-ctx.png`) });
  console.log(`  saved: ${name}-ctx.png`);

  // ============================================================
  // --- Toolbar inspect mode ---
  // ============================================================
  // Đóng card cũ
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      document.querySelector('#maplibreInspectPanel .leaflet-popup-close-button, #maplibreInspectPanel [aria-label="Close"]')?.click();
      // Fallback: click ngoài panel
    } else {
      document.querySelector('.leaflet-popup-close-button, .inspect-close-btn')?.click();
      try { window.__closeInspectLeaflet?.(); } catch { /* */ }
    }
  }, engine);
  await page.waitForTimeout(400);

  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 1000);

  const btnClicked = await page.evaluate(() => {
    const btn = document.getElementById('btnInspectMode');
    if (btn) { btn.click(); return 'ok'; }
    return 'not-found';
  });
  console.log(`  btnInspectMode: ${btnClicked}`);
  if (btnClicked === 'not-found') {
    await page.close();
    throw new Error(`${name}: Không tìm thấy btnInspectMode`);
  }
  await page.waitForTimeout(400);

  const pixel2 = await getStablePixel(page, engine, 'toolbar');
  const clickPt2 = pixel2 || clickPt;
  console.log(`  toolbar pixel: ${JSON.stringify(clickPt2)}`);

  await page.mouse.click(clickPt2.x, clickPt2.y, { button: 'left' });
  await page.waitForTimeout(400);

  let cardTextToolbar = null;
  try {
    await page.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return el && /MẬT ĐỘ HẠ TẦNG/i.test(el.innerText || el.textContent || '');
    }, CARD_SEL, { timeout: 15000 });
    cardTextToolbar = await extractCardText(page, engine);
    console.log(`  toolbar card: OK — "${cardTextToolbar?.substring(0, 70).replace(/\n/g, ' ').trim()}"...`);
  } catch {
    const dbg = await page.evaluate(sel => ({
      inDom: !!document.getElementById('maplibreInspectPanel'),
      isOpen: !!document.querySelector('#maplibreInspectPanel.is-open'),
      anyCard: !!document.querySelector(sel),
      inspectOn: document.body.classList.contains('inspect-on'),
    }), CARD_SEL);
    console.log(`  toolbar DEBUG:`, JSON.stringify(dbg));
    await page.screenshot({ path: path.join(OUT, `${name}-toolbar.png`) });
    await page.close();
    throw new Error(`${name} toolbar: Card không xuất hiện`);
  }

  // === Kiểm tra tọa độ toolbar ===
  const coordTb = parseCardCoord(cardTextToolbar);
  const coordCheckTb = assertCardCoord(coordTb, `${name}-toolbar`);
  console.log(`  ${coordCheckTb.ok ? '✓' : '✗'} ${coordCheckTb.msg}`);
  if (!coordCheckTb.ok) {
    await page.screenshot({ path: path.join(OUT, `${name}-toolbar.png`) });
    await page.close();
    throw new Error(coordCheckTb.msg);
  }

  // Chờ chips/routes của toolbar render
  await page.waitForFunction(() => {
    return document.querySelector('.ia-chip-marker, .inspect-lot-chip') != null;
  }, null, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await waitMapIdle(page, engine, 2000);
  await prep(page);
  await fitBbox(page, engine);
  await waitMapIdle(page, engine, 1500);
  await page.screenshot({ path: path.join(OUT, `${name}-toolbar.png`) });
  console.log(`  saved: ${name}-toolbar.png`);

  const realErrors = consoleErrors.filter(e =>
    !/403|GSI_LOGGER|favicon|COOKIES|webgl|tile|pmtiles/i.test(e)
  );
  if (realErrors.length) console.warn(`  errors (${name}):`, realErrors.slice(0, 3));
  else console.log('  console: OK');

  await page.close();
  return {
    name,
    engine,
    viewMode,
    coordCtx,
    coordToolbar: coordTb,
    cardTextCtx,
    cardTextToolbar,
    consoleErrors: realErrors
  };
}

// ============================================================
// --- MD5 util ---
// ============================================================
function md5(filePath) {
  try { return crypto.createHash('md5').update(fs.readFileSync(filePath)).digest('hex'); }
  catch { return null; }
}

// ============================================================
// --- Chạy 4 scenarios ---
// ============================================================
const results = [];
const failedScenarios = [];

// Thứ tự: LF-ht, LF-qh, ML-ht, ML-qh
for (const [engine, viewMode] of [['leaflet','ht'],['leaflet','qh'],['maplibre','ht'],['maplibre','qh']]) {
  try {
    const r = await runScenario(engine, viewMode);
    results.push(r);
  } catch (err) {
    console.error(`FAIL ${engine}-${viewMode}: ${err.message}`);
    failedScenarios.push({ name: `${engine}-${viewMode}`, error: err.message });
  }
}

await browser.close();

// ============================================================
// --- Parity checks ---
// ============================================================
console.log('\n=== MD5 16 ảnh ===');
const SHOT_NAMES = [];
for (const eng of ['leaflet', 'maplibre']) {
  for (const vm of ['ht', 'qh']) {
    for (const kind of ['before', 'menu', 'ctx', 'toolbar']) {
      SHOT_NAMES.push(`${eng}-${vm}-${kind}.png`);
    }
  }
}
for (const f of SHOT_NAMES) {
  const h = md5(path.join(OUT, f));
  console.log(`  ${h ? h.substring(0, 12) : 'MISSING'}  ${f}`);
}

console.log('\n=== Parity MD5 ===');
const parityFails = [];

function checkPair(a, b, label, mustDiffer = true) {
  const ha = md5(path.join(OUT, a));
  const hb = md5(path.join(OUT, b));
  if (!ha || !hb) { console.log(`  SKIP: ${label} (file thiếu)`); return; }
  if (mustDiffer && ha === hb) {
    console.error(`  FAIL: ${label} — ảnh giống nhau (HT vs QH không phân biệt được)`);
    parityFails.push(`${label}: ${a} == ${b}`);
  } else {
    console.log(`  OK (${ha === hb ? 'giống' : 'khác nhau'}): ${label}`);
  }
}
// Before + menu phải khác nhau giữa HT và QH (cả LF lẫn ML)
checkPair('leaflet-ht-before.png', 'leaflet-qh-before.png', 'LF before HT vs QH', true);
checkPair('maplibre-ht-before.png', 'maplibre-qh-before.png', 'ML before HT vs QH', true);
checkPair('leaflet-ht-menu.png', 'leaflet-qh-menu.png', 'LF menu HT vs QH', true);
checkPair('maplibre-ht-menu.png', 'maplibre-qh-menu.png', 'ML menu HT vs QH', true);
// Card screenshots phải khác nhau
checkPair('maplibre-ht-ctx.png', 'maplibre-qh-ctx.png', 'ML ctx HT vs QH', true);
checkPair('maplibre-ht-toolbar.png', 'maplibre-qh-toolbar.png', 'ML toolbar HT vs QH', true);
checkPair('leaflet-ht-ctx.png', 'leaflet-qh-ctx.png', 'LF ctx HT vs QH', true);

// ============================================================
// --- Report ---
// ============================================================
function buildTable(results) {
  const cols = ['leaflet-ht', 'leaflet-qh', 'maplibre-ht', 'maplibre-qh'];
  const rows = {};
  for (const r of results) {
    const col = r.name;
    const info = extractCoverageInfo(r.cardTextCtx);
    rows[col] = { score: info.scoreStr, coord: r.coordCtx, names: info.names };
  }
  const lines = ['| Chỉ tiêu     | LF-HT        | LF-QH        | ML-HT        | ML-QH        |',
                 '|--------------|--------------|--------------|--------------|--------------|'];
  const scoreRow = '| Điểm (ctx)   | ' + cols.map(c => (rows[c]?.score ?? 'n/a').padEnd(12)).join(' | ') + ' |';
  lines.push(scoreRow);
  const coordRow = '| Tọa độ card  | ' + cols.map(c => {
    const co = rows[c]?.coord;
    return co ? `${co.lat.toFixed(4)},${co.lng.toFixed(4)}`.padEnd(12) : 'n/a         ';
  }).join(' | ') + ' |';
  lines.push(coordRow);
  // Tên công trình đầu tiên
  const maxNames = Math.max(...cols.map(c => rows[c]?.names?.length ?? 0));
  for (let i = 0; i < Math.min(maxNames, 3); i++) {
    const nameRow = `| Tên CT ${i + 1}     | ` + cols.map(c => {
      const n = rows[c]?.names?.[i] ?? '';
      return n.substring(0, 12).padEnd(12);
    }).join(' | ') + ' |';
    lines.push(nameRow);
  }
  return lines.join('\n');
}

const table = buildTable(results);
console.log('\n=== Bảng 4 cột ===');
console.log(table);

const report = {
  generated: new Date().toISOString(),
  testPoint: { lat: TEST_LAT, lng: TEST_LNG },
  bbox: BBOX,
  comparisonTable: table,
  scenarios: results.map(r => ({
    name: r.name,
    coordCtx: r.coordCtx,
    coordToolbar: r.coordToolbar,
    coverageCtx: extractCoverageInfo(r.cardTextCtx),
    coverageToolbar: extractCoverageInfo(r.cardTextToolbar),
    errors: r.consoleErrors
  })),
  failed: failedScenarios,
  parityFails,
  screenshots: fs.existsSync(OUT) ? fs.readdirSync(OUT).filter(f => f.endsWith('.png')) : [],
  md5: Object.fromEntries(
    SHOT_NAMES.map(f => [f, md5(path.join(OUT, f))]).filter(([, h]) => h)
  )
};

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log('\nReport:', path.join(OUT, 'report.json'));

// ============================================================
// --- Kết quả cuối ---
// ============================================================
console.log('\n=== Kết quả ===');
results.forEach(r => console.log(`  OK: ${r.name} — ctx tọa độ: (${r.coordCtx?.lat?.toFixed(5) ?? 'n/a'}, ${r.coordCtx?.lng?.toFixed(5) ?? 'n/a'})`));
failedScenarios.forEach(f => console.error(`  FAIL: ${f.name} — ${f.error.substring(0, 90)}`));

let exitCode = 0;
if (failedScenarios.length) {
  console.error(`\nFAIL: ${failedScenarios.length} scenario không hoàn thành`);
  exitCode = 1;
}
if (parityFails.length) {
  console.error(`\nFAIL: ${parityFails.length} parity check không đạt`);
  parityFails.forEach(p => console.error(' ', p));
  exitCode = 1;
}
if (exitCode === 0) {
  console.log(`\nOK — tất cả ${results.length} scenario đạt`);
  console.log(`Ảnh: ${OUT}`);
}
process.exit(exitCode);
