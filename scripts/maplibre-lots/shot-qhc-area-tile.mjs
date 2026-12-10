#!/usr/bin/env node
/**
 * Chụp MapLibre QHC: diện tích lô (không còn «—») + viền chọn đủ mảnh tile.
 * Cặp cùng fitBounds Leaflet; crop panel + outline.
 *
 *   node scripts/maplibre-lots/shot-qhc-area-tile.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-qhc-area-tile');
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);

const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';
/** Khung Kinh thành / trung tâm Huế — QHC 1/25k trong lớp gộp qhc_10000. */
const BBOX = [107.575, 16.455, 107.595, 16.475]; // west,south,east,north
const PAD = 48;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    try {
      const headers = {};
      if (req.headers.range) headers.Range = req.headers.range;
      headers.Origin = UPSTREAM;
      const up = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, { headers });
      const out = { 'cache-control': 'no-store' };
      const ct = up.headers.get('content-type');
      if (ct) out['content-type'] = ct;
      const cr = up.headers.get('content-range');
      if (cr) out['content-range'] = cr;
      const cl = up.headers.get('content-length');
      if (cl) out['content-length'] = cl;
      const ar = up.headers.get('accept-ranges');
      if (ar) out['accept-ranges'] = ar;
      res.writeHead(up.status, out);
      res.end(Buffer.from(await up.arrayBuffer()));
    } catch (err) {
      res.writeHead(502);
      res.end(String(err));
    }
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
      const buf = Buffer.alloc(end - start + 1);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(buf.length),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes'
      });
      res.end(buf);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size) });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].filter(Boolean)) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function loadPlaywright() {
  const candidates = [
    path.join(root, 'node_modules/playwright-core'),
    path.join(root, '../QH-Hue-wt-ml-display2c/node_modules/playwright-core'),
    path.join(root, '../QH-Hue-wt-fix317-904e/node_modules/playwright-core'),
    'playwright-core',
    'playwright'
  ];
  for (const c of candidates) {
    try { return require(c); } catch { /* */ }
  }
  throw new Error('Không tìm thấy playwright-core (không cài thêm gói)');
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll(
      '.ov-root, #overviewPanel, #overviewModal, #introOverlay, #whatsNewPanel, #faqPanel, .toast, #appToast'
    ).forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.getElementById('btnCloseOverview')?.click();
  });
}

async function openQhc(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!(window.__maplibreAxes?.applyLevelToGl && window.__maplibreProto?.map && window.__maplibreProto?.paintInfo),
      null,
      { timeout: 120000 }
    );
  }
  await page.evaluate(async () => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { await window.showAxis?.('quyhoach'); } catch { /* */ }
    document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click();
    document.querySelector('#axisSelect option[value="quyhoach"]')?.parentElement
      && (document.getElementById('axisSelect').value = 'quyhoach');
    document.getElementById('axisSelect')?.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.hidden = false;
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('.level-pick-btn[data-level="qhc10"]')?.click();
    try { window.__maplibreAxes?.applyLevelToGl?.('qhc10'); } catch { /* */ }
    try {
      window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhc_10000', true);
      window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhpk_2000', false);
      window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhct_500', false);
    } catch { /* */ }
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!window.__maplibreProto?.map?.getSource?.('plan-qhc_10000'),
      null,
      { timeout: 120000 }
    );
    await page.waitForTimeout(2000);
  } else {
    await page.waitForTimeout(1500);
  }
}

async function fitBbox(page, engine) {
  const [w, s, e, n] = BBOX;
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!(window.__maplibreProto?.map?.fitBounds || window.__qhMap?.fitBounds),
      null,
      { timeout: 90000 }
    );
    await page.evaluate(({ w, s, e, n, PAD }) => {
      const map = window.__maplibreProto?.map || window.__qhMap;
      map.fitBounds([[w, s], [e, n]], { padding: PAD, maxZoom: 16, duration: 0 });
    }, { w, s, e, n, PAD });
  } else {
    await page.evaluate(async () => {
      if (!window.__qhMap) {
        const mod = await import('/js/mapEngine.js');
        window.__qhMap = mod.map;
      }
    });
    await page.waitForFunction(
      () => !!(window.__qhMap?.fitBounds),
      null,
      { timeout: 90000 }
    );
    await page.evaluate(({ w, s, e, n, PAD }) => {
      const map = window.__qhMap;
      const L = window.L;
      map.fitBounds(L.latLngBounds([s, w], [n, e]), { padding: [PAD, PAD], maxZoom: 16, animate: false });
    }, { w, s, e, n, PAD });
  }
  await page.waitForTimeout(1500);
}

function cropPng(buf, { left, top, width, height }) {
  const src = PNG.sync.read(buf);
  const w = Math.min(width, src.width - left);
  const h = Math.min(height, src.height - top);
  const dst = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const si = ((top + y) * src.width + (left + x)) << 2;
      const di = (y * w + x) << 2;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = src.data[si + 3];
    }
  }
  return PNG.sync.write(dst);
}

async function shotEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const q = engine === 'leaflet' ? 'engine=leaflet&intro=0' : 'engine=maplibre&intro=0';
  await page.goto(`${base}/?${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await openQhc(page, engine);
  await fitBbox(page, engine);
  await closeIntro(page);

  let pick = null;
  if (engine === 'maplibre') {
    pick = await page.evaluate(async () => {
      const map = window.__qhMap || window.__maplibreProto?.map;
      const lots = window.__maplibreLots?.api;
      if (!map || !lots) return { ok: false, reason: 'no-lots-api' };

      const sourceIds = (map.getStyle()?.sources && Object.keys(map.getStyle().sources)) || [];
      const planSrc = sourceIds.find((id) => id === 'plan-qhc_10000' || id.startsWith('plan-qhc'));
      if (!planSrc) return { ok: false, reason: 'no-qhc-source', sourceIds };

      const waitIdle = () => new Promise((resolve) => {
        if (map.loaded?.()) resolve();
        else map.once('idle', resolve);
        setTimeout(resolve, 4000);
      });
      await waitIdle();

      const all = map.querySourceFeatures(planSrc, { sourceLayer: 'lots' }) || [];
      const byId = new Map();
      for (const f of all) {
        const id = String(f.id ?? f.properties?.id ?? '');
        if (!id) continue;
        if (!byId.has(id)) byId.set(id, []);
        byId.get(id).push(f);
      }
      let best = null;
      for (const [id, pieces] of byId) {
        const props = pieces[0]?.properties || {};
        const hasArea = Number(props.dien_tich_m2 || props.area_m2 || props.area || 0) > 0;
        const approxArea = Number(props.dien_tich_m2 || 0)
          || pieces.reduce((s, p) => {
            try {
              const g = p.geometry;
              if (!g) return s;
              // bbox proxy
              const ring = g.type === 'Polygon' ? g.coordinates[0]
                : (g.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : null);
              if (!ring?.length) return s;
              let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
              for (const c of ring) {
                minX = Math.min(minX, c[0]); maxX = Math.max(maxX, c[0]);
                minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]);
              }
              return s + Math.abs((maxX - minX) * (maxY - minY)) * 111320 * 111320 * 0.9;
            } catch { return s; }
          }, 0);
        // Tránh hành lang GT hàng nghìn ha (viền mảnh trong viewport trông như tam giác).
        if (approxArea > 800000) continue; // > ~80 ha
        const score = (pieces.length > 1 ? 200 : 0)
          + (hasArea ? 0 : 120)
          + Math.min(pieces.length, 20)
          + (approxArea > 500 && approxArea < 200000 ? 40 : 0);
        if (!best || score > best.score) best = { id, pieces, hasArea, score, props, approxArea };
      }
      if (!best) return { ok: false, reason: 'no-features', n: all.length };

      // Zoom sát bbox mọi mảnh (cùng id) để thấy highlight đủ lô trong khung.
      try {
        let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
        const walk = (node) => {
          if (!Array.isArray(node)) return;
          if (node.length >= 2 && typeof node[0] === 'number') {
            minX = Math.min(minX, node[0]); maxX = Math.max(maxX, node[0]);
            minY = Math.min(minY, node[1]); maxY = Math.max(maxY, node[1]);
            return;
          }
          for (const c of node) walk(c);
        };
        for (const p of best.pieces) walk(p.geometry?.coordinates);
        if (Number.isFinite(minX)) {
          map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 64, maxZoom: 17, duration: 0 });
          await waitIdle();
        }
      } catch { /* */ }

      const feat = {
        type: 'Feature',
        id: best.id,
        source: planSrc,
        sourceLayer: 'lots',
        properties: { ...best.props },
        geometry: best.pieces[0].geometry
      };
      // Xóa dien_tich để chứng minh fallback geometry (chỉ trong test).
      if (best.hasArea) {
        delete feat.properties.dien_tich_m2;
        delete feat.properties.dien_tich_ha;
        delete feat.properties.area_m2;
        delete feat.properties.area;
      }
      const mode = lots.selectFeature(feat);
      await waitIdle();
      lots.refreshSelectionGeom?.({ render: true });
      await waitIdle();

      const sel = lots.getSelection?.() || [];
      const area = sel[0]?.areaM2 || Number(sel[0]?.props?.dien_tich_m2) || 0;
      const areaText = document.querySelector('.lp-metric-area b, .lp-metric.lp-metric-area b')?.textContent?.trim()
        || document.querySelector('.lp-metrics b')?.textContent?.trim()
        || '';
      const geom = sel[0]?.feat?.geometry;
      const outlineCoords = JSON.stringify(geom?.coordinates || '').length;
      const outlineType = geom?.type || null;

      // Khóa hover để viền chọn không bị mousemove ghi đè bằng mảnh clip.
      try { lots._shotLock = true; } catch { /* */ }

      return {
        ok: true,
        mode,
        id: best.id,
        piecesLoaded: best.pieces.length,
        hadAreaInTile: best.hasArea,
        areaM2: area,
        areaText,
        outlineCoords,
        outlineType,
        panelOpen: !!document.querySelector('.maplibre-lot-card, #maplibreLotsPanel .land-popup')
      };
    });
  }

  if (engine === 'leaflet') {
    // Bấm giữa khung sau fitBounds để mở thẻ lô Leaflet (so panel).
    try {
      const canvas = page.locator('#map .leaflet-container, #map').first();
      const box = await canvas.boundingBox();
      if (box) {
        await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.48);
        await page.waitForTimeout(1200);
      }
    } catch { /* */ }
  }

  await page.waitForTimeout(800);
  const fullPath = path.join(OUT, `${engine}-full.png`);
  await page.screenshot({ path: fullPath, fullPage: false });

  const panelSel = [
    '#planInfoSlot .land-popup',
    '#planInfoSlot .land-lot-popup',
    '#maplibreLotsPanel .land-popup',
    '.maplibre-lot-card',
    '.land-lot-popup',
    '#planInfoSlot'
  ].join(', ');
  const panel = page.locator(panelSel).first();
  if (await panel.count()) {
    const panelPath = path.join(OUT, `${engine}-panel-area.png`);
    try {
      await panel.screenshot({ path: panelPath });
    } catch {
      const box = await panel.boundingBox().catch(() => null);
      if (box) {
        const full = await page.screenshot({ type: 'png' });
        fs.writeFileSync(panelPath, cropPng(full, {
          left: Math.max(0, Math.floor(box.x) - 4),
          top: Math.max(0, Math.floor(box.y) - 4),
          width: Math.ceil(box.width) + 8,
          height: Math.ceil(box.height) + 8
        }));
      }
    }
  }

  const fullBuf = fs.readFileSync(fullPath);
  // Crop giữa khung — viền lô sau khi fitBounds đủ mảnh.
  const crop = cropPng(fullBuf, { left: 420, top: 160, width: 560, height: 460 });
  fs.writeFileSync(path.join(OUT, `${engine}-crop-outline.png`), crop);
  if (engine === 'maplibre') {
    fs.writeFileSync(path.join(OUT, 'maplibre-zoom-tile-seam.png'), crop);
  }

  await page.close();
  return { engine, pick, fullPath };
}

const report = { base, bbox: BBOX, results: [] };
try {
  for (const engine of ['maplibre', 'leaflet']) {
    try {
      report.results.push(await shotEngine(engine));
    } catch (err) {
      report.results.push({ engine, error: String(err && err.message || err) });
      console.error(engine, 'shot failed:', err);
    }
  }
} finally {
  await browser.close();
  server.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
const ml = report.results.find((r) => r.engine === 'maplibre')?.pick;
console.log(JSON.stringify({ out: OUT, maplibre: ml }, null, 2));
if (!ml?.ok) {
  console.error('MapLibre pick failed', ml);
  process.exitCode = 1;
} else if (!(ml.areaM2 > 0) && !/[\d]/.test(ml.areaText || '')) {
  console.error('Area still empty', ml);
  process.exitCode = 1;
} else {
  console.log('shot-qhc-area-tile: OK');
}
