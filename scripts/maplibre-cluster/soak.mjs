#!/usr/bin/env node
/**
 * Soak pan/zoom MapLibre 5 phút (trục D + pie) — heap phút 2→5 ≤ ~20%.
 *   SOAK_MS=300000 node scripts/maplibre-cluster/soak.mjs --base=http://127.0.0.1:8792
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const SOAK_MS = Math.max(10000, Number(process.env.SOAK_MS) || 300000);
const SAMPLE_MS = Math.max(5000, Number(process.env.SAMPLE_MS) || 30000);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/maplibre-cluster');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ROUTE = [
  { lng: 107.5905, lat: 16.4637, z: 9 },
  { lng: 107.5905, lat: 16.4637, z: 11 },
  { lng: 107.85, lat: 16.35, z: 12 },
  { lng: 108.0, lat: 16.25, z: 11 },
  { lng: 107.5905, lat: 16.4637, z: 14 },
  { lng: 107.5905, lat: 16.4637, z: 16 }
];

async function main() {
  await mkdir(OUT, { recursive: true });
  let pw;
  try { pw = require(path.join(root, 'node_modules/playwright-core')); }
  catch { pw = require('playwright-core'); }
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--js-flags=--expose-gc', '--use-gl=angle']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  await page.goto(`${BASE}/?engine=maplibre&_=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.body.classList.remove('intro-open', 'overview-open');
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  try {
    await page.evaluate(async () => {
      await window.__maplibreInfra?.iconsReady;
      await window.__maplibreInfra?.ready;
    });
  } catch { /* */ }
  await page.evaluate(async () => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'xahoi', openPanel: true, keepCamera: true }
    }));
    await window.__maplibreAxes?.syncAxisLayers?.('xahoi');
    for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
      const el = document.getElementById(`chk_${k}`);
      if (el && !el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    window.__maplibreAxes?.applyHtPointFilter?.();
    window.__maplibreHtPie?.refresh?.();
  });

  const samples = [];
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < SOAK_MS) {
    const step = ROUTE[i % ROUTE.length];
    await page.evaluate((s) => {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [s.lng, s.lat], zoom: s.z }); } catch { /* */ }
      try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
      try { if (typeof gc === 'function') gc(); } catch { /* */ }
    }, step);
    await page.waitForTimeout(Math.min(SAMPLE_MS, 8000));
    const heap = await page.evaluate(() => {
      const m = performance.memory;
      return m ? { used: m.usedJSHeapSize, total: m.totalJSHeapSize } : null;
    });
    const elapsed = Date.now() - t0;
    samples.push({ t: elapsed, heap });
    console.log('sample', Math.round(elapsed / 1000) + 's', heap?.used);
    i += 1;
  }

  const at = (ms) => {
    const hit = samples.filter((s) => s.t >= ms && s.heap?.used).sort((a, b) => a.t - b.t)[0];
    return hit?.heap?.used || null;
  };
  const h2 = at(120000);
  const h5 = at(Math.min(SOAK_MS - 1000, 300000));
  const growth = (h2 && h5) ? ((h5 - h2) / h2) * 100 : null;
  const report = {
    base: BASE,
    soakMs: SOAK_MS,
    samples: samples.length,
    heap2: h2,
    heap5: h5,
    growthPct2to5: growth == null ? null : Number(growth.toFixed(2)),
    ok: growth == null ? null : growth <= 20,
    at: new Date().toISOString()
  };
  await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (report.ok === false) process.exit(2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
