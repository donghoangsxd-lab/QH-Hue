#!/usr/bin/env node
/**
 * Cặp LF/ML trục C: cùng bbox (fitBounds + padding), cùng lớp, cùng điểm mở popup.
 * node scripts/shot-htkt-parity-popup.mjs --base=https://cursor-htkt-parity-p5-b2a0-qh-hue.donghoangsxd.workers.dev
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'https://cursor-htkt-parity-p5-b2a0-qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/htkt-points-parity');
const PAD = { top: 48, bottom: 48, left: 300, right: 72 };
const FRAME_NORTH = { center: [107.60, 16.50], lfZoom: 14 };

fs.mkdirSync(OUT, { recursive: true });
let pw;
for (const c of [
  path.join(root, 'node_modules/playwright-core'),
  path.join(root, '../QH-Hue/node_modules/playwright-core'),
  'C:\\Users\\User\\Desktop\\DA HTKT Hue T9\\CloneGit-Cursor\\QH-Hue\\node_modules\\playwright-core',
  'playwright-core'
]) {
  try { pw = require(c); break; } catch { /* */ }
}
if (!pw) throw new Error('playwright-core missing');
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
});

let shared = { bbox: null, click: null, lfZoom: 14 };

async function prep(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('overviewPanel')?.classList.remove('is-open');
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  });
}

async function waitInfra(page) {
  await page.evaluate(() => new Promise((resolve) => {
    const t = setTimeout(resolve, 90000);
    const ok = () => { clearTimeout(t); resolve(); };
    document.addEventListener('infra:ready', ok, { once: true });
    import('/js/state.js').then(({ state }) => { if ((state.rawDataList || []).length) ok(); });
  }));
}

async function openAxis(page, axis) {
  await page.locator(`#axisDock [data-axis-dock="${axis}"]`).click({ force: true }).catch(() => {});
  await page.waitForTimeout(250);
  const on = await page.evaluate((a) => document.getElementById('layerMain')?.dataset?.active === a, axis);
  if (!on) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
  }
  if (await page.evaluate(() => window.__qhMapEngine === 'maplibre')) {
    await page.evaluate(async (a) => { await window.__maplibreAxes?.syncAxisLayers?.(a); }, axis);
  }
  await page.waitForTimeout(700);
}

async function setFrame(page, engine, { center, lfZoom }) {
  await page.evaluate(async ({ eng, center: c, lfZoom: z }) => {
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.jumpTo?.({ center: c, zoom: z - 1, animate: false });
      return;
    }
    let Lmap = window.__leafletMap;
    if (!Lmap) {
      const me = await import('/js/mapEngine.js');
      Lmap = me.map;
      window.__leafletMap = Lmap;
    }
    Lmap?.setView?.([c[1], c[0]], z, { animate: false });
  }, { eng: engine, center, lfZoom });
  await page.waitForTimeout(800);
}

async function waitIdle(page, ms = 15000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, timeout);
      map.once('idle', () => { clearTimeout(t); resolve(); });
    });
  }, ms);
}

async function axisC(page, engine) {
  await openAxis(page, 'hatang');
  await page.evaluate(async () => {
    try {
      const { setBrowseState } = await import('/js/facetStore.js');
      setBrowseState({ axis: 'hatang', sector: 'giao-thong', level: 'hien-trang' });
    } catch { /* */ }
    const btn = document.querySelector('[data-cn-sector-pick="giao-thong"], [data-nganh="giao-thong"]');
    btn?.click();
    document.querySelectorAll('#legendHtkt [data-cn-form]').forEach((el) => {
      const on = el.dataset.cnForm === 'point';
      if (el.checked !== on) { el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    document.querySelectorAll('input[data-cn-layer], input[data-cn-scheme]').forEach((el) => {
      if (!el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  });
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
      window.__maplibreAxes?.applyHtktPointFilter?.();
    });
    await waitIdle(page, 20000);
  } else {
    await page.evaluate(async () => {
      const me = await import('/js/mapEngine.js');
      window.__leafletMap = me.map;
      me.renderGroupedPoints?.();
    });
    await page.waitForTimeout(3000);
  }
  await setFrame(page, engine, FRAME_NORTH);
  if (engine === 'maplibre') await waitIdle(page, 15000);
  else await page.waitForTimeout(2000);
}

async function fitShared(page, engine, bbox) {
  await page.evaluate(({ eng, bbox: b, pad }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      map?.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: pad, animate: false, duration: 0 });
      return;
    }
    void import('/js/mapEngine.js').then((me) => {
      const m = me.map;
      window.__leafletMap = m;
      const bounds = L.latLngBounds([b.south, b.west], [b.north, b.east]);
      m.fitBounds(bounds, { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom], animate: false, maxZoom: 15 });
    });
  }, { eng: engine, bbox, pad: PAD });
  await page.waitForTimeout(engine === 'maplibre' ? 5500 : 3000);
}

async function pickClickOnMl(page) {
  const hit = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    const htType = (p) => {
      const t = p?.type || p?.Nhom_HaTang || '';
      return /^(15|16|17|18|19|20|21)-/.test(t) || /^1[5-9]-|^2[01]-/.test(t);
    };
    const layerIds = (map.getStyle()?.layers || []).map((l) => l.id);
    const cnIds = layerIds.filter((id) => /^infra-cn-.+-circle$/.test(id) && map.getLayer(id));
    const htIds = ['infra-ht-circle', 'infra-ht-pending'].filter((id) => map.getLayer(id));
    let best = null;
    let bestN = 0;
    for (const id of [...htIds, ...cnIds]) {
      const feats = map.queryRenderedFeatures({ layers: [id] }) || [];
      const n = feats.length;
      if (n > bestN) { bestN = n; best = feats[Math.floor(n / 2)]; }
    }
    if (!best) {
      let srcFeats = [];
      try { srcFeats = map.querySourceFeatures('infra-ht-points') || []; } catch { /* */ }
      const ht = srcFeats.filter((f) => htType(f.properties));
      if (ht.length) best = ht[Math.floor(ht.length / 2)];
    }
    if (!best?.geometry?.coordinates) return { err: 'no feature', cnLayers: cnIds.length, htLayers: htIds.length };
    const c = best.geometry.coordinates;
    const bounds = map.getBounds();
    return {
      lng: c[0], lat: c[1], layer: best.layer?.id || 'source',
      bbox: { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() },
      lfZoom: Math.round(map.getZoom() + 1)
    };
  });
  if (hit?.err) console.warn('pickClickOnMl:', hit);
  return hit?.lng != null ? hit : null;
}

async function openMlPopup(page, lng, lat) {
  const opened = await page.evaluate(async ({ lng, lat }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return false;
    const p = map.project([lng, lat]);
    const layerIds = (map.getStyle()?.layers || []).map((l) => l.id)
      .filter((id) => (id === 'infra-ht-circle' || id === 'infra-ht-pending' || /^infra-cn-.+-circle$/.test(id))
        && map.getLayer(id));
    let feats = [];
    try { feats = map.queryRenderedFeatures(p, { layers: layerIds }) || []; } catch { /* */ }
    const feat = feats[0];
    const lid = feat?.layer?.id || '';
    if (/^infra-cn-.+-circle$/.test(lid)) {
      const m = await import('/js/maplibre/infraPointPopup.js');
      m.openCnFeaturePopup(feat.properties || {}, { lng, lat });
      return true;
    }
    if (feat?.properties?.id) {
      const [{ state }, me] = await Promise.all([import('/js/state.js'), import('/js/mapEngine.js')]);
      const list = [...(state.rawDataList || []), ...(state.planDataList || [])];
      const hit = list.find((x) => x.id === feat.properties.id || x.ID_DoiTuong === feat.properties.id);
      if (hit && me.onPointClick) { me.onPointClick(hit); return true; }
    }
    map.fire('click', { point: p, lngLat: { lng, lat } });
    return false;
  }, { lng, lat });
  if (!opened) {
    const pt = await page.evaluate(({ lng, lat }) => {
      const map = window.__maplibreProto?.map;
      return map.project([lng, lat]);
    }, { lng, lat });
    await page.mouse.click(pt.x, pt.y);
  }
  await page.waitForSelector('.maplibregl-popup.maplibre-infra-popup, .maplibregl-popup.infra-popup', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

async function openLfPopup(page, lng, lat) {
  await page.evaluate(async ({ lng, lat }) => {
    const me = await import('/js/mapEngine.js');
    const m = me.map;
    let best = null;
    let bestD = 1e9;
    m.eachLayer((ly) => {
      const ll = ly.getLatLng?.();
      if (!ll) return;
      const d = (ll.lng - lng) ** 2 + (ll.lat - lat) ** 2;
      if (d < bestD) { bestD = d; best = ly; }
    });
    if (best) best.fire('click');
  }, { lng, lat });
  await page.waitForTimeout(2000);
}

async function cropPopup(page, outPath) {
  await page.waitForTimeout(500);
  const box = await page.evaluate(() => {
    const pop = document.querySelector('.maplibregl-popup.maplibre-infra-popup')
      || document.querySelector('.maplibregl-popup.infra-popup')
      || document.querySelector('.leaflet-popup.infra-popup')
      || document.querySelector('.leaflet-popup-content-wrapper');
    if (!pop) return null;
    const r = pop.getBoundingClientRect();
    if (!(r.width > 4 && r.height > 4)) return null;
    return { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: r.width + 16, height: r.height + 16 };
  });
  if (!box) {
    console.warn('cropPopup: no popup visible');
    return false;
  }
  await page.screenshot({ path: outPath, clip: box });
  return true;
}

async function runMl() {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 });
  await prep(page);
  await waitInfra(page);
  await axisC(page, 'maplibre');
  const hit = await pickClickOnMl(page);
  if (!hit) throw new Error('no CN point on ML');
  shared = { bbox: hit.bbox, click: { lng: hit.lng, lat: hit.lat }, lfZoom: hit.lfZoom };
  await page.close();
}

async function runLf() {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await page.waitForFunction(() => !!window.L, null, { timeout: 120000 });
  await page.evaluate(async () => {
    const me = await import('/js/mapEngine.js');
    window.__leafletMap = me.map;
  });
  await prep(page);
  await waitInfra(page);
  await axisC(page, 'leaflet');
  await fitShared(page, 'leaflet', shared.bbox);
  await openLfPopup(page, shared.click.lng, shared.click.lat);
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-north.png') });
  await page.screenshot({ path: path.join(OUT, 'leaflet-c-city.png') });
  await cropPopup(page, path.join(OUT, 'leaflet-c-popup-crop.png'));
  await page.close();
}

async function runLfRefit() {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'commit', timeout: 180000 });
  await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 });
  await prep(page);
  await waitInfra(page);
  await axisC(page, 'maplibre');
  await fitShared(page, 'maplibre', shared.bbox);
  await openMlPopup(page, shared.click.lng, shared.click.lat);
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-north.png') });
  await page.screenshot({ path: path.join(OUT, 'maplibre-c-city.png') });
  const cropP = path.join(OUT, 'maplibre-c-popup-crop.png');
  if (await cropPopup(page, cropP)) fs.copyFileSync(cropP, path.join(OUT, 'maplibre-c-popup.png'));
  await page.close();
}

console.log('ML pick frame + popup...');
await runMl();
console.log('ML refit shared bbox...');
await runLfRefit();
console.log('LF shared bbox + popup...');
await runLf();
fs.copyFileSync(path.join(OUT, 'leaflet-c-north.png'), path.join(OUT, 'leaflet-c-gt.png'));
fs.copyFileSync(path.join(OUT, 'maplibre-c-north.png'), path.join(OUT, 'maplibre-c-gt.png'));
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ base: BASE, ...shared, at: new Date().toISOString() }, null, 2));
console.log('done', OUT);
await browser.close();