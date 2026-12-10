#!/usr/bin/env node
/**
 * Soak 4 phút pan/zoom lần lượt 4 tab quy hoạch — heap + max idle sync.
 *
 *   SOAK_MS=240000 node scripts/soak-plan-tile-edge-tabs.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.SOAK_BASE
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const SOAK_MS = Math.max(60000, Number(process.env.SOAK_MS) || 240000);
const SAMPLE_MS = Math.max(4000, Number(process.env.SAMPLE_MS) || 8000);
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');

const LEVELS = ['qhc25', 'qhc10', 'qhpk', 'qhct'];
const ROUTE = [
  { lng: 107.5845, lat: 16.4678, z: 12 },
  { lng: 107.5860, lat: 16.4690, z: 13.5 },
  { lng: 107.5825, lat: 16.4665, z: 14.5 },
  { lng: 107.5855, lat: 16.4685, z: 15.5 },
  { lng: 107.5835, lat: 16.4672, z: 16.5 },
  { lng: 107.5848, lat: 16.4688, z: 17.2 },
  { lng: 107.5830, lat: 16.4668, z: 14 },
  { lng: 107.5870, lat: 16.4655, z: 15 },
  { lng: 107.5815, lat: 16.4695, z: 16 },
  { lng: 107.5845, lat: 16.4678, z: 13 }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function heap(page) {
  return page.evaluate(() => {
    try { if (typeof gc === 'function') gc(); } catch { /* */ }
    const m = performance.memory;
    return m ? {
      usedMB: Math.round((m.usedJSHeapSize / 1048576) * 10) / 10,
      totalMB: Math.round((m.totalJSHeapSize / 1048576) * 10) / 10
    } : null;
  });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--js-flags=--expose-gc', '--use-gl=angle']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err?.message || err)));

  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.body.classList.remove('intro-open', 'overview-open');
  });
  await page.waitForTimeout(1500);

  const t0 = Date.now();
  const samples = [];
  let routeIdx = 0;
  let levelIdx = 0;
  const heapStart = await heap(page);

  while (Date.now() - t0 < SOAK_MS) {
    const level = LEVELS[levelIdx % LEVELS.length];
    levelIdx += 1;
    await page.evaluate(async (lv) => {
      const sel = document.getElementById('qhLevelSelect');
      if (sel && sel.value !== lv) {
        sel.value = lv;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
    }, level);
    await page.waitForTimeout(400);

    const pt = ROUTE[routeIdx % ROUTE.length];
    routeIdx += 1;
    await page.evaluate((p) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.easeTo({ center: [p.lng, p.lat], zoom: p.z, duration: 900 });
    }, pt);
    await page.waitForTimeout(SAMPLE_MS);

    const snap = await page.evaluate((lv) => {
      const sync = window.__maplibrePlanSync || {};
      const h = performance.memory
        ? Math.round((performance.memory.usedJSHeapSize / 1048576) * 10) / 10
        : null;
      return {
        t: Date.now(),
        level: lv,
        zoom: window.__maplibreProto?.map?.getZoom?.(),
        heapMB: h,
        syncMaxMs: sync.maxMs ?? null,
        syncAvgMs: sync.avgMs ?? null,
        syncLastMs: sync.lastMs ?? null,
        syncN: sync.n ?? 0
      };
    }, level);
    samples.push(snap);
    console.log(
      `t=${Math.round((Date.now() - t0) / 1000)}s ${level} z=${snap.zoom?.toFixed?.(1)} `
      + `heap=${snap.heapMB} syncMax=${snap.syncMaxMs}`
    );
  }

  const heapEnd = await heap(page);
  const syncMax = Math.max(0, ...samples.map((s) => s.syncMaxMs || 0));
  const syncAvg = samples.length
    ? Math.round((samples.reduce((a, s) => a + (s.syncAvgMs || 0), 0) / samples.length) * 100) / 100
    : 0;
  const report = {
    base: BASE,
    soakMs: SOAK_MS,
    at: new Date().toISOString(),
    heapStart,
    heapEnd,
    syncMaxMs: syncMax,
    syncAvgMs: syncAvg,
    samples,
    consoleErrors: consoleErrors.slice(0, 40)
  };
  const outPath = path.join(OUT, 'tile-edge-soak.json');
  await writeFile(outPath, JSON.stringify(report, null, 2));
  console.log('wrote', outPath);
  console.log(JSON.stringify({
    heapStartMB: heapStart?.usedMB,
    heapEndMB: heapEnd?.usedMB,
    syncMaxMs: syncMax,
    syncAvgMs: syncAvg,
    errors: consoleErrors.length
  }, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
