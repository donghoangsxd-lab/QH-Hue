#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre — đợt 2 (chú giải, viền chọn, lô GT, opacity 50%).
 * Cùng tâm qua ll=; MapLibre zoom = Leaflet − 1; đóng Giới thiệu; chờ idle + feature lô > 0.
 *
 *   node scripts/maplibre-display2/shot-display2.mjs --base=http://127.0.0.1:8792
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-display2');
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Cùng tâm Kinh Thành — đủ QHPK + lô GT. Leaflet z17 ↔ MapLibre z16. */
const FRAME_LOT = { lat: 16.4678, lng: 107.5792, leafletZ: 17, maplibreZ: 16 };
const FRAME_LEGEND = { lat: 16.4637, lng: 107.5905, leafletZ: 13, maplibreZ: 12 };

const AXES = [
  { axis: 'hanhchinh', file: 'legend-a' },
  { axis: 'quyhoach', file: 'legend-b' },
  { axis: 'hatang', file: 'legend-c' },
  { axis: 'xahoi', file: 'legend-d' },
  { axis: 'kientruc', file: 'legend-e' },
  { axis: 'dautu', file: 'legend-f' }
];

async function loadPw() {
  const candidates = [
    path.join(root, 'node_modules/playwright-core'),
    'D:\\QH-Hue-maplibre-step1\\node_modules\\playwright-core',
    'C:\\tmp\\node_modules\\playwright-core',
    'playwright-core'
  ];
  let last;
  for (const c of candidates) {
    try { return require(c); } catch (err) { last = err; }
  }
  throw last || new Error('playwright-core missing');
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function lockZoom(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  const { lat, lng } = frame;
  for (let i = 0; i < 10; i += 1) {
    await page.evaluate(({ lat, lng, z, engine }) => {
      if (engine === 'maplibre') {
        const map = window.__maplibreProto?.map;
        try { map?.jumpTo?.({ center: [lng, lat], zoom: z, pitch: 0 }); map?.stop?.(); } catch { /* */ }
        // body.plan-on hiện #mapPlan phủ kín lên #map → ảnh đen (Leaflet split).
        document.body.classList.remove('plan-on', 'compare-on', 'map-split');
        return;
      }
      const m = window.__qhParityMap;
      try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
    }, { lat, lng, z, engine });
    await page.waitForTimeout(500);
    const got = await page.evaluate((engine) => {
      if (engine === 'maplibre') return window.__maplibreProto?.map?.getZoom?.();
      return window.__qhParityMap?.getZoom?.();
    }, engine);
    if (Math.abs((got || 0) - z) < 0.35) return got;
  }
  throw new Error(`lockZoom failed engine=${engine} want=${z}`);
}

async function waitIdle(page, engine, ms = 15000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1800);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function openAxis(page, axis) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  });
  await page.evaluate((want) => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: want, openPanel: true, keepCamera: true }
    }));
  }, axis);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    document.getElementById('btnDockLegend')?.click();
    const legend = document.getElementById('legendFold');
    if (legend) legend.hidden = false;
  });
}

async function openQhpk(page, engine) {
  await openAxis(page, 'quyhoach');
  // selectOption kích hoạt listener trục B; evaluate set value thường không đủ trên MapLibre.
  await page.waitForSelector('#qhLevelSelect', { state: 'attached', timeout: 30000 });
  try {
    await page.locator('#qhLevelSelect').selectOption('qhpk');
  } catch {
    await page.evaluate(() => {
      const sel = document.getElementById('qhLevelSelect');
      if (!sel) return;
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  await page.waitForTimeout(800);
  if (engine === 'maplibre') {
    for (let i = 0; i < 30; i += 1) {
      const ok = await page.evaluate(() => {
        const paint = window.__maplibreProto?.paintInfo;
        const map = window.__maplibreProto?.map;
        const vis = !!(paint?.isPlanVisible?.('qhpk_2000'));
        const layer = !!(map?.getLayer?.('plan-qhpk_2000-solid') || map?.getLayer?.('plan-qhpk_2000-white'));
        return vis && layer;
      });
      if (ok) break;
      await page.evaluate(() => {
        const paint = window.__maplibreProto?.paintInfo;
        try { paint?.setPlanVisible?.('qhpk_2000', true); } catch { /* */ }
        try { paint?.setPlanVisible?.('ranh_do_an', true); } catch { /* */ }
      });
      await page.waitForTimeout(400);
    }
    await page.evaluate(() => {
      document.body.classList.remove('plan-on', 'compare-on', 'map-split');
    });
  }
}

async function countLotFeatures(page, engine) {
  return page.evaluate((engine) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return 0;
      const layers = (map.getStyle()?.layers || [])
        .filter((l) => /-(white|solid)$/.test(l.id) && map.getLayer(l.id))
        .map((l) => l.id);
      if (!layers.length) return 0;
      try {
        const feats = map.queryRenderedFeatures({ layers }) || [];
        const seen = new Set();
        for (const f of feats) {
          const id = f.id ?? f.properties?.id ?? f.properties?.i;
          seen.add(`${f.source}:${id}`);
        }
        return seen.size;
      } catch {
        return 0;
      }
    }
    // Leaflet: đếm canvas tile / layer group nếu có
    try {
      const m = window.__qhParityMap;
      let n = 0;
      m?.eachLayer?.((ly) => {
        if (ly?._tiles || ly?.options?.pane === 'qhpkTilePane' || ly?.options?.pane === 'projectLotPane') n += 1;
        if (typeof ly.getLayers === 'function') n += ly.getLayers().length;
      });
      return n;
    } catch {
      return 0;
    }
  }, engine);
}

async function assertLotsReady(page, engine, min = 1) {
  for (let i = 0; i < 40; i += 1) {
    await waitIdle(page, engine, 4000);
    const n = await countLotFeatures(page, engine);
    if (n >= min) return n;
    if (engine === 'maplibre') {
      // Chọn QHPK hay fitBounds hay kéo zoom về ~9 — giữ lại khung chụp.
      await lockZoom(page, engine, FRAME_LOT).catch(() => {});
    }
    await page.waitForTimeout(700);
  }
  const diag = engine === 'maplibre'
    ? await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      const paint = window.__maplibreProto?.paintInfo;
      return {
        zoom: map?.getZoom?.(),
        center: map?.getCenter?.(),
        qhpkVis: paint?.isPlanVisible?.('qhpk_2000'),
        sel: document.getElementById('qhLevelSelect')?.value,
        sourceLoaded: map?.isSourceLoaded?.('plan-qhpk_2000'),
        layers: (map?.getStyle?.()?.layers || [])
          .filter((l) => /-(white|solid)$/.test(l.id))
          .map((l) => ({ id: l.id, vis: map.getLayoutProperty(l.id, 'visibility') }))
      };
    })
    : null;
  const n = await countLotFeatures(page, engine);
  throw new Error(`assertLotsReady: engine=${engine} features=${n} (want >= ${min}) diag=${JSON.stringify(diag)}`);
}

async function setLotSlider(page, pct) {
  await page.evaluate((v) => {
    const slider = document.getElementById('lotOpacity');
    const out = document.getElementById('lotOpacityValue');
    if (!slider) return;
    slider.value = String(v);
    if (out) out.textContent = `${v}%`;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  }, pct);
  await page.waitForTimeout(600);
}

async function selectLotMapLibre(page) {
  return page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false, reason: 'no-map' };
    const layers = (map.getStyle()?.layers || [])
      .filter((l) => /-(white|solid)$/.test(l.id))
      .map((l) => l.id);
    const fs = map.queryRenderedFeatures({ layers }) || [];
    const cand = fs.find((f) => {
      const c = String(f.properties?.loai_dat || f.properties?.l || '');
      return c && c !== 'GT' && c !== 'SS' && c !== 'HO';
    }) || fs[0];
    if (!cand?.geometry) return { ok: false, reason: 'no-cand', n: fs.length };
    const g = cand.geometry;
    const ring = g.type === 'Polygon' ? g.coordinates[0]
      : (g.type === 'MultiPolygon' ? g.coordinates[0][0] : null);
    if (!ring) return { ok: false, reason: 'no-ring' };
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const p of ring) { sx += p[0]; sy += p[1]; n += 1; }
    const lng = sx / n;
    const lat = sy / n;
    map.jumpTo({ center: [lng, lat], zoom: Math.max(map.getZoom() || 16, 16), pitch: 0 });
    await new Promise((r) => {
      const t = setTimeout(r, 2500);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
    const pt = map.project([lng, lat]);
    map.fire('click', {
      lngLat: { lng, lat },
      point: { x: pt.x, y: pt.y },
      originalEvent: {
        preventDefault() {},
        stopPropagation() {},
        stopImmediatePropagation() {}
      }
    });
    await new Promise((r) => setTimeout(r, 400));
    // Đảm bảo outline trắng trên cùng
    const feat = window.__maplibreLots?.api?.getSelection?.()?.[0]?.feat || cand;
    const src = map.getSource('maplibre-lots-outline');
    if (src && feat?.geometry) {
      src.setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { role: 'sel' }, geometry: feat.geometry }]
      });
      for (const id of [
        'maplibre-lots-outline-fill',
        'maplibre-lots-outline-line-outer',
        'maplibre-lots-outline-line',
        'maplibre-lots-outline-hover'
      ]) {
        if (map.getLayer(id)) {
          try { map.moveLayer(id); } catch { /* */ }
        }
      }
    }
    await new Promise((r) => {
      const t = setTimeout(r, 1500);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
    let outlineN = 0;
    try {
      outlineN = map.queryRenderedFeatures({
        layers: ['maplibre-lots-outline-line-outer'].filter((id) => map.getLayer(id))
      }).length;
    } catch { /* */ }
    return {
      ok: outlineN > 0 || (window.__maplibreLots?.api?.getSelection?.()?.length || 0) > 0,
      code: cand.properties?.loai_dat || cand.properties?.l,
      outlineN,
      sel: window.__maplibreLots?.api?.getSelection?.()?.length || 0,
      zoom: map.getZoom(),
      focus: { x: pt.x, y: pt.y }
    };
  });
}

async function selectLotLeaflet(page) {
  // Bấm giữa bản đồ — Leaflet hit-test lô QHPK
  const box = await page.locator('#map').boundingBox();
  if (!box) return { ok: false };
  await page.mouse.click(box.x + box.width * 0.48, box.y + box.height * 0.52);
  await page.waitForTimeout(1200);
  const hasCard = await page.evaluate(() => !!document.querySelector('.land-lot-popup, .leaflet-popup.dock-card'));
  return { ok: hasCard };
}

async function cropMap(page, outPath, size = 440, focus = null) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return false;
  const w = Math.min(size, box.width);
  const h = Math.min(size, box.height);
  let cx = box.x + box.width / 2;
  let cy = box.y + box.height / 2;
  if (focus && Number.isFinite(focus.x) && Number.isFinite(focus.y)) {
    cx = box.x + focus.x;
    cy = box.y + focus.y;
  }
  const x = Math.max(box.x, Math.min(cx - w / 2, box.x + box.width - w));
  const y = Math.max(box.y, Math.min(cy - h / 2, box.y + box.height - h));
  // clip theo viewport (page.screenshot) — locator.screenshot+clip hay ra đúng full #map.
  await page.screenshot({
    path: outPath,
    clip: { x, y, width: w, height: h }
  });
  return true;
}

async function cropLegend(page, outPath) {
  const dock = page.locator('#rpDock').first();
  const box = await dock.boundingBox().catch(() => null);
  if (!box) {
    await page.screenshot({ path: outPath });
    return false;
  }
  await page.screenshot({
    path: outPath,
    clip: {
      x: Math.max(0, box.x - 4),
      y: Math.max(0, box.y - 4),
      width: Math.min(box.width + 8, 520),
      height: Math.min(box.height + 8, 640)
    }
  });
  return true;
}

/** wrangler --local thường 404 /gcs/maplibre — proxy Range sang Worker prod (chỉ tile/glyph). */
const GCS_TILE_PROXY = 'https://qh-hue.donghoangsxd.workers.dev';

async function installGcsTileProxy(page) {
  await page.route('**/gcs/maplibre/**', async (route) => {
    try {
      const src = new URL(route.request().url());
      const dest = `${GCS_TILE_PROXY}${src.pathname}${src.search}`;
      const headers = { ...route.request().headers() };
      headers.host = 'qh-hue.donghoangsxd.workers.dev';
      headers.origin = GCS_TILE_PROXY;
      headers.referer = `${GCS_TILE_PROXY}/`;
      const res = await route.fetch({ url: dest, headers });
      await route.fulfill({ response: res });
    } catch (err) {
      await route.abort('failed');
    }
  });
}

async function openEngine(context, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  const page = await context.newPage();
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  if (engine === 'maplibre') await installGcsTileProxy(page);
  const url = `${BASE}/?engine=${engine}&ll=${frame.lat},${frame.lng},${z}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'leaflet') {
    await page.waitForFunction(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        window.__qhParityMap = map;
        return !!(map && typeof map.setView === 'function');
      } catch {
        return !!window.__qhParityMap;
      }
    }, { timeout: 120000 }).catch(() => {});
  } else {
    await page.waitForFunction(
      () => !!window.__maplibreProto?.map && !!window.__maplibreProto?.paintInfo,
      { timeout: 180000 }
    );
  }
  await closeIntro(page);
  return page;
}

async function shootLotPair(browser, report) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: UA,
    serviceWorkers: 'block'
  });

  const engines = (arg('engines') || 'maplibre,leaflet').split(',').map((s) => s.trim()).filter(Boolean);
  for (const engine of engines) {
    const page = await openEngine(context, engine, FRAME_LOT);
    await openQhpk(page, engine);
    await setLotSlider(page, 50);
    await lockZoom(page, engine, FRAME_LOT);
    await waitIdle(page, engine, 18000);
    await lockZoom(page, engine, FRAME_LOT);
    const featN = await assertLotsReady(page, engine, 5);
    console.log(engine, 'lot features', featN);

    // (a) chọn lô — không lockZoom lại (nhảy camera khỏi lô vừa chọn)
    let selectFocus = null;
    if (engine === 'maplibre') {
      const sel = await selectLotMapLibre(page);
      console.log(engine, 'select', sel);
      if (!sel.ok) throw new Error(`MapLibre select lot failed: ${JSON.stringify(sel)}`);
      selectFocus = sel.focus || null;
    } else {
      const sel = await selectLotLeaflet(page);
      console.log(engine, 'select', sel);
    }
    await waitIdle(page, engine, 6000);
    const afterSel = await countLotFeatures(page, engine);
    if (afterSel < 1) throw new Error(`${engine}: lost lots after select (${afterSel})`);

    const selectName = `${engine}-lot-select-z17.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, selectName) });
    await cropMap(page, path.join(OUT, `${engine}-lot-select-z17-crop.png`), 480, selectFocus);
    report.shots.push({ file: selectName, engine, kind: 'lot-select', features: afterSel });

    // Đóng thẻ lô trước khi chụp GT/slider
    await page.evaluate(() => {
      document.querySelector('#maplibreLotsPanel a.leaflet-popup-close-button')?.click();
      document.querySelector('.land-lot-popup a.leaflet-popup-close-button')?.click();
      document.querySelector('.leaflet-popup-close-button')?.click();
      try { window.__maplibreLots?.api?.clearSelection?.(); } catch { /* */ }
    });
    await page.waitForTimeout(400);

    // (b) khu GT — về FRAME_LOT (Kinh Thành có lô GT)
    await lockZoom(page, engine, FRAME_LOT);
    await waitIdle(page, engine, 8000);
    const afterGtFrame = await assertLotsReady(page, engine, 5);
    const gtName = `${engine}-lot-gt-z17.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, gtName) });
    await cropMap(page, path.join(OUT, `${engine}-lot-gt-z17-crop.png`));
    const gtMeta = engine === 'maplibre'
      ? await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        const layers = (map.getStyle()?.layers || []).filter((l) => /-(white|solid)$/.test(l.id)).map((l) => l.id);
        const fs = map.queryRenderedFeatures({ layers }) || [];
        let gt = 0;
        for (const f of fs) {
          const c = String(f.properties?.loai_dat || f.properties?.l || '');
          if (c === 'GT' || c === 'T-GT' || c === 'C-GTDT' || c === 'C-GTDN') gt += 1;
        }
        return { gt };
      })
      : { gt: null };
    if (engine === 'maplibre' && !(gtMeta.gt > 0)) {
      throw new Error(`MapLibre GT lots in view = ${gtMeta.gt}`);
    }
    report.shots.push({ file: gtName, engine, kind: 'lot-gt', ...gtMeta, features: afterGtFrame });

    // (c) slider 50%
    await setLotSlider(page, 50);
    await lockZoom(page, engine, FRAME_LOT);
    await waitIdle(page, engine, 4000);
    const afterOp = await assertLotsReady(page, engine, 5);
    const opName = `${engine}-slider-50.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, opName) });
    await cropMap(page, path.join(OUT, `${engine}-slider-50-crop.png`));
    const opMeta = await page.evaluate((engine) => {
      const pct = Number(document.getElementById('lotOpacity')?.value);
      if (engine !== 'maplibre') return { pct };
      const map = window.__maplibreProto?.map;
      const white = (map.getStyle()?.layers || []).find((l) => /-white$/.test(l.id));
      return {
        pct,
        whiteOpacity: white ? map.getPaintProperty(white.id, 'fill-opacity') : null
      };
    }, engine);
    report.shots.push({ file: opName, engine, kind: 'slider-50', ...opMeta, features: afterOp });
    console.log(engine, 'slider', opMeta);

    await page.close();
  }
  await context.close();
}

async function shootLegends(browser, report) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: UA,
    serviceWorkers: 'block'
  });
  for (const engine of ['leaflet', 'maplibre']) {
    const page = await openEngine(context, engine, FRAME_LEGEND);
    await lockZoom(page, engine, FRAME_LEGEND);
    for (const a of AXES) {
      await openAxis(page, a.axis);
      await lockZoom(page, engine, FRAME_LEGEND);
      await page.waitForTimeout(500);
      const name = `${engine}-${a.file}.png`;
      await cropLegend(page, path.join(OUT, name));
      report.shots.push({ file: name, engine, kind: 'legend', axis: a.axis });
      console.log('legend', name);
    }
    await page.close();
  }
  await context.close();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: CHROME,
    args: ['--use-gl=angle', '--ignore-gpu-blocklist']
  });
  const report = { base: BASE, at: new Date().toISOString(), shots: [] };

  await shootLotPair(browser, report);
  await shootLegends(browser, report);

  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('done', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
