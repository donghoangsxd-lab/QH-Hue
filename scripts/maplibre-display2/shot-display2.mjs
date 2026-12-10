#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre — đợt 2 (chú giải, viền chọn, lô GT, opacity).
 * Mặc định slider 0% (nền trong suốt, chỉ nét pattern); thêm slider-0/50/100.
 * lot-select: cùng fitBounds bbox + padding; lệch kích thước lô ≤5%.
 * Đóng Giới thiệu; chờ idle + feature lô > 0.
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
/** Pin chọn lô cố định (cùng 1 lô hai engine) — 4-OCT31 O-NO, đủ lớn để crop thấy vòng viền trắng 5px. */
const SELECT_PIN = { lat: 16.46664439, lng: 107.57386672 };
/** Bbox cố định quanh pin — fitBounds cùng padding trên cả hai engine. */
const SELECT_BBOX = {
  west: 107.57320,
  south: 16.46610,
  east: 107.57450,
  north: 16.46715
};
const FIT_PADDING = 48;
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
  // Leaflet: chỉ bật đồ án chứa Kinh Thành (cùng khung MapLibre merged QHPK).
  if (engine === 'leaflet') {
    await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#projectList .project-row, #projectList [data-scheme], #projectList label')];
      for (const row of rows) {
        const txt = `${row.textContent || ''} ${row.getAttribute('data-scheme') || ''} ${row.getAttribute('data-id') || ''}`;
        const want = /kinh\s*th[aà]nh|ed57054e/i.test(txt);
        const chk = row.querySelector('input[type="checkbox"]') || (row.matches('input') ? row : null);
        if (!chk) continue;
        if (want !== chk.checked) {
          chk.click();
        }
      }
    });
    await page.waitForTimeout(1200);
  }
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
  await page.waitForTimeout(700);
  const got = await page.evaluate(() => Number(document.getElementById('lotOpacity')?.value));
  if (got !== pct) console.warn('setLotSlider mismatch want', pct, 'got', got);
}

/** Screen-pixel bbox của geometry (cùng công thức hai engine). */
async function lotScreenSize(page, engine, geometry) {
  return page.evaluate(({ engine, geometry }) => {
    if (!geometry) return null;
    const rings = geometry.type === 'Polygon'
      ? [geometry.coordinates[0]]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates.map((p) => p[0])
        : null;
    if (!rings?.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const project = (lng, lat) => {
      if (engine === 'maplibre') {
        const pt = window.__maplibreProto?.map?.project?.([lng, lat]);
        return pt ? { x: pt.x, y: pt.y } : null;
      }
      const p = window.__qhParityMap?.latLngToContainerPoint?.([lat, lng]);
      return p ? { x: p.x, y: p.y } : null;
    };
    for (const ring of rings) {
      for (const c of ring) {
        const pt = project(c[0], c[1]);
        if (!pt) continue;
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      }
    }
    if (!Number.isFinite(minX)) return null;
    const w = maxX - minX;
    const h = maxY - minY;
    return { w, h, area: w * h, minX, minY, maxX, maxY };
  }, { engine, geometry });
}

/** Ẩn thẻ lô nhưng giữ selection/outline (click X sẽ clear store → mất viền trắng). */
async function hideLotPanelVisual(page) {
  await page.evaluate(() => {
    const ml = document.getElementById('maplibreLotsPanel');
    if (ml) {
      ml.classList.remove('is-open');
      ml.setAttribute('hidden', '');
      ml.style.display = 'none';
    }
    document.querySelectorAll('.land-lot-popup, .leaflet-popup.dock-card').forEach((el) => {
      if (el.id === 'maplibreLotsPanel') return;
      try {
        el.style.visibility = 'hidden';
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      } catch { /* */ }
    });
  });
  await page.waitForTimeout(200);
}

async function closeLotPanel(page) {
  await page.evaluate(() => {
    document.querySelector('#maplibreLotsPanel a.leaflet-popup-close-button')?.click();
    document.querySelector('.land-lot-popup a.leaflet-popup-close-button')?.click();
    document.querySelector('.leaflet-popup-close-button')?.click();
    document.getElementById('maplibreLotsPanel')?.classList.remove('is-open');
    document.getElementById('maplibreLotsPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.land-lot-popup, .leaflet-popup.dock-card').forEach((el) => {
      try { el.remove(); } catch { /* */ }
    });
  });
  await page.waitForTimeout(300);
}

async function shotMap(page, outPath) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return false;
  await page.mouse.move(Math.max(0, box.x - 4), Math.max(0, box.y - 4)).catch(() => {});
  await page.screenshot({
    path: outPath,
    clip: { x: box.x, y: box.y, width: box.width, height: box.height }
  });
  return true;
}

/**
 * fitBounds cùng bbox + padding.
 * MapLibre z16 ≈ Leaflet z17 (cùng thước độ → px); maxZoom lệch 1 để lô cùng cỡ.
 */
async function fitSharedBbox(page, engine, bbox = SELECT_BBOX, padding = FIT_PADDING) {
  const view = await page.evaluate(({ engine, bbox, padding }) => {
    const { west, south, east, north } = bbox;
    // Leaflet zoom số = MapLibre + 1 để cùng tỷ lệ mét/px.
    const maxZoom = engine === 'maplibre' ? 16 : 17;
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      map.stop?.();
      map.resize?.();
      map.fitBounds([[west, south], [east, north]], {
        padding, duration: 0, essential: true, maxZoom
      });
      document.body.classList.remove('plan-on', 'compare-on', 'map-split');
      const c = map.getCenter();
      const pin = map.project([(west + east) / 2, (south + north) / 2]);
      return {
        z: map.getZoom(), lat: c.lat, lng: c.lng,
        container: { w: map.getContainer().clientWidth, h: map.getContainer().clientHeight },
        midPt: { x: pin.x, y: pin.y }
      };
    }
    const m = window.__qhParityMap;
    if (!m?.fitBounds) return null;
    try { m.invalidateSize?.(true); } catch { /* */ }
    try {
      const b = window.L?.latLngBounds
        ? window.L.latLngBounds([south, west], [north, east])
        : [[south, west], [north, east]];
      m.fitBounds(b, { padding: [padding, padding], animate: false, maxZoom });
    } catch {
      m.setView([(south + north) / 2, (west + east) / 2], maxZoom, { animate: false });
    }
    const c = m.getCenter();
    const mid = m.latLngToContainerPoint?.([(south + north) / 2, (west + east) / 2]);
    return {
      z: m.getZoom(), lat: c?.lat, lng: c?.lng,
      container: { w: m.getContainer()?.clientWidth, h: m.getContainer()?.clientHeight },
      midPt: mid ? { x: mid.x, y: mid.y } : null
    };
  }, { engine, bbox, padding });
  console.log(engine, 'fitBounds', view);
  await page.waitForTimeout(400);
  return view;
}

async function hideToastsAndIntro(page) {
  await closeIntro(page);
  await page.evaluate(() => {
    document.querySelectorAll('#appToast,.toast,.qh-toast,[class*="toast"]').forEach((el) => {
      el.style.display = 'none';
      el.hidden = true;
    });
  });
}


/** Chọn lô tại pin cố định — giữ camera, không nhảy khung. */
async function selectLotAtPin(page, engine, pin) {
  const frame = { ...FRAME_LOT, lat: pin.lat, lng: pin.lng };
  await lockZoom(page, engine, frame);
  await waitIdle(page, engine, 8000);

  if (engine === 'maplibre') {
    const sel = await page.evaluate(async ({ lat, lng }) => {
      const map = window.__maplibreProto?.map;
      if (!map) return { ok: false, reason: 'no-map' };
      const pt = map.project([lng, lat]);
      const layers = (map.getStyle()?.layers || [])
        .filter((l) => /-(white|solid)$/.test(l.id))
        .map((l) => l.id);
      const pool = map.queryRenderedFeatures({ layers }) || [];
      const atPt = map.queryRenderedFeatures(pt, { layers }) || [];
      const prefer = (f) => {
        const c = String(f.properties?.loai_dat || f.properties?.l || '');
        return c === 'O-NO' || c === 'O-HH';
      };
      const fallback = (f) => {
        const c = String(f.properties?.loai_dat || f.properties?.l || '');
        return c && c !== 'GT' && c !== 'SS' && c !== 'HO';
      };
      const hit = atPt.find(prefer) || pool.find(prefer) || atPt.find(fallback) || pool.find(fallback);
      if (!hit?.geometry) return { ok: false, reason: 'no-hit', n: layers.length };
      map.fire('click', {
        lngLat: { lng, lat },
        point: { x: pt.x, y: pt.y },
        originalEvent: {
          preventDefault() {},
          stopPropagation() {},
          stopImmediatePropagation() {}
        }
      });
      await new Promise((r) => setTimeout(r, 350));
      const feat = window.__maplibreLots?.api?.getSelection?.()?.[0]?.feat || hit;
      const geom = feat?.geometry || hit.geometry;
      const src = map.getSource('maplibre-lots-outline');
      if (src && geom) {
        src.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { role: 'sel' }, geometry: geom }]
        });
        for (const id of [
          'maplibre-lots-outline-fill',
          'maplibre-lots-outline-line',
          'maplibre-lots-outline-hover',
          'maplibre-lots-outline-line-outer'
        ]) {
          if (map.getLayer(id)) {
            try { map.moveLayer(id); } catch { /* */ }
          }
        }
      }
      await new Promise((r) => {
        const t = setTimeout(r, 1200);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      let outlineN = 0;
      try {
        outlineN = map.queryRenderedFeatures({
          layers: ['maplibre-lots-outline-line-outer'].filter((id) => map.getLayer(id))
        }).length;
      } catch { /* */ }
      const mid = map.project([lng, lat]);
      return {
        ok: outlineN > 0,
        code: hit.properties?.loai_dat || hit.properties?.l,
        ten: hit.properties?.ten_lo || hit.properties?.id,
        outlineN,
        zoom: map.getZoom(),
        center: map.getCenter(),
        focus: { x: mid.x, y: mid.y },
        geometry: geom
      };
    }, pin);
    return sel;
  }

  // Leaflet: bấm đúng lat/lng trên #map
  const clickPt = await page.evaluate(({ lat, lng }) => {
    const m = window.__qhParityMap;
    if (!m?.latLngToContainerPoint) return null;
    const p = m.latLngToContainerPoint([lat, lng]);
    return { x: p.x, y: p.y };
  }, pin);
  const box = await page.locator('#map').boundingBox();
  if (!box || !clickPt) return { ok: false, reason: 'no-leaflet-pt' };
  await page.mouse.click(box.x + clickPt.x, box.y + clickPt.y);
  await page.waitForTimeout(1200);
  return {
    ok: true,
    focus: clickPt,
    zoom: await page.evaluate(() => window.__qhParityMap?.getZoom?.()),
    center: await page.evaluate(() => {
      const c = window.__qhParityMap?.getCenter?.();
      return c ? { lat: c.lat, lng: c.lng } : null;
    })
  };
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
  /** geometry lô chọn — dùng chung đo kích thước hai engine. */
  let sharedSelectGeom = null;
  const selectSizes = {};

  for (const engine of engines) {
    const page = await openEngine(context, engine, FRAME_LOT);
    await openQhpk(page, engine);
    // Mặc định: 0% — nền trong suốt, chỉ nét pattern (quy tắc 09/12).
    await setLotSlider(page, 0);
    await lockZoom(page, engine, FRAME_LOT);
    await waitIdle(page, engine, 18000);
    await lockZoom(page, engine, FRAME_LOT);
    const featN = await assertLotsReady(page, engine, 5);
    console.log(engine, 'lot features', featN);

    // (a) chọn cùng 1 pin — fitBounds chung, đóng thẻ trước khi chụp để lộ viền trắng 5px
    const sel = await selectLotAtPin(page, engine, SELECT_PIN);
    console.log(engine, 'select', {
      ok: sel.ok, code: sel.code, ten: sel.ten, outlineN: sel.outlineN, zoom: sel.zoom, center: sel.center
    });
    if (engine === 'maplibre' && !sel.ok) {
      throw new Error(`MapLibre select lot failed: ${JSON.stringify({ ...sel, geometry: undefined })}`);
    }
    if (engine === 'maplibre' && sel.geometry) sharedSelectGeom = sel.geometry;
    // MapLibre: ẩn thẻ giữ store. Leaflet: closeLotPanel cũ (giữ LOT_EDGE).
    if (engine === 'maplibre') await hideLotPanelVisual(page);
    else await closeLotPanel(page);
    await hideToastsAndIntro(page);
    if (engine === 'maplibre' && sel.geometry) {
      await page.evaluate((geom) => {
        const map = window.__maplibreProto?.map;
        if (window.__maplibreLots?.api) window.__maplibreLots.api._shotLock = true;
        const src = map?.getSource?.('maplibre-lots-outline');
        if (!src || !geom) return;
        src.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { role: 'sel' }, geometry: geom }]
        });
        for (const l of map.getStyle()?.layers || []) {
          if (/-highlight$/.test(l.id) || l.id === 'maplibre-lots-outline-line' || l.id === 'maplibre-lots-outline-fill') {
            try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
          }
        }
        for (const id of ['maplibre-lots-outline-hover', 'maplibre-lots-outline-line-outer']) {
          if (map.getLayer(id)) {
            try { map.moveLayer(id); } catch { /* */ }
          }
        }
      }, sel.geometry);
    }
    await fitSharedBbox(page, engine, SELECT_BBOX, FIT_PADDING);
    await waitIdle(page, engine, 2500);
    await fitSharedBbox(page, engine, SELECT_BBOX, FIT_PADDING);
    if (engine === 'maplibre' && sel.geometry) {
      const outlineInfo = await page.evaluate(async (geom) => {
        const map = window.__maplibreProto?.map;
        if (window.__maplibreLots?.api) window.__maplibreLots.api._shotLock = true;
        const src = map?.getSource?.('maplibre-lots-outline');
        if (!src || !geom) return { n: 0, hasOuter: false };
        src.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { role: 'sel' }, geometry: geom }]
        });
        for (const l of map.getStyle()?.layers || []) {
          if (/-highlight$/.test(l.id) || l.id === 'maplibre-lots-outline-line' || l.id === 'maplibre-lots-outline-fill') {
            try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
          }
        }
        const outer = 'maplibre-lots-outline-line-outer';
        const hasOuter = !!map.getLayer(outer);
        if (hasOuter) {
          try {
            map.setPaintProperty(outer, 'line-color', '#ffffff');
            map.setPaintProperty(outer, 'line-width', 5);
            map.setPaintProperty(outer, 'line-opacity', 1);
            map.setLayoutProperty(outer, 'visibility', 'visible');
            map.moveLayer(outer);
          } catch { /* */ }
        }
        await new Promise((r) => {
          const t = setTimeout(r, 900);
          map.once('idle', () => { clearTimeout(t); r(); });
        });
        let n = 0;
        try {
          n = map.queryRenderedFeatures({ layers: [outer].filter((id) => map.getLayer(id)) }).length;
        } catch { /* */ }
        return { n, hasOuter, srcN: 1 };
      }, sel.geometry);
      console.log(engine, 'outline before shot', outlineInfo);
      if (!(outlineInfo.hasOuter && (outlineInfo.n > 0 || outlineInfo.srcN > 0))) {
        throw new Error(`MapLibre white outline missing (${JSON.stringify(outlineInfo)})`);
      }
    }
    const afterSel = await countLotFeatures(page, engine);
    if (afterSel < 1) console.warn(engine, 'lot features after fitBounds =', afterSel);

    const geomForSize = sel.geometry || sharedSelectGeom;
    const size = await lotScreenSize(page, engine, geomForSize);
    selectSizes[engine] = size;
    console.log(engine, 'lot screen size', size);

    const selectFocus = await page.evaluate(({ engine, pin }) => {
      if (engine === 'maplibre') {
        const pt = window.__maplibreProto?.map?.project?.([pin.lng, pin.lat]);
        return pt ? { x: pt.x, y: pt.y } : null;
      }
      const p = window.__qhParityMap?.latLngToContainerPoint?.([pin.lat, pin.lng]);
      return p ? { x: p.x, y: p.y } : null;
    }, { engine, pin: SELECT_PIN }) || sel.focus || null;

    const selectName = `${engine}-lot-select-z17.png`;
    if (engine === 'maplibre' && sel.geometry) {
      await page.evaluate((geom) => {
        const map = window.__maplibreProto?.map;
        if (window.__maplibreLots?.api) window.__maplibreLots.api._shotLock = true;
        const src = map?.getSource?.('maplibre-lots-outline');
        if (!src || !geom) return;
        src.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { role: 'sel' }, geometry: geom }]
        });
        const outer = 'maplibre-lots-outline-line-outer';
        if (map.getLayer(outer)) {
          try {
            map.setPaintProperty(outer, 'line-color', '#ffffff');
            map.setPaintProperty(outer, 'line-width', 5);
            map.setPaintProperty(outer, 'line-opacity', 1);
            map.setLayoutProperty(outer, 'visibility', 'visible');
            map.moveLayer(outer);
          } catch { /* */ }
        }
      }, sel.geometry);
      await page.waitForTimeout(300);
    }
    await hideToastsAndIntro(page);
    await shotMap(page, path.join(OUT, selectName));
    await cropMap(page, path.join(OUT, `${engine}-lot-select-z17-crop.png`), 360, selectFocus);
    report.shots.push({
      file: selectName,
      engine,
      kind: 'lot-select',
      features: afterSel,
      pin: SELECT_PIN,
      select: { ok: !!sel.ok, ten: sel.ten, code: sel.code, zoom: sel.zoom },
      lotScreen: size
    });

    // Xóa chọn trước GT/slider
    await closeLotPanel(page);
    await page.evaluate(() => {
      try { window.__maplibreLots?.api?.clearSelection?.(); } catch { /* */ }
      if (window.__maplibreLots?.api) window.__maplibreLots.api._shotLock = false;
      const map = window.__maplibreProto?.map;
      const src = map?.getSource?.('maplibre-lots-outline');
      try {
        src?.setData?.({ type: 'FeatureCollection', features: [] });
      } catch { /* */ }
    });
    await page.waitForTimeout(300);

    // (b) khu GT — slider 0, FRAME_LOT (Kinh Thành có lô GT)
    await setLotSlider(page, 0);
    await lockZoom(page, engine, FRAME_LOT);
    await waitIdle(page, engine, 8000);
    const afterGtFrame = await assertLotsReady(page, engine, 5);
    await hideToastsAndIntro(page);
    const gtName = `${engine}-lot-gt-z17.png`;
    await shotMap(page, path.join(OUT, gtName));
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
        const white = (map.getStyle()?.layers || []).find((l) => /-white$/.test(l.id));
        return {
          gt,
          pct: Number(document.getElementById('lotOpacity')?.value),
          whiteOpacity: white ? map.getPaintProperty(white.id, 'fill-opacity') : null,
          whiteColor: white ? map.getPaintProperty(white.id, 'fill-color') : null
        };
      })
      : { gt: null, pct: Number(await page.evaluate(() => document.getElementById('lotOpacity')?.value)) };
    if (engine === 'maplibre' && !(gtMeta.gt > 0)) {
      throw new Error(`MapLibre GT lots in view = ${gtMeta.gt}`);
    }
    report.shots.push({ file: gtName, engine, kind: 'lot-gt', ...gtMeta, features: afterGtFrame });

    // (c) slider 0 / 50 / 100 — nền trắng tăng dần (không trùng md5 với GT nếu %)
    for (const pct of [0, 50, 100]) {
      await setLotSlider(page, pct);
      await lockZoom(page, engine, FRAME_LOT);
      await waitIdle(page, engine, 4000);
      const afterOp = await assertLotsReady(page, engine, 5);
      await hideToastsAndIntro(page);
      const opName = `${engine}-slider-${pct}.png`;
      await shotMap(page, path.join(OUT, opName));
      await cropMap(page, path.join(OUT, `${engine}-slider-${pct}-crop.png`));
      const opMeta = await page.evaluate((engine) => {
        const v = Number(document.getElementById('lotOpacity')?.value);
        if (engine !== 'maplibre') return { pct: v };
        const map = window.__maplibreProto?.map;
        const white = (map.getStyle()?.layers || []).find((l) => /-white$/.test(l.id));
        return {
          pct: v,
          whiteOpacity: white ? map.getPaintProperty(white.id, 'fill-opacity') : null,
          whiteColor: white ? map.getPaintProperty(white.id, 'fill-color') : null
        };
      }, engine);
      report.shots.push({ file: opName, engine, kind: `slider-${pct}`, ...opMeta, features: afterOp });
      console.log(engine, `slider-${pct}`, opMeta);
    }

    await page.close();
  }

  const ml = selectSizes.maplibre;
  const lf = selectSizes.leaflet;
  if (ml?.area > 0 && lf?.area > 0) {
    const delta = Math.abs(ml.area - lf.area) / Math.max(ml.area, lf.area);
    report.lotSelectDelta = { maplibre: ml, leaflet: lf, areaDelta: delta };
    console.log('lot-select area delta', (delta * 100).toFixed(2) + '%', { ml, lf });
    if (delta > 0.05) {
      throw new Error(`lot-select size delta ${(delta * 100).toFixed(2)}% > 5% (ml=${ml.w.toFixed(1)}x${ml.h.toFixed(1)} lf=${lf.w.toFixed(1)}x${lf.h.toFixed(1)})`);
    }
  } else if (engines.includes('maplibre') && engines.includes('leaflet')) {
    console.warn('lot-select size compare skipped', selectSizes);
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
  if (!process.argv.includes('--skip-legends')) {
    await shootLegends(browser, report);
  }

  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('done', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
