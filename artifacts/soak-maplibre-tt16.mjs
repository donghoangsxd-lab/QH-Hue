/**
 * Soak pan/zoom 5 phút MapLibre — heap phút 2→5 ≤ 20%.
 * UA Chrome thường. expose-gc.
 *
 *   node artifacts/preview-gcs-direct.mjs 8792
 *   node artifacts/soak-maplibre-tt16.mjs http://127.0.0.1:8792
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../tests/parity/lib/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || 'http://127.0.0.1:8792').replace(/\/$/, '');
const outDir = path.join(root, 'docs', 'screenshots', 'maplibre-tt16');
fs.mkdirSync(outDir, { recursive: true });
const SOAK_MS = Number(process.env.SOAK_MS || 300000);

const browser = await launchBrowser({
  exposeGc: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
});

await page.goto(`${base}/?engine=maplibre&parity=1&ll=16.4625,107.5865,15`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.evaluate(() => {
  if (typeof window.__maplibreShowAxis === 'function') window.__maplibreShowAxis('quyhoach');
  else document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
});
await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
await page.waitForTimeout(1500);
await page.evaluate(() => {
  window.__maplibreProto?.paintInfo?.enableSync?.();
  window.__maplibreProto?.paintInfo?.resync?.();
});

console.log('soak start', SOAK_MS);
const soak = await page.evaluate(async (ms) => {
  const map = window.__maplibreProto.map;
  const samples = [];
  const t0 = performance.now();
  const heap = () => performance.memory?.usedJSHeapSize || 0;
  if (typeof gc === 'function') try { gc(); } catch { /* */ }
  samples.push({ t: 0, heap: heap() });
  // Cùng lộ trình wiring-soak-shots (Huế trung tâm) — so sánh heap công bằng.
  const centers = [
    [107.5865, 16.4625],
    [107.60, 16.45],
    [107.57, 16.48],
    [107.59, 16.47]
  ];
  let i = 0;
  while (performance.now() - t0 < ms) {
    const c = centers[i % centers.length];
    const z = 13 + (i % 5);
    map.jumpTo({ center: c, zoom: z, pitch: i % 2 ? 40 : 0 });
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, 2000);
    });
    i += 1;
    const elapsed = performance.now() - t0;
    if (elapsed > samples[samples.length - 1].t + 28000) {
      if (typeof gc === 'function') try { gc(); } catch { /* */ }
      samples.push({ t: elapsed, heap: heap() });
    }
  }
  if (typeof gc === 'function') try { gc(); } catch { /* */ }
  samples.push({ t: performance.now() - t0, heap: heap() });
  const at = (min) => {
    const target = min * 60000;
    let best = samples[0];
    for (const s of samples) {
      if (Math.abs(s.t - target) < Math.abs(best.t - target)) best = s;
    }
    return best;
  };
  const m2 = at(2);
  const m5 = at(5);
  const growthPct = m2.heap ? ((m5.heap - m2.heap) / m2.heap) * 100 : null;
  return {
    samples: samples.map((s) => ({ t: Math.round(s.t), heapMb: Math.round(s.heap / 104857.6) / 10 })),
    growthPct,
    m2Mb: Math.round(m2.heap / 104857.6) / 10,
    m5Mb: Math.round(m5.heap / 104857.6) / 10
  };
}, SOAK_MS);

fs.writeFileSync(path.join(outDir, 'soak-report.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  base,
  soakMs: SOAK_MS,
  ...soak
}, null, 2));
console.log('soak growth min2→5 %', soak.growthPct, 'm2', soak.m2Mb, 'm5', soak.m5Mb);
await browser.close();
if (soak.growthPct != null && soak.growthPct > 20) {
  console.error('FAIL soak growth', soak.growthPct);
  process.exit(1);
}
console.log('soak ok');
