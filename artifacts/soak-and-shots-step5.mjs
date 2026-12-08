/**
 * Chụp 5 panel MapLibre + Leaflet legend + soak 5 phút (ép GC).
 * UA Chrome thường (không HeadlessChrome) để /gcs/maplibre không 403.
 * node artifacts/soak-and-shots-step5.mjs [base]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { launchOpts, pageOpts } from './chrome-ua.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const outDir = path.resolve('docs/screenshots/maplibre-step5');
fs.mkdirSync(outDir, { recursive: true });

const SOAK_MS = Number(process.env.PARITY_SOAK_MS || 300000);
const LL = {
  z14: '16.4625,107.5865,14',
  z17: '16.4625,107.5865,17'
};

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => ({
    mode: window.__maplibreProto?.mode,
    paintMs: window.__maplibreMetrics?.afterLoad?.ms,
    rows: document.querySelectorAll('#maplibrePlanFilterList .project-row').length
  }));
  console.log('boot', info);
  return info;
}

async function waitIdle(page, ms = 5000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, timeout);
    });
  }, ms);
}

const browser = await chromium.launch(launchOpts());

// --- MapLibre shots ---
{
  const page = await browser.newPage(pageOpts());
  // Cold z14
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z14}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  const cold = await waitMap(page);
  await waitIdle(page, 6000);
  await page.screenshot({ path: path.join(outDir, 'maplibre-z14-solid.png'), fullPage: false });

  // Warm z14 (reload same)
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  const warm = await waitMap(page);
  console.log('paint cold/warm z14', cold.paintMs, warm.paintMs);

  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z17}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await waitMap(page);
  await waitIdle(page, 8000);
  await page.screenshot({ path: path.join(outDir, 'maplibre-z17-pattern.png'), fullPage: false });

  // Chú giải: ll khác z17 (zoom 12) + mở tab Chú giải — tránh trùng file z17
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=16.4625,107.5865,12`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await waitMap(page);
  await waitIdle(page, 4000);
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    document.getElementById('btnDockLegend')?.click();
    document.querySelector('#layerMain [data-main-tab="quyhoach"]')?.click();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, 'maplibre-legend.png'), fullPage: false });

  // Zoom vùng Panel B (lọc đồ án)
  const box = await page.evaluate(() => {
    const el = document.getElementById('maplibrePlanFilter') || document.getElementById('projectList');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, r.x - 8),
      y: Math.max(0, r.y - 8),
      width: Math.min(420, r.width + 16),
      height: Math.min(560, r.height + 16)
    };
  });
  if (box && box.width > 40 && box.height > 40) {
    await page.screenshot({
      path: path.join(outDir, 'maplibre-panel-b-filter.png'),
      clip: box
    });
    console.log('panel-b clip', box);
  }

  // Split
  await page.evaluate(() => document.getElementById('btnToggleCompare')?.click());
  await page.waitForFunction(() => !!window.__maplibreProto?.planMap, null, { timeout: 45000 });
  await page.evaluate(async () => {
    const st = window.__maplibreProto;
    try { st.paintInfo?.resync?.(); st.planPaintInfo?.resync?.(); } catch { /* */ }
    await new Promise((r) => {
      st.planMap.once('idle', r);
      setTimeout(r, 5000);
    });
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, 'maplibre-split.png'), fullPage: false });
  await page.evaluate(() => document.getElementById('btnToggleCompare')?.click());
  await page.close();
}

// --- Leaflet legend đối chiếu ---
{
  const page = await browser.newPage(pageOpts());
  await page.goto(`${base}/?parity=1&ll=${LL.z17}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#map.leaflet-container', { timeout: 60000 }).catch(() => {});
  await closeIntro(page);
  await page.waitForTimeout(4000);
  await page.evaluate(() => {
    document.getElementById('btnDockLegend')?.click();
    document.body.classList.remove('right-collapsed');
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, 'leaflet-legend.png'), fullPage: false });
  await page.close();
}

// --- Soak ---
{
  const page = await browser.newPage(pageOpts({ width: 1280, height: 800 }));
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z14}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  const mode = (await waitMap(page)).mode;
  await waitIdle(page, 5000);

  const samples = [];
  const t0 = Date.now();
  const waypoints = [
    { lng: 107.5865, lat: 16.4625, z: 14 },
    { lng: 107.575, lat: 16.455, z: 15 },
    { lng: 107.595, lat: 16.47, z: 16 },
    { lng: 107.58, lat: 16.465, z: 17 },
    { lng: 107.59, lat: 16.46, z: 13 }
  ];
  let i = 0;
  const markers = [120000, 180000, 240000, 300000];
  let nextMarker = 0;

  async function sampleHeap() {
    return page.evaluate(() => {
      try { if (typeof gc === 'function') gc(); } catch { /* */ }
      const m = performance.memory;
      return m ? { usedMB: +(m.usedJSHeapSize / 1048576).toFixed(2) } : null;
    });
  }

  while (Date.now() - t0 < SOAK_MS + 2000) {
    const w = waypoints[i % waypoints.length];
    i += 1;
    await page.evaluate(async (w) => {
      window.__maplibreProto.map.easeTo({ center: [w.lng, w.lat], zoom: w.z, duration: 700 });
      await new Promise((r) => setTimeout(r, 900));
    }, w);
    const elapsed = Date.now() - t0;
    if (nextMarker < markers.length && elapsed >= markers[nextMarker]) {
      const heap = await sampleHeap();
      samples.push({ t: elapsed, heap, gc: true, label: `min${Math.round(markers[nextMarker] / 60000)}` });
      console.log('soak sample', samples[samples.length - 1]);
      nextMarker += 1;
    }
    await page.waitForTimeout(1200);
  }

  const around2 = samples.find((s) => s.label === 'min2') || samples[0];
  const last = samples.find((s) => s.label === 'min5') || samples[samples.length - 1];
  const a = around2?.heap?.usedMB;
  const b = last?.heap?.usedMB;
  const growthPct = Number.isFinite(a) && Number.isFinite(b) && a > 0
    ? +(((b - a) / a) * 100).toFixed(2)
    : null;
  const report = {
    mode,
    soakMs: SOAK_MS,
    samples,
    heapAround2min: a,
    heapLast: b,
    growthMin2to5Pct: growthPct,
    ok: growthPct == null || growthPct <= 20,
    note: 'Heap sau gc(); UA Chrome thường; /gcs/maplibre'
  };
  fs.writeFileSync(path.join(outDir, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log('SOAK', report);
  await page.close();
}

await browser.close();
console.log('shots →', outDir);
