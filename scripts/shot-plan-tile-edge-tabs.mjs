#!/usr/bin/env node
/**
 * Chụp Phú Xuân z14/z16 × 4 tab quy hoạch (sau sửa mép tile).
 *   node scripts/shot-plan-tile-edge-tabs.mjs --base=http://127.0.0.1:8787 --phase=after
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.SHOT_BASE
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const PHASE = (process.argv.find((a) => a.startsWith('--phase='))?.slice(8) || 'after');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const PHU_XUAN = { lng: 107.5845, lat: 16.4678 };

const TABS = [
  { id: 'qhc25', level: 'qhc25' },
  { id: 'qhc10', level: 'qhc10' },
  { id: 'qhpk', level: 'qhpk' },
  { id: 'qhct', level: 'qhct' }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function selectLevel(page, level) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  await page.selectOption('#qhLevelSelect', level).catch(() => {});
  await page.evaluate(async (lv) => {
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, level);
  await page.waitForTimeout(3500);
}

async function flyIdle(page, z) {
  await page.evaluate(({ lng, lat, z: zoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map) throw new Error('no map');
    map.jumpTo({ center: [lng, lat], zoom });
  }, { ...PHU_XUAN, z });
  await page.waitForTimeout(600);
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 5000);
      map.once('idle', () => { clearTimeout(t); resolve(); });
    });
    try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 600));
  });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  // Before: tái dùng ảnh #327 còn khung trắng (QHPK) nếu có.
  if (PHASE === 'before' || PHASE === 'both') {
    const legacy = path.join(root, 'docs/screenshots/maplibre-road-tile-edge/before-maplibre-mid-full.png');
    if (fs.existsSync(legacy)) {
      await copyFile(legacy, path.join(OUT, 'tile-edge-qhpk-z14-before.png'));
    }
  }

  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(1200);

  const shots = [];
  for (const tab of TABS) {
    await selectLevel(page, tab.level);
    for (const z of [14, 16]) {
      await flyIdle(page, z);
      const name = `tile-edge-${tab.id}-z${z}-${PHASE === 'before' ? 'before' : 'after'}.png`;
      const full = path.join(OUT, name);
      await page.screenshot({ path: full, fullPage: false });
      shots.push({ tab: tab.id, z, path: full });
      console.log('shot', name);
    }
  }

  await writeFile(
    path.join(OUT, `tile-edge-shots-${PHASE}.json`),
    JSON.stringify({ base: BASE, phase: PHASE, at: new Date().toISOString(), shots }, null, 2)
  );
  await browser.close();
  console.log('shot-plan-tile-edge-tabs: ok', shots.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
