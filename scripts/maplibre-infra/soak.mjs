/**
 * Soak pan/zoom 5 phút với lớp HT + đẳng thời bật — báo heap đầu/cuối.
 * Không nới ngưỡng (~20% heap phút 2→5 như test-tiles-soak).
 *
 *   SOAK_MS=300000 node scripts/maplibre-infra/soak.mjs
 *   SOAK_MS=30000 node scripts/maplibre-infra/soak.mjs   # thử nhanh
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const SOAK_MS = Math.max(5000, Number(process.env.SOAK_MS) || 300000);
const SAMPLE_MS = Math.max(2000, Number(process.env.SAMPLE_MS) || 30000);
const UPLOAD = process.env.MAPLIBRE_UPLOAD
  || path.join(os.homedir(), 'qh-maplibre-upload', 'layers');
const FIXTURES = path.join(root, 'scripts', 'analysis-client', 'fixtures');
const OUT_JSON = path.join(root, 'artifacts', 'soak-maplibre-step7.json');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
};

function resolveFile(urlPath) {
  const rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel.startsWith('/data/maplibre/analysis/')) {
    const name = rel.slice('/data/maplibre/analysis/'.length);
    const f = path.join(FIXTURES, name);
    if (fs.existsSync(f)) return f;
  }
  if (rel.startsWith('/data/maplibre/')) {
    const name = path.basename(rel);
    const up = path.join(UPLOAD, name);
    if (fs.existsSync(up)) return up;
  }
  if (rel.includes('data-manifest.maplibre')) {
    const m = path.join(UPLOAD, 'data-manifest.maplibre.json');
    if (fs.existsSync(m)) return m;
  }
  let fileRel = rel.endsWith('/') ? `${rel}index.html` : rel;
  const file = path.normalize(path.join(pub, fileRel));
  if (file.startsWith(pub) && fs.existsSync(file) && !fs.statSync(file).isDirectory()) return file;
  return null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  const file = resolveFile(url.pathname);
  if (!file) { res.writeHead(404); res.end('nf'); return; }
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes'
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}

const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const context = await browser.newContext();
const page = await context.newPage();
await page.goto(`${base}/?engine=maplibre&ll=16.4625,107.5865,14`, {
  waitUntil: 'load',
  timeout: 120000
});
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });

const fixManifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'data-manifest.json'), 'utf8'));
let manifest = { layers: {}, files: {} };
const manPath = path.join(UPLOAD, 'data-manifest.maplibre.json');
if (fs.existsSync(manPath)) manifest = JSON.parse(fs.readFileSync(manPath, 'utf8'));
manifest.files = { ...(manifest.files || {}), ...(fixManifest.files || {}) };
manifest.urls = {};
for (const [k, hash] of Object.entries(fixManifest.files || {})) {
  const name = k.replace(/^maplibre\/analysis\//, '');
  manifest.urls[k] = `${base}/data/maplibre/analysis/${name}?v=${hash}`;
}

await page.evaluate(async ({ manifest, baseUrl }) => {
  const map = window.__maplibreProto.map;
  const mod = await import('/js/maplibre/infra/index.js');
  const infra = mod.initInfra(map, {
    manifest,
    beforeId: 'slot-tools',
    dataBase: `${baseUrl}/data/`,
    forceInlineAnalysis: true,
    forceInlineGeo: true,
    analysisOpts: { forceInline: true, artifactUrls: manifest.urls, useCacheStorage: false },
    htPoints: [
      { lat: 16.4625, lng: 107.5865, type: '3-MN', approved: true },
      { lat: 16.4700, lng: 107.5950, type: '7-YT', approved: true },
      { lat: 16.4550, lng: 107.5750, type: '4-TH', approved: true }
    ]
  });
  await infra.ready;
  await infra.showRadius([107.5865, 16.4625], 800);
  await infra.showIsochrone([107.5865, 16.4625], { radiusM: 800, withLineMetrics: true });
  infra.setLayerVisible('htktMarkers', true);
  infra.setLayerVisible('isochrone', true);
  infra.setLayerVisible('flow', true);
  for (const id of infra.getCnLayers()) infra.setLayerVisible(id, true);
  window.__maplibreInfra = infra;
}, { manifest, baseUrl: base });

async function heap() {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  // fallback measure
  const js = await page.evaluate(() => {
    const m = performance.memory;
    return m ? { usedJSHeapSize: m.usedJSHeapSize, totalJSHeapSize: m.totalJSHeapSize } : null;
  });
  return {
    cdpUsed: usedSize,
    jsHeap: js?.usedJSHeapSize || null,
    mb: js ? +(js.usedJSHeapSize / 1048576).toFixed(2) : (usedSize ? +(usedSize / 1048576).toFixed(2) : null)
  };
}

const samples = [];
const t0 = Date.now();
samples.push({ t: 0, ...(await heap()) });

const centers = [
  [16.4625, 107.5865],
  [16.4700, 107.6000],
  [16.4500, 107.5700],
  [16.4800, 107.5900],
  [16.4550, 107.6100]
];
let i = 0;
while (Date.now() - t0 < SOAK_MS) {
  const [lat, lng] = centers[i % centers.length];
  const z = 13 + (i % 4);
  await page.evaluate(({ lat, lng, z }) => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [lng, lat], zoom: z });
  }, { lat, lng, z });
  await page.waitForTimeout(Math.min(2500, SAMPLE_MS / 2));
  // pan nhẹ
  await page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const c = map.getCenter();
    map.panBy([40 - (Math.random() * 80), 30 - (Math.random() * 60)], { duration: 400 });
    return [c.lng, c.lat];
  });
  await page.waitForTimeout(600);
  if ((Date.now() - t0) >= samples.length * SAMPLE_MS) {
    samples.push({ t: Date.now() - t0, ...(await heap()) });
  }
  i += 1;
}
samples.push({ t: Date.now() - t0, ...(await heap()) });

const first = samples[0];
const last = samples[samples.length - 1];
const mid = samples.find((s) => s.t >= 120000) || samples[Math.floor(samples.length / 2)];
const end = last;
const pct = (a, b) => (a && b ? +(((b - a) / a) * 100).toFixed(2) : null);
const report = {
  soakMs: SOAK_MS,
  sampleMs: SAMPLE_MS,
  heapStartMb: first.mb,
  heapEndMb: last.mb,
  heapDeltaPct: pct(first.jsHeap || first.cdpUsed, last.jsHeap || last.cdpUsed),
  heapMin2to5Pct: mid && end
    ? pct(mid.jsHeap || mid.cdpUsed, end.jsHeap || end.cdpUsed)
    : null,
  thresholdPct: 20,
  pass: (() => {
    const d = pct(mid?.jsHeap || mid?.cdpUsed || first.jsHeap, end.jsHeap || end.cdpUsed);
    return d == null || d <= 20;
  })(),
  samples
};

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));

console.log(JSON.stringify({
  ok: report.pass,
  heapStartMb: report.heapStartMb,
  heapEndMb: report.heapEndMb,
  heapDeltaPct: report.heapDeltaPct,
  heapMin2to5Pct: report.heapMin2to5Pct,
  soakMs: report.soakMs,
  out: OUT_JSON
}, null, 2));

await browser.close();
server.close();
process.exit(report.pass ? 0 : 1);
