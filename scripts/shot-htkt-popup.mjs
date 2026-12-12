#!/usr/bin/env node
/**
 * Chụp popup điểm HTKT (BUS-086) trên Leaflet và MapLibre — đặt cạnh nhau thành compare.png.
 * Dùng page.route để inject code mới vào server hiện có (8787) — dữ liệu thật từ GCS.
 *
 * node scripts/shot-htkt-popup.mjs [--base=http://127.0.0.1:8787]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/htkt-popup');

/** BUS-086: điểm Trạm xe buýt dùng để kiểm (lat, lng theo sheet) */
const BUS_LAT = 16.460296;
const BUS_LNG = 107.599746;
const WAIT_DATA_MS = 90_000;

fs.mkdirSync(OUT, { recursive: true });

const pw = require(path.join(root, 'node_modules/playwright-core'));

/** Nội dung file mới trong worktree — inject qua page.route */
const NEW_FILES = {
  '/js/maplibre/infraPointPopup.js': fs.readFileSync(path.join(root, 'public/js/maplibre/infraPointPopup.js'), 'utf8'),
  '/js/maplibre/infra/index.js': fs.readFileSync(path.join(root, 'public/js/maplibre/infra/index.js'), 'utf8'),
  '/js/mapEngine.js': fs.readFileSync(path.join(root, 'public/js/mapEngine.js'), 'utf8'),
};
const NEW_CSS = {
  '/css/style.css': fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8'),
};

const PROD = 'https://qh-hue.donghoangsxd.workers.dev';

async function newPage(browser, engine) {
  const ctx = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();

  // Proxy /gcs/ và /api/ về production (8787 không có wrangler GCS proxy)
  await page.route('**/gcs/**', async (route) => {
    const u = route.request().url().replace(/^https?:\/\/[^/]+/, PROD);
    try {
      const r = await route.fetch({ url: u });
      route.fulfill({ response: r });
    } catch { route.abort(); }
  });
  await page.route('**/api/**', async (route) => {
    const u = route.request().url().replace(/^https?:\/\/[^/]+/, PROD);
    try {
      const r = await route.fetch({ url: u });
      route.fulfill({ response: r });
    } catch { route.abort(); }
  });

  // Inject CSS
  for (const [urlPath, content] of Object.entries(NEW_CSS)) {
    await page.route(`**${urlPath}*`, (route) => {
      route.fulfill({ status: 200, contentType: 'text/css', body: content });
    });
  }
  // Inject các file sửa vào server cũ (không cần server mới)
  for (const [urlPath, content] of Object.entries(NEW_FILES)) {
    await page.route(`**${urlPath}*`, (route) => {
      route.fulfill({ status: 200, contentType: 'application/javascript', body: content });
    });
  }
  // Với infraPointPopup.js, cũng bắt URL không có query param
  await page.route('**/maplibre/infraPointPopup.js', (route) => {
    route.fulfill({ status: 200, contentType: 'application/javascript', body: NEW_FILES['/js/maplibre/infraPointPopup.js'] });
  });

  await page.goto(`${BASE}/?engine=${engine}&intro=0`, { waitUntil: 'commit', timeout: 180_000 });

  // Dọn dẹp UI
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('intro-open', 'overview-open', 'right-collapsed');
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  }).catch(() => {});

  return page;
}

async function waitMap(page, engine) {
  if (engine === 'maplibre') {
    // Chờ __maplibreProto.map (set sớm trong boot.js) và maplibregl.Popup
    await page.waitForFunction(() =>
      !!window.__maplibreProto?.map && !!window.maplibregl?.Popup,
    null, { timeout: 180_000 });
    // Thêm delay để bản đồ ổn định
    await page.waitForTimeout(3_000);
  } else {
    await page.waitForFunction(() => typeof window.L !== 'undefined', null, { timeout: 120_000 });
    await page.waitForFunction(async () => {
      try {
        const { map } = await import('/js/mapEngine.js');
        return !!(map && typeof map.fitBounds === 'function');
      } catch { return false; }
    }, null, { timeout: 90_000 }).catch(() => {});
  }
  await page.waitForTimeout(2_000);
}

async function waitData(page) {
  await page.evaluate((ms) => new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    const ok = () => { clearTimeout(t); resolve(); };
    document.addEventListener('infra:ready', ok, { once: true });
    import('/js/state.js').then(({ state }) => {
      if ((state.rawDataList || []).length) ok();
    }).catch(() => {});
  }), WAIT_DATA_MS);
}

async function switchToAxisC(page, engine) {
  // Chuyển sang trục C (Hạ tầng kỹ thuật)
  for (let i = 0; i < 5; i++) {
    const active = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active).catch(() => '');
    if (active === 'hatang') break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.locator('#layerMagMenu [data-mag-go="hatang"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(1_000);
}

async function panToBus(page, engine) {
  // Pan tới BUS-086
  if (engine === 'maplibre') {
    await page.evaluate(({ lat, lng }) => {
      try {
        window.__maplibreAxes?.flyToVisibleGl?.(lat, lng, 15, { animate: false, duration: 0 });
      } catch { /* */ }
      const map = window.__maplibreProto?.map;
      if (map) map.flyTo({ center: [lng, lat], zoom: 16, animate: false, duration: 0 });
    }, { lat: BUS_LAT, lng: BUS_LNG });
    await page.waitForFunction(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return false;
      const c = map.getCenter();
      return Math.abs(c.lat - 16.460296) < 0.05 && Math.abs(c.lng - 107.599746) < 0.05;
    }, null, { timeout: 30_000 }).catch(() => {});
  } else {
    await page.evaluate(async ({ lat, lng }) => {
      const { map, flyToVisible } = await import('/js/mapEngine.js');
      if (typeof flyToVisible === 'function') {
        flyToVisible([lat, lng], 15, { animate: false, duration: 0 });
      } else if (map) {
        map.setView([lat, lng], 15);
      }
    }, { lat: BUS_LAT, lng: BUS_LNG }).catch(() => {});
  }
  await page.waitForTimeout(2_000);
}

async function openPopupLF(page) {
  // Tìm điểm BUS-086 từ rawDataList và gọi onPointClick
  const found = await page.evaluate(async ({ lat, lng }) => {
    const { state } = await import('/js/state.js');
    const { onPointClick } = await import('/js/mapEngine.js');
    const list = state.rawDataList || [];
    // Tìm theo ID trước, fallback theo toạ độ gần nhất
    let hit = list.find((p) => p.id === 'BUS-086');
    if (!hit) {
      let best = null, bestD = 1e9;
      for (const p of list) {
        if (p.type !== '13-BUS') continue;
        const d = (Number(p.lat) - lat) ** 2 + (Number(p.lng) - lng) ** 2;
        if (d < bestD) { bestD = d; best = p; }
      }
      hit = best;
    }
    if (!hit) return null;
    onPointClick(hit);
    return { id: hit.id, lat: hit.lat, lng: hit.lng, name: hit.name };
  }, { lat: BUS_LAT, lng: BUS_LNG });
  if (!found) throw new Error('LF: không tìm được điểm BUS-086 trong rawDataList');
  console.log('  LF click:', found.id, found.name);
  await page.waitForTimeout(2_500);
  await page.evaluate(() => {
    document.querySelector('.leaflet-popup.infra-popup')?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }).catch(() => {});
  await page.waitForTimeout(400);
  return found;
}

async function openPopupML(page) {
  // Tìm điểm BUS-086 từ rawDataList và gọi onPointClick (sẽ dùng ML popup)
  const found = await page.evaluate(async ({ lat, lng }) => {
    const { state } = await import('/js/state.js');
    const { onPointClick } = await import('/js/mapEngine.js');
    const list = state.rawDataList || [];
    let hit = list.find((p) => p.id === 'BUS-086');
    if (!hit) {
      let best = null, bestD = 1e9;
      for (const p of list) {
        if (p.type !== '13-BUS') continue;
        const d = (Number(p.lat) - lat) ** 2 + (Number(p.lng) - lng) ** 2;
        if (d < bestD) { bestD = d; best = p; }
      }
      hit = best;
    }
    if (!hit) return null;
    // Không truyền targetMap → onPointClick tự dùng map của Leaflet (null) → useMaplibreAnchoredInfraPopup trả true
    onPointClick(hit);
    return { id: hit.id, lat: hit.lat, lng: hit.lng, name: hit.name };
  }, { lat: BUS_LAT, lng: BUS_LNG });
  if (!found) throw new Error('ML: không tìm được điểm BUS-086 trong rawDataList');
  console.log('  ML click:', found.id, found.name);
  await page.waitForFunction(() => {
    const t = document.querySelector('.maplibregl-popup.maplibre-infra-popup .lp-title');
    return !!(t && t.textContent.trim().length > 2);
  }, null, { timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const pop = document.querySelector('.maplibregl-popup.maplibre-infra-popup')
      || document.querySelector('.leaflet-popup.infra-popup');
    pop?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }).catch(() => {});
  await page.waitForTimeout(400);
  return found;
}

async function shotPopupElement(page, engine) {
  if (engine === 'maplibre') {
    const loc = page.locator('.maplibregl-popup.maplibre-infra-popup').filter({
      has: page.locator('.lp-title'),
    }).last();
    await loc.waitFor({ state: 'visible', timeout: 15_000 });
    return loc.screenshot({ animations: 'disabled' });
  }
  const loc = page.locator('.leaflet-popup.infra-popup.dock-card, .leaflet-popup.infra-popup').first();
  await loc.waitFor({ state: 'visible', timeout: 15_000 });
  return loc.screenshot({ animations: 'disabled' });
}

async function stitchSideBySide(page, leftBuf, rightBuf, outPath) {
  // Dùng Canvas của Playwright để ghép 2 ảnh cạnh nhau
  const result = await page.evaluate(async ({ left, right }) => {
    // left/right là base64 PNG
    const loadImg = (b64) => new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.src = 'data:image/png;base64,' + b64;
    });
    const [imgL, imgR] = await Promise.all([loadImg(left), loadImg(right)]);
    const GAP = 16;
    const LABEL_H = 20;
    const W = imgL.width + GAP + imgR.width;
    const bodyH = Math.max(imgL.height, imgR.height);
    const H = LABEL_H + bodyH;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, W, H);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Leaflet', 4, 14);
    ctx.fillText('MapLibre', imgL.width + GAP + 4, 14);
    ctx.drawImage(imgL, 0, LABEL_H);
    ctx.drawImage(imgR, imgL.width + GAP, LABEL_H);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { left: leftBuf.toString('base64'), right: rightBuf.toString('base64') });
  fs.writeFileSync(outPath, Buffer.from(result, 'base64'));
}

console.log('BASE:', BASE);
const browser = await pw.chromium.launch({ headless: true });

let lfPopupBuf = null;
let mlPopupBuf = null;

// --- Leaflet ---
console.log('\n[LF] Mở popup...');
{
  const page = await newPage(browser, 'leaflet');
  await waitMap(page, 'leaflet');
  await waitData(page);
  await switchToAxisC(page, 'leaflet');
  await panToBus(page, 'leaflet');
  await openPopupLF(page);
  await page.screenshot({ path: path.join(OUT, 'lf-full.png') });
  try {
    lfPopupBuf = await shotPopupElement(page, 'leaflet');
    fs.writeFileSync(path.join(OUT, 'lf-popup.png'), lfPopupBuf);
    console.log('  LF popup element shot ok');
  } catch (err) {
    console.warn('  LF popup shot:', err.message);
    lfPopupBuf = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 400 } });
  }
  await page.close();
}

// --- MapLibre ---
console.log('\n[ML] Mở popup...');
{
  const page = await newPage(browser, 'maplibre');
  await waitMap(page, 'maplibre');
  await waitData(page);
  await switchToAxisC(page, 'maplibre');
  await panToBus(page, 'maplibre');
  await openPopupML(page);
  await page.screenshot({ path: path.join(OUT, 'ml-full.png') });
  try {
    mlPopupBuf = await shotPopupElement(page, 'maplibre');
    fs.writeFileSync(path.join(OUT, 'ml-popup.png'), mlPopupBuf);
    console.log('  ML popup element shot ok');
  } catch (err) {
    console.warn('  ML popup shot:', err.message);
    mlPopupBuf = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 400 } });
  }
  await page.close();
}

// --- Ghép compare ---
console.log('\nGhép compare.png...');
{
  const page = await browser.newPage({ viewport: { width: 100, height: 100 } });
  await page.goto('about:blank');
  await stitchSideBySide(page, lfPopupBuf, mlPopupBuf, path.join(OUT, 'compare.png'));
  await page.close();
}

await browser.close();
console.log('\nDone! Files:', OUT);
console.log('  compare.png  lf-popup.png  ml-popup.png  lf-full.png  ml-full.png');
