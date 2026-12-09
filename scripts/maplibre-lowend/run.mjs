#!/usr/bin/env node
/**
 * Đo máy cấu hình thấp (bước 12 / docs/maplibre-migration.md §12).
 *
 *   node scripts/maplibre-lowend/run.mjs --base=http://127.0.0.1:8790
 *   node scripts/maplibre-lowend/run.mjs --base=… --engines=leaflet,maplibre
 *   node scripts/maplibre-lowend/run.mjs --soak-ms=300000 --skip-soak   # chỉ paint/FPS/bytes
 *
 * Viewport 1366×768, deviceScaleFactor 1, UA Chrome thường.
 * CPU: CDP Emulation.setCPUThrottlingRate (1 / 4 / 6).
 * Mạng: Fast 3G / 4G (CDP Network.emulateNetworkConditions).
 * WebGL: --disable-gpu (+ lượt ép getContext trả null → fallback Leaflet).
 *
 * Không đổi engine mặc định. Không nới ngưỡng soak ≤ ~20% heap phút 2→5.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../tests/parity/lib/browser.mjs';
import {
  gotoApp, closeIntro, bindLeafletMap, setView, openAxis,
  detectActiveEngine, SOAK_WAYPOINTS
} from '../../tests/parity/lib/page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_BASE = process.env.LOWEND_BASE_URL
  || process.env.PARITY_BASE_URL
  || 'http://127.0.0.1:8790';

/** CDP NetworkConditions — bitrate bits/s (Chrome DevTools presets). */
const NETWORK = {
  none: null,
  'fast-3g': {
    offline: false,
    latency: 562.5,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
    connectionType: 'cellular3g'
  },
  '4g': {
    offline: false,
    latency: 20,
    downloadThroughput: (4 * 1024 * 1024) / 8,
    uploadThroughput: (3 * 1024 * 1024) / 8,
    connectionType: 'cellular4g'
  }
};

const PROFILES = [
  { id: 'baseline', cpu: 1, network: 'none', soak: true },
  { id: 'cpu4-fast3g', cpu: 4, network: 'fast-3g', soak: true },
  { id: 'cpu6-fast3g', cpu: 6, network: 'fast-3g', soak: true },
  { id: 'cpu4-4g', cpu: 4, network: '4g', soak: true },
  { id: 'cpu6-4g', cpu: 6, network: '4g', soak: true }
];

const VIEWPORT = { width: 1366, height: 768, deviceScaleFactor: 1 };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HUE = { lat: 16.4637, lng: 107.5905, z: 14 };
const PAINT_THRESHOLD_MS = 1000; // §12 / bước 1: đủ màu < 1 s máy thường
const HEAP_2TO5_MAX_PCT = 20;

function parseArgs(argv) {
  const out = {
    base: DEFAULT_BASE,
    engines: ['leaflet', 'maplibre'],
    outDir: path.join(root, 'artifacts', 'lowend'),
    soakMs: Math.max(60_000, Number(process.env.LOWEND_SOAK_MS || process.env.PARITY_SOAK_MS) || 300_000),
    fpsMs: 30_000,
    skipSoak: /^(1|true|yes)$/i.test(String(process.env.LOWEND_SKIP_SOAK || '')),
    profiles: null,
    mergeFrom: null,
    webglOnly: false
  };
  for (const a of argv) {
    if (a.startsWith('--base=')) out.base = a.slice(7);
    else if (a.startsWith('--engines=')) out.engines = a.slice(10).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--out=')) out.outDir = path.resolve(a.slice(6));
    else if (a.startsWith('--soak-ms=')) out.soakMs = Math.max(30_000, Number(a.slice(10)) || out.soakMs);
    else if (a.startsWith('--fps-ms=')) out.fpsMs = Math.max(5_000, Number(a.slice(9)) || out.fpsMs);
    else if (a === '--skip-soak') out.skipSoak = true;
    else if (a === '--webgl-only') out.webglOnly = true;
    else if (a.startsWith('--merge-from=')) out.mergeFrom = path.resolve(a.slice(13));
    else if (a.startsWith('--profiles=')) {
      const want = new Set(a.slice(11).split(',').map((s) => s.trim()));
      out.profiles = PROFILES.filter((p) => want.has(p.id));
    }
  }
  if (!out.profiles?.length) out.profiles = PROFILES;
  return out;
}

async function applyThrottle(cdp, { cpu, network }) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const net = NETWORK[network];
  if (!net) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });
  } else {
    await cdp.send('Network.enable').catch(() => {});
    await cdp.send('Network.emulateNetworkConditions', net);
  }
}

async function heapSample(page, cdp) {
  await page.evaluate(() => { try { if (typeof gc === 'function') gc(); } catch { /* */ } }).catch(() => {});
  if (cdp) {
    try { await cdp.send('HeapProfiler.collectGarbage'); } catch { /* */ }
  }
  return page.evaluate(() => {
    const m = performance.memory;
    return {
      t: Date.now(),
      usedJSHeapBytes: m ? m.usedJSHeapSize : null,
      totalJSHeapBytes: m ? m.totalJSHeapSize : null
    };
  });
}

/**
 * MapLibre: màu đầu = `measurePaint` boot (`__maplibreMetrics.afterLoad.ms`) —
 * không chờ `dataset.level` Leaflet (trục A–F / #qhLevelSelect có thể chưa wiring).
 * Warm: jumpTo Huế z14 → idle (cùng tinh thần after-zoom).
 */
async function waitFirstColourMaplibre(page, { warm = false, maxMs = 90000 } = {}) {
  await bindLeafletMap(page);
  if (!warm) {
    await page.waitForFunction(
      () => window.__maplibreMetrics?.afterLoad?.ms != null,
      null,
      { timeout: maxMs }
    ).catch(() => {});
    const m = await page.evaluate(() => window.__maplibreMetrics?.afterLoad || null);
    if (!m) return { ms: maxMs, fills: 0, timedOut: true, source: 'afterLoad-missing' };
    return {
      ms: m.ms,
      fills: null,
      metricsMs: m.ms,
      timedOut: m.ok === false,
      source: 'afterLoad'
    };
  }
  const warmRow = await page.evaluate(async ({ lat, lng, z, maxMs }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ms: null, timedOut: true, fills: 0 };
    const t0 = performance.now();
    map.jumpTo({ center: [lng, lat], zoom: z });
    const ok = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        map.off('idle', onIdle);
        resolve(v);
      };
      const onIdle = () => finish(true);
      map.once('idle', onIdle);
      setTimeout(() => finish(map.loaded()), maxMs);
    });
    let fills = 0;
    try {
      fills = map.queryRenderedFeatures({
        layers: (map.getStyle()?.layers || [])
          .filter((ly) => ly.type === 'fill')
          .map((ly) => ly.id)
          .slice(0, 40)
      }).length;
    } catch { /* */ }
    return {
      ms: Math.round(performance.now() - t0),
      timedOut: !ok,
      fills,
      source: 'warm-idle'
    };
  }, { ...HUE, maxMs: Math.min(maxMs, 20000) });
  return warmRow;
}

async function waitFirstColourLeaflet(page, maxMs = 90000) {
  const t0 = Date.now();
  await openAxis(page, 'quyhoach');
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk', null, { timeout: 20000 }).catch(() => {});
  await bindLeafletMap(page);
  await setView(page, HUE);

  let firstFillMs = null;
  while (Date.now() - t0 < maxMs) {
    const last = await page.evaluate(() => ({
      fills: document.querySelectorAll('.qhpk-tile-fill').length
    }));
    if (last.fills > 0) {
      if (firstFillMs == null) firstFillMs = Date.now() - t0;
      return {
        ms: Date.now() - t0,
        firstFillMs,
        fills: last.fills,
        timedOut: false,
        source: 'qhpk-tile-fill'
      };
    }
    await page.waitForTimeout(300);
  }
  return { ms: Date.now() - t0, firstFillMs, fills: 0, timedOut: true, source: 'qhpk-tile-fill' };
}

async function waitFirstColour(page, engine, maxMs = 90000, { warm = false } = {}) {
  if (engine === 'maplibre') return waitFirstColourMaplibre(page, { warm, maxMs });
  if (warm) {
    // Leaflet warm: nhảy khỏi Huế rồi đo lại lên màu QHPK.
    await setView(page, { lat: 16.2680, lng: 107.8760, z: 13 });
    await page.waitForTimeout(300);
  }
  return waitFirstColourLeaflet(page, maxMs);
}

async function measureFps(page, durationMs) {
  await bindLeafletMap(page);
  const result = await page.evaluate(async ({ durationMs, waypoints }) => {
    const frames = [];
    let raf = 0;
    const onFrame = (ts) => {
      frames.push(ts);
      raf = requestAnimationFrame(onFrame);
    };
    raf = requestAnimationFrame(onFrame);

    const mapMl = window.__maplibreProto?.map;
    const mapLf = window.__qhParityMap;
    const tEnd = performance.now() + durationMs;
    let i = 0;
    while (performance.now() < tEnd) {
      const wp = waypoints[i % waypoints.length];
      i += 1;
      if (mapMl) {
        mapMl.easeTo({
          center: [wp.lng, wp.lat],
          zoom: wp.z,
          duration: 900
        });
      } else if (mapLf?.setView) {
        mapLf.setView([wp.lat, wp.lng], wp.z, { animate: true });
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    cancelAnimationFrame(raf);
    if (frames.length < 2) return { fpsAvg: 0, frames: frames.length, durationMs };

    const dts = [];
    for (let k = 1; k < frames.length; k++) {
      const d = frames[k] - frames[k - 1];
      if (d > 0 && d < 200) dts.push(d);
    }
    const avgDt = dts.reduce((s, v) => s + v, 0) / (dts.length || 1);
    const fpsAvg = avgDt ? 1000 / avgDt : 0;
    const sorted = [...dts].sort((a, b) => a - b);
    const p95Dt = sorted[Math.floor(sorted.length * 0.95)] || avgDt;
    return {
      fpsAvg: Math.round(fpsAvg * 10) / 10,
      fpsP5: p95Dt ? Math.round((1000 / p95Dt) * 10) / 10 : null,
      frames: frames.length,
      samples: dts.length,
      durationMs
    };
  }, { durationMs, waypoints: SOAK_WAYPOINTS });
  return result;
}

async function soakHeap(page, cdp, soakMs) {
  const heaps = [];
  const tStart = Date.now();
  let nextHeap = tStart;
  let wi = 0;
  heaps.push({ ...await heapSample(page, cdp), label: 't0', elapsedMs: 0 });

  while (Date.now() - tStart < soakMs) {
    const wp = SOAK_WAYPOINTS[wi % SOAK_WAYPOINTS.length];
    wi += 1;
    await setView(page, { lat: wp.lat, lng: wp.lng, z: wp.z });
    await page.waitForTimeout(700);
    const now = Date.now();
    if (now >= nextHeap) {
      const elapsed = now - tStart;
      heaps.push({
        ...await heapSample(page, cdp),
        label: `t${Math.round(elapsed / 1000)}s`,
        elapsedMs: elapsed
      });
      nextHeap += 30_000;
    }
  }
  heaps.push({
    ...await heapSample(page, cdp),
    label: 'tend',
    elapsedMs: Date.now() - tStart
  });

  const used = heaps.map((h) => h.usedJSHeapBytes).filter((n) => typeof n === 'number');
  const at2 = heaps.find((h) => (h.elapsedMs || 0) >= 120_000)?.usedJSHeapBytes;
  const last = used[used.length - 1];
  const at5 = heaps.find((h) => (h.elapsedMs || 0) >= Math.min(280_000, soakMs * 0.9))?.usedJSHeapBytes || last;
  const growth2to5Pct = at2 && at5 != null ? ((at5 - at2) / at2) * 100 : null;

  return {
    soakMs: Date.now() - tStart,
    heaps,
    growth2to5Pct: growth2to5Pct != null ? Math.round(growth2to5Pct * 10) / 10 : null,
    at2minMB: at2 != null ? Math.round(at2 / 1048576 * 10) / 10 : null,
    at5minMB: at5 != null ? Math.round(at5 / 1048576 * 10) / 10 : null,
    pass2to5: growth2to5Pct != null ? growth2to5Pct <= HEAP_2TO5_MAX_PCT : null
  };
}

async function runProfile(browser, args, engine, profile) {
  const page = await browser.newPage({
    viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
    deviceScaleFactor: VIEWPORT.deviceScaleFactor,
    userAgent: UA
  });
  const cdp = await page.context().newCDPSession(page);
  const transferred = { bytes: 0, requests: 0 };

  page.on('response', async (res) => {
    try {
      const url = res.url();
      if (!url.startsWith('http')) return;
      const headers = res.headers();
      const len = Number(headers['content-length']);
      if (Number.isFinite(len) && len >= 0) {
        transferred.bytes += len;
        transferred.requests += 1;
        return;
      }
      // Không đọc body đầy đủ (đắt) — bỏ qua khi thiếu Content-Length.
      transferred.requests += 1;
    } catch { /* */ }
  });

  try {
    await applyThrottle(cdp, profile);
    await cdp.send('Network.enable').catch(() => {});

    console.log(`\n→ ${engine} / ${profile.id} (cpu=${profile.cpu}x net=${profile.network})`);
    const url = await gotoApp(page, args.base, engine);
    await closeIntro(page);
    const engineMeta = await detectActiveEngine(page);
    engineMeta.requested = engine;
    engineMeta.engineActive = engineMeta.active === engine;

    if (!engineMeta.engineActive) {
      return {
        engine,
        profile: profile.id,
        url,
        engineMeta,
        error: `engine-not-active: active=${engineMeta.active}`,
        skipped: true
      };
    }

    // Cold: hard reload → MapLibre đọc afterLoad.ms; Leaflet chờ .qhpk-tile-fill.
    transferred.bytes = 0;
    transferred.requests = 0;
    const coldT0 = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
    await closeIntro(page);
    await page.waitForSelector('#map', { timeout: 60000 }).catch(() => {});
    if (engine === 'maplibre') {
      await page.waitForFunction(
        () => !!window.__maplibreProto?.map && window.__maplibreMetrics?.afterLoad?.ms != null,
        null,
        { timeout: 90000 }
      ).catch(() => {});
    }
    const cold = await waitFirstColour(page, engine, 90000, { warm: false });
    cold.wallFromReloadMs = Date.now() - coldT0;
    const coldBytes = transferred.bytes;

    // Warm: nhảy khỏi khung rồi đo lại lên màu (MapLibre: idle sau jumpTo).
    await setView(page, { lat: 16.2680, lng: 107.8760, z: 13 });
    await page.waitForTimeout(400);
    const warmT0 = Date.now();
    const warm = await waitFirstColour(page, engine, 90000, { warm: true });
    warm.wallMs = Date.now() - warmT0;

    console.log(`  paint cold=${cold.ms}ms (${cold.source || '?'}) warm=${warm.ms}ms bytes≈${coldBytes}`);

    const fps = await measureFps(page, args.fpsMs);
    console.log(`  fps≈${fps.fpsAvg} (${fps.frames} frames / ${args.fpsMs}ms)`);

    const rowBase = {
      engine,
      profile: profile.id,
      cpu: profile.cpu,
      network: profile.network,
      url,
      engineMeta,
      viewport: VIEWPORT,
      paint: {
        coldMs: cold.ms,
        warmMs: warm.ms,
        coldTimedOut: !!cold.timedOut,
        warmTimedOut: !!warm.timedOut,
        coldFills: cold.fills ?? null,
        warmFills: warm.fills ?? null,
        coldMetricsMs: cold.metricsMs ?? null,
        coldSource: cold.source || null,
        warmSource: warm.source || null,
        coldUnder1s: cold.ms < PAINT_THRESHOLD_MS,
        warmUnder1s: warm.ms < PAINT_THRESHOLD_MS
      },
      fps,
      startupBytes: coldBytes,
      startupRequests: transferred.requests,
      soak: null,
      thresholds: {
        paintMs: PAINT_THRESHOLD_MS,
        heap2to5MaxPct: HEAP_2TO5_MAX_PCT
      }
    };

    // Checkpoint trước soak (máy sleep / preview chết không mất paint/FPS).
    if (typeof args.onCheckpoint === 'function') {
      await args.onCheckpoint(rowBase);
    }

    if (!args.skipSoak && profile.soak) {
      console.log(`  soak ${args.soakMs}ms…`);
      rowBase.soak = await soakHeap(page, cdp, args.soakMs);
      console.log(`  heap 2→5: ${rowBase.soak.growth2to5Pct}% (pass=${rowBase.soak.pass2to5})`);
    }

    return rowBase;
  } finally {
    await page.close().catch(() => {});
  }
}

async function runWebglOff(args) {
  const results = [];

  // 1) --disable-gpu: thường vẫn có SwiftShader → MapLibre có thể còn chạy.
  {
    const browser = await launchBrowser({
      exposeGc: true,
      args: ['--disable-gpu', '--use-gl=swiftshader']
    });
    try {
      const page = await browser.newPage({
        viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
        deviceScaleFactor: 1,
        userAgent: UA
      });
      await gotoApp(page, args.base, 'maplibre');
      await closeIntro(page);
      const meta = await detectActiveEngine(page);
      const glInfo = await page.evaluate(() => {
        try {
          const c = document.createElement('canvas');
          const gl = c.getContext('webgl') || c.getContext('webgl2');
          if (!gl) return { webgl: false };
          const dbg = gl.getExtension('WEBGL_debug_renderer_info');
          return {
            webgl: true,
            vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
            renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null
          };
        } catch (e) {
          return { webgl: false, err: String(e && e.message || e) };
        }
      });
      results.push({
        mode: 'disable-gpu-swiftshader',
        requested: 'maplibre',
        active: meta.active,
        engineActive: meta.active === 'maplibre',
        glInfo,
        usable: meta.active === 'maplibre' || meta.active === 'leaflet'
      });
      await page.close().catch(() => {});
    } finally {
      await browser.close().catch(() => {});
    }
  }

  // 2) Ép getContext WebGL = null trước boot → kỳ vọng fallback Leaflet.
  {
    const browser = await launchBrowser({ exposeGc: true });
    try {
      const page = await browser.newPage({
        viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
        deviceScaleFactor: 1,
        userAgent: UA
      });
      await page.addInitScript(() => {
        const proto = HTMLCanvasElement.prototype;
        const orig = proto.getContext;
        proto.getContext = function (type, attrs) {
          const t = String(type || '').toLowerCase();
          if (t.includes('webgl')) return null;
          return orig.call(this, type, attrs);
        };
      });
      await gotoApp(page, args.base, 'maplibre');
      await closeIntro(page);
      await page.waitForTimeout(1500);
      const meta = await detectActiveEngine(page);
      const notice = await page.evaluate(() => document.getElementById('maplibreEngineNotice')?.textContent || null);
      results.push({
        mode: 'webgl-blocked-init',
        requested: 'maplibre',
        active: meta.active,
        engineActive: meta.active === 'maplibre',
        fallbackLeaflet: meta.active === 'leaflet',
        notice,
        usable: meta.active === 'leaflet'
      });
      await page.close().catch(() => {});
    } finally {
      await browser.close().catch(() => {});
    }
  }

  return results;
}

function summarize(report) {
  const rows = report.runs.filter((r) => !r.skipped && !r.error);
  const paintFails = rows.filter((r) => r.profile === 'baseline' && !r.paint.coldUnder1s);
  const soakFails = rows.filter((r) => r.soak && r.soak.pass2to5 === false);
  const webgl = report.webglOff || [];
  const fallbackOk = webgl.some((w) => w.mode === 'webgl-blocked-init' && w.fallbackLeaflet);
  const swiftOk = webgl.some((w) => w.mode === 'disable-gpu-swiftshader' && w.usable);

  return {
    paintBaselineUnder1s: paintFails.length === 0,
    soakAllPass: soakFails.length === 0,
    webglFallbackOk: fallbackOk,
    swiftshaderUsable: swiftOk,
    paintFailProfiles: paintFails.map((r) => `${r.engine}/${r.profile}:${r.paint.coldMs}ms`),
    soakFailProfiles: soakFails.map((r) => `${r.engine}/${r.profile}:${r.soak.growth2to5Pct}%`)
  };
}

function mergeRuns(prevRuns, newRuns) {
  const key = (r) => `${r.engine}::${r.profile}`;
  const map = new Map();
  for (const r of prevRuns || []) map.set(key(r), r);
  for (const r of newRuns || []) map.set(key(r), r); // mới ghi đè
  return [...map.values()];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  console.log(`Low-end · base=${args.base} · engines=${args.engines.join(',')} · profiles=${args.profiles.map((p) => p.id).join(',')} · soak=${args.skipSoak ? 'skip' : args.soakMs + 'ms'} · merge=${args.mergeFrom || '—'} · webglOnly=${args.webglOnly}`);

  let prevRuns = [];
  let prevWebgl = [];
  if (args.mergeFrom && fs.existsSync(args.mergeFrom)) {
    const prev = JSON.parse(fs.readFileSync(args.mergeFrom, 'utf8'));
    prevRuns = prev.runs || [];
    prevWebgl = prev.webglOff || [];
    console.log(`Merge từ ${args.mergeFrom} (${prevRuns.length} runs)`);
  }

  let newRuns = [];
  const writePartial = (extra = []) => {
    const mergedPartial = mergeRuns(prevRuns, mergeRuns(newRuns, extra));
    fs.writeFileSync(
      path.join(args.outDir, 'lowend-partial.json'),
      JSON.stringify({ runs: mergedPartial, webglOff: prevWebgl }, null, 2)
    );
  };

  if (!args.webglOnly) {
    const browser = await launchBrowser({ exposeGc: true });
    try {
      for (const engine of args.engines) {
        for (const profile of args.profiles) {
          const row = await runProfile(
            browser,
            {
              ...args,
              onCheckpoint: async (partialRow) => {
                writePartial([partialRow]);
                console.log('  checkpoint paint/FPS đã ghi lowend-partial.json');
              }
            },
            engine,
            profile
          );
          newRuns.push(row);
          writePartial();
        }
      }
    } finally {
      await browser.close().catch(() => {});
    }
  }

  let webglOff = prevWebgl;
  const skipWebgl = /^(1|true|yes)$/i.test(String(process.env.LOWEND_SKIP_WEBGL || ''));
  if (!skipWebgl && (args.webglOnly || !prevWebgl.length || newRuns.length)) {
    console.log('\n→ WebGL off / SwiftShader…');
    webglOff = await runWebglOff(args);
  }

  const runs = mergeRuns(prevRuns, newRuns);
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: args.base,
    viewport: VIEWPORT,
    soakMs: args.skipSoak ? 0 : args.soakMs,
    fpsMs: args.fpsMs,
    thresholds: {
      paintFirstColourMs: PAINT_THRESHOLD_MS,
      heapGrowth2to5MaxPct: HEAP_2TO5_MAX_PCT
    },
    runs,
    webglOff,
    summary: null
  };
  report.summary = summarize(report);

  const stamp = report.generatedAt.replace(/[:.]/g, '-');
  const jsonPath = path.join(args.outDir, `lowend-${stamp}.json`);
  const latest = path.join(args.outDir, 'lowend-latest.json');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(latest, JSON.stringify(report, null, 2));
  console.log(`\nWrote ${jsonPath}`);
  console.log(`Summary: ${JSON.stringify(report.summary)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
