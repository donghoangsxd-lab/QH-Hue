#!/usr/bin/env node
/**
 * Soak pan/zoom MapLibre 4 phút — Phú Xuân, QHC+QHPK+giao thông.
 * Ghi heap đầu/giữa/cuối, số feature plan-*-outline, sync idle max/avg, lỗi console.
 *
 *   SOAK_MS=240000 node scripts/soak-maplibre-road-tile-edge.mjs --base=http://127.0.0.1:8793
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
  || 'http://127.0.0.1:8793').replace(/\/$/, '');
const SOAK_MS = Math.max(60000, Number(process.env.SOAK_MS) || 240000);
const SAMPLE_MS = Math.max(4000, Number(process.env.SAMPLE_MS) || 8000);
const OUT = path.join(root, 'docs/screenshots/maplibre-road-tile-edge');

/** Phú Xuân / quanh Kinh thành — nhiều lô QHPK + QHC. Zoom 12→18. */
const ROUTE = [
  { lng: 107.5845, lat: 16.4678, z: 12 },
  { lng: 107.5860, lat: 16.4690, z: 13.5 },
  { lng: 107.5825, lat: 16.4665, z: 14.5 },
  { lng: 107.5855, lat: 16.4685, z: 15.5 },
  { lng: 107.5835, lat: 16.4672, z: 16.5 },
  { lng: 107.5848, lat: 16.4688, z: 17.2 },
  { lng: 107.5830, lat: 16.4668, z: 17.8 },
  { lng: 107.5850, lat: 16.4675, z: 16.2 },
  { lng: 107.5815, lat: 16.4695, z: 15 },
  { lng: 107.5870, lat: 16.4655, z: 14 },
  { lng: 107.5840, lat: 16.4680, z: 18 },
  { lng: 107.5845, lat: 16.4678, z: 12.5 }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--js-flags=--expose-gc', '--use-gl=angle']
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });

  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push({ t: Date.now(), text: msg.text() });
    }
  });
  page.on('pageerror', (err) => {
    consoleErrors.push({ t: Date.now(), text: String(err?.message || err) });
  });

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

  // Bật QHC + QHPK + giao thông (không đổi droplist — tránh fitCityFrame).
  await page.evaluate(async () => {
    const info = window.__maplibreProto?.paintInfo;
    info?.clearSchemeVisibility?.();
    info?.setPlanVisible?.('qhpk_2000', true);
    info?.setPlanVisible?.('qhc_10000', true);
    info?.setPlanVisible?.('qhct_500', false);
    info?.setPlanVisible?.('ranh_do_an', false);
    try { await window.__maplibreInfra?.ready; } catch { /* */ }
    try { window.__maplibreInfra?.setLayerVisible?.('cn_giao_thong', true); } catch { /* */ }
    try {
      const el = document.getElementById('chk_gt10')
        || document.querySelector('[data-sector="giao-thong"] input[type=checkbox]')
        || document.querySelector('#chk_cn_giao_thong');
      if (el && !el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } catch { /* */ }
    info?.resync?.();
  });
  await page.waitForTimeout(2000);

  const samples = [];
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < SOAK_MS) {
    const step = ROUTE[i % ROUTE.length];
    await page.evaluate((s) => {
      const map = window.__maplibreProto?.map;
      const info = window.__maplibreProto?.paintInfo;
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.setPlanVisible?.('qhc_10000', true);
      try { window.__maplibreInfra?.setLayerVisible?.('cn_giao_thong', true); } catch { /* */ }
      map?.jumpTo?.({ center: [s.lng, s.lat], zoom: s.z });
      try { if (typeof gc === 'function') gc(); } catch { /* */ }
    }, step);
    // Chờ idle → scheduleSync (400ms) chạy.
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 6000);
        map.once('idle', () => { clearTimeout(t); resolve(); });
      });
      await new Promise((r) => setTimeout(r, 500));
    });
    await page.waitForTimeout(Math.max(0, SAMPLE_MS - 6500));

    const snap = await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      const heap = performance.memory
        ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize }
        : null;
      const outline = {};
      for (const slug of ['qhpk_2000', 'qhc_10000', 'qhct_500', 'ranh_do_an']) {
        const sid = `plan-${slug}-outline`;
        if (!map?.getSource?.(sid)) {
          outline[slug] = null;
          continue;
        }
        try {
          outline[slug] = (map.querySourceFeatures(sid) || []).length;
        } catch {
          outline[slug] = -1;
        }
      }
      const sync = window.__maplibrePlanSync || null;
      return {
        zoom: map?.getZoom?.() ?? null,
        heap,
        outline,
        sync: sync
          ? { lastMs: sync.lastMs, maxMs: sync.maxMs, avgMs: sync.avgMs, n: sync.n }
          : null,
        qhpkVis: window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhpk_2000'),
        qhcVis: window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhc_10000')
      };
    });
    const elapsed = Date.now() - t0;
    samples.push({ t: elapsed, step, ...snap });
    console.log(
      'sample',
      Math.round(elapsed / 1000) + 's',
      'z=' + (snap.zoom?.toFixed?.(1) ?? snap.zoom),
      'heap=' + snap.heap?.used,
      'out=',
      JSON.stringify(snap.outline),
      'sync=',
      snap.sync ? `${snap.sync.lastMs}/${snap.sync.avgMs}/${snap.sync.maxMs}` : 'n/a'
    );
    i += 1;
  }

  await browser.close();

  const heaps = samples.map((s) => s.heap?.used).filter((n) => Number.isFinite(n));
  const heapFirst = heaps[0] ?? null;
  const heapMid = heaps[Math.floor(heaps.length / 2)] ?? null;
  const heapLast = heaps[heaps.length - 1] ?? null;
  const growth = heapMid > 0 ? (heapLast - heapMid) / heapMid : null;

  const lastMs = samples.map((s) => s.sync?.lastMs).filter(Number.isFinite);
  const rollMax = samples.map((s) => s.sync?.maxMs).filter(Number.isFinite);
  const syncIdle = lastMs.length
    ? {
      n: lastMs.length,
      maxMs: Math.round(Math.max(...rollMax, ...lastMs) * 100) / 100,
      avgMs: Math.round((lastMs.reduce((a, b) => a + b, 0) / lastMs.length) * 100) / 100,
      lastMsMax: Math.round(Math.max(...lastMs) * 100) / 100,
      lastWindow: samples.map((s) => s.sync).filter(Boolean).pop() || null,
      note: 'maxMs = peak rolling max trong soak; avgMs = trung binh lastMs moi mau sau idle'
    }
    : null;
  const outlinePeak = {};
  for (const slug of ['qhpk_2000', 'qhc_10000', 'qhct_500', 'ranh_do_an']) {
    const vals = samples.map((s) => s.outline?.[slug]).filter((n) => Number.isFinite(n) && n >= 0);
    outlinePeak[slug] = vals.length ? Math.max(...vals) : null;
  }

  const ambientRe = /^(Error)$|ERR_CONNECTION_REFUSED|503 \(Service Unavailable\)|GSI_LOGGER|status of 403|status of 404|Failed to load resource/;
  const otherConsole = consoleErrors.filter((e) => !ambientRe.test(e.text));
  const first = samples[0];
  const mid = samples[Math.floor(samples.length / 2)];
  const last = samples[samples.length - 1];
  const heapOk = growth == null || growth <= 0.25;

  const report = {
    soakMs: SOAK_MS,
    sampleMs: SAMPLE_MS,
    area: 'Phu Xuan / Kinh thanh',
    layers: ['qhc_10000', 'qhpk_2000', 'cn_giao_thong'],
    zoomRange: '12-18',
    route: ROUTE,
    heap: {
      first: heapFirst,
      mid: heapMid,
      last: heapLast,
      growthMidToEnd: growth,
      ok: heapOk
    },
    outlineFeaturesPeak: outlinePeak,
    outlineFeaturesLast: last?.outline || null,
    syncIdle,
    console: {
      totalCount: consoleErrors.length,
      ambientLocalApi: consoleErrors.length - otherConsole.length,
      appCritical: otherConsole.length,
      other: otherConsole.slice(0, 20).map((e) => e.text),
      note: 'Local wrangler thieu API_UPSTREAM → CONNECTION_REFUSED/503; GSI origin; bare Error pageerror. Khong tinh la loi outline.'
    },
    consoleErrorCount: consoleErrors.length,
    samples,
    ok: heapOk && otherConsole.length === 0,
    summary: {
      heapMB: {
        first: heapFirst != null ? Math.round(heapFirst / 1e6) : null,
        mid: heapMid != null ? Math.round(heapMid / 1e6) : null,
        last: heapLast != null ? Math.round(heapLast / 1e6) : null,
        growthMidToEnd: growth
      },
      outlinePeak,
      outlineAt: { first: first?.outline, mid: mid?.outline, last: last?.outline },
      syncIdleMs: syncIdle ? { max: syncIdle.maxMs, avg: syncIdle.avgMs } : null,
      consoleErrorCount: consoleErrors.length,
      consoleAppCritical: otherConsole.length,
      ok: heapOk && otherConsole.length === 0
    }
  };

  await writeFile(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    heap: report.heap,
    outlinePeak,
    syncIdle: syncFinal,
    consoleErrorCount: consoleErrors.length,
    ok: report.ok
  }, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
