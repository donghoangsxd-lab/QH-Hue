#!/usr/bin/env node
/**
 * Evidence GT25 follow-up: sanbay icon, nhãn QL/ĐT, layer order bến xe/ga.
 * PORT=8787 node scripts/shot-gt25-followup.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright-core'); }
  catch {
    try { return require('playwright'); }
    catch (e) { throw new Error(`Cần playwright: ${e.message}`); }
  }
}
const { chromium } = loadPlaywright();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-followup');
const PORT = Number(process.env.PORT || 8787);
const BASE = `http://127.0.0.1:${PORT}`;

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1259/chrome-win64/chrome.exe'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
].filter(Boolean).find(p => p && fs.existsSync(p));

fs.mkdirSync(OUT, { recursive: true });

// Vùng QL49 + sân bay Phú Bài: 107.69E 16.40N
// Ga Huế: 107.573E 16.459N
// Trung tâm Huế QL1: 107.584E 16.455N
const FRAMES = [
  // QL49 + sân bay Phú Bài z12
  { id: 'ql49-sanbay-z12', center: [107.695, 16.396], zoom: 12 },
  // QL49 + sân bay Phú Bài z15
  { id: 'ql49-sanbay-z15', center: [107.699, 16.397], zoom: 15 },
  // Ga Huế z12
  { id: 'ga-hue-z12', center: [107.574, 16.459], zoom: 12 },
  // Ga Huế z15
  { id: 'ga-hue-z15', center: [107.574, 16.459], zoom: 15 },
  // QL1 trung tâm z12
  { id: 'ql1-z12', center: [107.584, 16.455], zoom: 12 },
];

async function setup(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch {}
    try { localStorage.setItem('qh_whats_new_seen', Date.now().toString()); } catch {}
  });
}

async function waitMapIdle(page) {
  await page.waitForFunction(
    () => {
      const m = window.__maplibreMap || (window.__maplibreBooted && window.maplibregl && document.querySelector('.maplibregl-canvas'));
      if (!m) return false;
      return true;
    },
    { timeout: 30000 }
  ).catch(() => {});
  await page.waitForTimeout(3000);
}

async function goTo(page, center, zoom) {
  await page.evaluate(([lng, lat, z]) => {
    const m = window.__maplibreMap;
    if (m) m.flyTo({ center: [lng, lat], zoom: z, duration: 0 });
  }, [...center, zoom]);
  await page.waitForTimeout(2000);
}

async function enableGt25(page) {
  await page.evaluate(() => {
    // Chuyển sang trục B, bật GT25
    const chk = document.getElementById('chk_gt25');
    if (chk && !chk.checked) {
      chk.click();
    }
    // Bật lớp hub
    const chkHub = document.querySelector('[data-gt25-canvas="hub"]');
    if (chkHub && !chkHub.checked) chkHub.click();
  });
  await page.waitForTimeout(2000);
}

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATHS,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  // Mở MapLibre engine
  await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await setup(page);
  await page.waitForTimeout(8000);
  await waitMapIdle(page);

  for (const frame of FRAMES) {
    await goTo(page, frame.center, frame.zoom);
    // Chụp ảnh nền (không GT)
    const beforePath = path.join(OUT, `before-${frame.id}.png`);
    await page.screenshot({ path: beforePath, fullPage: false });
    console.log('before:', frame.id);

    // Bật GT25
    await enableGt25(page);
    await goTo(page, frame.center, frame.zoom);

    const afterPath = path.join(OUT, `after-${frame.id}.png`);
    await page.screenshot({ path: afterPath, fullPage: false });
    console.log('after:', frame.id);
  }

  await browser.close();
  console.log('Done. Screenshots in', OUT);
}

run().catch((e) => { console.error(e); process.exit(1); });
