// Chụp B12 (planMap lệch tâm) + B13 (địa hình LUT) MapLibre vs Leaflet; soak pan/zoom địa hình.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const pub = path.join(root, 'public');
const OUT = __dirname;
const SOAK_MS = Number(process.env.SOAK_MS || 120000);
const VIEW = { width: 1280, height: 800 };
const LL = { lng: 107.5865, lat: 16.4625, z: 12 };
const TERRAIN_LL = { lng: 107.55, lat: 16.35, z: 11 }; // đồi núi phía nam Huế

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

fs.mkdirSync(OUT, { recursive: true });

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    // Glyph/PBF: 404 để MapLibre bỏ nhãn; JSON API: object rỗng.
    if (/\.pbf$/i.test(url.pathname) || /\/glyphs\//i.test(url.pathname)) {
      res.writeHead(404);
      res.end('nf');
      return;
    }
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
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(stat.size),
    'accept-ranges': 'bytes'
  });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const require = createRequire(import.meta.url);
let chromium;
try {
  const mod = await import(pathToFileURL(
    path.join(root, '.tools/node_modules/playwright-core/index.js')
  ).href);
  chromium = mod.chromium || mod.default?.chromium;
} catch {
  const mod = require('playwright-core');
  chromium = mod.chromium || mod.default?.chromium;
}
if (!chromium) throw new Error('playwright-core chromium không nạp được');

const chromeCandidates = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win/chrome.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1148/chrome-win/chrome.exe'),
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].filter(Boolean);

const executablePath = chromeCandidates.find((p) => fs.existsSync(p));
if (!executablePath) throw new Error('Không tìm thấy Chromium/Chrome');

const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});

async function prepPage(engine, cam = LL) {
  const page = await browser.newPage({ viewport: VIEW });
  await page.addInitScript(() => {
    try {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    } catch { /* */ }
    try {
      localStorage.setItem('qh_split_kind', 'offset');
      localStorage.setItem('qhhue_intro_off', '1');
    } catch { /* */ }
  });
  const engQ = engine === 'maplibre' ? 'engine=maplibre&' : '';
  const q = `?${engQ}ll=${cam.lat},${cam.lng},${cam.z}`;
  await page.goto(`${base}/${q}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.querySelectorAll('.overview-open, .ov-open').forEach((el) => {
      el.classList.remove('overview-open', 'ov-open');
    });
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 10000);
      });
    });
  } else {
    await page.waitForFunction(
      () => document.getElementById('map')?.classList?.contains('leaflet-container')
        || !!document.querySelector('#map.leaflet-container, #map .leaflet-pane'),
      null,
      { timeout: 90000 }
    );
    await page.waitForTimeout(2500);
  }
  return page;
}

async function waitIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 6000);
      });
    });
  } else {
    await page.waitForTimeout(2500);
  }
}

async function enableOffsetSplit(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const api = window.__maplibreProto;
      await api.setSplitKindGl?.('offset');
      await api.setSplitGl?.(true);
    });
  } else {
    await page.evaluate(() => {
      // Leaflet: bấm menu nếu có API global qua click UI
      const btn = document.getElementById('btnToggleCompare');
      const menu = document.getElementById('compareChooser');
      if (btn && menu) {
        btn.click();
        const item = menu.querySelector('[data-split-kind="offset"]');
        item?.click();
      }
    });
  }
  await page.waitForTimeout(1500);
  await waitIdle(page, engine);
  const state = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      return {
        split: !!window.__maplibreProto?.isSplitGlOn?.(),
        kind: window.__maplibreProto?.getSplitKindGl?.(),
        bodyOffset: document.body.classList.contains('split-offset'),
        planMaps: document.querySelectorAll('.maplibregl-map').length
      };
    }
    return {
      bodyOffset: document.body.classList.contains('split-offset'),
      compareOn: document.body.classList.contains('compare-on'),
      planOn: document.body.classList.contains('plan-on')
    };
  }, engine);
  return state;
}

async function enableTerrain(page, engine) {
  // Mở tab Lớp môi trường nếu cần để slider/legend hiện
  await page.evaluate(() => {
    document.getElementById('btnDockEnv')?.click();
  });
  await page.waitForTimeout(400);
  await page.evaluate(async (eng) => {
    const chk = document.getElementById('chk_terrain');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      await new Promise((r) => { map.once('idle', r); setTimeout(r, 10000); });
    }
  }, engine);
  await waitIdle(page, engine);
  return page.evaluate((eng) => {
    const map = eng === 'maplibre' ? window.__maplibreProto?.map : null;
    return {
      checked: !!document.getElementById('chk_terrain')?.checked,
      legendHidden: !!document.getElementById('terrainLegend')?.hidden,
      legendDisplay: document.getElementById('terrainLegend')?.style?.display || '',
      layer: eng === 'maplibre' ? !!map?.getLayer?.('terrain-color-relief') : true,
      vis: eng === 'maplibre' ? map?.getLayoutProperty?.('terrain-color-relief', 'visibility') : null
    };
  }, engine);
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, type: 'png' });
  return file;
}

async function cropCenter(page, name, size = 360) {
  const file = path.join(OUT, name);
  const clip = {
    x: Math.round((VIEW.width - size) / 2),
    y: Math.round((VIEW.height - size) / 2) - 20,
    width: size,
    height: size
  };
  await page.screenshot({ path: file, type: 'png', clip });
  return file;
}

const report = { shots: [], soak: null, chrome: executablePath };

// —— B12 planMap offset ——
for (const engine of ['maplibre', 'leaflet']) {
  const page = await prepPage(engine, LL);
  const st = await enableOffsetSplit(page, engine);
  await shot(page, `${engine}-planmap-offset.png`);
  await cropCenter(page, `${engine}-planmap-offset-crop.png`, 400);
  report.shots.push({ engine, kind: 'planmap-offset', state: st });
  await page.close();
}

// —— B13 terrain ——
for (const engine of ['maplibre', 'leaflet']) {
  const page = await prepPage(engine, TERRAIN_LL);
  if (engine === 'maplibre') {
    await page.evaluate(async () => { await window.__maplibreProto?.setSplitGl?.(false); });
  }
  const st = await enableTerrain(page, engine);
  await shot(page, `${engine}-terrain.png`);
  await cropCenter(page, `${engine}-terrain-crop.png`, 420);
  report.shots.push({ engine, kind: 'terrain', state: st });
  if (engine === 'maplibre') {
    const soak = await page.evaluate(async ({ ms, cam }) => {
      const map = window.__maplibreProto.map;
      const t0 = performance.now();
      const samples = [];
      let moves = 0;
      let errors = 0;
      const onErr = () => { errors += 1; };
      map.on('error', onErr);
      const mem0 = performance.memory ? performance.memory.usedJSHeapSize : null;
      const path = [
        { lng: cam.lng, lat: cam.lat, z: cam.z },
        { lng: cam.lng + 0.15, lat: cam.lat - 0.08, z: cam.z + 1 },
        { lng: cam.lng - 0.1, lat: cam.lat + 0.05, z: cam.z },
        { lng: cam.lng + 0.05, lat: cam.lat + 0.12, z: cam.z + 2 },
        { lng: cam.lng - 0.2, lat: cam.lat - 0.05, z: cam.z + 1 },
        { lng: cam.lng, lat: cam.lat, z: cam.z }
      ];
      while (performance.now() - t0 < ms) {
        for (const p of path) {
          if (performance.now() - t0 >= ms) break;
          const stepT = performance.now();
          map.jumpTo({ center: [p.lng, p.lat], zoom: p.z });
          await new Promise((r) => { map.once('idle', r); setTimeout(r, 4000); });
          moves += 1;
          const heap = performance.memory ? performance.memory.usedJSHeapSize : null;
          samples.push({
            t: Math.round(performance.now() - t0),
            moveMs: Math.round(performance.now() - stepT),
            heap,
            z: p.z
          });
        }
      }
      map.off('error', onErr);
      const mem1 = performance.memory ? performance.memory.usedJSHeapSize : null;
      return {
        durationMs: Math.round(performance.now() - t0),
        moves,
        errors,
        heapStart: mem0,
        heapEnd: mem1,
        heapDeltaPct: mem0 && mem1 ? Math.round(((mem1 - mem0) / mem0) * 1000) / 10 : null,
        samples
      };
    }, { ms: SOAK_MS, cam: TERRAIN_LL });
    report.soak = {
      ...soak,
      note: 'color-relief + raster-dem Terrarium AWS; GPU decode. Rủi ro: 2 map (split) × DEM tăng VRAM; pan nhanh tải nhiều ô AWS.',
      layer: 'terrain-color-relief',
      source: 'raster-dem terrarium AWS'
    };
    fs.writeFileSync(path.join(OUT, 'soak.json'), JSON.stringify(report.soak, null, 2));
  }
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
await browser.close();
server.close();
console.log(JSON.stringify({ out: OUT, shots: report.shots.length, soakMoves: report.soak?.moves, heapDeltaPct: report.soak?.heapDeltaPct }, null, 2));
