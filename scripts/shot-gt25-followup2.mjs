#!/usr/bin/env node
/**
 * Chụp ảnh xác nhận GT25 follow-up: icon sân bay, ga trên đường, nhãn QL49, khóa click lô.
 * Dùng lại helpers từ shot-gt25-clip.mjs (waitEngineReady, jumpTo, enableGt25...).
 *
 *   PORT=8787 node scripts/shot-gt25-followup2.mjs
 *   OUT=docs/screenshots/gt25-followup node scripts/shot-gt25-followup2.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright-core'); }
  catch {
    try { return require('playwright'); }
    catch (e) { throw new Error(`Cần playwright-core hoặc playwright: ${e.message}`); }
  }
}
const { chromium } = loadPlaywright();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-followup');
const PORT = Number(process.env.PORT || 8787);
const BASE = (process.env.SHOT_BASE || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || (fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'))
    ? path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
    : undefined);

fs.mkdirSync(OUT, { recursive: true });
console.log('OUT', OUT);
console.log('BASE', BASE);
console.log('CHROME', CHROME || '(bundled)');

// ---------------------------------------------------------------------------
// Helpers (lấy từ shot-gt25-clip.mjs, không import để script standalone)
// ---------------------------------------------------------------------------

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.querySelector('#btnCloseIntro, .intro-close')?.click();
    document.querySelectorAll('.intro-panel, #introPanel').forEach((el) => {
      el.hidden = true; el.style.display = 'none';
    });
  }).catch(() => {});
}

async function waitEngineReady(page) {
  // Chờ MapLibre axes boot xong
  await page.waitForFunction(() => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    const axes = window.__maplibreAxes;
    return !!(m && typeof m.jumpTo === 'function' && axes?.applyLevelToGl && axes.bootSyncPending === false);
  }, null, { timeout: 180000 });
  await closeIntro(page);
  await page.waitForTimeout(1500);
}

async function jumpTo(page, center, zoom) {
  await page.evaluate(({ c, z }) => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    if (!m) return;
    try { m.stop?.(); } catch { /* */ }
    m.__shotWant = { c, z };
    if (!m.__shotLock) {
      m.__shotLock = true;
      const guard = () => {
        const want = m.__shotWant;
        if (!want) return;
        const cur = m.getZoom?.();
        const cc = m.getCenter?.();
        if (!cur || !cc) return;
        if (Math.abs(cur - want.z) > 0.05
          || Math.abs(cc.lng - want.c[0]) > 0.0005
          || Math.abs(cc.lat - want.c[1]) > 0.0005) {
          m.jumpTo({ center: want.c, zoom: want.z });
        }
      };
      m.on('moveend', guard);
    }
    m.jumpTo({ center: c, zoom: z });
    m.setZoom?.(z);
    m.setCenter?.(c);
    m.resize?.();
  }, { c: center, z: zoom });

  await page.waitForTimeout(500);
  for (let i = 0; i < 6; i++) {
    const ok = await page.evaluate(({ c, z }) => {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m) return false;
      const cur = m.getZoom?.();
      const cc = m.getCenter?.();
      if (!cur || !cc) return false;
      if (Math.abs(cur - z) <= 0.08 && Math.abs(cc.lng - c[0]) <= 0.001 && Math.abs(cc.lat - c[1]) <= 0.001) return true;
      m.jumpTo({ center: c, zoom: z });
      m.setZoom?.(z);
      m.setCenter?.(c);
      return false;
    }, { c: center, z: zoom });
    if (ok) break;
    await page.waitForTimeout(500);
  }
  // Chờ idle
  await page.evaluate(() => new Promise((resolve) => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    if (!m) return resolve();
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(); };
    const t = setTimeout(finish, 5000);
    try { m.once('idle', () => { clearTimeout(t); finish(); }); }
    catch { clearTimeout(t); finish(); }
  }));
  await page.waitForTimeout(400);
}

async function setLevel(page, level) {
  await page.evaluate(async (lv) => {
    document.querySelector('[data-main-tab="quyhoach"]')?.click();
    try {
      const ml = await import('/js/mapLevel.js');
      if (typeof ml.setLevel === 'function') ml.setLevel(lv, { keepView: true });
    } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = lv; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    try { window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, level);
  await page.waitForTimeout(2500);
}

async function enableGt25Roads(page) {
  await page.evaluate(async () => {
    // Bật trục GT25 (QHC 1/25.000)
    const chk = document.getElementById('chk_gt25');
    if (chk) { chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true })); }
    document.querySelectorAll('[data-gt25-canvas]').forEach((el) => {
      el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // Đảm bảo road layers visible
    try { await window.__maplibreQhcRoads?.refreshGt25?.(); } catch { /* */ }
    try { await window.__maplibreAxes?.ensureQhc25Vision?.(false); } catch { /* */ }
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    for (const id of ['qhc-roads-25-stroke', 'qhc-roads-25-casing', 'qhc-roads-25-shield',
      'qhc-roads-25-hub-symbol', 'qhc-roads-25-bridge', 'qhc-roads-25-water']) {
      if (m?.getLayer?.(id)) {
        try { m.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
      }
    }
  });
  await page.waitForTimeout(3000);
}

// Crop một vùng từ PNG (top/left/width/height tính theo px)
function cropPng(srcPath, destPath, left, top, width, height) {
  const buf = fs.readFileSync(srcPath);
  const src = PNG.sync.read(buf);
  const L = Math.max(0, left);
  const T = Math.max(0, top);
  const W = Math.min(width, src.width - L);
  const H = Math.min(height, src.height - T);
  const out = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const si = ((T + y) * src.width + (L + x)) << 2;
      const di = (y * W + x) << 2;
      out.data[di] = src.data[si];
      out.data[di + 1] = src.data[si + 1];
      out.data[di + 2] = src.data[si + 2];
      out.data[di + 3] = src.data[si + 3];
    }
  }
  fs.writeFileSync(destPath, PNG.sync.write(out));
  return { width: W, height: H };
}

// Ghép nhiều ảnh PNG thành 1 hàng ngang (compare strip)
function hstackPngs(srcPaths, destPath, gap = 8, bgR = 40, bgG = 40, bgB = 40) {
  const pngs = srcPaths.map((p) => {
    const buf = fs.readFileSync(p);
    return PNG.sync.read(buf);
  });
  const H = Math.max(...pngs.map((p) => p.height));
  const W = pngs.reduce((acc, p, i) => acc + p.width + (i > 0 ? gap : 0), 0);
  const out = new PNG({ width: W, height: H });
  // Nền tối
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = bgR; out.data[i + 1] = bgG; out.data[i + 2] = bgB; out.data[i + 3] = 255;
  }
  let xOff = 0;
  for (const p of pngs) {
    const yOff = Math.floor((H - p.height) / 2);
    for (let y = 0; y < p.height; y++) {
      for (let x = 0; x < p.width; x++) {
        const si = (y * p.width + x) << 2;
        const di = ((yOff + y) * W + (xOff + x)) << 2;
        out.data[di] = p.data[si];
        out.data[di + 1] = p.data[si + 1];
        out.data[di + 2] = p.data[si + 2];
        out.data[di + 3] = p.data[si + 3];
      }
    }
    xOff += p.width + gap;
  }
  fs.writeFileSync(destPath, PNG.sync.write(out));
  return { width: W, height: H };
}

// Ghép 2 hàng (trên/dưới)
function vstackPngs(srcPaths, destPath, gap = 8, bgR = 40, bgG = 40, bgB = 40) {
  const pngs = srcPaths.map((p) => {
    const buf = fs.readFileSync(p);
    return PNG.sync.read(buf);
  });
  const W = Math.max(...pngs.map((p) => p.width));
  const H = pngs.reduce((acc, p, i) => acc + p.height + (i > 0 ? gap : 0), 0);
  const out = new PNG({ width: W, height: H });
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = bgR; out.data[i + 1] = bgG; out.data[i + 2] = bgB; out.data[i + 3] = 255;
  }
  let yOff = 0;
  for (const p of pngs) {
    const xOff = Math.floor((W - p.width) / 2);
    for (let y = 0; y < p.height; y++) {
      for (let x = 0; x < p.width; x++) {
        const si = (y * p.width + x) << 2;
        const di = ((yOff + y) * W + (xOff + x)) << 2;
        out.data[di] = p.data[si];
        out.data[di + 1] = p.data[si + 1];
        out.data[di + 2] = p.data[si + 2];
        out.data[di + 3] = p.data[si + 3];
      }
    }
    yOff += p.height + gap;
  }
  fs.writeFileSync(destPath, PNG.sync.write(out));
  return { width: W, height: H };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME || undefined,
  args: ['--use-gl=angle', '--js-flags=--expose-gc', '--no-sandbox']
});

let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = `${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`;
  console.log('goto', url);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitEngineReady(page);

  // Đặt cấp QHC 1/25.000 và bật GT25
  await setLevel(page, 'qhc25');
  await enableGt25Roads(page);

  // -------------------------------------------------------------------------
  // Frame 1: Sân bay Phú Bài z14 — icon máy bay cất cánh
  //   Tọa độ: 16.400°N, 107.703°E
  // -------------------------------------------------------------------------
  console.log('--- 1. Sân bay Phú Bài z14 ---');
  await jumpTo(page, [107.703, 16.400], 14);
  const shotSanbay = path.join(OUT, 'sanbay-phubai-z14.png');
  await page.screenshot({ path: shotSanbay, fullPage: false, type: 'png' });
  console.log('  saved', shotSanbay);

  // -------------------------------------------------------------------------
  // Frame 2: Ga Huế z15 — icon ga nằm trên đường
  //   Tọa độ ga: 16.467°N, 107.598°E
  // -------------------------------------------------------------------------
  console.log('--- 2. Ga Huế z15 ---');
  await jumpTo(page, [107.598, 16.467], 15);
  const shotGa = path.join(OUT, 'ga-hue-z15.png');
  await page.screenshot({ path: shotGa, fullPage: false, type: 'png' });
  console.log('  saved', shotGa);

  // -------------------------------------------------------------------------
  // Frame 3: QL49 z12 — thấy nhãn QL49 lặp lại
  //   QL49 chạy từ Huế (107.59°E) tây sang A Lưới; tâm ~107.52°E, 16.44°N
  // -------------------------------------------------------------------------
  console.log('--- 3. QL49 z12 ---');
  await jumpTo(page, [107.52, 16.44], 12);
  const shotQL49z12 = path.join(OUT, 'ql49-z12.png');
  await page.screenshot({ path: shotQL49z12, fullPage: false, type: 'png' });
  console.log('  saved', shotQL49z12);

  // -------------------------------------------------------------------------
  // Frame 4: QL49 z13 — nhãn rõ hơn
  // -------------------------------------------------------------------------
  console.log('--- 4. QL49 z13 ---');
  await jumpTo(page, [107.52, 16.44], 13);
  const shotQL49z13 = path.join(OUT, 'ql49-z13.png');
  await page.screenshot({ path: shotQL49z13, fullPage: false, type: 'png' });
  console.log('  saved', shotQL49z13);

  // -------------------------------------------------------------------------
  // Frame 5: Click lô nền khi GT đang bật → không highlight
  //   Dùng vùng có lô QHPK dày, GT25 đang bật. Zoom 14 khu Kinh thành.
  // -------------------------------------------------------------------------
  console.log('--- 5. Click lô nền khi GT bật ---');
  await jumpTo(page, [107.577, 16.470], 14);
  // Chờ idle trước khi click
  await page.waitForTimeout(1000);
  // Click vào canvas (giữa viewport)
  await page.mouse.click(720, 450);
  await page.waitForTimeout(1500);
  const shotNoHighlight = path.join(OUT, 'no-highlight-gt-on.png');
  await page.screenshot({ path: shotNoHighlight, fullPage: false, type: 'png' });
  console.log('  saved', shotNoHighlight);

  // -------------------------------------------------------------------------
  // Crop cận — cắt vùng trung tâm để xem chi tiết icon/nhãn
  // -------------------------------------------------------------------------
  console.log('--- Cắt cận ---');
  // Viewport 1440×900: crop vùng giữa 500×500 (xem icon rõ)
  const cx = 1440 / 2 - 250, cy = 900 / 2 - 250;

  const cropSanbay = path.join(OUT, 'crop-sanbay.png');
  cropPng(shotSanbay, cropSanbay, cx, cy, 500, 500);

  const cropGa = path.join(OUT, 'crop-ga.png');
  cropPng(shotGa, cropGa, cx, cy, 500, 500);

  const cropQL49z12 = path.join(OUT, 'crop-ql49-z12.png');
  cropPng(shotQL49z12, cropQL49z12, cx, cy, 500, 500);

  const cropQL49z13 = path.join(OUT, 'crop-ql49-z13.png');
  cropPng(shotQL49z13, cropQL49z13, cx, cy, 500, 500);

  const cropNoHL = path.join(OUT, 'crop-no-highlight.png');
  cropPng(shotNoHighlight, cropNoHL, cx, cy, 500, 500);

  console.log('  crops done');

  // -------------------------------------------------------------------------
  // compare.png: hàng trên [sanbay, ga, ql49-z12], hàng dưới [ql49-z13, no-highlight]
  // -------------------------------------------------------------------------
  console.log('--- compare.png ---');
  const rowTop = path.join(OUT, '_row-top.png');
  const rowBot = path.join(OUT, '_row-bot.png');
  hstackPngs([cropSanbay, cropGa, cropQL49z12], rowTop, 10);
  hstackPngs([cropQL49z13, cropNoHL], rowBot, 10);
  const comparePath = path.join(OUT, 'compare.png');
  vstackPngs([rowTop, rowBot], comparePath, 10);
  // Riêng tmp rows
  try { fs.unlinkSync(rowTop); fs.unlinkSync(rowBot); } catch { /* */ }
  console.log('  compare.png saved', comparePath);

  console.log('\n=== DONE ===');
  const files = fs.readdirSync(OUT).filter((f) => f.endsWith('.png'));
  for (const f of files) {
    const sz = fs.statSync(path.join(OUT, f)).size;
    console.log(`  ${f} (${Math.round(sz / 1024)} KB)`);
  }
} finally {
  try { await page?.close(); } catch { /* */ }
  await browser.close();
}
