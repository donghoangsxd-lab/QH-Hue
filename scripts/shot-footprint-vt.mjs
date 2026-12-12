/**
 * Footprint VT evidence: screenshots + 3-min soak + metrics.
 *   BASE_URL=http://127.0.0.1:8787 node scripts/shot-footprint-vt.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs/screenshots/footprint-vt');
fs.mkdirSync(outDir, { recursive: true });

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const REPORT_PATH = path.join(outDir, 'report.json');

/** Trung tâm Kinh thành Huế */
const HUE_CENTER = { lng: 107.5955, lat: 16.4642 };
/** Nhà/cụm lớn (khu nội viên phía Tây Kinh thành) — kiểm mép tile */
const BIG_LOT = { lng: 107.5874, lat: 16.4688 };

async function loadChromium() {
  const local = process.env.LOCALAPPDATA || '';
  const chrome = [
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win', 'chrome.exe')
  ].find((p) => p && fs.existsSync(p));
  let mod;
  try {
    mod = await import('playwright-core');
  } catch {
    const prefix = path.join(root, '.pw-shot');
    const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
    if (!fs.existsSync(candidate)) {
      spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
        cwd: root, stdio: 'ignore'
      });
    }
    mod = await import(pathToFileURL(candidate).href);
  }
  const chromium = mod.chromium || mod.default?.chromium;
  return { chromium, chrome };
}

async function bootGba(page) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(
    () => window.__maplibreAxes?.bootSyncPending === false && !!window.__maplibreProto?.map,
    null,
    { timeout: 120000 }
  );
  await page.evaluate(() => {
    const m = window.__maplibreProto.map;
    for (const L of m.getStyle().layers) {
      if (L.id.startsWith('base-gba')) continue;
      if (L.id.startsWith('qhc') || L.id.startsWith('qhpk') || L.id.startsWith('qhct')
        || L.id.startsWith('infra-') || L.id.startsWith('gt25-') || L.id.startsWith('cadastre')) {
        try { m.setLayoutProperty(L.id, 'visibility', 'none'); } catch { /* */ }
      }
    }
    const gba = document.getElementById('chk_gba');
    if (gba && !gba.checked) {
      gba.checked = true;
      gba.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
}

async function jump(page, lng, lat, z) {
  await page.evaluate(({ lng, lat, z }) => {
    window.__maplibreProto.map.jumpTo({ center: [lng, lat], zoom: z });
  }, { lng, lat, z });
  await page.waitForFunction(
    () => {
      const m = window.__maplibreProto?.map;
      if (!m) return false;
      try {
        return m.queryRenderedFeatures({ layers: ['base-gba-fill'] }).length > 0;
      } catch {
        return false;
      }
    },
    null,
    { timeout: 90000 }
  );
  await page.waitForTimeout(800);
}

async function countFeats(page) {
  return page.evaluate(() => {
    const m = window.__maplibreProto?.map;
    if (!m) return -1;
    try {
      return m.queryRenderedFeatures({ layers: ['base-gba-fill'] }).length;
    } catch {
      return -1;
    }
  });
}

async function measureFirstPaint(page) {
  await page.evaluate(() => {
    window.__gbaFpStart = performance.now();
    const gba = document.getElementById('chk_gba');
    if (gba) { gba.checked = false; gba.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(500);
  const t0 = Date.now();
  await page.evaluate(() => {
    const gba = document.getElementById('chk_gba');
    if (gba) { gba.checked = true; gba.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForFunction(
    () => {
      const m = window.__maplibreProto?.map;
      if (!m) return false;
      try {
        const n = m.queryRenderedFeatures({ layers: ['base-gba-fill'] }).length;
        if (n > 0) {
          window.__gbaFirstPaintMs = performance.now() - (window.__gbaFpStart || 0);
          return true;
        }
      } catch { /* */ }
      return false;
    },
    null,
    { timeout: 120000 }
  );
  const ms = await page.evaluate(() => window.__gbaFirstPaintMs || -1);
  return { ms, wallMs: Date.now() - t0 };
}

async function soak(page, seconds) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  const heapStart = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const tEnd = Date.now() + seconds * 1000;
  let steps = 0;
  while (Date.now() < tEnd) {
    await page.evaluate(() => {
      const m = window.__maplibreProto.map;
      const c = m.getCenter();
      const z = m.getZoom();
      const dx = (Math.random() - 0.5) * 0.012;
      const dy = (Math.random() - 0.5) * 0.008;
      const nz = Math.min(17.5, Math.max(13, z + (Math.random() - 0.5) * 1.2));
      m.easeTo({ center: [c.lng + dx, c.lat + dy], zoom: nz, duration: 400 });
    });
    await page.waitForTimeout(450);
    steps += 1;
  }
  await page.waitForTimeout(2000);
  const heapEnd = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  return { heapStart, heapEnd, steps, errors };
}

const { chromium, chrome } = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome,
  args: ['--no-sandbox', '--enable-precise-memory-info']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

const report = {
  base: BASE,
  at: new Date().toISOString(),
  beforeVt: { source: 'PR2969ba2d setData path', z15Feats: 6686, z16Feats: 3464, setDataIdle30s: 0 },
  afterVt: {},
  soak: {}
};

await bootGba(page);

for (const z of [15, 16]) {
  await jump(page, HUE_CENTER.lng, HUE_CENTER.lat, z);
  const feats = await countFeats(page);
  report.afterVt[`z${z}`] = { center: HUE_CENTER, feats };
  await page.screenshot({ path: path.join(outDir, `maplibre-hue-z${z}.png`) });
}

const fp15 = await measureFirstPaint(page);
await jump(page, HUE_CENTER.lng, HUE_CENTER.lat, 15);
report.afterVt.firstPaintZ15Ms = fp15.ms;

await jump(page, HUE_CENTER.lng, HUE_CENTER.lat, 16);
const fp16 = await measureFirstPaint(page);
report.afterVt.firstPaintZ16Ms = fp16.ms;

for (const z of [14, 15, 16, 17]) {
  await jump(page, BIG_LOT.lng, BIG_LOT.lat, z);
  const vp = page.viewportSize();
  const clip = { x: Math.floor(vp.width / 2 - 280), y: Math.floor(vp.height / 2 - 280), width: 560, height: 560 };
  await page.screenshot({ path: path.join(outDir, `biglot-tileedge-z${z}.png`), clip });
}

report.soak = await soak(page, 180);
report.afterVt.setDataCount = await page.evaluate(() => window.__gbaSetDataCount ?? 0);

fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

await browser.close();