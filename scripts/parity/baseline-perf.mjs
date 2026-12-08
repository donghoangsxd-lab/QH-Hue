/**
 * Baseline perf Leaflet (production).
 *
 *   node scripts/parity/baseline-perf.mjs
 *   node scripts/parity/baseline-perf.mjs --base=https://qh-hue.donghoangsxd.workers.dev
 *
 * Một lần chạy, không song song. Đo:
 * - thời gian đủ màu sau load (QHPK fill canvas hoặc idle notice)
 * - latency pan/zoom tại điểm cố định (20 lần)
 * - heap JS mỗi 30 s trong soak 5 phút
 * - số long tasks (>50 ms)
 *
 * Ghi JSON + markdown vào docs/parity-baseline/ (và tóm tắt trong docs/maplibre-parity.md khi commit).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../tests/parity/lib/browser.mjs';
import {
  gotoApp, closeIntro, bindLeafletMap, setView, openAxis,
  FIXED_SPOTS, SOAK_WAYPOINTS
} from '../../tests/parity/lib/page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_BASE = 'https://qh-hue.donghoangsxd.workers.dev';
const SOAK_MS = Math.max(60_000, Number(process.env.PARITY_SOAK_MS) || 300_000);
const HEAP_EVERY_MS = 30_000;
const PAN_SAMPLES = 20;

function parseArgs(argv) {
  const out = {
    base: process.env.PARITY_BASE_URL || DEFAULT_BASE,
    engine: 'leaflet',
    outDir: path.join(root, 'docs', 'parity-baseline')
  };
  for (const a of argv) {
    if (a.startsWith('--base=')) out.base = a.slice(7);
    else if (a.startsWith('--engine=')) out.engine = a.slice(9);
    else if (a.startsWith('--out=')) out.outDir = path.resolve(a.slice(6));
  }
  return out;
}

async function installObservers(page) {
  await page.evaluate(() => {
    window.__qhParityPerf = {
      longTasks: 0,
      longTaskTotalMs: 0,
      paints: []
    };
    try {
      const po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration >= 50) {
            window.__qhParityPerf.longTasks += 1;
            window.__qhParityPerf.longTaskTotalMs += e.duration;
          }
        }
      });
      po.observe({ type: 'longtask', buffered: true });
      window.__qhParityLongPo = po;
    } catch { /* thiếu Long Task API */ }
  });
}

async function heapSample(page, cdp) {
  // Ép GC nếu --expose-gc.
  await page.evaluate(() => {
    if (typeof gc === 'function') gc();
  }).catch(() => {});
  if (cdp) {
    try {
      await cdp.send('HeapProfiler.collectGarbage');
    } catch { /* */ }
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

async function waitFullColour(page, maxMs = 90000) {
  const t0 = Date.now();
  await openAxis(page, 'quyhoach');
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk', null, { timeout: 15000 }).catch(() => {});
  await bindLeafletMap(page);
  await setView(page, { lat: 16.4637, lng: 107.5905, z: 14 });
  let last = { fills: 0, hatch: 0 };
  let firstFillMs = null;
  while (Date.now() - t0 < maxMs) {
    last = await page.evaluate(() => ({
      fills: document.querySelectorAll('.qhpk-tile-fill').length,
      hatch: document.querySelectorAll('.qhpk-tile-hatch').length,
      level: document.body.dataset.level || '',
      noticeHidden: (() => {
        const n = document.getElementById('dataLoadNotice');
        if (!n || n.hidden || !n.offsetParent) return true;
        return getComputedStyle(n).opacity === '0';
      })()
    }));
    if (last.fills > 0 && firstFillMs == null) firstFillMs = Date.now() - t0;
    // Đủ màu = đã có fill; notice ẩn là tín hiệu phụ (không bắt buộc nếu đã tô).
    if (last.fills > 0) {
      return { ms: Date.now() - t0, firstFillMs, ...last };
    }
    await page.waitForTimeout(400);
  }
  return { ms: Date.now() - t0, firstFillMs, timedOut: true, ...last };
}

async function measurePanZoom(page) {
  const samples = [];
  const spots = FIXED_SPOTS;
  for (let i = 0; i < PAN_SAMPLES; i++) {
    const a = spots[i % spots.length];
    const b = spots[(i + 1) % spots.length];
    const z = 13 + (i % 3);
    await setView(page, { lat: a.lat, lng: a.lng, z });
    const ms = await page.evaluate(async ({ lat, lng, z }) => {
      const m = window.__qhParityMap;
      if (!m) return null;
      const t0 = performance.now();
      await new Promise((resolve) => {
        const done = () => {
          m.off('moveend', done);
          resolve();
        };
        m.on('moveend', done);
        m.setView([lat, lng], z, { animate: false });
        // Fallback nếu không fire.
        setTimeout(resolve, 2000);
      });
      return performance.now() - t0;
    }, { lat: b.lat, lng: b.lng, z });
    if (ms != null) samples.push(ms);
    await page.waitForTimeout(100);
  }
  samples.sort((x, y) => x - y);
  const avg = samples.reduce((s, v) => s + v, 0) / (samples.length || 1);
  const p50 = samples[Math.floor(samples.length * 0.5)] || 0;
  const p95 = samples[Math.floor(samples.length * 0.95)] || 0;
  return { samples: samples.length, avgMs: avg, p50Ms: p50, p95Ms: p95, raw: samples };
}

async function soak(page, cdp, soakMs) {
  const heaps = [];
  const tStart = Date.now();
  let nextHeap = tStart;
  let wi = 0;
  heaps.push({ ...await heapSample(page, cdp), label: 't0' });

  while (Date.now() - tStart < soakMs) {
    const wp = SOAK_WAYPOINTS[wi % SOAK_WAYPOINTS.length];
    wi += 1;
    await setView(page, { lat: wp.lat, lng: wp.lng, z: wp.z });
    await page.waitForTimeout(800);
    const now = Date.now();
    if (now >= nextHeap) {
      const elapsed = now - tStart;
      heaps.push({
        ...await heapSample(page, cdp),
        label: `t${Math.round(elapsed / 1000)}s`,
        elapsedMs: elapsed
      });
      nextHeap += HEAP_EVERY_MS;
    }
  }
  heaps.push({
    ...await heapSample(page, cdp),
    label: 'tend',
    elapsedMs: Date.now() - tStart
  });

  const longTasks = await page.evaluate(() => window.__qhParityPerf || { longTasks: 0, longTaskTotalMs: 0 });
  return { heaps, longTasks, soakMs: Date.now() - tStart };
}

function heapGrowth(heaps) {
  const used = heaps.map((h) => h.usedJSHeapBytes).filter((n) => typeof n === 'number');
  if (used.length < 2) return null;
  const first = used[0];
  const last = used[used.length - 1];
  // Mốc ~2 phút và ~5 phút nếu có.
  const at2 = heaps.find((h) => (h.elapsedMs || 0) >= 120_000)?.usedJSHeapBytes;
  const at5 = heaps.find((h) => (h.elapsedMs || 0) >= 280_000)?.usedJSHeapBytes || last;
  const pct2to5 = at2 ? ((at5 - at2) / at2) * 100 : null;
  return {
    firstBytes: first,
    lastBytes: last,
    growthPct: ((last - first) / first) * 100,
    at2minBytes: at2 || null,
    at5minBytes: at5,
    growth2to5Pct: pct2to5
  };
}

function toMarkdown(report) {
  const g = report.heapGrowth || {};
  const lines = [
    `# Baseline perf Leaflet`,
    ``,
    `- Thời điểm: \`${report.generatedAt}\``,
    `- Base: \`${report.baseUrl}\``,
    `- Engine: \`${report.engine}\``,
    ``,
    `## Đủ màu sau load`,
    ``,
    `- **${report.fullColour.ms} ms** (firstFill=${report.fullColour.firstFillMs ?? '—'} ms, fills=${report.fullColour.fills ?? '—'}, timedOut=${!!report.fullColour.timedOut})`,
    ``,
    `## Pan/zoom latency (${report.panZoom.samples} mẫu)`,
    ``,
    `| avg | p50 | p95 |`,
    `|-----|-----|-----|`,
    `| ${report.panZoom.avgMs.toFixed(1)} ms | ${report.panZoom.p50Ms.toFixed(1)} ms | ${report.panZoom.p95Ms.toFixed(1)} ms |`,
    ``,
    `## Soak ${Math.round(report.soak.soakMs / 1000)} s — heap mỗi 30 s`,
    ``,
    `| mốc | used JS heap (MB) |`,
    `|-----|-------------------|`,
    ...report.soak.heaps.map((h) => {
      const mb = h.usedJSHeapBytes != null ? (h.usedJSHeapBytes / 1048576).toFixed(1) : '—';
      return `| ${h.label} | ${mb} |`;
    }),
    ``,
    `- Tăng tổng: **${g.growthPct != null ? g.growthPct.toFixed(1) + '%' : '—'}**`,
    `- Tăng phút 2→5: **${g.growth2to5Pct != null ? g.growth2to5Pct.toFixed(1) + '%' : '—'}** (ngưỡng tham chiếu soak ≤ ~20%)`,
    ``,
    `## Long tasks`,
    ``,
    `- Số long task (≥50 ms): **${report.soak.longTasks.longTasks}**`,
    `- Tổng thời lượng long task: **${(report.soak.longTasks.longTaskTotalMs || 0).toFixed(0)} ms**`,
    ``
  ];
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  console.log(`Baseline perf · ${args.base} · engine=${args.engine} · soak=${SOAK_MS}ms`);

  const browser = await launchBrowser({ exposeGc: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const cdp = await page.context().newCDPSession(page).catch(() => null);

  try {
    await gotoApp(page, args.base, args.engine);
    await closeIntro(page);
    await installObservers(page);
    const bound = await bindLeafletMap(page);
    if (!bound) throw new Error('Không gắn được map Leaflet — dừng baseline');

    console.log('Đo đủ màu…');
    const fullColour = await waitFullColour(page);
    console.log(`  fullColour ${fullColour.ms} ms fills=${fullColour.fills}`);

    console.log(`Đo pan/zoom ×${PAN_SAMPLES}…`);
    const panZoom = await measurePanZoom(page);
    console.log(`  avg=${panZoom.avgMs.toFixed(1)} p50=${panZoom.p50Ms.toFixed(1)} p95=${panZoom.p95Ms.toFixed(1)}`);

    console.log(`Soak ${SOAK_MS} ms…`);
    const soakResult = await soak(page, cdp, SOAK_MS);
    const growth = heapGrowth(soakResult.heaps);
    console.log(`  longTasks=${soakResult.longTasks.longTasks} heapGrowth=${growth?.growthPct?.toFixed(1)}%`);

    const report = {
      generatedAt: new Date().toISOString(),
      baseUrl: args.base,
      engine: args.engine,
      fullColour,
      panZoom: {
        samples: panZoom.samples,
        avgMs: panZoom.avgMs,
        p50Ms: panZoom.p50Ms,
        p95Ms: panZoom.p95Ms
      },
      soak: soakResult,
      heapGrowth: growth
    };

    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    const jsonPath = path.join(args.outDir, `leaflet-baseline-${stamp}.json`);
    const mdPath = path.join(args.outDir, `leaflet-baseline-${stamp}.md`);
    const latestJson = path.join(args.outDir, 'leaflet-baseline-latest.json');
    const latestMd = path.join(args.outDir, 'leaflet-baseline-latest.md');

    const json = JSON.stringify(report, null, 2);
    const md = toMarkdown(report);
    fs.writeFileSync(jsonPath, json);
    fs.writeFileSync(mdPath, md);
    fs.writeFileSync(latestJson, json);
    fs.writeFileSync(latestMd, md);
    console.log(`Wrote ${latestJson}`);
    console.log(md);
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
