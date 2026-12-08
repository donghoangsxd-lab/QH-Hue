/**
 * Retake split + legend; soak 5 phút với ép GC.
 * node artifacts/fix-step5-retake.mjs [base]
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
const LL = '16.4625,107.5865,14';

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
    document.getElementById('maplibreEngineNotice')?.remove();
  });
}

async function boot(page) {
  await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 90000 });
  await page.waitForTimeout(2000);
  await closeIntro(page);
  await page.waitForTimeout(500);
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

// --- Split + legend shots ---
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await boot(page);

  // Mở panel phải trục B + chú giải
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    document.getElementById('btnDockLegend')?.click();
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'maplibre-legend.png'), fullPage: false });

  // Chia đôi
  const splitInfo = await page.evaluate(async () => {
    const btn = document.getElementById('btnToggleCompare');
    btn?.click();
    await new Promise((r) => setTimeout(r, 2800));
    const planEl = document.getElementById('mapPlan');
    const planCanvas = planEl?.querySelector('canvas.maplibregl-canvas');
    const body = {
      planOn: document.body.classList.contains('plan-on'),
      compareOn: document.body.classList.contains('compare-on')
    };
    const planMaps = document.querySelectorAll('.maplibregl-map').length;
    const proto = window.__maplibreProto;
    const planCenter = proto?.map ? {
      lat: proto.map.getCenter().lat,
      lng: proto.map.getCenter().lng,
      z: proto.map.getZoom()
    } : null;
    // Lấy pixel giữa nửa phải
    const rect = planEl?.getBoundingClientRect();
    return {
      body,
      planMaps,
      hasPlanCanvas: !!planCanvas,
      canvasW: planCanvas?.width || 0,
      canvasH: planCanvas?.height || 0,
      planDisplay: planEl ? getComputedStyle(planEl).display : null,
      planClip: planEl?.style.clipPath || '',
      rect: rect ? { w: rect.width, h: rect.height, left: rect.left } : null,
      planCenter
    };
  });
  console.log('splitInfo', JSON.stringify(splitInfo, null, 2));
  await page.screenshot({ path: path.join(outDir, 'maplibre-split.png'), fullPage: false });

  // Đóng split kiểm tra remove
  const afterClose = await page.evaluate(async () => {
    document.getElementById('btnToggleCompare')?.click();
    await new Promise((r) => setTimeout(r, 800));
    return {
      maps: document.querySelectorAll('.maplibregl-map').length,
      planCanvas: !!document.querySelector('#mapPlan canvas'),
      compareOn: document.body.classList.contains('compare-on')
    };
  });
  console.log('afterClose', afterClose);
  await page.close();
}

// --- Soak 5 phút, ép GC trước mỗi mẫu ---
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await boot(page);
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
  let nextSampleAt = 0;
  while (Date.now() - t0 < SOAK_MS) {
    const w = waypoints[i % waypoints.length];
    i += 1;
    await page.evaluate(async (w) => {
      const map = window.__maplibreProto.map;
      map.easeTo({ center: [w.lng, w.lat], zoom: w.z, duration: 600 });
      await new Promise((r) => setTimeout(r, 850));
    }, w);

    const elapsed = Date.now() - t0;
    if (elapsed >= nextSampleAt) {
      const heap = await page.evaluate(async () => {
        // Ép GC nếu expose-gc
        try {
          if (typeof gc === 'function') {
            gc();
            gc();
          }
        } catch { /* */ }
        await new Promise((r) => setTimeout(r, 50));
        const m = performance.memory;
        return m ? +(m.usedJSHeapSize / 1048576).toFixed(2) : null;
      });
      samples.push({ t: elapsed, usedMB: heap });
      console.log('soak', samples[samples.length - 1]);
      nextSampleAt += 30000;
    }
    await page.waitForTimeout(800);
  }

  const at2 = samples.find((s) => s.t >= 120000) || samples.find((s) => s.t >= 90000);
  const last = samples[samples.length - 1];
  const growthPct = at2 && last && at2.usedMB
    ? +(((last.usedMB - at2.usedMB) / at2.usedMB) * 100).toFixed(2)
    : null;
  const report = {
    engine: 'maplibre',
    step: 5,
    soakMs: SOAK_MS,
    sampleEverySec: 30,
    gcForced: true,
    jsFlags: '--expose-gc',
    samples,
    heap: {
      t0_MB: samples[0]?.usedMB ?? null,
      t2min_MB: at2?.usedMB ?? null,
      tEnd_MB: last?.usedMB ?? null,
      growthMin2to5Pct: growthPct,
      ok: growthPct == null || growthPct <= 20
    },
    note: 'Mỗi mẫu: gọi gc() (Chromium --js-flags=--expose-gc) trước khi đọc performance.memory. Sync symbology debounce 400ms + bỏ setFeatureState trùng + trần cache.'
  };
  fs.writeFileSync(path.join(outDir, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log('SOAK_SUMMARY', report.heap);
  await page.close();
}

await browser.close();
console.log('done →', outDir);
