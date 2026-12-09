/**
 * Chụp MapLibre ↔ Leaflet CÙNG khung (cùng lat/lng/z17, cùng viewport), tắt nhà/3D,
 * đóng droplist, opacity 100%. Mỗi loại: pair ghép cạnh (trái Leaflet, phải MapLibre).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { launchBrowser } from '../tests/parity/lib/browser.mjs';

const PNG = createRequire(import.meta.url)('pngjs').PNG;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || 'http://127.0.0.1:8792').replace(/\/$/, '');
const outDir = path.join(root, 'docs', 'screenshots', 'maplibre-tt16');
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORT = { width: 1280, height: 800 };
/** Leaflet 256px tile; MapLibre 512px → cùng khung địa lý: MapLibre = Leaflet − 1. */
const Z_LEAFLET = 17;
const Z_MAPLIBRE = Z_LEAFLET - 1;
const Z = Z_MAPLIBRE;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TARGETS = [
  { id: 'dat-hon-hop', keys: ['C-HH', 'O-HH'], search: [[107.5848, 16.4688], [107.5835, 16.4615], [107.585, 16.46], [107.5905, 16.4637], [107.575, 16.47], [107.58, 16.465]] },
  { id: 'dat-o', keys: ['O-NO', 'C-DVO'], search: [[107.5865, 16.4625], [107.5893, 16.4652], [107.591, 16.464]] },
  { id: 'cay-xanh', keys: ['1-CV', 'C-CXDT', 'CX-HC'], search: [[107.5853, 16.4635], [107.5888, 16.4655], [107.582, 16.466]] },
  { id: 'dat-cong-cong', keys: ['CC-DV', 'C-DVCC', 'CQ'], search: [[107.5855, 16.461], [107.5912, 16.4632], [107.587, 16.462]] }
];

function sideBySide(leftBuf, rightBuf) {
  const L = PNG.sync.read(leftBuf);
  const R = PNG.sync.read(rightBuf);
  const gap = 6;
  const w = L.width + gap + R.width;
  const h = Math.max(L.height, R.height);
  const out = new PNG({ width: w, height: h });
  out.data.fill(240);
  const blit = (src, ox) => {
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const si = (src.width * y + x) << 2;
        const di = (out.width * y + (x + ox)) << 2;
        out.data[di] = src.data[si];
        out.data[di + 1] = src.data[si + 1];
        out.data[di + 2] = src.data[si + 2];
        out.data[di + 3] = 255;
      }
    }
  };
  blit(L, 0);
  blit(R, L.width + gap);
  return PNG.sync.write(out);
}

async function closeUi(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open', 'mag-open');
    document.body.classList.add('right-collapsed');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    const menu = document.getElementById('layerMagMenu');
    if (menu) {
      menu.classList.remove('is-open');
      menu.hidden = true;
      menu.setAttribute('hidden', '');
    }
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll('.engine-notice, #engineNotice, #maplibreLotsPanel').forEach((el) => {
      el.style.display = 'none';
    });
  });
}

async function ensureQhpkVisible(page) {
  await page.evaluate(() => {
    const info = window.__maplibreProto?.paintInfo;
    if (!info?.setPlanVisible) return;
    for (const p of info.plans || []) {
      if (p.kind === 'boundary') continue;
      const on = p.slug === 'qhpk_2000' || p.level === 'qhpk' || /qhpk/i.test(p.slug || '');
      info.setPlanVisible(p.slug, on);
    }
    info.setPlanVisible?.('ranh_do_an', true);
    info.enableSync?.();
    info.resync?.();
  });
}

async function setOpacity100(page, engine) {
  await page.evaluate(async (eng) => {
    const range = document.getElementById('lotOpacity');
    if (range) {
      range.value = '100';
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try {
      const mod = await import('./js/tt16Symbols.js');
      mod.setLotOpacity?.(1);
      window.dispatchEvent(new CustomEvent(mod.LOT_OPACITY_EVENT || 'qh:lot-opacity', { detail: 1 }));
    } catch { /* */ }
    await new Promise((r) => setTimeout(r, 120));
    document.querySelectorAll('.qhpk-tile-fill').forEach((c) => { c.style.opacity = '1'; });
    if (eng === 'maplibre') {
      // Sau slider=100%: white dùng lotWhitePatternOpacity()=1; solid = LOT_FILL_FULL×1.
      // Không gọi setOpacity(0.8) — từng làm nền trắng mờ và che pattern.
      try {
        const info = window.__maplibreProto?.paintInfo;
        info?.setOpacity?.(0.8);
        // setOpacity đọc lại slider cho white; solidOp tham số chỉ lớp solid.
      } catch { /* */ }
    }
  }, engine);
}

async function hideBuildings(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
      try {
        const map = window.__maplibreProto?.map;
        for (const l of map?.getStyle()?.layers || []) {
          if (/bldg|building|gba|fill-extrusion|nha/i.test(l.id) && map.getLayer(l.id)) {
            try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
          }
        }
      } catch { /* */ }
    }
    for (const id of ['chk_gba', 'chk_bldg', 'chk_buildings', 'chk_nha']) {
      const el = document.getElementById(id);
      if (el?.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }, engine);
}

async function forceFullBleed(page, engine) {
  await page.evaluate((eng) => {
    document.body.classList.add('right-collapsed', 'panel-collapsed');
    document.getElementById('rpDock')?.classList.add('is-collapsed');
    for (const sel of ['#axisPanel', '.axis-panel', '#maplibreProtoBar', '#engineNotice', '.engine-notice']) {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.display = 'none';
      });
    }
    // Cùng kích thước viewport — tránh crop 320px lệch phạm vi địa lý
    for (const id of ['map', 'mapPlan']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.style.setProperty('position', 'fixed', 'important');
      el.style.setProperty('left', '0', 'important');
      el.style.setProperty('top', '0', 'important');
      el.style.setProperty('width', '1280px', 'important');
      el.style.setProperty('height', '800px', 'important');
      el.style.setProperty('margin', '0', 'important');
      el.style.setProperty('z-index', id === 'mapPlan' && eng === 'leaflet' ? '5' : '1', 'important');
    }
    if (eng === 'maplibre') window.__maplibreProto?.map?.resize?.();
    else window.dispatchEvent(new Event('resize'));
  }, engine);
}

async function prepare(page, engine, ll = null) {
  const bust = Date.now();
  const q = ll
    ? `?engine=${engine}&parity=1&ll=${ll.lat},${ll.lng},${ll.z || Z}&_=${bust}`
    : `?engine=${engine}&parity=1&_=${bust}`;
  await page.goto(`${base}/${q}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  } else {
    await page.waitForTimeout(2500);
  }
  await closeUi(page);
  await page.evaluate(() => {
    if (typeof window.__maplibreShowAxis === 'function') window.__maplibreShowAxis('quyhoach');
    else document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
  });
  await page.waitForTimeout(400);
  await closeUi(page);
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  // Mặc định mapLevel = qhc25; selectOption + setLevel để chắc LEVEL_EVENT (tránh race syncAxis).
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      try {
        const { setLevel } = await import('./js/mapLevel.js');
        setLevel('qhpk', { keepView: true });
      } catch { /* */ }
    });
  }
  await page.waitForTimeout(engine === 'maplibre' ? 2000 : 500);
  if (engine === 'maplibre') await ensureQhpkVisible(page);
  await setOpacity100(page, engine);
  await hideBuildings(page, engine);
  await forceFullBleed(page, engine);
  if (engine === 'maplibre') await ensureQhpkVisible(page);
  await page.waitForTimeout(600);
  await page.evaluate(async (eng) => {
    if (eng === 'maplibre') window.__maplibreProto?.map?.resize?.();
    else {
      try {
        const pm = await import('./js/planMap.js');
        pm.planMap?.invalidateSize?.(true);
      } catch { /* */ }
      window.dispatchEvent(new Event('resize'));
    }
  }, engine);
  await page.waitForTimeout(400);
}

async function jump(page, engine, lat, lng, z) {
  if (engine === 'maplibre') await ensureQhpkVisible(page);
  const view = await page.evaluate(async ({ eng, lat, lng, z }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [lng, lat], zoom: z, pitch: 0, bearing: 0 });
      // Bật lại QHPK sau jump — axis sync đôi khi tắt hết plan.
      const info = window.__maplibreProto.paintInfo;
      if (info?.setPlanVisible) {
        for (const p of info.plans || []) {
          if (p.kind === 'boundary') continue;
          const on = p.slug === 'qhpk_2000' || p.level === 'qhpk' || /qhpk/i.test(p.slug || '');
          info.setPlanVisible(p.slug, on);
        }
        info.setPlanVisible?.('ranh_do_an', true);
      }
      info?.enableSync?.();
      info?.resync?.();
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 5000);
      });
      // Chờ tile + pattern layer có feature trong viewport.
      const t0 = Date.now();
      while (Date.now() - t0 < 12000) {
        try {
          const layers = (map.getStyle()?.layers || [])
            .map((l) => l.id)
            .filter((id) => /plan-qhpk.*-(solid|white|pat-)/.test(id));
          const vis = layers.filter((id) => {
            try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return false; }
          });
          if (vis.length && map.queryRenderedFeatures({ layers: vis }).length > 0) break;
        } catch { /* */ }
        await new Promise((r) => setTimeout(r, 400));
        info?.resync?.();
      }
      try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng, z: map.getZoom() };
    }
    let map = null;
    try {
      const pm = await import('./js/planMap.js');
      pm.setViewMode?.('QH');
      await new Promise((r) => setTimeout(r, 600));
      map = pm.planMap;
      map?.invalidateSize?.(true);
    } catch { /* */ }
    if (!map) {
      const m = await import('./js/mapEngine.js');
      map = m.map;
    }
    map.setView([lat, lng], z, { animate: false });
    await new Promise((r) => setTimeout(r, 4500));
    // Đồng bộ lại sau invalidate (tránh #map HT lệch #mapPlan)
    map.setView([lat, lng], z, { animate: false });
    await new Promise((r) => setTimeout(r, 800));
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng, z: map.getZoom() };
  }, { eng: engine, lat, lng, z });
  if (engine === 'maplibre') await ensureQhpkVisible(page);
  await setOpacity100(page, engine);
  await hideBuildings(page, engine);
  await closeUi(page);
  if (engine === 'maplibre') await ensureQhpkVisible(page);
  await page.waitForTimeout(400);
  return view;
}

async function findSpot(page, target) {
  const want = target.keys;
  for (const [lng, lat] of target.search) {
    await jump(page, 'maplibre', lat, lng, Z);
    const hit = await page.evaluate((keys) => {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const patIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => String(id).includes('-pat-') && map.getLayer(id));
      const w = map.getContainer().clientWidth;
      const h = map.getContainer().clientHeight;
      for (let fy = 0.3; fy <= 0.7; fy += 0.05) {
        for (let fx = 0.3; fx <= 0.7; fx += 0.05) {
          let feats = [];
          try {
            feats = map.queryRenderedFeatures([w * fx, h * fy], { layers: patIds });
          } catch { feats = []; }
          for (const f of feats) {
            const st = map.getFeatureState({
              source: f.source,
              sourceLayer: f.sourceLayer,
              id: f.id
            });
            const key = st?.sk || f.properties?.loai_dat || f.properties?.l;
            if (!key || !keys.includes(key)) continue;
            const ll = map.unproject([w * fx, h * fy]);
            return { key, lat: ll.lat, lng: ll.lng };
          }
        }
      }
      // Fallback: querySourceFeatures đã load
      try {
        const srcs = (map.getStyle()?.sources || {});
        for (const sid of Object.keys(srcs)) {
          if (!sid.startsWith('plan-')) continue;
          const feats = map.querySourceFeatures(sid, { sourceLayer: 'lots' }) || [];
          for (const f of feats) {
            const key = f.properties?.loai_dat || f.properties?.l;
            if (!key || !keys.includes(key)) continue;
            const g = f.geometry;
            if (!g) continue;
            let c = null;
            if (g.type === 'Point') c = g.coordinates;
            else if (g.type === 'Polygon') c = g.coordinates[0][0];
            else if (g.type === 'MultiPolygon') c = g.coordinates[0][0][0];
            if (c) return { key, lat: c[1], lng: c[0] };
          }
        }
      } catch { /* */ }
      return null;
    }, want);
    if (hit) return { id: target.id, ...hit, fromQuery: true };
  }
  const [lng, lat] = target.search[0];
  return { id: target.id, key: want[0], lat, lng, fromQuery: false };
}

/** Leaflet QH dùng #mapPlan; MapLibre canvas trong #map. */
async function visibleMapSel(page) {
  return page.evaluate(() => {
    const plan = document.getElementById('mapPlan');
    const main = document.getElementById('map');
    const vis = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 80 && r.height > 80 && st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0';
    };
    if (vis(plan)) return '#mapPlan';
    if (vis(main)) return '#map';
    const canvas = document.querySelector('canvas.maplibregl-canvas');
    if (canvas) return 'canvas.maplibregl-canvas';
    return '#map';
  });
}

async function mapShot(page, cropSide = null) {
  const sel = await visibleMapSel(page);
  const map = page.locator(sel).first();
  await map.waitFor({ state: 'visible', timeout: 30000 });
  if (!cropSide) {
    return map.screenshot({ type: 'png' });
  }
  const box = await map.boundingBox();
  if (!box) return map.screenshot({ type: 'png' });
  // Cùng kích thước CSS px cho cả hai engine → cùng phạm vi địa lý khi cùng z/center.
  const side = Math.min(cropSide, Math.floor(box.width) - 4, Math.floor(box.height) - 4);
  return page.screenshot({
    type: 'png',
    clip: {
      x: Math.round(box.x + (box.width - side) / 2),
      y: Math.round(box.y + (box.height - side) / 2),
      width: side,
      height: side
    }
  });
}

const report = {
  generatedAt: new Date().toISOString(),
  base,
  viewport: VIEWPORT,
  zoomLeaflet: Z_LEAFLET,
  zoomMaplibre: Z_MAPLIBRE,
  zoom: Z_MAPLIBRE,
  opacity: '100% (#lotOpacity=100; MapLibre white-pattern opacity=1; Leaflet .qhpk-tile-fill opacity=1)',
  buildings: 'hidden',
  droplist: 'closed + right-collapsed',
  note: 'pair-*: trái Leaflet z17, phải MapLibre z16 (Leaflet−1); cùng lat/lng; crop theo #map từng engine',
  spots: [],
  shots: []
};

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const pageMl = await browser.newPage({ viewport: VIEWPORT, userAgent: UA });
const pageLf = await browser.newPage({ viewport: VIEWPORT, userAgent: UA });

await prepare(pageMl, 'maplibre');
const spots = [];
for (const t of TARGETS) spots.push(await findSpot(pageMl, t));
report.spots = spots;
console.log('spots', JSON.stringify(spots));

for (const spot of spots) {
  // Reload từng engine với ?ll= — tránh lệch tâm Leaflet planMap
  // MapLibre zoom = Leaflet − 1 (tile 512 vs 256)
  await prepare(pageMl, 'maplibre', { lat: spot.lat, lng: spot.lng, z: Z_MAPLIBRE });
  await jump(pageMl, 'maplibre', spot.lat, spot.lng, Z_MAPLIBRE);
  await prepare(pageLf, 'leaflet', { lat: spot.lat, lng: spot.lng, z: Z_LEAFLET });
  await jump(pageLf, 'leaflet', spot.lat, spot.lng, Z_LEAFLET);

  const vMl = await pageMl.evaluate(() => {
    const c = window.__maplibreProto.map.getCenter();
    return { lat: c.lat, lng: c.lng, z: window.__maplibreProto.map.getZoom() };
  });
  const vLf = await pageLf.evaluate(async () => {
    let map = null;
    try {
      const pm = await import('./js/planMap.js');
      map = pm.planMap;
    } catch { /* */ }
    if (!map) {
      const m = await import('./js/mapEngine.js');
      map = m.map;
    }
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng, z: map.getZoom() };
  });
  console.log('view', spot.id, {
    wantMl: [spot.lat, spot.lng, Z_MAPLIBRE],
    wantLf: [spot.lat, spot.lng, Z_LEAFLET],
    maplibre: vMl,
    leaflet: vLf
  });

  await forceFullBleed(pageMl, 'maplibre');
  await forceFullBleed(pageLf, 'leaflet');
  await setOpacity100(pageMl, 'maplibre');
  await setOpacity100(pageLf, 'leaflet');
  await hideBuildings(pageMl, 'maplibre');
  await hideBuildings(pageLf, 'leaflet');
  await closeUi(pageMl);
  await closeUi(pageLf);
  // Re-assert center after resize
  await jump(pageMl, 'maplibre', spot.lat, spot.lng, Z_MAPLIBRE);
  await jump(pageLf, 'leaflet', spot.lat, spot.lng, Z_LEAFLET);
  await forceFullBleed(pageMl, 'maplibre');
  await forceFullBleed(pageLf, 'leaflet');
  await pageMl.waitForTimeout(1200);
  await pageLf.waitForTimeout(1200);

  const boxes = {
    maplibre: await pageMl.evaluate(() => {
      const el = document.getElementById('map');
      const r = el?.getBoundingClientRect();
      return r ? { w: r.width, h: r.height, sel: '#map' } : null;
    }),
    leaflet: await pageLf.evaluate(() => {
      const plan = document.getElementById('mapPlan');
      const main = document.getElementById('map');
      const el = (plan && plan.getBoundingClientRect().width > 80) ? plan : main;
      const r = el?.getBoundingClientRect();
      return r ? { w: r.width, h: r.height, sel: el?.id } : null;
    })
  };
  console.log('boxes', spot.id, boxes);

  const fullMl = await mapShot(pageMl);
  const fullLf = await mapShot(pageLf);
  const cropMl = await mapShot(pageMl, 320);
  const cropLf = await mapShot(pageLf, 320);

  fs.writeFileSync(path.join(outDir, `pair-${spot.id}-z17.png`), sideBySide(fullLf, fullMl));
  fs.writeFileSync(path.join(outDir, `pair-${spot.id}-z17-crop.png`), sideBySide(cropLf, cropMl));
  fs.writeFileSync(path.join(outDir, `leaflet-${spot.id}-z17.png`), fullLf);
  fs.writeFileSync(path.join(outDir, `maplibre-${spot.id}-z17.png`), fullMl);
  fs.writeFileSync(path.join(outDir, `leaflet-${spot.id}-z17-crop.png`), cropLf);
  fs.writeFileSync(path.join(outDir, `maplibre-${spot.id}-z17-crop.png`), cropMl);

  report.shots.push({
    id: spot.id,
    key: spot.key,
    llMaplibre: [spot.lat, spot.lng, Z_MAPLIBRE],
    llLeaflet: [spot.lat, spot.lng, Z_LEAFLET],
    viewMaplibre: vMl,
    viewLeaflet: vLf,
    fromQuery: spot.fromQuery
  });
  console.log('shot', spot.id, spot.key);
}

fs.writeFileSync(path.join(outDir, 'shot-report.json'), JSON.stringify(report, null, 2));
await browser.close();
console.log('done', report.shots.length, 'pairs');
