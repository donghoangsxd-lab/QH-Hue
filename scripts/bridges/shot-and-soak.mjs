// Chụp B12 (planMap lệch tâm) + B13 (địa hình LUT) MapLibre vs Leaflet; soak ≥3 phút.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const pub = path.join(root, 'public');
const OUT = __dirname;
const SOAK_MS = Number(process.env.SOAK_MS || 180000);
const VIEW = { width: 1280, height: 800 };
const LL = { lng: 107.5865, lat: 16.4625, z: 11 };
/** MapLibre zoom = Leaflet − 1; cùng tâm để so màu FABDEM. */
const TERRAIN_LL = { lng: 107.55, lat: 16.35, z: 11 };
const TERRAIN_ML = { lng: 107.55, lat: 16.35, z: 10 };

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
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--js-flags=--expose-gc']
});
// Soak ≥3 phút nằm trong page.evaluate — cần timeout cao hơn mặc định 30s.
const context = await browser.newContext({ viewport: VIEW });
context.setDefaultTimeout(Math.max(300000, SOAK_MS + 120000));

async function hideChrome(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('overviewPanel')?.classList.remove('is-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('maplibreEngineNotice')?.remove();
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll('[id*="maplibre"], .maplibre-toast, .ml-debug')
      .forEach((el) => {
        if (el.id === 'map' || el.id === 'mapPlan') return;
        const t = (el.textContent || '');
        if (/MapLibre wiring|Soak 5 phút|z14 đặc/i.test(t)) el.remove();
      });
  });
}

async function prepPage(engine, cam) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
    } catch { /* */ }
    try {
      localStorage.setItem('qh_split_kind', 'offset');
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.setItem('qh_split_pair', JSON.stringify({ left: 'ht', right: 'qh' }));
    } catch { /* */ }
  });
  // Không ?debug=1 — ẩn toast wiring + thanh debug.
  const engQ = engine === 'maplibre' ? 'engine=maplibre&' : 'engine=leaflet&';
  const q = `?${engQ}ll=${cam.lat},${cam.lng},${cam.z}`;
  await page.goto(`${base}/${q}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(1500);
  await hideChrome(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 12000);
      });
    });
  } else {
    await page.waitForFunction(
      () => document.getElementById('map')?.classList?.contains('leaflet-container')
        || !!document.querySelector('#map.leaflet-container, #map .leaflet-pane'),
      null,
      { timeout: 90000 }
    );
    await page.waitForTimeout(3000);
  }
  await hideChrome(page);
  return page;
}

async function waitIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const maps = [
        window.__maplibreProto?.map,
        window.__maplibreProto?.planMap || window.__maplibreProto?.getPlanMapGl?.()
      ].filter(Boolean);
      await Promise.all(maps.map((map) => new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 8000);
      })));
    });
  } else {
    await page.waitForTimeout(2800);
  }
}

/** Trục A · Hệ thống đô thị (HT|QH) — khớp ảnh Leaflet B12. */
async function goUrbanAxis(page, engine) {
  await page.evaluate(() => {
    document.querySelector('[data-axis-dock="hanhchinh"]')?.click();
    document.querySelector('.mag-item[data-axis="hanhchinh"]')?.click();
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hanhchinh', openPanel: true }
    }));
  });
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = 'dothi';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-admin-tab="dothi"]')?.click();
    const chk = document.getElementById('chk_urban');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // Tắt sơ đồ QHC / lô để không đè màu đô thị
    for (const id of ['chk_qhc25', 'chk_bound', 'chk_parcel']) {
      const el = document.getElementById(id);
      if (el?.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });
  await page.waitForTimeout(1200);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hanhchinh', {});
    });
  }
  await waitIdle(page, engine);
}

async function enableOffsetSplit(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      // Ẩn panel trái để fit CITY_BOUNDS căn giữa từng nửa (tránh lệch mép do che panel).
      const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
      if (panel) {
        panel.hidden = true;
        panel.style.display = 'none';
        document.body.classList.add('panel-collapsed', 'right-collapsed');
      }
      const api = window.__maplibreProto;
      await api.setSplitKindGl?.('offset');
      await api.setSplitGl?.(true);
      const main = api.map;
      const plan = api.planMap || api.getPlanMapGl?.();
      if (window.__maplibreAxes?.paintUrbanSplitPair && main && plan) {
        await window.__maplibreAxes.paintUrbanSplitPair(main, plan);
      } else {
        await api.paintUrbanPairIfNeeded?.();
      }
      api.alignSplitCityFrames?.();
    });
  } else {
    await page.evaluate(() => {
      const btn = document.getElementById('btnToggleCompare');
      const menu = document.getElementById('compareChooser');
      if (btn && menu) {
        btn.click();
        menu.querySelector('[data-split-kind="offset"]')?.click();
      }
    });
  }
  await page.waitForTimeout(2000);
  await waitIdle(page, engine);
}

/** Assertion B12: mỗi map >0 feature render; tâm lệch <1% khung. */
async function assertSplitParity(page) {
  const result = await page.evaluate(() => {
    const main = window.__maplibreProto?.map;
    const plan = window.__maplibreProto?.planMap || window.__maplibreProto?.getPlanMapGl?.();
    if (!main || !plan) return { ok: false, err: 'missing maps' };
    const layersL = ['overlay-admin-fill', 'overlay-admin-line', 'axis-urban-circle', 'axis-urban-label'];
    const nL = main.queryRenderedFeatures({ layers: layersL.filter((id) => main.getLayer(id)) }).length;
    const nR = plan.queryRenderedFeatures({ layers: layersL.filter((id) => plan.getLayer(id)) }).length;
    const cL = main.getCenter();
    const cR = plan.getCenter();
    const b = main.getBounds();
    const spanLng = Math.abs(b.getEast() - b.getWest()) || 1;
    const spanLat = Math.abs(b.getNorth() - b.getSouth()) || 1;
    const dLng = Math.abs(cL.lng - cR.lng) / spanLng;
    const dLat = Math.abs(cL.lat - cR.lat) / spanLat;
    const centerDelta = Math.max(dLng, dLat);
    return {
      ok: nL > 0 && nR > 0 && centerDelta < 0.01,
      nL,
      nR,
      centerDelta,
      zoomL: main.getZoom(),
      zoomR: plan.getZoom(),
      cL: { lng: cL.lng, lat: cL.lat },
      cR: { lng: cR.lng, lat: cR.lat }
    };
  });
  if (!result.ok) {
    throw new Error(`B12 assert thất bại: ${JSON.stringify(result)}`);
  }
  return result;
}

/** Chỉ trong script chụp: ẩn mọi layer GL trừ nền + địa hình (không sửa app — hotfix khác xử lý checkbox). */
async function hideNonTerrainLayersGl(page) {
  return page.evaluate(() => {
    const keep = new Set([
      'terrain-color-relief',
      'terrain-hillshade',
      'terrain-dem-fill'
    ]);
    const maps = [
      window.__maplibreProto?.map,
      window.__maplibreProto?.planMap || window.__maplibreProto?.getPlanMapGl?.()
    ].filter(Boolean);
    const hidden = [];
    for (const map of maps) {
      for (const layer of map.getStyle()?.layers || []) {
        const id = String(layer.id || '');
        if (keep.has(id)) continue;
        // Giữ lớp nền vệ tinh / positron / raster basemap
        if (/^basemap-|^sat-|^bm-|^google|^positron|^raster-basemap|^background$/i.test(id)) continue;
        if (layer.type === 'background') continue;
        try {
          if (map.getLayoutProperty(id, 'visibility') !== 'none') {
            map.setLayoutProperty(id, 'visibility', 'none');
            hidden.push(id);
          }
        } catch { /* */ }
      }
    }
    return { hidden: hidden.length, sample: hidden.slice(0, 12) };
  });
}

async function enableTerrain(page, engine, cam) {
  await page.evaluate(() => {
    document.getElementById('btnDockEnv')?.click();
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    for (const id of ['chk_qhc25', 'chk_bound', 'chk_parcel']) {
      const el = document.getElementById(id);
      if (el?.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    const op = document.getElementById('terrainOpacity');
    if (op) {
      op.value = '55';
      op.dispatchEvent(new Event('input', { bubbles: true }));
      op.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const shade = document.getElementById('chk_hillshade');
    if (shade && !shade.checked) {
      shade.checked = true;
      shade.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.evaluate(async (args) => {
    const { eng, cam: c } = args;
    const chk = document.getElementById('chk_terrain');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
      await window.__maplibreProto?.setSplitGl?.(false);
    }
  }, { eng: engine, cam });
  if (engine === 'maplibre') {
    const hid = await hideNonTerrainLayersGl(page);
    await waitIdle(page, engine);
    // Ẩn lại sau idle (axes/sync có thể bật lại lớp)
    const hid2 = await hideNonTerrainLayersGl(page);
    await waitIdle(page, engine);
    await page.evaluate((c) => {
      window.__maplibreProto?.map?.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
    }, cam);
    await waitIdle(page, engine);
    await hideChrome(page);
    return page.evaluate((extra) => {
      const map = window.__maplibreProto?.map;
      return {
        checked: !!document.getElementById('chk_terrain')?.checked,
        opacity: document.getElementById('terrainOpacity')?.value,
        shade: !!document.getElementById('chk_hillshade')?.checked,
        layer: !!map?.getLayer?.('terrain-color-relief'),
        shadeLayer: map?.getLayoutProperty?.('terrain-hillshade', 'visibility'),
        vis: map?.getLayoutProperty?.('terrain-color-relief', 'visibility'),
        zoom: map?.getZoom?.(),
        ...extra
      };
    }, { hid, hid2 });
  }
  if (engine === 'leaflet') {
    await page.evaluate((c) => {
      const el = document.getElementById('map');
      const map = el?.__leaflet_map
        || window.map
        || (typeof window.getMap === 'function' ? window.getMap() : null);
      if (map?.setView) map.setView([c.lat, c.lng], c.z, { animate: false });
    }, cam);
  }
  await waitIdle(page, engine);
  await hideChrome(page);
  return page.evaluate((eng) => {
    const map = eng === 'maplibre' ? window.__maplibreProto?.map : null;
    return {
      checked: !!document.getElementById('chk_terrain')?.checked,
      opacity: document.getElementById('terrainOpacity')?.value,
      shade: !!document.getElementById('chk_hillshade')?.checked,
      layer: eng === 'maplibre' ? !!map?.getLayer?.('terrain-color-relief') : true,
      shadeLayer: eng === 'maplibre' ? map?.getLayoutProperty?.('terrain-hillshade', 'visibility') : null,
      vis: eng === 'maplibre' ? map?.getLayoutProperty?.('terrain-color-relief', 'visibility') : null,
      zoom: eng === 'maplibre' ? map?.getZoom?.() : null
    };
  }, engine);
}

async function shot(page, name) {
  await hideChrome(page);
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, type: 'png' });
  return file;
}

async function cropCenter(page, name, size = 360) {
  await hideChrome(page);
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

const report = { shots: [], soak: null, chrome: executablePath, soakMs: SOAK_MS };

// —— B12 planMap offset (trục A đô thị) ——
for (const engine of ['maplibre', 'leaflet']) {
  const page = await prepPage(engine, LL);
  await goUrbanAxis(page, engine);
  const st = await enableOffsetSplit(page, engine);
  let assert = null;
  if (engine === 'maplibre') {
    // Thử lại align + paint nếu assert lần đầu yếu
    for (let i = 0; i < 3; i++) {
      await page.evaluate(async () => {
        const main = window.__maplibreProto?.map;
        const plan = window.__maplibreProto?.planMap || window.__maplibreProto?.getPlanMapGl?.();
        if (window.__maplibreAxes?.paintUrbanSplitPair && main && plan) {
          await window.__maplibreAxes.paintUrbanSplitPair(main, plan);
        } else {
          await window.__maplibreProto?.paintUrbanPairIfNeeded?.();
        }
        window.__maplibreProto?.alignSplitCityFrames?.();
      });
      await waitIdle(page, engine);
      try {
        assert = await assertSplitParity(page);
        break;
      } catch (err) {
        if (i === 2) throw err;
        await page.waitForTimeout(1500);
      }
    }
  }
  await hideChrome(page);
  await shot(page, `${engine}-planmap-offset.png`);
  await cropCenter(page, `${engine}-planmap-offset-crop.png`, 400);
  report.shots.push({ engine, kind: 'planmap-offset', state: st, assert });
  await page.close();
}

// —— B13 terrain (cùng tâm; MapLibre z = Leaflet z − 1) ——
for (const engine of ['maplibre', 'leaflet']) {
  const cam = engine === 'maplibre' ? TERRAIN_ML : TERRAIN_LL;
  const page = await prepPage(engine, cam);
  if (engine === 'maplibre') {
    await page.evaluate(async () => { await window.__maplibreProto?.setSplitGl?.(false); });
  }
  const st = await enableTerrain(page, engine, cam);
  await hideChrome(page);
  if (engine === 'maplibre') {
    // Chụp ngay sau khi ẩn lại — axes/idle có thể bật lớp giữa enableTerrain và shot.
    const hid3 = await hideNonTerrainLayersGl(page);
    st.hid3 = hid3;
    await page.evaluate(() => {
      // DOM overlay raster QHC (không phải GL layer) — chỉ ẩn trong script chụp.
      document.querySelectorAll(
        '[id*="qhcRaster"], [class*="qhc-raster"], .qhc-raster-host, #qhcRasterHost, #map .qhc-raster-tile'
      ).forEach((el) => { el.style.display = 'none'; el.hidden = true; });
    });
    await page.waitForTimeout(200);
  }
  await shot(page, `${engine}-terrain.png`);
  if (engine === 'maplibre') await hideNonTerrainLayersGl(page);
  await cropCenter(page, `${engine}-terrain-crop.png`, 420);
  report.shots.push({ engine, kind: 'terrain', state: st, cam });
  if (engine === 'maplibre' && SOAK_MS > 0) {
    try {
      const soak = await page.evaluate(async ({ ms, cam: c }) => {
        const map = window.__maplibreProto.map;
        const t0 = performance.now();
        const samples = [];
        let moves = 0;
        let errors = 0;
        const onErr = () => { errors += 1; };
        map.on('error', onErr);
        const mem0 = performance.memory ? performance.memory.usedJSHeapSize : null;
        let heapAt1min = null;
        const pathPts = [
          { lng: c.lng, lat: c.lat, z: c.z },
          { lng: c.lng + 0.15, lat: c.lat - 0.08, z: c.z + 1 },
          { lng: c.lng - 0.1, lat: c.lat + 0.05, z: c.z },
          { lng: c.lng + 0.05, lat: c.lat + 0.12, z: c.z + 2 },
          { lng: c.lng - 0.2, lat: c.lat - 0.05, z: c.z + 1 },
          { lng: c.lng, lat: c.lat, z: c.z }
        ];
        while (performance.now() - t0 < ms) {
          for (const p of pathPts) {
            if (performance.now() - t0 >= ms) break;
            const stepT = performance.now();
            map.jumpTo({ center: [p.lng, p.lat], zoom: p.z });
            await new Promise((r) => { map.once('idle', r); setTimeout(r, 4000); });
            moves += 1;
            const heap = performance.memory ? performance.memory.usedJSHeapSize : null;
            const t = Math.round(performance.now() - t0);
            if (heapAt1min == null && t >= 60000) heapAt1min = heap;
            samples.push({ t, moveMs: Math.round(performance.now() - stepT), heap, z: p.z });
          }
        }
        map.off('error', onErr);
        const mem1 = performance.memory ? performance.memory.usedJSHeapSize : null;
        return {
          durationMs: Math.round(performance.now() - t0),
          moves,
          errors,
          heapStart: mem0,
          heapAt1min,
          heapEnd: mem1,
          heapDeltaPct: mem0 && mem1 ? Math.round(((mem1 - mem0) / mem0) * 1000) / 10 : null,
          samples
        };
      }, { ms: SOAK_MS, cam: TERRAIN_ML });
      report.soak = {
        ...soak,
        heapStartMB: soak.heapStart != null ? Math.round(soak.heapStart / 1048576 * 10) / 10 : null,
        heapAt1minMB: soak.heapAt1min != null ? Math.round(soak.heapAt1min / 1048576 * 10) / 10 : null,
        heapEndMB: soak.heapEnd != null ? Math.round(soak.heapEnd / 1048576 * 10) / 10 : null,
        note: 'color-relief + hillshade + raster-dem Terrarium AWS. Soak ≥3 phút.',
        layer: 'terrain-color-relief',
        source: 'raster-dem terrarium AWS'
      };
      fs.writeFileSync(path.join(OUT, 'soak.json'), JSON.stringify(report.soak, null, 2));
    } catch (err) {
      report.soak = {
        error: String(err?.message || err),
        note: 'SOAK evaluate failed — browser closed mid-soak'
      };
      fs.writeFileSync(path.join(OUT, 'soak.json'), JSON.stringify(report.soak, null, 2));
      console.error('SOAK evaluate failed', err);
    }
  }
  try { await page.close(); } catch { /* */ }
}

fs.writeFileSync(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
await context.close().catch(() => {});
await browser.close().catch(() => {});
server.close();
console.log(JSON.stringify({
  out: OUT,
  shots: report.shots.length,
  soakMoves: report.soak?.moves,
  heapAt1minMB: report.soak?.heapAt1minMB,
  heapEndMB: report.soak?.heapEndMB,
  heapDeltaPct: report.soak?.heapDeltaPct,
  b12assert: report.shots.find((s) => s.engine === 'maplibre' && s.kind === 'planmap-offset')?.assert
}, null, 2));
