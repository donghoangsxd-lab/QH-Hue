#!/usr/bin/env node
/**
 * Chụp cặp MapLibre / Leaflet cùng khung (fitBounds CITY_BOUNDS + cùng padding).
 * Đo bbox pixel «Phường Thuận Hóa» và chỉnh MapLibre đến lệch ≤ 5%.
 *
 *   node scripts/maplibre-plan-hotfix/shot-plan-b.mjs --base=http://127.0.0.1:PORT
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-plan-hotfix');
const CROP = { x: 520, y: 220, width: 420, height: 420 };
const WARD = 'Thuận Hóa';
const CITY_BOUNDS = [[107.034, 15.995], [108.195, 16.743]]; // [west,south]→[east,north] GL
const CITY_BOUNDS_LL = [[15.995, 107.034], [16.743, 108.195]]; // Leaflet [[s,w],[n,e]]

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function closeChrome(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll('.maplibre-lots-toast, .toast, .data-load-notice').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.getElementById('dataLoadNotice')?.setAttribute('hidden', '');
  });
}

async function waitIdle(page, engine, ms = 10000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1200);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, timeout);
      try { map.once('idle', () => { clearTimeout(t); resolve(); }); }
      catch { clearTimeout(t); resolve(); }
    });
  }, ms);
}

async function openAxisB(page, engine, level) {
  const open = await page.evaluate(async ({ engine, level }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    // Droplist Mag: bấm tiêu đề đang mở → chọn B. Quy hoạch (không dùng [data-axis] ẩn).
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(250);
    document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(700);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;
    if (engine === 'maplibre') {
      let rep = null;
      for (let i = 0; i < 10; i += 1) {
        rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level });
        if (rep && !rep.stale && rep.level === level) break;
        await sleep(500);
      }
      if (sel) sel.value = level;
      if (level === 'qhc10') {
        await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true);
        try { window.__maplibreAxes?.ensureQhc10FillZoomGl?.(); } catch { /* */ }
      }
      await sleep(1200);
      return {
        level: sel?.value,
        body: document.body.dataset.level,
        repLevel: rep?.level,
        stale: !!rep?.stale,
        layers: rep?.layers
      };
    }
    if (sel) {
      sel.value = level;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(2800);
    return { level: sel?.value, body: document.body.dataset.level };
  }, { engine, level });
  await page.waitForTimeout(600);
  return open;
}

/** Lấy Leaflet L.Map (window.map là #map HTMLDivElement — không dùng). */
async function ensureLeafletMap(page) {
  return page.evaluate(async () => {
    if (window.__qhMap?.getZoom) return true;
    try {
      const mod = await import('/js/mapEngine.js');
      window.__qhMap = mod.map;
      window.__qhCenterOnCity = mod.centerOnCity;
      return !!window.__qhMap?.getZoom;
    } catch {
      return false;
    }
  });
}

/** fitBounds cùng CITY_BOUNDS + padding panel (Leaflet centerOnCity / MapLibre fitCityFrameGl). */
async function fitCityFrame(page, engine) {
  if (engine === 'leaflet') await ensureLeafletMap(page);
  return page.evaluate(({ engine, CITY_BOUNDS_LL }) => {
    if (engine === 'maplibre') {
      const frame = window.__maplibreAxes?.fitCityFrameGl?.({ animate: false });
      const map = window.__maplibreProto?.map;
      return {
        via: 'fitCityFrameGl',
        zoom: map?.getZoom?.() ?? null,
        center: map?.getCenter?.()?.toArray?.() || null,
        frame
      };
    }
    try {
      window.__qhCenterOnCity?.({ animate: false });
    } catch { /* */ }
    const m = window.__qhMap;
    if (m && typeof m.fitBounds === 'function' && !window.__qhCenterOnCity) {
      const b = window.L?.latLngBounds?.(CITY_BOUNDS_LL);
      if (b) m.fitBounds(b, { animate: false, padding: [48, 48] });
    }
    const c = m?.getCenter?.();
    return {
      via: window.__qhCenterOnCity ? 'centerOnCity' : 'fitBounds',
      zoom: m?.getZoom?.() ?? null,
      center: c ? [c.lng, c.lat] : null
    };
  }, { engine, CITY_BOUNDS_LL });
}

/** Bbox pixel của phường (admin fill/line hoặc label). */
async function measureWardPx(page, engine, wardName) {
  if (engine === 'leaflet') await ensureLeafletMap(page);
  return page.evaluate(({ engine, wardName }) => {
    const nameRe = new RegExp(wardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const layers = [
        'overlay-admin-fill', 'overlay-admin-line', 'overlay-admin-label',
        'axis-urban-fill', 'axis-urban-line', 'axis-urban-label'
      ].filter((id) => map.getLayer(id));
      if (!layers.length) return null;
      const canvas = map.getCanvas();
      const feats = map.queryRenderedFeatures(
        [[0, 0], [canvas.width, canvas.height]],
        { layers }
      );
      const hit = feats.find((f) => {
        const p = f.properties || {};
        const t = String(p.name || p.ten || p.TEN || p.label || p.Ten || '');
        return nameRe.test(t);
      });
      if (!hit?.geometry) return null;
      let minx = Infinity; let miny = Infinity; let maxx = -Infinity; let maxy = -Infinity;
      const walk = (c) => {
        if (!Array.isArray(c)) return;
        if (typeof c[0] === 'number') {
          const pt = map.project(c);
          minx = Math.min(minx, pt.x); miny = Math.min(miny, pt.y);
          maxx = Math.max(maxx, pt.x); maxy = Math.max(maxy, pt.y);
          return;
        }
        c.forEach(walk);
      };
      walk(hit.geometry.coordinates);
      if (!Number.isFinite(minx)) return null;
      return { w: maxx - minx, h: maxy - miny, area: (maxx - minx) * (maxy - miny), zoom: map.getZoom() };
    }
    const map = window.__qhMap;
    if (!map?.eachLayer) return null;
    let best = null;
    map.eachLayer?.((ly) => {
      const nm = ly?.feature?.properties?.name
        || ly?.feature?.properties?.ten
        || ly?.feature?.properties?.Ten
        || ly?.options?.attribution
        || '';
      if (!nameRe.test(String(nm)) && !nameRe.test(String(ly?._tooltip?.getContent?.() || ''))) return;
      const b = ly.getBounds?.();
      if (!b || !map.latLngToContainerPoint) return;
      const sw = map.latLngToContainerPoint(b.getSouthWest());
      const ne = map.latLngToContainerPoint(b.getNorthEast());
      const w = Math.abs(ne.x - sw.x);
      const h = Math.abs(ne.y - sw.y);
      best = { w, h, area: w * h, zoom: map.getZoom() };
    });
    return best;
  }, { engine, wardName });
}

/** Khớp camera MapLibre với Leaflet (center + zoom). */
async function jumpMlToLeaflet(pageMl, llCenterZoom) {
  if (!llCenterZoom?.center || !Number.isFinite(llCenterZoom.zoom)) return null;
  return pageMl.evaluate(({ center, zoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    map.jumpTo({ center, zoom });
    return { zoom: map.getZoom(), center: map.getCenter()?.toArray?.() || null };
  }, llCenterZoom);
}

/**
 * Chỉnh MapLibre đến lệch ≤ 5% diện tích pixel phường so với Leaflet.
 * Nếu không đo được phường: nhảy cùng center/zoom Leaflet (fitBounds có thể lệch padding).
 */
async function matchFrameToLeaflet(pageMl, leafletMeasure, llCenterZoom, { minZoom = null } = {}) {
  const cam = llCenterZoom?.center && Number.isFinite(llCenterZoom.zoom)
    ? {
      center: llCenterZoom.center,
      zoom: minZoom != null ? Math.max(llCenterZoom.zoom, minZoom) : llCenterZoom.zoom
    }
    : null;
  // Đợi fitBounds (async) xong rồi mới jump — tránh race kéo về z9.05.
  await waitIdle(pageMl, 'maplibre', 4000);
  if (cam) {
    await jumpMlToLeaflet(pageMl, cam);
    await waitIdle(pageMl, 'maplibre', 5000);
  } else {
    await fitCityFrame(pageMl, 'maplibre');
    await waitIdle(pageMl, 'maplibre', 4000);
  }

  if (!leafletMeasure?.area || leafletMeasure.area < 4) {
    const m = await measureWardPx(pageMl, 'maplibre', WARD);
    return {
      matched: !!llCenterZoom?.zoom,
      reason: leafletMeasure?.area ? 'ok-zoom-only' : 'no-leaflet-ward',
      via: 'll-center-zoom',
      ...m,
      llZoom: llCenterZoom?.zoom
    };
  }

  const target = leafletMeasure.area;
  let best = null;
  for (let i = 0; i < 8; i += 1) {
    let m = await measureWardPx(pageMl, 'maplibre', WARD);
    if (!m?.area) {
      await jumpMlToLeaflet(pageMl, llCenterZoom || { center: null, zoom: leafletMeasure.zoom });
      await waitIdle(pageMl, 'maplibre', 3000);
      m = await measureWardPx(pageMl, 'maplibre', WARD);
    }
    if (!m?.area) {
      return {
        matched: !!llCenterZoom?.zoom,
        reason: 'no-ml-ward-fallback-zoom',
        via: 'll-center-zoom',
        leaflet: leafletMeasure,
        llZoom: llCenterZoom?.zoom
      };
    }
    const ratio = m.area / target;
    best = { ...m, ratio, target };
    if (Math.abs(ratio - 1) <= 0.05) return { matched: true, via: 'ward-area', ...best };
    const factor = Math.sqrt(target / m.area);
    await pageMl.evaluate((f) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.jumpTo({ zoom: map.getZoom() + Math.log2(f), center: map.getCenter() });
    }, factor);
    await waitIdle(pageMl, 'maplibre', 3000);
  }
  return { matched: false, via: 'ward-area', ...best, leaflet: leafletMeasure };
}

async function selectScheme(page, engine, { slug, nameHint, level }) {
  return page.evaluate(async ({ engine, slug, nameHint, level }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (engine === 'maplibre') {
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
        exclusive: true, zoom: false, level
      });
      await sleep(800);
      return { slug, via: 'bridge' };
    }
    const box = document.getElementById('projectList');
    const rows = [...(box?.querySelectorAll('[data-project], .project-row, label, li') || [])];
    const hit = rows.find((el) => {
      const id = el.getAttribute('data-project') || el.dataset?.slug || '';
      const t = el.textContent || '';
      return id === slug || (nameHint && t.includes(nameHint));
    });
    const chk = hit?.querySelector?.('input[type=checkbox]') || hit;
    chk?.click?.();
    await sleep(800);
    return { slug, via: 'leaflet-list', found: !!hit };
  }, { engine, slug, nameHint, level });
}

async function clickRanh(page, engine) {
  if (engine === 'maplibre') {
    return page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const map = window.__maplibreProto?.map;
      await sleep(800);
      // Cùng khung tỉnh trước khi chọn — rồi zoom đồ án
      window.__maplibreAxes?.fitCityFrameGl?.({ animate: false });
      await sleep(600);
      const fill = 'axis-qhct-catalog-ranh-fill';
      if (!map?.getLayer(fill)) return { err: 'no-fill' };
      const canvas = map.getCanvas();
      const feats = map.queryRenderedFeatures(
        [[0, 0], [canvas.width, canvas.height]],
        { layers: [fill] }
      );
      const f = feats.find((x) => x?.properties?.slug || x?.properties?.ma_do_an);
      if (!f) return { err: 'no-feat', n: feats.length };
      const slug = f.properties.slug || f.properties.ma_do_an;
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
        exclusive: true, zoom: true, level: 'qhct'
      });
      await sleep(1200);
      if (map.getZoom() < 14.5) {
        map.jumpTo({ zoom: 14.8, center: map.getCenter() });
      }
      return {
        slug,
        z: map.getZoom(),
        picked: !!document.querySelector('#projectList .is-picked, #projectList .project-row.is-picked')
      };
    });
  }
  await ensureLeafletMap(page);
  return page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try { window.__qhCenterOnCity?.({ animate: false }); } catch { /* */ }
    await sleep(600);
    const box = document.getElementById('projectList');
    const row = box?.querySelector?.('.project-row, [data-project], label');
    const chk = row?.querySelector?.('input[type=checkbox]') || row;
    chk?.click?.();
    await sleep(1000);
    const m = window.__qhMap;
    return {
      via: 'leaflet',
      picked: !!document.querySelector('#projectList .is-picked'),
      z: m?.getZoom?.() ?? null,
      text: (row?.textContent || '').slice(0, 80)
    };
  });
}

/**
 * Chụp cặp: Leaflet trước → đo phường → MapLibre fit + khớp ≤5% → cùng crop.
 * Cho (e) dùng frame chung trước click, rồi cả hai zoom cùng đồ án nếu có slug.
 */
async function shotPair(browser, name, prepare) {
  const report = { name, maplibre: null, leaflet: null };
  // Leaflet first for reference measure
  const pageLl = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await pageLl.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await pageLl.goto(`${BASE}/?engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await pageLl.waitForFunction(() => !!document.querySelector('#map.leaflet-container') || window.__qhMapEngine === 'leaflet', null, { timeout: 120000 }).catch(() => {});
  await closeChrome(pageLl);
  const metaLl = await prepare(pageLl, 'leaflet');
  await waitIdle(pageLl, 'leaflet');
  await closeChrome(pageLl);
  const fileLl = path.join(OUT, `${name}-leaflet.png`);
  await pageLl.screenshot({ path: fileLl, fullPage: false });
  if (metaLl?.crop) {
    await pageLl.screenshot({ path: path.join(OUT, `${name}-leaflet-crop.png`), clip: metaLl.crop });
  }
  const llMeasure = metaLl?.wardMeasure || await measureWardPx(pageLl, 'leaflet', WARD);
  await ensureLeafletMap(pageLl);
  const llCenterZoom = await pageLl.evaluate(() => {
    const m = window.__qhMap;
    const c = m?.getCenter?.();
    return { zoom: m?.getZoom?.(), center: c ? [c.lng, c.lat] : null };
  });
  report.leaflet = { file: fileLl, ...metaLl, wardMeasure: llMeasure, frame: llCenterZoom };
  await pageLl.close();

  const pageMl = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await pageMl.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await pageMl.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await pageMl.waitForFunction(() => !!window.__maplibreProto?.map || window.__qhMapEngine === 'maplibre', null, { timeout: 120000 }).catch(() => {});
  await closeChrome(pageMl);
  const metaMl = await prepare(pageMl, 'maplibre', { leafletMeasure: llMeasure, llCenterZoom });
  await waitIdle(pageMl, 'maplibre', 12000);
  await closeChrome(pageMl);
  const fileMl = path.join(OUT, `${name}-maplibre.png`);
  await pageMl.screenshot({ path: fileMl, fullPage: false });
  if (metaMl?.crop) {
    await pageMl.screenshot({ path: path.join(OUT, `${name}-maplibre-crop.png`), clip: metaMl.crop });
  }
  report.maplibre = { file: fileMl, ...metaMl };
  await pageMl.close();
  return report;
}

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
await mkdir(OUT, { recursive: true });
const reports = [];

try {
  // (a) QH756 — fitCity + khớp Thuận Hóa
  reports.push(await shotPair(browser, 'a-qh756-tinh', async (page, engine, ctx) => {
    const open = await openAxisB(page, engine, 'qh756');
    const fit = await fitCityFrame(page, engine);
    await waitIdle(page, engine);
    let match = null;
    let wardMeasure = await measureWardPx(page, engine, WARD);
    if (engine === 'maplibre' && (ctx?.leafletMeasure || ctx?.llCenterZoom)) {
      match = await matchFrameToLeaflet(page, ctx.leafletMeasure, ctx.llCenterZoom);
      wardMeasure = await measureWardPx(page, engine, WARD);
    }
    const finalZ = await page.evaluate((eng) => {
      if (eng === 'maplibre') return window.__maplibreProto?.map?.getZoom?.() ?? null;
      return window.__qhMap?.getZoom?.() ?? null;
    }, engine);
    return { level: 'qh756', open, fit, match, wardMeasure, finalZ, crop: CROP };
  }));

  // (b) QHC10 overview — mọi tick + fill (PMTiles minZoom=10 → cả hai engine ≥ 10.05)
  reports.push(await shotPair(browser, 'b-qhc10-all', async (page, engine, ctx) => {
    const open = await openAxisB(page, engine, 'qhc10');
    const fit = await fitCityFrame(page, engine);
    await waitIdle(page, engine);
    // Leaflet: nâng ≥ 10.05 để có qhpk-tile-fill (parity tile minZoom).
    if (engine === 'leaflet') {
      await ensureLeafletMap(page);
      await page.evaluate(() => {
        const m = window.__qhMap;
        if (m && m.getZoom() < 10.05) m.setView(m.getCenter(), 10.05, { animate: false });
      });
      await page.waitForTimeout(2500);
    }
    let match = null;
    let wardMeasure = await measureWardPx(page, engine, WARD);
    if (engine === 'maplibre' && (ctx?.leafletMeasure || ctx?.llCenterZoom)) {
      match = await matchFrameToLeaflet(page, ctx.leafletMeasure, ctx.llCenterZoom, { minZoom: 10.05 });
      wardMeasure = await measureWardPx(page, engine, WARD);
    }
    const diag = await page.evaluate((eng) => {
      if (eng !== 'maplibre') return { sel: document.getElementById('qhLevelSelect')?.value };
      const map = window.__maplibreProto?.map;
      const lotN = map.queryRenderedFeatures(
        [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
        { layers: (map.getStyle()?.layers || []).map((l) => l.id).filter((id) => /plan-qhc_10000-(solid|white)/.test(id)) }
      ).length;
      return {
        sel: document.getElementById('qhLevelSelect')?.value,
        catalog: window.__maplibreAxes?.countQhc10RanhProjects?.(),
        lotN,
        z: map.getZoom()
      };
    }, engine);
    const finalZ = await page.evaluate((eng) => {
      if (eng === 'maplibre') return window.__maplibreProto?.map?.getZoom?.() ?? null;
      return window.__qhMap?.getZoom?.() ?? null;
    }, engine);
    return { level: 'qhc10', open, fit, match, wardMeasure, diag, finalZ, crop: CROP };
  }));

  // (c) Khe Tre — cùng fit rồi chọn + zoom bbox đồ án
  reports.push(await shotPair(browser, 'c-qhc10-khe-tre', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhc10');
    await fitCityFrame(page, engine);
    const sel = await selectScheme(page, engine, {
      slug: 'qhc-khe-tre-4a4803cd', nameHint: 'Khe Tre', level: 'qhc10'
    });
    // Cùng bbox đồ án
    await page.evaluate(({ engine, slug }) => {
      const row = (window.__maplibreAxes
        ? null
        : null);
      void row;
      if (engine === 'maplibre') {
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
          exclusive: true, zoom: true, level: 'qhc10'
        });
      }
    }, { engine, slug: 'qhc-khe-tre-4a4803cd' });
    await waitIdle(page, engine);
    return { level: 'qhc10', open, sel, crop: CROP };
  }));

  // (d) QHPK Kim Long
  reports.push(await shotPair(browser, 'd-qhpk-selected', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhpk');
    await fitCityFrame(page, engine);
    const sel = await selectScheme(page, engine, {
      slug: 'qhpk-kim-long-b479902d', nameHint: 'Kim Long', level: 'qhpk'
    });
    await page.evaluate(({ engine, slug }) => {
      if (engine === 'maplibre') {
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
          exclusive: true, zoom: true, level: 'qhpk'
        });
      } else {
        const m = window.map || window.__qhParityMap;
        m?.setView?.([16.47, 107.545], 16, { animate: false });
      }
    }, { engine, slug: 'qhpk-kim-long-b479902d' });
    await waitIdle(page, engine);
    return { level: 'qhpk', open, sel, crop: CROP };
  }));

  // (e) QHCT — cùng slug + cùng tâm/zoom (không phụ thuộc click ngẫu nhiên)
  const QHCT_SLUG = 'qhct-du-an-trung-tam-thuong-mai-dich-vu-tai-phuong-tu-ha-0770384a';
  const QHCT_VIEW = { lng: 107.575, lat: 16.475, z: 15 };
  reports.push(await shotPair(browser, 'e-qhct-click', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhct');
    await fitCityFrame(page, engine);
    await waitIdle(page, engine, 4000);
    // Mô phỏng chọn ranh / tick cùng đồ án
    const picked = await page.evaluate(async ({ engine, slug, view }) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      if (engine === 'maplibre') {
        // Thử click ranh nếu có; luôn setSchemeLotsGl cùng slug
        const map = window.__maplibreProto?.map;
        const fill = 'axis-qhct-catalog-ranh-fill';
        if (map?.getLayer(fill)) {
          const feats = map.queryRenderedFeatures(
            [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
            { layers: [fill] }
          );
          const f = feats.find((x) => (x?.properties?.slug || x?.properties?.ma_do_an) === slug)
            || feats.find((x) => x?.properties?.slug || x?.properties?.ma_do_an);
          const hit = f?.properties?.slug || f?.properties?.ma_do_an || slug;
          window.__maplibreSchemeBridge?.setSchemeLotsGl?.(hit, true, {
            exclusive: true, zoom: false, level: 'qhct'
          });
        } else {
          window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
            exclusive: true, zoom: false, level: 'qhct'
          });
        }
        map?.jumpTo?.({ center: [view.lng, view.lat], zoom: view.z });
        await sleep(1000);
        return {
          slug: window.__maplibreSchemeBridge?.selectedSchemeSlug?.() || slug,
          z: map?.getZoom?.(),
          picked: !!document.querySelector('#projectList .is-picked')
        };
      }
      const box = document.getElementById('projectList');
      const rows = [...(box?.querySelectorAll('.project-row, [data-project], label') || [])];
      const hit = rows.find((el) => (el.textContent || '').includes('Tứ Hạ')
        || (el.getAttribute('data-project') || '') === slug)
        || rows[0];
      const chk = hit?.querySelector?.('input[type=checkbox]') || hit;
      chk?.click?.();
      if (!window.__qhMap) {
        try {
          const mod = await import('/js/mapEngine.js');
          window.__qhMap = mod.map;
        } catch { /* */ }
      }
      const m = window.__qhMap;
      m?.setView?.([view.lat, view.lng], view.z, { animate: false });
      await sleep(1000);
      return { slug, z: m?.getZoom?.(), picked: !!hit, text: (hit?.textContent || '').slice(0, 60) };
    }, { engine, slug: QHCT_SLUG, view: QHCT_VIEW });
    await waitIdle(page, engine);
    return { level: 'qhct', open, picked, crop: CROP };
  }));
} finally {
  await browser.close().catch(() => {});
}

await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify({ base: BASE, ward: WARD, reports }, null, 2));
console.log('shot-plan-b ok', OUT);
for (const r of reports) {
  const ml = r.maplibre?.match || r.maplibre?.wardMeasure;
  const ll = r.leaflet?.wardMeasure;
  console.log('-', r.name,
    'llOpen=', r.leaflet?.open?.level || r.leaflet?.open?.body,
    'mlOpen=', r.maplibre?.open?.level || r.maplibre?.open?.repLevel,
    'llZ=', r.leaflet?.finalZ ?? r.leaflet?.frame?.zoom,
    'mlZ=', r.maplibre?.finalZ ?? r.maplibre?.match?.zoom ?? r.maplibre?.fit?.zoom,
    'lotN=', r.maplibre?.diag?.lotN,
    'ratio=', ml?.ratio?.toFixed?.(3) || ml?.area,
    'llArea=', ll?.area);
}
