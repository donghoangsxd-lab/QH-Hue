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
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('.level-pick-btn[data-level="qhc25"]')?.click();
    try { window.__maplibreAxes?.applyLevelToGl?.('qhc25'); } catch { /* */ }
    try { window.setLevel?.('qhc25'); } catch { /* */ }
    // Bật lớp vision 1/25.000 (Leaflet chk_qhc25).
    const chk = document.getElementById('chk_qhc25');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!(window.__maplibreProto?.map?.getSource?.('axis-qhc25-vision')
        || window.__maplibreProto?.map?.getLayer?.('axis-qhc25-vision-fill')),
      null,
      { timeout: 120000 }
    ).catch(() => {});
    await page.waitForTimeout(2500);
  } else {
    await page.waitForTimeout(2500);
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

async function shotEngine(engine, shared = {}) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const q = engine === 'leaflet' ? 'engine=leaflet&intro=0' : 'engine=maplibre&intro=0';
  await page.goto(`${base}/?${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await openQhc(page, engine);
  await fitBbox(page, engine);
  await closeIntro(page);

  let pick = null;
  const reportShared = shared;
  if (engine === 'maplibre') {
    pick = await page.evaluate(async () => {
      const map = window.__qhMap || window.__maplibreProto?.map;
      const lots = window.__maplibreLots?.api;
      if (!map || !lots) return { ok: false, reason: 'no-lots-api' };

      const waitIdle = () => new Promise((resolve) => {
        if (map.loaded?.()) resolve();
        else map.once('idle', resolve);
        setTimeout(resolve, 4000);
      });
      await waitIdle();

      const SRC = 'axis-qhc25-vision';
      if (!map.getSource(SRC)) {
        return {
          ok: false,
          reason: 'no-qhc25-vision-source',
          sourceIds: Object.keys(map.getStyle()?.sources || {})
        };
      }

      const all = map.querySourceFeatures(SRC) || [];
      const haOf = (f) => {
        const props = f.properties || {};
        const attr = Number(props.a);
        if (attr > 0) return attr; // QHC25: `a` đã là ha (zoneAreaHa)
        try {
          if (typeof turf !== 'undefined' && f.geometry) return turf.area(f) / 10000;
        } catch { /* */ }
        return 0;
      };
      let best = null;
      for (const f of all) {
        const props = f.properties || {};
        const id = String(f.id ?? props.id ?? '');
        const ha = haOf(f);
        // Ưu tiên ~13,98 ha (ảnh PR #325); bỏ hành lang GT lớn.
        if (!(ha >= 10 && ha <= 20)) continue;
        const score = 200 - Math.abs(ha - 13.98) * 10;
        if (!best || score > best.score) {
          best = { id, f, props, areaM2: ha * 10000, ha, score };
        }
      }
      if (!best) {
        for (const f of all) {
          const props = f.properties || {};
          const ha = haOf(f);
          if (!(ha >= 5 && ha <= 40)) continue;
          const score = 100 - Math.abs(ha - 13.98) * 5;
          if (!best || score > best.score) {
            best = { id: String(f.id ?? ''), f, props, areaM2: ha * 10000, ha, score };
          }
        }
      }
      if (!best) return { ok: false, reason: 'no-features', n: all.length, sampleHa: all.slice(0, 5).map(haOf) };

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
        walk(best.f.geometry?.coordinates);
        if (Number.isFinite(minX)) {
          map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 80, maxZoom: 15, duration: 0 });
          await waitIdle();
        }
      } catch { /* */ }

      const feat = {
        type: 'Feature',
        id: best.id,
        source: SRC,
        properties: { ...best.props, cap: 'qhc25', pickLevel: 'qhc25' },
        geometry: best.f.geometry
      };
      // Nạp ranh phường trước khi dựng thẻ (wardNameAt).
      try {
        const pie = await import('/js/maplibre/htPieCluster.js');
        await pie.ensureWardsLoaded?.();
      } catch { /* */ }

      const mode = lots.selectFeature(feat);
      await waitIdle();
      lots.refreshSelectionGeom?.({ render: true });
      await waitIdle();
      // Chờ ensureWardsLoaded → paintPopup lần 2.
      await new Promise((r) => setTimeout(r, 800));

      const sel = lots.getSelection?.() || [];
      const area = sel[0]?.areaM2 || best.areaM2 || 0;
      const areaText = document.querySelector('.lp-metric-area b, .lp-metric.lp-metric-area b')?.textContent?.trim()
        || '';
      const wardText = [...document.querySelectorAll('.lp-metric b, .lp-metrics b')]
        .map((el) => el.textContent?.trim())
        .find((t) => /Phường|Xã|Thị/.test(t || '')) || '';
      const hasDashMetrics = /Mật độ XD|Hệ số sử dụng|Chiều cao/.test(
        document.querySelector('.maplibre-lot-card, #planInfoSlot')?.innerText || ''
      );

      let center = null;
      try {
        if (typeof turf !== 'undefined') {
          const c = turf.centroid(feat).geometry.coordinates;
          center = { lng: c[0], lat: c[1] };
        }
      } catch { /* */ }

      try { lots._shotLock = true; } catch { /* */ }

      const host = document.querySelector('#maplibreLotsPanel, #planInfoSlot');
      const hostRect = host?.getBoundingClientRect?.();
      return {
        ok: true,
        mode,
        id: best.id,
        pickHa: best.ha,
        propsA: best.props?.a,
        areaM2: area,
        areaText,
        wardText,
        hasDashMetrics,
        center,
        hostOpen: host?.classList?.contains('is-open'),
        hostBox: hostRect ? { w: hostRect.width, h: hostRect.height, x: hostRect.x, y: hostRect.y } : null,
        panelOpen: !!document.querySelector('.maplibre-lot-card, #maplibreLotsPanel .land-popup, #planInfoSlot .land-popup'),
        panelText: (document.querySelector('.maplibre-lot-card, #planInfoSlot .land-popup, #maplibreLotsPanel')?.innerText || '').slice(0, 400)
      };
    });
  }

  if (engine === 'leaflet') {
    const center = reportShared?.center;
    try {
      if (center?.lat != null) {
        await page.evaluate(({ lat, lng }) => {
          const map = window.__qhMap;
          if (!map || !window.L) return;
          map.setView([lat, lng], 15, { animate: false });
        }, center);
        await page.waitForTimeout(800);
        const screen = await page.evaluate(({ lat, lng }) => {
          const map = window.__qhMap;
          const pt = map.latLngToContainerPoint([lat, lng]);
          const rect = map.getContainer().getBoundingClientRect();
          return { x: rect.left + pt.x, y: rect.top + pt.y };
        }, center);
        // Thử tâm + vài offset nhỏ (cùng lô vision MapLibre).
        for (const [dx, dy] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [12, 12]]) {
          await page.mouse.click(screen.x + dx, screen.y + dy);
          await page.waitForTimeout(700);
          const txt = await page.evaluate(() =>
            document.querySelector('#planInfoSlot .land-popup, .qhc-pop')?.innerText || ''
          );
          if (/Diện tích/.test(txt) && /Phường/.test(txt)) break;
        }
      } else {
        const canvas = page.locator('#map .leaflet-container, #map').first();
        const box = await canvas.boundingBox();
        if (box) {
          await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
          await page.waitForTimeout(900);
        }
      }
    } catch { /* */ }
  }

  await page.waitForTimeout(800);
  const fullPath = path.join(OUT, `${engine}-full.png`);
  await page.screenshot({ path: fullPath, fullPage: false });

  const panelPath = path.join(OUT, `${engine}-panel-area.png`);
  const panelBox = await page.evaluate(() => {
    const candidates = [
      '#maplibreLotsPanel.is-open .land-popup',
      '#maplibreLotsPanel.is-open .leaflet-popup-content-wrapper',
      '#maplibreLotsPanel.is-open',
      '#planInfoSlot .land-popup',
      '#planInfoSlot .qhc-pop',
      '#planInfoSlot .land-lot-popup',
      '.maplibre-lot-card',
      '.qhc-pop'
    ];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 80 && r.height > 80) {
        return {
          left: Math.max(0, Math.floor(r.x) - 4),
          top: Math.max(0, Math.floor(r.y) - 4),
          width: Math.min(Math.ceil(r.width) + 8, 480),
          height: Math.min(Math.ceil(r.height) + 8, 640)
        };
      }
    }
    return null;
  });
  if (panelBox) {
    const full = await page.screenshot({ type: 'png' });
    fs.writeFileSync(panelPath, cropPng(full, panelBox));
  } else {
    // Fallback: góc trái panel dock (~320×420).
    const full = await page.screenshot({ type: 'png' });
    fs.writeFileSync(panelPath, cropPng(full, { left: 8, top: 72, width: 340, height: 420 }));
  }

  const fullBuf = fs.readFileSync(fullPath);
  // Crop giữa khung — viền lô sau khi fitBounds đủ mảnh.
  const crop = cropPng(fullBuf, { left: 420, top: 160, width: 560, height: 460 });
  fs.writeFileSync(path.join(OUT, `${engine}-crop-outline.png`), crop);
  if (engine === 'maplibre') {
    fs.writeFileSync(path.join(OUT, 'maplibre-zoom-tile-seam.png'), crop);
  }

  await page.close();
  if (engine === 'maplibre' && pick?.center) {
    shared.center = pick.center;
    shared.areaText = pick.areaText;
  }
  return { engine, pick, fullPath };
}

const report = { base, bbox: BBOX, results: [] };
const shared = {};
try {
  for (const engine of ['maplibre', 'leaflet']) {
    try {
      report.results.push(await shotEngine(engine, shared));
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
} else if (ml.hasDashMetrics) {
  console.error('QHC25 card still shows density/height/FAR dashes', ml);
  process.exitCode = 1;
} else if (!/Phường|Xã|Thị/.test(ml.wardText || ml.panelText || '')) {
  console.error('QHC25 card missing Phường/xã', ml);
  process.exitCode = 1;
} else {
  console.log('shot-qhc-area-tile: OK');
}
