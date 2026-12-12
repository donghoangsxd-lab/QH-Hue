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
/** Khung lõi Huế — badge ĐVHC hiện ~z13 */
const DVHC_BOUNDS = [[16.35, 107.45], [16.55, 107.70]];
const PAD = { top: 48, bottom: 48, left: 300, right: 56 };
/** Phường Vĩnh Nghiệm (badge II, gần tâm Huế) */
const HOVER_WARD = { name: 'Phường Vĩnh Nghiệm', lat: 16.4648, lng: 107.5875 };
const CROP_BADGE = { x: 420, y: 200, width: 520, height: 420 };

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
  }, engine, { timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes?.applyBaseBoundVisibility, null, {
      timeout: 120000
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

async function openAxisADvhc(page, engine, { chamDiem = false } = {}) {
  await page.evaluate(async ({ eng, chamDiem }) => {
    document.body.classList.remove('right-collapsed');
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hanhchinh', openPanel: true, keepCamera: true }
    }));
    await new Promise((r) => setTimeout(r, 500));
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = 'dvhc';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-admin-tab="dvhc"]')?.click();
    const dv = document.getElementById('chk_dvhc');
    if (dv && !dv.checked) dv.click();
    const urban = document.getElementById('chk_urban');
    if (urban?.checked) urban.click();
    const scoreBtn = document.getElementById('btnAdminChamDiem');
    const scoreOn = scoreBtn?.classList.contains('active');
    if (chamDiem && !scoreOn) scoreBtn?.click();
    if (!chamDiem && scoreOn) scoreBtn?.click();
    if (eng === 'maplibre') {
      await window.__maplibreAxes?.applyBaseBoundVisibility?.();
    }
  }, { eng: engine, chamDiem });
  await page.waitForTimeout(chamDiem ? 2500 : 1500);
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
    await page.waitForTimeout(1800);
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
  await page.waitForTimeout(500);
}

async function hoverWard(page, engine, ward) {
  const mapBox = await page.locator('#map').boundingBox();
  if (!mapBox) return;
  const pt = await page.evaluate(({ eng, ward }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      return map.project([ward.lng, ward.lat]);
    }
    return null;
  }, { eng: engine, ward });
  if (engine === 'leaflet') {
    const lfPt = await page.evaluate(async (ward) => {
      const { map } = await import('/js/mapEngine.js');
      if (!map) return null;
      const p = map.latLngToContainerPoint([ward.lat, ward.lng]);
      return { x: p.x, y: p.y };
    }, ward);
    if (lfPt) {
      await page.mouse.move(mapBox.x + lfPt.x, mapBox.y + lfPt.y);
    }
  } else if (pt) {
    await page.mouse.move(mapBox.x + pt.x, mapBox.y + pt.y);
  }
  await page.waitForTimeout(900);
}

async function withEngine(browser, engine, fn) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: UA,
    deviceScaleFactor: 1
  });
  const page = await ctx.newPage();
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
    channel: process.env.PW_CHANNEL || 'chrome'
  });
  const report = { base: BASE, bounds: DVHC_BOUNDS, pad: PAD, shots: [] };

  try {
    for (const engine of ['leaflet', 'maplibre']) {
      const file = `dvhc-z13-${engine}.png`;
      await withEngine(browser, engine, async (page) => {
        await openAxisADvhc(page, engine, { chamDiem: false });
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        await openAxisADvhc(page, engine, { chamDiem: false });
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        await page.screenshot({
          path: path.join(OUT, file),
          fullPage: false,
          clip: CROP_BADGE
        });
        report.shots.push({ file, engine, mode: 'dvhc-badge', clip: CROP_BADGE });
      });
    }

    for (const engine of ['leaflet', 'maplibre']) {
      const file = `cham-diem-z13-${engine}.png`;
      await withEngine(browser, engine, async (page) => {
        await openAxisADvhc(page, engine, { chamDiem: true });
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        await page.screenshot({
          path: path.join(OUT, file),
          fullPage: false,
          clip: CROP_BADGE
        });
        report.shots.push({ file, engine, mode: 'cham-diem', clip: CROP_BADGE });
      });
    }

    for (const engine of ['leaflet', 'maplibre']) {
      const file = `dvhc-hover-${engine}.png`;
      await withEngine(browser, engine, async (page) => {
        await openAxisADvhc(page, engine, { chamDiem: false });
        await fitSame(page, engine, DVHC_BOUNDS);
        await waitIdle(page, engine);
        await hoverWard(page, engine, HOVER_WARD);
        await page.waitForTimeout(600);
        await page.screenshot({
          path: path.join(OUT, file),
          fullPage: false,
          clip: { x: 340, y: 140, width: 640, height: 480 }
        });
        report.shots.push({ file, engine, mode: 'hover', ward: HOVER_WARD.name });
      });
    }

    await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log('Xong →', OUT);
  } finally {
    await browser.close();
  }
}

run().catch((err) => { console.error(err); process.exit(1); });