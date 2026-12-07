// Soak PMTiles: pan Huế → Phú Lộc → Chân Mây, zoom 11–15, click lô, 3–5 phút.
// Phải FAIL trên main cũ (tô biến mất / ink sụt) và PASS sau khi sửa.
// Local static + stub /api (không gọi production). Playwright headless + --expose-gc.
// Heap: CDP HeapProfiler.collectGarbage ngay trước mỗi mẫu (không nới ngưỡng 20%).
// Chạy: node scripts/test-tiles-soak.mjs
// SOAK_MS (mặc định 300000 = 5 phút), CHROME_PATH, SHOT_DIR, EXPECT_FAIL=1 (code cũ).
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SOAK_MS = Math.max(60_000, Number(process.env.SOAK_MS) || 300_000);
const EXPECT_FAIL = /^(1|true|yes)$/i.test(String(process.env.EXPECT_FAIL || ''));
/** Chỉ chạy bước zoom lẻ + assert, bỏ soak dài (dùng để chứng minh FAIL/PASS nhanh). */
const ODD_ONLY = /^(1|true|yes)$/i.test(String(process.env.ODD_ONLY || ''));
// qhc10 = tái hiện lỗi (Huế→Phú Lộc→Chân Mây); qhpk = so sánh cùng lớp; qhct = QHCT 1/500 (Phong Điền / An Cựu).
const SOAK_LEVEL = /^(qhpk|qhc10|qhct)$/i.test(String(process.env.SOAK_LEVEL || ''))
  ? String(process.env.SOAK_LEVEL).toLowerCase()
  : 'qhc10';
const SHOT_DIR = process.env.SHOT_DIR
  || (fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts' : path.join(root, 'artifacts'));
const QHPK_WAYPOINTS = [
  { name: 'hue', lat: 16.4637, lng: 107.5905, z: 13 },
  { name: 'kim-long', lat: 16.4653, lng: 107.5612, z: 14 },
  { name: 'huong-van', lat: 16.4987, lng: 107.4792, z: 13 },
  { name: 'huong-chu', lat: 16.4807, lng: 107.5060, z: 13 },
  { name: 'phu-bai', lat: 16.3908, lng: 107.6942, z: 14 },
  { name: 'hue-shot', lat: 16.4637, lng: 107.5905, z: 14 }
];
const QHCT_WAYPOINTS = [
  { name: 'an-cuu', lat: 16.4568, lng: 107.6126, z: 15 },
  { name: 'phong-dien', lat: 16.5800, lng: 107.3650, z: 14 },
  { name: 'ha-cang', lat: 16.5850, lng: 107.3580, z: 15 },
  { name: 'phong-dien-2', lat: 16.5750, lng: 107.3700, z: 14 },
  { name: 'an-cuu-2', lat: 16.4550, lng: 107.6100, z: 15 },
  { name: 'an-cuu-shot', lat: 16.4568, lng: 107.6126, z: 15 }
];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

// Huế trung tâm → Phú Lộc → Chân Mây → lại Phú Lộc (đổi nhiều đồ án mép).
const WAYPOINTS = [
  { name: 'hue', lat: 16.4637, lng: 107.5905, z: 13 },
  { name: 'phu-loc', lat: 16.2680, lng: 107.8760, z: 14 },
  { name: 'chan-may', lat: 16.3300, lng: 108.0150, z: 13 },
  { name: 'phu-loc-2', lat: 16.2750, lng: 107.8680, z: 13 },
  { name: 'hue-2', lat: 16.4550, lng: 107.5800, z: 14 },
  { name: 'phu-loc-shot', lat: 16.2680, lng: 107.8760, z: 14 }
];

function stubApi(res, url) {
  const empty = JSON.stringify({});
  const list = JSON.stringify({ projects: [], wards: [], items: [], features: [] });
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions/.test(url.search)
    ? list
    : empty;
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res, url);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        const len = end - start + 1;
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(len),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes'
        });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core')
    : '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const inst = spawnSync(
      npmCmd,
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' }
    );
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function openAxisPanel(page) {
  if (!(await page.evaluate(() => document.body.classList.contains('right-collapsed')))) return;
  await page.click('#axisDock [data-axis-dock="quyhoach"]');
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
}

async function openLevel(page, id) {
  const current = await page.evaluate(() => document.body.dataset.level || '');
  if (current === id) return;
  await openAxisPanel(page);
  const onAxis = await page.evaluate(
    (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
    'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
    await page.waitForFunction(
      (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
      'quyhoach'
    );
  }
  await page.evaluate(() => {
    const menu = document.getElementById('layerMagMenu');
    if (menu) menu.hidden = true;
  });
  const sel = page.locator('#qhLevelSelect');
  await sel.waitFor({ state: 'visible' });
  await sel.selectOption(id);
  await page.waitForFunction((want) => document.body.dataset.level === want, id);
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
  });
}

async function bindMap(page) {
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    window.__qhSoakMap = getViewMode() === 'QH' && planMap ? planMap : map;
    const m = window.__qhSoakMap;
    if (m && m._layers && typeof window.__qhWrapTileRedraw === 'function') {
      Object.values(m._layers).forEach((ly) => window.__qhWrapTileRedraw(ly));
    }
  });
}

async function waitSlotsIdle(page, maxMs = 20000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = await measureInk(page, { soft: true });
    if ((last.slotActive || 0) === 0 && (last.jobs || 0) === 0) return last;
    await page.waitForTimeout(400);
  }
  return last;
}

/** Đo ink sau khi slotActive/jobs về 0 — tránh flake khi ô còn đang vẽ. */
async function measureInkIdle(page, { soft = false, maxMs = 25000 } = {}) {
  await waitSlotsIdle(page, maxMs);
  let st = await measureInk(page, { soft });
  if ((st.slotActive || 0) > 0 || (st.jobs || 0) > 0) {
    await waitSlotsIdle(page, Math.min(15000, maxMs));
    st = await measureInk(page, { soft });
  }
  return st;
}

async function ensureZoomAtLeast(page, minZ = 10) {
  const z = await page.evaluate(() => window.__qhSoakMap?.getZoom?.() ?? null);
  if (z != null && z < minZ) {
    await page.evaluate((floor) => {
      const m = window.__qhSoakMap;
      if (!m) return;
      const c = m.getCenter();
      m.setView(c, Math.max(floor, 13), { animate: false });
      m.fire('moveend');
      m.fire('zoomend');
    }, minZ);
    await page.waitForTimeout(400);
  }
}

/** Đếm ô tô. soft=true: chỉ dataset (nhẹ, không getImageData mỗi bước pan). */
async function measureInk(page, { soft = false } = {}) {
  return page.evaluate(async (softMode) => {
    let mod = null;
    try { mod = await import('./js/qhpkTileLayer.js'); } catch { mod = null; }
    const fromMod = mod && typeof mod.qhpkTileStats === 'function' ? mod.qhpkTileStats() : null;
    const fills = [...document.querySelectorAll('.qhpk-tile-fill')];
    let ink = 0;
    let painted = 0;
    let blank = 0;
    let withFeats = 0;
    let schemesPerTileSum = 0;
    let featsPerTileSum = 0;
    let tilesSized = 0;
    let maxCanvasPx = 0;
    fills.forEach((cv) => {
      if (!(cv instanceof HTMLCanvasElement) || cv.width < 8 || cv.height < 8) return;
      const wrap = cv.parentElement;
      const feats = wrap && wrap._qhpkFeats;
      const groups = wrap && wrap._qhpkGroups;
      const hasFeats = Array.isArray(feats) && feats.length > 0;
      if (!hasFeats && wrap && wrap.dataset && wrap.dataset.qhInk !== '1') return;
      withFeats += 1;
      painted += 1;
      tilesSized += 1;
      maxCanvasPx = Math.max(maxCanvasPx, cv.width * cv.height);
      if (Array.isArray(groups)) {
        schemesPerTileSum += groups.filter((g) => g && g.feats && g.feats.length).length;
      }
      if (Array.isArray(feats)) featsPerTileSum += feats.length;
      if (softMode) {
        if (wrap.dataset && wrap.dataset.qhInk === '1') ink += 1;
        else blank += 1;
        return;
      }
      try {
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        if (!ctx) { blank += 1; return; }
        const w = Math.min(96, cv.width);
        const h = Math.min(96, cv.height);
        const { data } = ctx.getImageData(0, 0, w, h);
        let hit = false;
        for (let i = 3; i < data.length; i += 16) {
          if (data[i] > 8) { hit = true; break; }
        }
        if (hit) ink += 1;
        else blank += 1;
      } catch { blank += 1; }
    });
    const domSchemesPerTile = tilesSized ? Number((schemesPerTileSum / tilesSized).toFixed(2)) : 0;
    const domFeatsPerTile = tilesSized ? Number((featsPerTileSum / tilesSized).toFixed(1)) : 0;
    let schemesFromMap = 0;
    try {
      const m = window.__qhSoakMap;
      const pane = m && m.getPane && m.getPane('qhpkTilePane');
      if (pane && m._layers) {
        Object.values(m._layers).forEach((ly) => {
          if (ly && ly.options && ly.options.pane === 'qhpkTilePane' && Array.isArray(ly.options.schemes)) {
            schemesFromMap = Math.max(schemesFromMap, ly.options.schemes.length);
          }
        });
      }
    } catch { /* bỏ */ }
    let heap = performance.memory ? performance.memory.usedJSHeapSize : 0;
    return {
      ink,
      painted,
      blank,
      withFeats,
      modInk: fromMod?.ink ?? null,
      modPainted: fromMod?.painted ?? null,
      liveTiles: fromMod?.liveTiles ?? painted,
      slotActive: fromMod?.slotActive ?? 0,
      slotWait: fromMod?.slotWait ?? 0,
      jobs: fromMod?.jobs ?? 0,
      cacheEntries: fromMod?.cacheEntries ?? 0,
      cacheCap: fromMod?.cacheCap ?? 1600,
      schemesActive: fromMod?.schemesActive || schemesFromMap,
      schemesPerTile: fromMod?.schemesPerTile || domSchemesPerTile,
      featsPerTile: fromMod?.featsPerTile || domFeatsPerTile,
      tileCanvasPx: maxCanvasPx,
      readies: fromMod?.readies ?? 0,
      heap
    };
  }, soft);
}

/** CDP session dùng lại cho HeapProfiler.collectGarbage (ổn định hơn page gc()). */
const cdpByPage = new WeakMap();
async function cdpSession(page) {
  let s = cdpByPage.get(page);
  if (s) return s;
  s = await page.context().newCDPSession(page);
  cdpByPage.set(page, s);
  return s;
}

async function forceGc(page) {
  try {
    const cdp = await cdpSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
  } catch {
    await page.evaluate(() => {
      if (typeof gc === 'function') gc();
    });
  }
  await page.waitForTimeout(120);
}

/** Heap ngay sau GC — không đo sau measureInkIdle (canvas làm phình lại). */
async function heapAfterGc(page) {
  // Đọc heap ngay sau CDP GC — không đo sau measureInkIdle (canvas phình lại).
  await ensureZoomAtLeast(page, 10);
  await waitSlotsIdle(page, 15000);
  await forceGc(page);
  await forceGc(page);
  await page.waitForTimeout(80);
  return page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize : 0));
}

/** Cache Storage dữ liệu (DATA_CACHE hoặc CACHE đơn trên main) + flying từ SW qh-diag. */
async function measureSwDataDiag(page) {
  return page.evaluate(async () => {
    const names = await caches.keys();
    const dataName = names.find((n) => /qh-hue-data-/.test(n))
      || names.find((n) => /^qh-hue-20/.test(n))
      || null;
    let dataEntries = 0;
    let dataBytes = 0;
    if (dataName) {
      try {
        const cache = await caches.open(dataName);
        const keys = await cache.keys();
        dataEntries = keys.length;
        for (const req of keys) {
          const res = await cache.match(req);
          if (!res) continue;
          const cl = Number(res.headers.get('content-length') || 0);
          if (cl > 0) dataBytes += cl;
        }
      } catch { /* bỏ */ }
    }
    let flying = null;
    let swError = null;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const ctl = navigator.serviceWorker.controller || (reg && reg.active);
      if (!ctl) {
        swError = 'no-sw';
      } else {
        flying = await new Promise((resolve) => {
          const ch = new MessageChannel();
          const t = setTimeout(() => resolve(null), 2500);
          ch.port1.onmessage = (ev) => {
            clearTimeout(t);
            const d = ev.data || {};
            resolve(typeof d.flying === 'number' ? d.flying : null);
          };
          ctl.postMessage({ type: 'qh-diag' }, [ch.port2]);
        });
        if (flying == null) swError = 'no-qh-diag';
      }
    } catch (e) {
      swError = String(e && e.message || e);
    }
    return { cacheName: dataName, dataEntries, dataBytes, flying, swError };
  });
}

async function waitInk(page, minInk = 6) {
  let last = null;
  for (let i = 0; i < 80; i += 1) {
    await ensureZoomAtLeast(page, 10);
    last = await measureInkIdle(page);
    if (last.ink >= minInk) return last;
    await page.waitForTimeout(400);
  }
  throw new Error(`không thấy ô đã tô (ink=${last?.ink})`);
}

/** Bấm lô QHC trung tâm (id TT-*) — mở thẻ #planInfoSlot. */
async function probeTtIndexPopup(page) {
  await goWaypoint(page, { name: 'hue-tt', lat: 16.4637, lng: 107.5905, z: 14 }, { settle: true });
  await waitSlotsIdle(page, 25000);
  await waitInk(page, 3).catch(() => null);
  const box = await page.evaluate(() => {
    const el = document.getElementById('map');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (!box) return { ok: false, error: 'no-map' };
  for (const [dx, dy] of [[0, 0], [28, -20], [-32, 24], [40, 18], [-18, -36]]) {
    await page.mouse.click(box.x + dx, box.y + dy);
    await page.waitForTimeout(500);
    const hit = await page.evaluate(() => {
      const slot = document.getElementById('planInfoSlot');
      const pop = document.querySelector('#planInfoSlot .land-lot-popup, #planInfoSlot .qhc-popup, .land-lot-popup.qhc-popup');
      const open = document.body.classList.contains('plan-info-open');
      const text = (slot && slot.innerText) || (pop && pop.innerText) || '';
      const hasTt = /TT-\d+/i.test(text) || !!document.querySelector('[data-lot-id^="TT-"], [data-id^="TT-"]');
      return { open: open || !!pop, hasTt, sample: String(text).slice(0, 120) };
    });
    if (hit.open) return { ok: true, ...hit };
  }
  return { ok: false, error: 'no-popup' };
}

async function goWaypoint(page, wp, { settle = false } = {}) {
  // Lớp PMTiles minZoom = 10: không đo/assert khi zoom < 10 (ink = 0 giả).
  const z = Math.max(10, Number(wp.z) || 10);
  await page.evaluate((p) => {
    const m = window.__qhSoakMap;
    if (!m) return;
    m.setView([p.lat, p.lng], p.z, { animate: false });
  }, { ...wp, z });
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (!m) return;
    m.fire('moveend');
    m.fire('zoomend');
  });
  // settle: chờ > debounce 1,2s để một lần redraw. thrash: không chờ (code cũ vẫn redraw sync).
  await page.waitForTimeout(settle ? 1600 : 90);
}

/**
 * Lăn chuột tới zoom lẻ (x.5), kích redraw như scheduleSchemeRedraw, chờ >1,5s.
 * Code cũ (Leaflet redraw không round): ink=0. Code mới (QhpkGrid.redraw round): ink>0.
 */
async function probeOddZoomRedraw(page) {
  const box = await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (!m) return null;
    const r = m.getContainer().getBoundingClientRect();
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, z: m.getZoom() };
  });
  if (!box) return { zoom: null, tileZoom: null, ink: 0, painted: 0, error: 'no-map' };

  // Bắt đầu từ zoom nguyên để có tô, rồi lăn nửa bậc.
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    const z = Math.round(m.getZoom());
    m.setZoom(z % 1 === 0 ? z : Math.round(z), { animate: false });
  });
  await page.waitForTimeout(400);
  await waitInk(page, 3).catch(() => null);

  await page.mouse.move(box.x, box.y);
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(250);

  let zoom = await page.evaluate(() => window.__qhSoakMap?.getZoom?.() ?? null);
  // Bảo đảm zoom lẻ (zoomSnap 0,5): nếu vẫn nguyên thì setZoom x.5.
  if (zoom != null && Math.abs(zoom - Math.round(zoom)) < 0.01) {
    const odd = Math.floor(zoom) + 0.5;
    await page.evaluate((z) => {
      const m = window.__qhSoakMap;
      m.setZoom(z, { animate: false });
    }, odd);
    await page.waitForTimeout(150);
    zoom = await page.evaluate(() => window.__qhSoakMap?.getZoom?.() ?? null);
  }

  // Giống scheduleSchemeRedraw: layer.redraw() khi map vẫn zoom lẻ (sau debounce 1,2s).
  const meta = await page.evaluate(() => {
    const m = window.__qhSoakMap;
    let layer = null;
    if (m && m._layers) {
      Object.values(m._layers).forEach((ly) => {
        if (ly && ly.options && ly.options.pane === 'qhpkTilePane') layer = ly;
      });
    }
    if (!layer) return { zoom: m?.getZoom?.() ?? null, tileZoom: null, error: 'no-layer' };
    layer._paintGen = (layer._paintGen || 0) + 1;
    layer.redraw();
    return { zoom: m.getZoom(), tileZoom: layer._tileZoom };
  });
  await page.waitForTimeout(1600);

  const st = await measureInk(page);
  return {
    zoom: meta.zoom,
    tileZoom: meta.tileZoom,
    ink: st.ink,
    painted: st.painted,
    blank: st.blank,
    error: meta.error || null
  };
}

async function clickSomeLots(page) {
  const box = await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (!m) return null;
    const r = m.getContainer().getBoundingClientRect();
    return { x: r.left + r.width * 0.55, y: r.top + r.height * 0.45 };
  });
  if (!box) return;
  for (const [dx, dy] of [[0, 0], [36, -28], [-44, 22]]) {
    await page.mouse.click(box.x + dx, box.y + dy);
    await page.waitForTimeout(180);
  }
  // Không để focus đồ án thu hẹp danh sách tile.
  await page.evaluate(async () => {
    try {
      const { exitProjectToBoundary, exitProjectInfo } = await import('./js/projectLayer.js');
      if (typeof exitProjectInfo === 'function') exitProjectInfo();
      else if (typeof exitProjectToBoundary === 'function') exitProjectToBoundary();
    } catch { /* không có hàm thoát */ }
    document.getElementById('btnCloseLotPopup')?.click();
    document.querySelector('.lp-close, .project-brief-close, #planInfoClose')?.click();
  });
  await page.waitForTimeout(200);
}

async function panAlongRoute(page, durationMs, onTick) {
  const t0 = Date.now();
  let step = 0;
  let peakInk = 0;
  let minInkAfterPeak = Infinity;
  let lowStreak = 0;
  let fadedDuring = false;
  let maxBlankRatio = 0;
  let maxSchemesActive = 0;
  let sumSchemesActive = 0;
  let sumSchemesPerTile = 0;
  let sumFeatsPerTile = 0;
  let metricN = 0;
  const marks = [];
  const markAt = [60_000, 120_000, 180_000, 300_000].filter((t) => t <= durationMs + 5_000);
  const marked = new Set();
  const routePts = SOAK_LEVEL === 'qhpk'
    ? QHPK_WAYPOINTS
    : (SOAK_LEVEL === 'qhct' ? QHCT_WAYPOINTS : WAYPOINTS);

  while (Date.now() - t0 < durationMs) {
    const elapsed = Date.now() - t0;
    const base = routePts[step % routePts.length];
    // Xen kẽ zoom cao (17–20) để soak overzoom vẽ lại từ cha z16.
    const hiZ = 17 + (step % 4);
    const wp = SOAK_LEVEL === 'qhpk'
      ? {
        name: base.name,
        lat: base.lat + ((step % 7) - 3) * 0.008,
        lng: base.lng + ((step % 5) - 2) * 0.01,
        z: Math.max(10, step % 3 === 0 ? hiZ : (12 + (step % 4)))
      }
      : { ...base, z: Math.max(10, step % 3 === 0 ? hiZ : (11 + (step % 5))) };
    await goWaypoint(page, wp, { settle: false });
    if (step % 5 === 0) await clickSomeLots(page);
    // moveend dày: code cũ sync redraw mỗi lần; code mới chỉ gộp sau 1,2s dừng.
    await page.evaluate((n) => {
      const m = window.__qhSoakMap;
      if (!m) return;
      const c = m.getCenter();
      m.panTo([c.lat + ((n % 3) - 1) * 0.005, c.lng + ((n % 5) - 2) * 0.007], { animate: false });
      m.fire('moveend');
      m.panBy([(n % 2 ? 90 : -70), (n % 3 ? -50 : 55)], { animate: false });
      m.fire('moveend');
    }, step);
    await page.waitForTimeout(70);

    const st = await measureInk(page, { soft: true });
    if (st.ink > peakInk) peakInk = st.ink;
    if (peakInk >= 6 && elapsed > 40_000 && st.ink < minInkAfterPeak) minInkAfterPeak = st.ink;
    const br = st.painted > 0 ? st.blank / st.painted : 0;
    if (br > maxBlankRatio) maxBlankRatio = br;
    if (st.schemesActive > maxSchemesActive) maxSchemesActive = st.schemesActive;
    if (st.schemesActive || st.schemesPerTile || st.featsPerTile) {
      sumSchemesActive += st.schemesActive || 0;
      sumSchemesPerTile += st.schemesPerTile || 0;
      sumFeatsPerTile += st.featsPerTile || 0;
      metricN += 1;
    }
    if (elapsed > 50_000 && st.painted >= 5 && (st.ink / st.painted) < 0.35) {
      lowStreak += 1;
      if (lowStreak >= 6) fadedDuring = true;
    } else {
      lowStreak = 0;
    }

    for (const t of markAt) {
      if (!marked.has(t) && elapsed >= t) {
        marked.add(t);
        // Về điểm neo có lô rồi đo — tránh heap/ink lúc thrash zoom cao / khung trống.
        const markWp = routePts.find((w) => /shot$/.test(w.name)) || routePts[0];
        await goWaypoint(page, { ...markWp, z: Math.max(10, markWp.z || 13) }, { settle: true });
        await ensureZoomAtLeast(page, 10);
        const snapLive = await measureInkIdle(page, { soft: true });
        let snap = await measureInkIdle(page);
        if ((snap.painted || 0) < 2) {
          await waitInk(page, 3).catch(() => null);
          snap = await measureInkIdle(page);
        }
        // GC + heap sau khi đo ink — tránh canvas measureInkIdle phình heap mẫu.
        const heap = await heapAfterGc(page);
        const diag = await measureSwDataDiag(page);
        marks.push({
          atMs: t,
          ink: snap.ink,
          painted: snap.painted,
          blank: snap.blank,
          inkLive: snapLive.ink,
          blankLive: snapLive.blank,
          paintedLive: snapLive.painted,
          cacheEntries: snap.cacheEntries,
          schemesActive: snap.schemesActive,
          schemesPerTile: snap.schemesPerTile,
          featsPerTile: snap.featsPerTile,
          heap,
          dataCacheName: diag.cacheName,
          dataEntries: diag.dataEntries,
          dataBytes: diag.dataBytes,
          flying: diag.flying
        });
        if (onTick) onTick(marks[marks.length - 1]);
      }
    }
    step += 1;
  }

  // Luôn ghi mốc cuối (kể cả đúng phút 5) — vòng while có thể thoát trước khi elapsed chạm mốc.
  {
    const snap = await measureInk(page);
    const heap = await heapAfterGc(page);
    const diag = await measureSwDataDiag(page);
    const atMs = Math.max(Date.now() - t0, durationMs);
    if (!marks.some((m) => Math.abs(m.atMs - atMs) < 5_000)) {
      marks.push({
        atMs,
        ink: snap.ink,
        painted: snap.painted,
        blank: snap.blank,
        cacheEntries: snap.cacheEntries,
        schemesActive: snap.schemesActive,
        schemesPerTile: snap.schemesPerTile,
        featsPerTile: snap.featsPerTile,
        heap,
        dataCacheName: diag.cacheName,
        dataEntries: diag.dataEntries,
        dataBytes: diag.dataBytes,
        flying: diag.flying
      });
    }
  }

  return {
    peakInk,
    minInkAfterPeak: minInkAfterPeak === Infinity ? peakInk : minInkAfterPeak,
    fadedDuring,
    maxBlankRatio,
    maxSchemesActive,
    avgSchemesActive: metricN ? Number((sumSchemesActive / metricN).toFixed(2)) : 0,
    avgSchemesPerTile: metricN ? Number((sumSchemesPerTile / metricN).toFixed(2)) : 0,
    avgFeatsPerTile: metricN ? Number((sumFeatsPerTile / metricN).toFixed(1)) : 0,
    marks,
    steps: step
  };
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) {
  server.close();
  throw new Error('Không tìm thấy Chrome (CHROME_PATH)');
}
const chromium = await loadChromium();
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--js-flags=--expose-gc']
});

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const reloads = [];
page.on('framenavigated', (frame) => {
  if (frame === page.mainFrame()) reloads.push(frame.url());
});
/** Tổng byte body .pmtiles (Content-Length / body size), kể cả khi Range → 206. */
let pmtilesBytes = 0;
let pmtilesReqs = 0;
page.on('response', async (res) => {
  try {
    const u = res.url();
    if (!/\.pmtiles(\?|$)/i.test(u)) return;
    pmtilesReqs += 1;
    const len = Number(res.headers()['content-length'] || 0);
    if (Number.isFinite(len) && len > 0) {
      pmtilesBytes += len;
      return;
    }
    const buf = await res.body().catch(() => null);
    if (buf) pmtilesBytes += buf.byteLength;
  } catch { /* response đã đóng */ }
});

let report = null;
try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await page.waitForTimeout(600);
  await openLevel(page, SOAK_LEVEL);
  if (SOAK_LEVEL === 'qhc10') {
    await page.evaluate(() => {
      const box = document.getElementById('chk_qhc10');
      if (box && !box.checked) box.click();
    });
  }
  if (SOAK_LEVEL === 'qhct') {
    await page.evaluate(async () => {
      const box = document.getElementById('chk_qhct');
      if (box && !box.checked) box.click();
      const { QHCT_TILE_SCHEMES } = await import('./js/qhpkTiles.js');
      const { state } = await import('./js/state.js');
      // Chỉ tick đồ án gần lộ trình An Cựu / Phong Điền — tránh hàng chục ô trống ngoài ranh.
      const near = (b) => {
        if (!b || b.length < 4) return false;
        const [w, s, e, n] = b;
        const hubs = [[107.6126, 16.4568], [107.365, 16.58]];
        return hubs.some(([lng, lat]) => lng >= w - 0.02 && lng <= e + 0.02 && lat >= s - 0.02 && lat <= n + 0.02);
      };
      state.lotProjects.clear();
      (QHCT_TILE_SCHEMES || []).forEach((s) => {
        if (s && s.name && near(s.bbox)) state.lotProjects.add(s.name);
      });
      const { refreshQhpkTiles } = await import('./js/mapEngine.js');
      refreshQhpkTiles();
    });
  }
  await bindMap(page);

  // Đếm redraw lưới lô PMTiles (kể cả QhpkGrid.redraw override, không chỉ prototype).
  await page.evaluate(() => {
    window.__qhRedraws = 0;
    window.__qhWrapTileRedraw = (ly) => {
      if (!ly || ly.__qhRedrawWrapped) return;
      if (!ly.options || ly.options.pane !== 'qhpkTilePane') return;
      ly.__qhRedrawWrapped = true;
      const inner = ly.redraw.bind(ly);
      ly.redraw = function qhCountedRedraw() {
        window.__qhRedraws += 1;
        return inner();
      };
    };
    if (!window.L?.GridLayer?.prototype || window.__qhRedrawHooked) return;
    window.__qhRedrawHooked = true;
    const proto = L.GridLayer.prototype;
    const orig = proto.redraw;
    proto.redraw = function redrawHook() {
      if (this.options && this.options.pane === 'qhpkTilePane') window.__qhRedraws += 1;
      return orig.apply(this, arguments);
    };
  });

  const shotWp = SOAK_LEVEL === 'qhpk'
    ? QHPK_WAYPOINTS.find((w) => w.name === 'hue-shot')
    : (SOAK_LEVEL === 'qhct'
      ? QHCT_WAYPOINTS.find((w) => w.name === 'an-cuu-shot')
      : WAYPOINTS.find((w) => w.name === 'phu-loc'));
  const endWp = SOAK_LEVEL === 'qhpk'
    ? QHPK_WAYPOINTS.find((w) => w.name === 'hue-shot')
    : (SOAK_LEVEL === 'qhct'
      ? QHCT_WAYPOINTS.find((w) => w.name === 'an-cuu-shot')
      : WAYPOINTS.find((w) => w.name === 'phu-loc-shot'));
  const shotTag = SOAK_LEVEL === 'qhpk' ? 'hue' : (SOAK_LEVEL === 'qhct' ? 'ancuu' : 'phuloc');

  await goWaypoint(page, shotWp, { settle: true });
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (m && m._layers && typeof window.__qhWrapTileRedraw === 'function') {
      Object.values(m._layers).forEach((ly) => window.__qhWrapTileRedraw(ly));
    }
  });
  const before = await waitInk(page, 4);

  // Bước đầu: zoom lẻ + chờ debounce redraw — FAIL code cũ, PASS code mới.
  const oddZoom = await probeOddZoomRedraw(page);
  const oddShot = path.join(SHOT_DIR, `tiles-soak-odd-zoom-${shotTag}.png`);
  await page.screenshot({ path: oddShot, fullPage: false });
  console.log(JSON.stringify({ step: 'oddZoomRedraw', ...oddZoom, shot: oddShot }));

  if (EXPECT_FAIL) {
    assert.ok(oddZoom.ink === 0,
      `EXPECT_FAIL odd-zoom: kỳ vọng ink=0 (code cũ), nhận ink=${oddZoom.ink} zoom=${oddZoom.zoom} tileZoom=${oddZoom.tileZoom}`);
  } else {
    assert.ok(oddZoom.ink > 0,
      `odd-zoom redraw: ink=${oddZoom.ink} (cần >0) zoom=${oddZoom.zoom} tileZoom=${oddZoom.tileZoom}`);
  }

  if (ODD_ONLY) {
    report = {
      ok: true,
      expectFail: EXPECT_FAIL,
      oddOnly: true,
      soakLevel: SOAK_LEVEL,
      oddZoom,
      shots: [oddShot]
    };
    console.log(JSON.stringify(report));
  } else {
  // Về lại điểm chụp trước khi soak dài.
  await goWaypoint(page, shotWp, { settle: true });
  await waitInk(page, 4).catch(() => null);
  const heap0 = await heapAfterGc(page);
  const diag0 = await measureSwDataDiag(page);
  const bytes0 = pmtilesBytes;
  const reqs0 = pmtilesReqs;
  const beforeShot = path.join(SHOT_DIR, `tiles-soak-before-${shotTag}.png`);
  await page.screenshot({ path: beforeShot, fullPage: false });

  let route;
  try {
    route = await panAlongRoute(page, SOAK_MS);
  } catch (routeErr) {
    const closed = /closed|Target page|browser has been closed/i.test(String(routeErr && routeErr.message || routeErr));
    if (!closed) throw routeErr;
    report = {
      ok: false,
      expectFail: EXPECT_FAIL,
      soakLevel: SOAK_LEVEL,
      soakMs: SOAK_MS,
      fade: true,
      thrashRedraw: true,
      error: String(routeErr && routeErr.message || routeErr),
      browserCrashed: true,
      oddZoom,
      shots: [oddShot, beforeShot]
    };
    console.log(JSON.stringify(report));
    throw routeErr;
  }

  await openLevel(page, SOAK_LEVEL);
  await bindMap(page);
  if (SOAK_LEVEL === 'qhc10') {
    await page.evaluate(() => {
      const box = document.getElementById('chk_qhc10');
      if (box && !box.checked) box.click();
    });
  }
  if (SOAK_LEVEL === 'qhct') {
    await page.evaluate(async () => {
      const box = document.getElementById('chk_qhct');
      if (box && !box.checked) box.click();
      const { QHCT_TILE_SCHEMES } = await import('./js/qhpkTiles.js');
      const { state } = await import('./js/state.js');
      const near = (b) => {
        if (!b || b.length < 4) return false;
        const [w, s, e, n] = b;
        const hubs = [[107.6126, 16.4568], [107.365, 16.58]];
        return hubs.some(([lng, lat]) => lng >= w - 0.02 && lng <= e + 0.02 && lat >= s - 0.02 && lat <= n + 0.02);
      };
      state.lotProjects.clear();
      (QHCT_TILE_SCHEMES || []).forEach((sch) => {
        if (sch && sch.name && near(sch.bbox)) state.lotProjects.add(sch.name);
      });
      const { refreshQhpkTiles } = await import('./js/mapEngine.js');
      refreshQhpkTiles();
    });
  }
  await goWaypoint(page, endWp, { settle: true });
  await page.waitForTimeout(800);
  await ensureZoomAtLeast(page, 10);
  await waitInk(page, 4).catch(() => null);
  await waitSlotsIdle(page, 25000);
  // Redraw + pruneSettledCache sau khi slot rảnh (thrash để lại cacheIndex > trần).
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (!m || !m._layers) return;
    Object.values(m._layers).forEach((ly) => {
      if (typeof window.__qhWrapTileRedraw === 'function') window.__qhWrapTileRedraw(ly);
      if (ly && ly.options && ly.options.pane === 'qhpkTilePane' && typeof ly.redraw === 'function') {
        ly._paintGen = (ly._paintGen || 0) + 1;
        ly.redraw();
      }
    });
  });
  await waitSlotsIdle(page, 20000);
  await waitInk(page, 4).catch(() => null);
  const after = await measureInkIdle(page);
  const heapEnd = await heapAfterGc(page);
  const diagEnd = await measureSwDataDiag(page);
  const bytesEnd = pmtilesBytes;
  const reqsEnd = pmtilesReqs;
  const redraws = await page.evaluate(() => window.__qhRedraws || 0);
  const afterShot = path.join(SHOT_DIR, `tiles-soak-after-${shotTag}.png`);
  await page.screenshot({ path: afterShot, fullPage: false });

  let ttPopup = null;
  if (SOAK_LEVEL === 'qhc10' && !EXPECT_FAIL) {
    ttPopup = await probeTtIndexPopup(page);
  }

  const mark2 = route.marks.find((m) => m.atMs >= 120_000) || route.marks[route.marks.length - 1];
  const mark5 = route.marks.find((m) => m.atMs >= 300_000)
    || route.marks.find((m) => m.atMs >= 180_000)
    || route.marks[route.marks.length - 1];

  const inkRatio = after.painted > 0 ? after.ink / after.painted : 0;
  const blankRatio = after.painted > 0 ? after.blank / after.painted : 0;
  // Lỗi gốc: sync redraw mỗi moveend. minInk lúc thrash không dùng (ô mới chưa vẽ).
  const thrashRedraw = redraws >= Math.max(40, Math.floor(route.steps * 0.8));
  const blankLimit = SOAK_LEVEL === 'qhct' ? 0.75 : 0.45;
  const inkFloor = SOAK_LEVEL === 'qhct' ? 0.3 : 0.5;
  const settleBroken = (
    after.ink === 0
    || (before.ink >= 3 && after.ink < Math.max(2, Math.floor(before.ink * 0.45)))
    || (after.painted >= 5 && inkRatio < inkFloor)
    || (after.painted >= 5 && blankRatio >= blankLimit)
  );
  // QHC: thrash = lỗi. QHPK/QHCT so sánh: chỉ coi fade khi settleBroken/fadedDuring (redraw có thể cao nhưng tô hồi).
  const fade = (SOAK_LEVEL === 'qhpk' || SOAK_LEVEL === 'qhct')
    ? (settleBroken || route.fadedDuring)
    : (thrashRedraw || settleBroken || route.fadedDuring);

  report = {
    ok: false,
    expectFail: EXPECT_FAIL,
    soakLevel: SOAK_LEVEL,
    soakMs: SOAK_MS,
    fade,
    thrashRedraw,
    redraws,
    fadedDuring: route.fadedDuring,
    maxBlankRatio: Number(route.maxBlankRatio.toFixed(3)),
    peakInk: route.peakInk,
    minInkAfterPeak: route.minInkAfterPeak,
    maxSchemesActive: route.maxSchemesActive,
    avgSchemesActive: route.avgSchemesActive,
    avgSchemesPerTile: route.avgSchemesPerTile,
    avgFeatsPerTile: route.avgFeatsPerTile,
    oddZoom,
    gcMode: 'cdp-HeapProfiler.collectGarbage',
    before: {
      ink: before.ink,
      painted: before.painted,
      heap: heap0,
      pmtilesBytes: bytes0,
      pmtilesReqs: reqs0,
      dataEntries: diag0.dataEntries,
      dataBytes: diag0.dataBytes,
      flying: diag0.flying,
      dataCacheName: diag0.cacheName
    },
    after: {
      ink: after.ink,
      painted: after.painted,
      blank: after.blank,
      slotActive: after.slotActive,
      cacheEntries: after.cacheEntries,
      cacheCap: after.cacheCap,
      schemesActive: after.schemesActive,
      schemesPerTile: after.schemesPerTile,
      featsPerTile: after.featsPerTile,
      heap: heapEnd,
      pmtilesBytes: bytesEnd,
      pmtilesReqs: reqsEnd,
      dataEntries: diagEnd.dataEntries,
      dataBytes: diagEnd.dataBytes,
      flying: diagEnd.flying,
      dataCacheName: diagEnd.cacheName
    },
    pmtilesBytesTotal: bytesEnd,
    pmtilesBytesDuringSoak: Math.max(0, bytesEnd - bytes0),
    pmtilesReqsTotal: reqsEnd,
    heapMarks: route.marks,
    heapGrowth2to5: mark2 && mark5 && mark2.heap
      ? Number((((mark5.heap - mark2.heap) / mark2.heap) * 100).toFixed(1))
      : null,
    dataEntriesGrowth: (diag0.dataEntries != null && diagEnd.dataEntries != null)
      ? (diagEnd.dataEntries - diag0.dataEntries)
      : null,
    dataBytesGrowth: (diag0.dataBytes != null && diagEnd.dataBytes != null)
      ? (diagEnd.dataBytes - diag0.dataBytes)
      : null,
    steps: route.steps,
    reloads: reloads.length,
    ttPopup,
    shots: [oddShot, beforeShot, afterShot]
  };

  if (EXPECT_FAIL) {
    // Code cũ QHC phải thrash; QHPK EXPECT_FAIL chỉ khi settleBroken (thường không).
    if (SOAK_LEVEL === 'qhpk') {
      assert.ok(settleBroken || route.fadedDuring || thrashRedraw,
        `EXPECT_FAIL QHPK không bắt được tín hiệu (redraws=${redraws}, after=${after.ink})`);
    } else {
      assert.ok(thrashRedraw || settleBroken || route.fadedDuring,
        `EXPECT_FAIL nhưng không bắt được lỗi (redraws=${redraws}/${route.steps}, after=${after.ink})`);
    }
    report.ok = true;
  } else {
    if (SOAK_LEVEL === 'qhc10') {
      assert.ok(!thrashRedraw, `redraw quá nhiều (debounce hỏng): ${redraws} / ${route.steps} bước`);
    }
    assert.ok(!settleBroken, `tô hỏng sau settle: ink=${after.ink}/${after.painted} blank=${after.blank}`);
    assert.ok(after.ink >= 4, `ink cuối = ${after.ink}`);
    assert.equal(after.slotActive, 0, `slotActive còn ${after.slotActive}`);
    assert.ok(after.cacheEntries <= after.cacheCap, `cache ${after.cacheEntries} > ${after.cacheCap}`);
    assert.ok(reloads.length <= 1, `trang bị reload (${reloads.length})`);
    if (SOAK_LEVEL === 'qhc10') {
      assert.ok(ttPopup && ttPopup.ok, `popup TT-index: ${ttPopup && ttPopup.error}`);
    }

    if (mark2?.heap && mark5?.heap && mark2.heap > 20 * 1024 * 1024) {
      const growth = (mark5.heap - mark2.heap) / mark2.heap;
      assert.ok(growth <= 0.20, `heap phút2→cuối tăng ${(growth * 100).toFixed(1)}% (>20%): ${mark2.heap} → ${mark5.heap}`);
    }
    report.ok = true;
    report.fade = false;
  }

  console.log(JSON.stringify(report));
  } // !ODD_ONLY
} catch (err) {
  if (report) console.log(JSON.stringify({ ...report, ok: false, error: String(err && err.message || err) }));
  else console.log(JSON.stringify({ ok: false, expectFail: EXPECT_FAIL, soakLevel: SOAK_LEVEL, error: String(err && err.message || err) }));
  throw err;
} finally {
  try { await browser.close(); } catch { /* đã đóng */ }
  server.close();
}
