#!/usr/bin/env node
/**
 * Soak pan/zoom MapLibre trục B (QHPK + QHC10) ≥3 phút, báo heap.
 *   SOAK_MS=180000 node scripts/maplibre-plan-hotfix/soak.mjs --base=http://127.0.0.1:8791
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.SHOT_BASE
  || 'http://127.0.0.1:8791').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/maplibre-plan-hotfix');
const SOAK_MS = Math.max(60_000, Number(process.env.SOAK_MS) || 180_000);

const ROUTE = [
  { lng: 107.59, lat: 16.46, z: 12 },
  { lng: 107.70, lat: 16.35, z: 11 },
  { lng: 107.85, lat: 16.25, z: 12 },
  { lng: 107.72, lat: 16.18, z: 13 },
  { lng: 107.59, lat: 16.46, z: 14 },
  { lng: 107.545, lat: 16.47, z: 15.5 }
];

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);
const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--js-flags=--expose-gc']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreAxes, null, { timeout: 120000 });
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
await page.evaluate(async () => {
  await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhpk' });
});
await page.waitForTimeout(2000);

const samples = [];
const t0 = Date.now();
let i = 0;
while (Date.now() - t0 < SOAK_MS) {
  const step = ROUTE[i % ROUTE.length];
  i += 1;
  await page.evaluate(async (s) => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [s.lng, s.lat], zoom: s.z });
    if (s.z >= 14) {
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.('qhpk-kim-long-b479902d', true, {
        exclusive: false, zoom: false, level: 'qhpk'
      });
    }
    if (s.i % 4 === 0) {
      await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc10' });
    }
    await new Promise((r) => {
      const t = setTimeout(r, 2500);
      try { map.once('idle', () => { clearTimeout(t); r(); }); } catch { clearTimeout(t); r(); }
    });
  }, { ...step, i });
  const heap = await page.evaluate(() => {
    try { if (typeof gc === 'function') gc(); } catch { /* */ }
    const m = performance.memory;
    return m ? {
      usedMB: Math.round(m.usedJSHeapSize / 1048576),
      totalMB: Math.round(m.totalJSHeapSize / 1048576)
    } : null;
  });
  samples.push({ t: Date.now() - t0, ...step, heap });
  console.log('soak', samples.length, heap);
}

await mkdir(OUT, { recursive: true });
const mid = samples.filter((s) => s.t >= 60_000 && s.t <= 120_000);
const late = samples.filter((s) => s.t >= SOAK_MS - 60_000);
const avg = (arr) => {
  const v = arr.map((s) => s.heap?.usedMB).filter((n) => Number.isFinite(n));
  if (!v.length) return null;
  return Math.round(v.reduce((a, b) => a + b, 0) / v.length);
};
const heapMid = avg(mid);
const heapLate = avg(late);
const growth = (heapMid != null && heapLate != null && heapMid > 0)
  ? Number((((heapLate - heapMid) / heapMid) * 100).toFixed(2))
  : null;
const report = {
  base: BASE,
  soakMs: SOAK_MS,
  samples: samples.length,
  heapMidMB: heapMid,
  heapLateMB: heapLate,
  heapGrowthPct: growth,
  ok: growth == null || growth <= 20,
  route: ROUTE
};
await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
console.log('soak-report', report);
await browser.close();
if (growth != null && growth > 20) process.exitCode = 1;
