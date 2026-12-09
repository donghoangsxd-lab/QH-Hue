#!/usr/bin/env node
/**
 * Chụp MapLibre vs Leaflet cùng khung vài cầu lớn + soak MapLibre 5 phút.
 * Stub /api + /gcs. Không gọi production.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs/screenshots/maplibre-bridges');
const ART = path.join(root, 'artifacts/bridges');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ART, { recursive: true });

const BRIDGES = [
  { name: 'truong-tien', lat: 16.469071, lng: 107.588875, z: 16 },
  { name: 'phu-xuan', lat: 16.465713, lng: 107.58524, z: 16 },
  { name: 'da-vien', lat: 16.458493, lng: 107.571969, z: 16 },
  { name: 'hue-center', lat: 16.4675, lng: 107.5905, z: 15 }
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('nf');
      return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const stat = fs.statSync(file);
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch {
    /* cài tạm */
  }
  const prefix = path.join(root, '.cache/playwright-core');
  fs.mkdirSync(prefix, { recursive: true });
  const candidate = path.join(prefix, 'node_modules/playwright-core/index.js');
  if (!fs.existsSync(candidate)) {
    const inst = spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: true
    });
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function pathToFileUrl(p) {
  return pathToFileURL(path.resolve(p)).href;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

async function waitMap(page, engine, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const ok = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        const m = window.__maplibreProto?.map;
        return !!(m && m.loaded?.() !== false && window.__maplibreBridges);
      }
      return !!(window.map || window.L);
    }, engine);
    if (ok) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

async function shot(page, base, engine, view) {
  const q = engine === 'maplibre'
    ? `?engine=maplibre&ll=${view.lat},${view.lng},${view.z}`
    : `?ll=${view.lat},${view.lng},${view.z}`;
  await page.goto(`${base}/${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitMap(page, engine, 25000);
  if (engine === 'maplibre') {
    await page.evaluate(async (v) => {
      const m = window.__maplibreProto?.map;
      if (!m) return;
      m.jumpTo({ center: [v.lng, v.lat], zoom: v.z });
      window.__maplibreBridges?.setVisible?.(true);
      await new Promise((r) => setTimeout(r, 800));
    }, view);
  } else {
    await page.evaluate((v) => {
      const m = window.map;
      if (m?.setView) m.setView([v.lat, v.lng], v.z, { animate: false });
    }, view);
    await page.waitForTimeout(1200);
  }
  const file = path.join(OUT, `${view.name}-${engine}.png`);
  await page.screenshot({ path: file, fullPage: false });
  fs.copyFileSync(file, path.join(ART, path.basename(file)));
  return file;
}

async function soak(page, base, ms = 5 * 60 * 1000) {
  await page.goto(`${base}/?engine=maplibre&ll=16.469071,107.588875,15`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);
  await waitMap(page, 'maplibre', 30000);
  await page.evaluate(() => window.__maplibreBridges?.setVisible?.(true));

  const samples = [];
  const t0 = Date.now();
  const centers = [
    [107.588875, 16.469071],
    [107.58524, 16.465713],
    [107.571969, 16.458493],
    [107.5905, 16.4675],
    [107.6, 16.47]
  ];
  let i = 0;
  while (Date.now() - t0 < ms) {
    const c = centers[i % centers.length];
    i += 1;
    await page.evaluate(async (center) => {
      const m = window.__maplibreProto?.map;
      if (!m) return;
      m.easeTo({ center, zoom: 14 + (Math.random() * 3), duration: 600 });
      await new Promise((r) => setTimeout(r, 700));
      m.panBy([80 - Math.random() * 160, 60 - Math.random() * 120], { duration: 400 });
    }, c);
    if (global.gc) {
      try { global.gc(); } catch { /* */ }
    }
    const heap = await page.evaluate(() => {
      const mem = performance.memory;
      return mem ? { used: mem.usedJSHeapSize, total: mem.totalJSHeapSize } : null;
    });
    samples.push({ t: Date.now() - t0, heap });
    await page.waitForTimeout(1500);
  }

  const at = (min) => samples.find((s) => s.t >= min * 60 * 1000) || samples[samples.length - 1];
  const a = at(2);
  const b = at(5) || samples[samples.length - 1];
  const ua = a?.heap?.used || 0;
  const ub = b?.heap?.used || 0;
  const growthPct = ua ? ((ub - ua) / ua) * 100 : null;
  const report = {
    samples: samples.length,
    heap_min2: ua,
    heap_min5: ub,
    growthPct: growthPct != null ? Math.round(growthPct * 10) / 10 : null,
    ok: growthPct == null || growthPct <= 20
  };
  fs.writeFileSync(path.join(ART, 'soak-bridges.json'), `${JSON.stringify({ report, samples }, null, 2)}\n`);
  fs.writeFileSync(path.join(OUT, 'soak-bridges.json'), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const chromium = await loadChromium();
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome'
].find((p) => fs.existsSync(p));
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath,
  args: ['--js-flags=--expose-gc', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

const shots = [];
for (const view of BRIDGES) {
  shots.push(await shot(page, base, 'maplibre', view));
  shots.push(await shot(page, base, 'leaflet', view));
}

const soakMs = Number(process.env.SOAK_MS || 5 * 60 * 1000);
const soakReport = await soak(page, base, soakMs);

await browser.close();
server.close();

console.log(JSON.stringify({ ok: true, shots: shots.length, out: OUT, soak: soakReport }, null, 2));
