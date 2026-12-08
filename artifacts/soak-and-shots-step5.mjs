/**
 * Soak 5 phút (ép GC) + chụp STEP 5 với dữ liệu gộp /gcs/maplibre.
 * node artifacts/soak-and-shots-step5.mjs [base]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const chrome = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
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
    document.getElementById('btnOverviewClose')?.click();
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  await closeIntro(page);
  const mode = await page.evaluate(() => window.__maplibreProto?.mode || null);
  console.log('boot mode', mode);
  return mode;
}

async function waitIdle(page, ms = 6000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, timeout);
    });
  }, ms);
}

async function openSplitReady(page) {
  await page.evaluate(() => {
    document.getElementById('btnToggleCompare')?.click();
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.planMap, null, { timeout: 45000 });
  await page.evaluate(async () => {
    const pm = window.__maplibreProto.planMap;
    await new Promise((r) => {
      pm.once('idle', r);
      setTimeout(r, 8000);
    });
    try { window.__maplibreProto.planPaintInfo?.resync?.(); } catch { /* */ }
  });
  const n = await page.evaluate(() => {
    const pm = window.__maplibreProto?.planMap;
    return (pm?.getStyle()?.layers || []).filter((l) => String(l.id).startsWith('plan-')).length;
  });
  console.log('planMap plan-* layers', n);
  return n;
}

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: [
    '--use-gl=angle',
    '--ignore-gpu-blocklist',
    '--js-flags=--expose-gc'
  ]
});

// --- Screenshots MapLibre ---
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z14}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await waitMap(page);
  await waitIdle(page, 8000);
  await page.screenshot({ path: path.join(outDir, 'maplibre-z14-solid.png'), fullPage: false });

  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z17}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await waitMap(page);
  await waitIdle(page, 10000);
  await page.screenshot({ path: path.join(outDir, 'maplibre-z17-pattern.png'), fullPage: false });

  // Panel B + chú giải — trục quy hoạch đã mặc định trong shell MapLibre
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    document.getElementById('btnDockLegend')?.click();
    const tab = document.querySelector('#layerMain [data-main-tab="quyhoach"]');
    tab?.click();
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, 'maplibre-legend.png'), fullPage: false });

  const planN = await openSplitReady(page);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, 'maplibre-split.png'), fullPage: false });

  // Đóng → remove()
  await page.evaluate(() => document.getElementById('btnToggleCompare')?.click());
  await page.waitForTimeout(1000);
  const afterClose = await page.evaluate((n) => ({
    maps: document.querySelectorAll('.maplibregl-map').length,
    planGone: !document.querySelector('#mapPlan canvas'),
    planN: n
  }), planN);
  console.log('split/remove', afterClose);
  await page.close();
}

// --- Screenshots Leaflet cùng ll (đối chiếu; Leaflet không dùng /gcs merged) ---
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/?parity=1&ll=${LL.z14}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#map.leaflet-container', { timeout: 60000 }).catch(() => {});
  await closeIntro(page);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(outDir, 'leaflet-z14-solid.png'), fullPage: false });

  await page.goto(`${base}/?parity=1&ll=${LL.z17}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('#map.leaflet-container', { timeout: 60000 }).catch(() => {});
  await closeIntro(page);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: path.join(outDir, 'leaflet-z17-pattern.png'), fullPage: false });

  await page.evaluate(() => {
    document.getElementById('btnDockLegend')?.click();
    document.body.classList.remove('right-collapsed');
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, 'leaflet-legend.png'), fullPage: false });
  await page.close();
}

// --- Soak 5 phút + ép GC ---
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z14}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  const mode = await waitMap(page);
  await waitIdle(page, 8000);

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

  async function sampleHeap(forceGc) {
    return page.evaluate((doGc) => {
      try {
        if (doGc && typeof gc === 'function') gc();
      } catch { /* */ }
      const m = performance.memory;
      return m ? { usedMB: +(m.usedJSHeapSize / 1048576).toFixed(2) } : null;
    }, forceGc);
  }

  // Warm-up 30s rồi lấy mốc
  while (Date.now() - t0 < 30000) {
    const w = waypoints[i % waypoints.length];
    i += 1;
    await page.evaluate(async (w) => {
      const map = window.__maplibreProto.map;
      map.easeTo({ center: [w.lng, w.lat], zoom: w.z, duration: 600 });
      await new Promise((r) => setTimeout(r, 800));
    }, w);
    await page.waitForTimeout(400);
  }

  const markers = [120000, 180000, 240000, 300000];
  let nextMarker = 0;

  // Pan đến hết SOAK_MS; lấy heap sau GC đúng mốc 2'/3'/4'/5'
  while (Date.now() - t0 < SOAK_MS + 2000) {
    const w = waypoints[i % waypoints.length];
    i += 1;
    await page.evaluate(async (w) => {
      const map = window.__maplibreProto.map;
      map.easeTo({ center: [w.lng, w.lat], zoom: w.z, duration: 700 });
      await new Promise((r) => setTimeout(r, 900));
    }, w);

    const elapsed = Date.now() - t0;
    if (nextMarker < markers.length && elapsed >= markers[nextMarker]) {
      await page.waitForTimeout(400);
      const heap = await sampleHeap(true);
      samples.push({
        t: elapsed,
        heap,
        gc: true,
        label: `min${Math.round(markers[nextMarker] / 60000)}`
      });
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
    note: 'Heap sau gc() (--js-flags=--expose-gc); dữ liệu gộp /gcs/maplibre'
  };
  fs.writeFileSync(path.join(outDir, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log('SOAK', report);
  await page.close();
}

await browser.close();
console.log('shots →', outDir);
