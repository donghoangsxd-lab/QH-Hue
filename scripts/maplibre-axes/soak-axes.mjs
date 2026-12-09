#!/usr/bin/env node
/** Soak 5 phút pan/zoom MapLibre — heap phút 2→5 ≤ 20%. UA Chrome thường. */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8795').replace(/\/$/, '');
const SOAK_MS = Number(process.env.SOAK_MS || 300000);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OUT = path.join(root, 'docs/screenshots/maplibre-axes');

const pw = require(path.join(root, 'node_modules/playwright-core'));
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const context = await browser.newContext({
  viewport: { width: 1400, height: 900 },
  userAgent: UA
});
await context.tracing.start({ screenshots: false, snapshots: false }).catch(() => {});
const page = await context.newPage();
await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
await page.waitForTimeout(1500);
const paintMs = await page.evaluate(() => window.__maplibreMetrics?.afterLoad?.ms ?? null);

await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});

const samples = await page.evaluate(async ({ soakMs }) => {
  const map = window.__maplibreProto.map;
  const pts = [
    [107.5905, 16.4637],
    [107.8760, 16.2680],
    [108.0150, 16.3300],
    [107.8680, 16.2750],
    [107.5800, 16.4550]
  ];
  const out = [];
  const t0 = performance.now();
  let i = 0;
  const sample = () => {
    const heap = performance.memory?.usedJSHeapSize ?? null;
    out.push({ t: performance.now() - t0, heap });
  };
  sample();
  while (performance.now() - t0 < soakMs) {
    const [lng, lat] = pts[i % pts.length];
    const z = 13 + (i % 3);
    map.easeTo({ center: [lng, lat], zoom: z, duration: 800 });
    await new Promise((r) => setTimeout(r, 1200));
    sample();
    i += 1;
  }
  return out;
}, { soakMs: SOAK_MS });

function growth(samples) {
  const m2 = samples.find((s) => s.t >= 120000) || samples[Math.floor(samples.length * 0.4)];
  const m5 = samples[samples.length - 1];
  if (!m2?.heap || !m5?.heap) return { growthPct: null, m2, m5 };
  return {
    growthPct: Math.round(((m5.heap - m2.heap) / m2.heap) * 1000) / 10,
    m2,
    m5
  };
}

const g = growth(samples);
await mkdir(OUT, { recursive: true });
const report = { base: BASE, soakMs: SOAK_MS, paintMs, samples, ...g, at: new Date().toISOString() };
await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exit(g.growthPct != null && g.growthPct > 20 ? 2 : 0);
