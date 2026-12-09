/**
 * Chụp MapLibre vs Leaflet z17 — các loại đất có pattern (đóng Giới thiệu).
 * Cắt phóng to vùng pattern để thấy nền trắng + hướng nét.
 *
 *   node artifacts/preview-gcs-direct.mjs 8792
 *   node artifacts/shot-maplibre-tt16-pattern.mjs http://127.0.0.1:8792
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../tests/parity/lib/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || 'http://127.0.0.1:8792').replace(/\/$/, '');
const outDir = path.join(root, 'docs', 'screenshots', 'maplibre-tt16');
fs.mkdirSync(outDir, { recursive: true });

/** Cùng khung z17 — ưu tiên vùng có hỗn hợp / ở / cây xanh / công cộng. */
const SPOTS = [
  { id: 'honhop', label: 'dat-hon-hop', lat: 16.4688, lng: 107.5848, z: 17, keys: ['C-HH', 'O-HH'] },
  { id: 'dat-o', label: 'dat-o', lat: 16.4625, lng: 107.5865, z: 17, keys: ['O-NO', 'C-DVO'] },
  { id: 'cay-xanh', label: 'cay-xanh', lat: 16.4655, lng: 107.5888, z: 17, keys: ['1-CV', 'C-CXDT', 'CX-HC'] },
  { id: 'cong-cong', label: 'dat-cong-cong', lat: 16.4632, lng: 107.5912, z: 17, keys: ['CC-DV', 'C-DVCC', 'CQ'] }
];

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.setAttribute('hidden', '');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.getElementById('maplibreProtoBar')?.remove();
  });
}

async function prepareQhpk(page, engine) {
  await page.goto(`${base}/?engine=${engine}&parity=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map'), null, { timeout: 60000 });
  }
  await closeIntro(page);
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    if (typeof window.__maplibreShowAxis === 'function') window.__maplibreShowAxis('quyhoach');
    else {
      document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
      document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click();
    }
  });
  await page.waitForTimeout(600);
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  // Opacity 100% để nền trắng hiện rõ khi soi hướng pattern (không đổi mặc định app).
  await page.evaluate(() => {
    const range = document.getElementById('lotOpacity');
    if (range) {
      range.value = '1';
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try {
      window.__maplibreProto?.paintInfo?.setOpacity?.(0.8);
    } catch { /* */ }
  });
  await page.waitForTimeout(1000);
}

async function jump(page, engine, spot) {
  if (engine === 'maplibre') {
    await page.evaluate(async ({ lat, lng, z }) => {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [lng, lat], zoom: z, pitch: 0, bearing: 0 });
      window.__maplibreProto.paintInfo?.enableSync?.();
      window.__maplibreProto.paintInfo?.resync?.();
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 4000);
      });
    }, spot);
  } else {
    await page.evaluate(async ({ lat, lng, z }) => {
      const m = window.__qhParityMap
        || (await import('./js/mapEngine.js').then((x) => x.map).catch(() => null));
      let planMap = null;
      try {
        const pm = await import('./js/planMap.js');
        planMap = pm.planMap;
        if (typeof pm.setViewMode === 'function') pm.setViewMode('QH');
      } catch { /* */ }
      const map = planMap || m;
      if (map?.setView) map.setView([lat, lng], z, { animate: false });
      await new Promise((r) => setTimeout(r, 2800));
    }, spot);
  }
  await page.waitForTimeout(800);
}

async function cropCenter(page, outPath, size = 280) {
  const box = await page.locator('#map').boundingBox();
  if (!box) {
    await page.screenshot({ path: outPath, fullPage: false });
    return;
  }
  const side = Math.min(size, Math.floor(box.width * 0.45), Math.floor(box.height * 0.45));
  const clip = {
    x: Math.round(box.x + (box.width - side) / 2),
    y: Math.round(box.y + (box.height - side) / 2),
    width: side,
    height: side
  };
  await page.screenshot({ path: outPath, clip });
}

const report = { base, generatedAt: new Date().toISOString(), shots: [] };
const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});

for (const engine of ['maplibre', 'leaflet']) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });
  await prepareQhpk(page, engine);
  for (const spot of SPOTS) {
    await jump(page, engine, spot);
    const full = path.join(outDir, `${engine}-${spot.label}-z17.png`);
    const crop = path.join(outDir, `${engine}-${spot.label}-z17-crop.png`);
    await page.screenshot({ path: full, fullPage: false });
    await cropCenter(page, crop, 300);
    report.shots.push(path.basename(full), path.basename(crop));
    console.log('shot', engine, spot.label);
  }
  if (engine === 'maplibre') {
    const axis = await page.evaluate(() => {
      window.__maplibreNeedViewportStats = true;
      window.__maplibreProto?.paintInfo?.resync?.();
      return window.__maplibreViewportSymbology?.keyAxis || null;
    });
    report.keyAxis = axis;
  }
  await page.close();
}

fs.writeFileSync(path.join(outDir, 'shot-report.json'), JSON.stringify(report, null, 2));
await browser.close();
console.log('done', report.shots.length, 'files →', outDir);
