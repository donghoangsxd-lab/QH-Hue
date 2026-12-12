#!/usr/bin/env node
/**
 * So sánh Leaflet vs MapLibre — trục A tab Đơn vị hành chính (badge II/III, chấm điểm, hover).
 * Cùng bbox + padding giữa hai engine.
 *
 * node scripts/shot-axisA-parity.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

function arg(name, fb = '') {
  const h = process.argv.find((a) => a.startsWith(`--${name}=`));
  return h ? h.slice(name.length + 3) : fb;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/axisA-parity');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
/** Khung lõi Huế nội thị — badge ĐVHC hiện z12–13 */
const DVHC_BOUNDS = [[16.35, 107.45], [16.55, 107.70]];
const PAD = { top: 48, bottom: 48, left: 300, right: 56 };
/** Phường Thuận Hóa (trung tâm Huế, hiện trong LF) */
const HOVER_WARD = { name: 'Phường Thuận Hóa', lat: 16.4648, lng: 107.5875 };
const CROP_BADGE = { x: 300, y: 60, width: 820, height: 580 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open', 'right-collapsed');
    document.getElementById('btnCloseOverview')?.click();
    document.getElementById('dataLoadNotice')?.remove();
  });
}

async function waitEngine(page, engine) {
  await page.waitForFunction((eng) => {
    if (eng === 'maplibre') {
      return !!window.__maplibreProto?.map && window.__qhMapEngine === 'maplibre';
    }
    return window.__qhMapEngine === 'leaflet' && typeof window.L !== 'undefined';
  }, engine, { timeout: 90000 });
  if (engine === 'maplibre') {
    // Debug: log state ngay sau khi map khởi tạo
    await page.evaluate(() => {
      const eng = window.__qhMapEngine;
      const proto = !!window.__maplibreProto?.map;
      const axes = !!window.__maplibreAxes;
      console.log(`[shot] maplibre ready: engine=${eng} proto=${proto} axes=${axes}`);
    }).catch(() => {});
    await page.waitForFunction(() => !!window.__maplibreAxes?.applyBaseBoundVisibility, null, {
      timeout: 60000
    }).catch(() => {});
    await page.waitForTimeout(2000);
  } else {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const ok = await page.evaluate(async () => {
        try {
          const { map } = await import('/js/mapEngine.js');
          return !!(map && typeof map.fitBounds === 'function');
        } catch {
          return false;
        }
      }).catch(() => false);
      if (ok) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(1500);
  }
}

/** Mở trục A, tab ĐVHC; nếu chamDiem=true thì bật chấm điểm */
async function openAxisADvhc(page, engine, { chamDiem = false } = {}) {
  await page.evaluate(async ({ eng, chamDiem }) => {
    document.body.classList.remove('right-collapsed');
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hanhchinh', openPanel: true, keepCamera: true }
    }));
    await new Promise((r) => setTimeout(r, 600));

    // Chọn tab ĐVHC trong adminTabSelect
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = 'dvhc';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-admin-tab="dvhc"]')?.click();
    await new Promise((r) => setTimeout(r, 400));

    // Bật ĐVHC checkbox
    const dv = document.getElementById('chk_dvhc');
    if (dv && !dv.checked) dv.click();
    const urban = document.getElementById('chk_urban');
    if (urban?.checked) urban.click();

    // Đảm bảo class dvhc-browse được set (syncAdminBrowseClass qua chuyenNganh.js)
    document.body.classList.add('dvhc-browse');

    // Trigger ML axisLayers visibility update
    if (eng === 'maplibre') {
      await window.__maplibreAxes?.applyBaseBoundVisibility?.();
    }

    // Bật/tắt chấm điểm
    const scoreBtn = document.getElementById('btnAdminChamDiem');
    const scoreOn = scoreBtn?.classList.contains('active');
    if (chamDiem && !scoreOn) scoreBtn?.click();
    if (!chamDiem && scoreOn) scoreBtn?.click();
  }, { eng: engine, chamDiem });
  await page.waitForTimeout(800);
}

/** Chờ ward data có geometry (cần cho badge + chamDiem) */
async function waitWardsLoaded(page, engine) {
  await page.waitForFunction((eng) => {
    const wards = window.__state?.wardLabelsList || window.state?.wardLabelsList;
    if (wards?.some((w) => w?.geometry)) return true;
    if (eng === 'leaflet') {
      // LF: wardSeam loaded khi ward-boundary.json fetch xong
      try {
        // Kiểm tra có thể import wardSeam không (lazy check qua state)
        return !!(window.__wardBoundaryLoaded);
      } catch { return false; }
    }
    return false;
  }, engine, { timeout: 30000 }).catch(() => {
    console.log('[shot] waitWardsLoaded timeout — tiếp tục');
  });
}

/** Với ML: gọi lại setDvhcBadgeVisible để build badge data sau khi wards đã có */
async function ensureMlBadge(page) {
  await page.evaluate(async () => {
    if (window.__qhMapEngine !== 'maplibre') return;
    try {
      const { setDvhcBadgeVisible } = await import('/js/maplibre/dvhcClassGl.js');
      const result = await setDvhcBadgeVisible(true);
      console.log('[shot] setDvhcBadgeVisible =>', JSON.stringify(result));
      const { state } = await import('/js/state.js');
      const wards = state.wardLabelsList || [];
      const withGeo = wards.filter((w) => w?.geometry).length;
      const withLatLng = wards.filter((w) => w?.lat != null).length;
      const phuongs = wards.filter((w) => w?.name?.startsWith('Phường ')).length;
      console.log(`[shot] wards total=${wards.length} withGeo=${withGeo} withLatLng=${withLatLng} phuongs=${phuongs}`);
    } catch (err) {
      console.error('[shot] ensureMlBadge error', err);
    }
  });
  await page.waitForTimeout(500);
}

/** Chờ chamDiem layer có features (tối đa timeoutMs) */
async function waitChamDiem(page, engine, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        try {
          const src = window.__maplibreProto?.map?.getSource?.('cham-diem');
          const data = src?.serialize?.()?.data;
          const n = data?.features?.length;
          if (n) console.log(`[shot] cham-diem ML features=${n}`);
          return (n || 0) > 0;
        } catch { return false; }
      }
      // LF: Leaflet createPane('chamDiemPane') → class leaflet-chamDiem-pane (strips trailing Pane)
      const pane = document.querySelector('.leaflet-pane.leaflet-chamDiem-pane');
      const paths = pane?.querySelectorAll('path')?.length || 0;
      if (paths) console.log(`[shot] cham-diem LF paths=${paths}`);
      return paths > 0;
    }, engine).catch(() => false);
    if (ok) return true;
    await page.waitForTimeout(600);
  }

  // LF chamDiem: timeout — thêm thời gian rồi kiểm lại với class đúng
  if (engine === 'leaflet') {
    await page.waitForTimeout(2000);
    const finalPaths = await page.evaluate(() => {
      // Leaflet createPane('chamDiemPane') → class leaflet-chamDiem-pane (strips -Pane, adds -pane)
      const pane = document.querySelector('.leaflet-pane.leaflet-chamDiem-pane');
      const n = pane?.querySelectorAll('path')?.length || 0;
      console.log(`[shot] LF chamDiem retry paths=${n}`);
      return n;
    }).catch(() => 0);
    if (finalPaths > 0) return true;
  }

  console.log(`[shot] waitChamDiem timeout after ${timeoutMs}ms`);
  return false;
}

async function fitSame(page, engine, bounds) {
  await page.evaluate(async ({ eng, bounds, PAD }) => {
    const sw = bounds[0];
    const ne = bounds[1];
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds(
        [[sw[1], sw[0]], [ne[1], ne[0]]],
        { padding: PAD, duration: 0, essential: true }
      );
      return;
    }
    const { map } = await import('/js/mapEngine.js');
    if (map?.fitBounds && typeof L !== 'undefined') {
      map.fitBounds(L.latLngBounds(bounds), {
        animate: false,
        paddingTopLeft: [PAD.left, PAD.top],
        paddingBottomRight: [PAD.right, PAD.bottom]
      });
    }
  }, { eng: engine, bounds, PAD });
}

async function waitIdle(page, engine) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(2000);
    return;
  }
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 15000);
      const done = () => { clearTimeout(t); resolve(); };
      if (map.loaded() && !map.isMoving()) return done();
      map.once('idle', done);
    });
  });
  await page.waitForTimeout(600);
}

async function logBadgeState(page, engine) {
  await page.evaluate(async (eng) => {
    if (eng !== 'maplibre') return;
    try {
      const map = window.__maplibreProto?.map;
      if (!map) { console.log('[shot] badge: no ML map'); return; }
      const src = map.getSource?.('dvhc-badge-pts');
      const data = src?.serialize?.()?.data;
      const n = data?.features?.length;
      const vis = map.getLayoutProperty?.('dvhc-badge-circle', 'visibility');
      const z = map.getZoom?.();
      const dvhcCls = document.body.classList.contains('dvhc-browse');
      const chkDvhc = !!document.getElementById('chk_dvhc')?.checked;
      console.log(`[shot] badge: features=${n} vis=${vis} z=${z?.toFixed(1)} dvhc-browse=${dvhcCls} chk=${chkDvhc}`);
    } catch (err) {
      console.error('[shot] logBadgeState', err);
    }
  }, engine);
}

async function hoverWard(page, engine, ward) {
  // Đảm bảo dvhc-browse có trên body trước khi hover
  await page.evaluate(() => { document.body.classList.add('dvhc-browse'); });

  const mapBox = await page.locator('#map').boundingBox();
  if (!mapBox) {
    console.log('[shot] hoverWard: #map không tìm thấy');
    return;
  }
  if (engine === 'maplibre') {
    const pt = await page.evaluate((ward) => {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const proj = map.project([ward.lng, ward.lat]);
      return { x: proj.x, y: proj.y };
    }, ward);
    if (pt) {
      const absX = mapBox.x + pt.x;
      const absY = mapBox.y + pt.y;
      // Di chuyển chuột qua nhiều bước để trigger MapLibre mousemove
      await page.mouse.move(absX - 20, absY - 20);
      await page.waitForTimeout(100);
      await page.mouse.move(absX, absY);
      await page.waitForTimeout(1500);
      // Log tooltip state
      await page.evaluate((ward) => {
        const dvhcCls = document.body.classList.contains('dvhc-browse');
        const chkDvhc = !!document.getElementById('chk_dvhc')?.checked;
        const popup = document.querySelector('.maplibregl-popup.ua-tip-popup');
        console.log(`[shot] hover ML: dvhc-browse=${dvhcCls} chkDvhc=${chkDvhc} popupOpen=${!!popup} ward=${ward.name}`);
      }, ward);
    } else {
      console.log('[shot] hover ML: map.project trả null');
    }
  } else {
    const lfPt = await page.evaluate(async (ward) => {
      const { map } = await import('/js/mapEngine.js');
      if (!map) return null;
      const p = map.latLngToContainerPoint([ward.lat, ward.lng]);
      return { x: p.x, y: p.y };
    }, ward);
    if (lfPt) {
      const absX = mapBox.x + lfPt.x;
      const absY = mapBox.y + lfPt.y;
      await page.mouse.move(absX - 20, absY - 20);
      await page.waitForTimeout(100);
      await page.mouse.move(absX, absY);
      await page.waitForTimeout(1500);
    }
  }
}

async function withEngine(browser, engine, fn) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: UA,
    deviceScaleFactor: 1
  });
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    const t = msg.text();
    if (t.includes('[shot]') || t.includes('maplibre') || t.includes('error') || t.includes('Error')) {
      process.stdout.write(`  [page:${engine}] ${t.slice(0, 200)}\n`);
    }
  });
  page.on('pageerror', (err) => {
    process.stdout.write(`  [page:${engine}:ERROR] ${String(err).slice(0, 300)}\n`);
  });
  await page.goto(`${BASE}/?engine=${engine}&intro=0`, {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await prep(page);
  await waitEngine(page, engine);
  const out = await fn(page);
  await ctx.close();
  return out;
}

async function run() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.PW_CHANNEL || 'chrome',
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--disable-web-security',
      '--disable-features=IsolateOrigins,site-per-process'
    ]
  });
  const report = { base: BASE, bounds: DVHC_BOUNDS, pad: PAD, shots: [] };

  try {
    // --- Cặp 1: Badge ĐVHC II/III ---
    for (const engine of ['leaflet', 'maplibre']) {
      const file = `dvhc-z13-${engine}.png`;
      console.log(`\n[shot] === ${file} ===`);
      await withEngine(browser, engine, async (page) => {
        await openAxisADvhc(page, engine, { chamDiem: false });
        await waitWardsLoaded(page, engine);
        if (engine === 'maplibre') await ensureMlBadge(page);
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        const cam = await page.evaluate(async (eng) => {
          if (eng === 'maplibre') {
            const map = window.__maplibreProto?.map;
            const c = map?.getCenter?.();
            return { z: map?.getZoom?.(), lat: c?.lat, lng: c?.lng };
          }
          const { map } = await import('/js/mapEngine.js');
          const c = map?.getCenter?.();
          return { z: map?.getZoom?.(), lat: c?.lat, lng: c?.lng };
        }, engine);
        console.log(`[shot] cam ${engine}:`, JSON.stringify(cam));
        await logBadgeState(page, engine);
        await page.screenshot({
          path: path.join(OUT, file),
          fullPage: false,
          clip: CROP_BADGE
        });
        console.log(`[shot] saved: ${file}`);
        report.shots.push({ file, engine, mode: 'dvhc-badge', clip: CROP_BADGE });
      });
    }

    // --- Cặp 2: Chấm điểm ---
    // Dùng cùng bounds nhưng zoom nhỏ hơn (zoom ~11) để thấy wards rõ
    const CHAM_DIEM_BOUNDS = [[16.30, 107.42], [16.60, 107.75]];
    for (const engine of ['leaflet', 'maplibre']) {
      const file = `cham-diem-z13-${engine}.png`;
      console.log(`\n[shot] === ${file} ===`);
      await withEngine(browser, engine, async (page) => {
        await openAxisADvhc(page, engine, { chamDiem: false });
        await fitSame(page, engine, CHAM_DIEM_BOUNDS);
        await waitIdle(page, engine);
        // Bật chấm điểm, chờ wards đã có trước khi click
        if (engine === 'maplibre') await ensureMlBadge(page);
        await openAxisADvhc(page, engine, { chamDiem: true });
        await fitSame(page, engine, CHAM_DIEM_BOUNDS);
        await waitIdle(page, engine);
        // Debug chamDiem state trước khi wait
        // Cho chamDiemUi thêm thời gian load CSV và call paintChamDiemGl trước khi poll
        await page.waitForTimeout(1500);
        // Chờ chamDiem data load — tăng timeout để đảm bảo
        const ok = await waitChamDiem(page, engine, 25000);
        console.log(`[shot] chamDiem ready=${ok}`);
        await page.screenshot({
          path: path.join(OUT, file),
          fullPage: false,
          clip: CROP_BADGE
        });
        console.log(`[shot] saved: ${file}`);
        report.shots.push({ file, engine, mode: 'cham-diem', chamDiemReady: ok });
      });
    }

    // --- Cặp 3: Hover tooltip ---
    for (const engine of ['leaflet', 'maplibre']) {
      const file = `dvhc-hover-${engine}.png`;
      console.log(`\n[shot] === ${file} ===`);
      await withEngine(browser, engine, async (page) => {
        await openAxisADvhc(page, engine, { chamDiem: false });
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        if (engine === 'maplibre') await ensureMlBadge(page);
        await waitIdle(page, engine);
        await hoverWard(page, engine, HOVER_WARD);
        await page.waitForTimeout(800);
        await page.screenshot({
          path: path.join(OUT, file),
          fullPage: false,
          clip: { x: 300, y: 60, width: 820, height: 580 }
        });
        console.log(`[shot] saved: ${file}`);
        report.shots.push({ file, engine, mode: 'hover', ward: HOVER_WARD.name });
      });
    }

    await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log('\n[shot] Xong →', OUT);
  } finally {
    await browser.close();
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
