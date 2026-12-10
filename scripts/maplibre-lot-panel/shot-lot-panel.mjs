#!/usr/bin/env node
/**
 * Chụp cặp MapLibre ↔ Leaflet: thẻ thông tin lô trong panel trái (#planInfoSlot).
 * Đóng Giới thiệu; fitBounds cùng bbox + padding; crop panel trái + mobile.
 *
 *   node scripts/maplibre-lot-panel/shot-lot-panel.mjs --base=http://127.0.0.1:8787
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

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-lot-panel');
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const SELECT_PIN = { lat: 16.46664439, lng: 107.57386672 };
const SELECT_BBOX = {
  west: 107.57320,
  south: 16.46610,
  east: 107.57450,
  north: 16.46715
};
const FIT_PADDING = 48;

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

async function openQhc25(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
    const panel = document.getElementById('rightPanel')
      || document.querySelector('.right-panel')
      || document.getElementById('layerPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await page.waitForSelector('#qhLevelSelect', { state: 'attached', timeout: 30000 });
  // Pin Kinh Thành nằm vùng QHC 1/25.000 (chip «Tổ chức không gian»).
  for (const val of ['qhc25', 'qhc108', 'qhpk']) {
    await page.locator('#qhLevelSelect').selectOption(val).catch(() => {});
    await page.evaluate((v) => {
      const sel = document.getElementById('qhLevelSelect');
      if (!sel) return;
      sel.value = v;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
    await page.waitForTimeout(500);
    const got = await page.evaluate(() => document.getElementById('qhLevelSelect')?.value);
    if (got === val || got === 'qhc25' || got === 'qhc108') break;
  }
  await page.waitForTimeout(800);
  await page.waitForFunction(() => {
    const pane = document.getElementById('layerPaneQuyHoach');
    return pane && !pane.hidden && !document.body.classList.contains('right-collapsed');
  }, { timeout: 15000 }).catch(() => {});
}

async function fitSharedBbox(page, engine) {
  return page.evaluate(({ engine, bbox, padding }) => {
    const { west, south, east, north } = bbox;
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
      return { z: map.getZoom(), lat: c.lat, lng: c.lng };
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
    return { z: m.getZoom(), lat: c.lat, lng: c.lng };
  }, { engine, bbox: SELECT_BBOX, padding: FIT_PADDING });
}

async function selectLotAtPin(page, engine) {
  return page.evaluate(({ engine, pin }) => {
    const { lat, lng } = pin;
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      const api = window.__maplibreLots?.api;
      if (!map || !api) return { ok: false, reason: 'no map/api' };
      const pt = map.project([lng, lat]);
      const layers = (typeof api.layerIds === 'function' ? api.layerIds() : [])
        .filter((id) => map.getLayer(id));
      let feats = [];
      try { feats = map.queryRenderedFeatures(pt, { layers }) || []; } catch { feats = []; }
      if (!feats.length) {
        try {
          const all = (map.getStyle()?.layers || [])
            .filter((l) => /-(white|solid)$/.test(l.id) && map.getLayer(l.id))
            .map((l) => l.id);
          feats = map.queryRenderedFeatures(pt, { layers: all }) || [];
        } catch { feats = []; }
      }
      const top = feats[0];
      if (!top) return { ok: false, reason: 'no feat', layers: layers.length };
      api.clear?.();
      api.selectFeature?.(top);
      const host = document.getElementById('maplibreLotsPanel');
      return {
        ok: true,
        selection: api.getSelection?.()?.length || 0,
        parent: host?.parentElement?.id || '',
        inSlot: host?.parentElement?.id === 'planInfoSlot',
        planInfoOpen: document.body.classList.contains('plan-info-open'),
        visible: !!(host && host.classList.contains('is-open')),
        hasMetrics: !!host?.querySelector('.lp-metrics, .lp-metric'),
        hasTabs: !!host?.querySelector('.lp-tabs, .lp-tab')
      };
    }
    // Leaflet: click qua pixel trung tâm bbox đã fit
    const m = window.__qhParityMap;
    if (!m) return { ok: false, reason: 'no leaflet map' };
    const pt = m.latLngToContainerPoint([lat, lng]);
    const el = m.getContainer();
    const rect = el.getBoundingClientRect();
    const ev = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + pt.x,
      clientY: rect.top + pt.y,
      view: window
    });
    el.dispatchEvent(ev);
    // Fallback: clickLandLot nếu có store
    try {
      const layers = [];
      m.eachLayer?.((ly) => {
        if (ly?.feature?.geometry && ly.feature.properties) layers.push(ly);
      });
    } catch { /* */ }
    const popup = document.querySelector(
      '#planInfoSlot .leaflet-popup.dock-card.land-lot-popup, .leaflet-popup.dock-card.land-lot-popup'
    );
    return {
      ok: !!popup,
      parent: popup?.parentElement?.id || '',
      inSlot: popup?.parentElement?.id === 'planInfoSlot',
      planInfoOpen: document.body.classList.contains('plan-info-open'),
      visible: !!popup,
      hasMetrics: !!popup?.querySelector('.lp-metrics, .lp-metric'),
      hasTabs: !!popup?.querySelector('.lp-tabs, .lp-tab')
    };
  }, { engine, pin: SELECT_PIN });
}

async function clickMapAtPin(page, engine) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return;
  const pt = await page.evaluate(({ engine, pin }) => {
    const { lat, lng } = pin;
    if (engine === 'maplibre') {
      const p = window.__maplibreProto?.map?.project?.([lng, lat]);
      return p ? { x: p.x, y: p.y } : null;
    }
    const p = window.__qhParityMap?.latLngToContainerPoint?.([lat, lng]);
    return p ? { x: p.x, y: p.y } : null;
  }, { engine, pin: SELECT_PIN });
  if (!pt) return;
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await page.waitForTimeout(700);
}

async function panelProbe(page) {
  return page.evaluate(() => {
    const host = document.getElementById('maplibreLotsPanel')
      || document.querySelector('#planInfoSlot .leaflet-popup.dock-card.land-lot-popup')
      || document.querySelector('.leaflet-popup.dock-card.land-lot-popup');
    const slot = document.getElementById('planInfoSlot');
    const panel = document.getElementById('rightPanel')
      || document.getElementById('layerPanel')
      || document.querySelector('.right-panel')
      || document.getElementById('leftPanel');
    const hr = host?.getBoundingClientRect?.();
    const pr = panel?.getBoundingClientRect?.();
    return {
      parent: host?.parentElement?.id || '',
      inSlot: host?.parentElement?.id === 'planInfoSlot',
      planInfoOpen: document.body.classList.contains('plan-info-open'),
      slotHidden: !!slot?.hidden,
      paneHidden: !!document.getElementById('layerPaneQuyHoach')?.hidden,
      rightCollapsed: document.body.classList.contains('right-collapsed'),
      floatingOnMap: host?.parentElement?.id === 'mapArea' || host?.parentElement?.id === 'map',
      hostBox: hr ? { x: Math.round(hr.x), y: Math.round(hr.y), w: Math.round(hr.width), h: Math.round(hr.height) } : null,
      panelBox: pr ? { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height) } : null,
      chip: host?.querySelector('.lp-phase')?.textContent?.trim() || '',
      hasChiTieu: /Chỉ tiêu/i.test(host?.textContent || ''),
      hasQuyDinh: /Quy định/i.test(host?.textContent || '')
    };
  });
}

async function shotFull(page, outPath) {
  await page.screenshot({ path: outPath, fullPage: false });
}

async function shotPanelCrop(page, outPath) {
  const box = await page.evaluate(() => {
    const slot = document.getElementById('planInfoSlot');
    const host = document.getElementById('maplibreLotsPanel')
      || document.querySelector('#planInfoSlot .leaflet-popup.dock-card')
      || document.querySelector('.leaflet-popup.dock-card.land-lot-popup');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    const el = (slot && !slot.hidden && host?.parentElement === slot) ? slot : (host || panel);
    const r = el?.getBoundingClientRect?.();
    if (!r || r.width < 40 || r.height < 40) return null;
    const pad = 8;
    return {
      x: Math.max(0, r.x - pad),
      y: Math.max(0, r.y - pad),
      width: Math.min(window.innerWidth - Math.max(0, r.x - pad), r.width + pad * 2),
      height: Math.min(window.innerHeight - Math.max(0, r.y - pad), r.height + pad * 2)
    };
  });
  if (!box) {
    console.warn('no crop box for', outPath);
    return false;
  }
  await page.screenshot({ path: outPath, clip: box });
  return true;
}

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
    } catch {
      await route.abort('failed');
    }
  });
}

async function runEngine(browser, engine, viewport) {
  const suffix = viewport.width <= 420 ? '-mobile' : '';
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    userAgent: UA,
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  if (engine === 'maplibre') await installGcsTileProxy(page);
  const url = `${BASE}/?engine=${engine}&intro=0`;
  console.log('goto', url, viewport.width);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(2500);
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
      () => !!(window.__maplibreProto?.map && window.__maplibreLots?.api),
      { timeout: 180000 }
    ).catch(() => {});
  }
  await closeIntro(page);
  await openQhc25(page);
  await waitIdle(page, engine);
  const fit = await fitSharedBbox(page, engine);
  console.log(engine, 'fit', fit);
  await waitIdle(page, engine);
  await page.waitForTimeout(1200);

  let sel = await selectLotAtPin(page, engine);
  console.log(engine, 'select', sel);
  // Luôn mouse-click pin (Leaflet cần; MapLibre bổ sung nếu API chưa dock).
  await clickMapAtPin(page, engine);
  await page.waitForTimeout(1100);
  if (engine === 'maplibre') {
    sel = await selectLotAtPin(page, engine);
    console.log(engine, 'select2', sel);
  }
  // Leaflet đôi khi cần click lần 2 sau khi lớp QHC kịp vẽ.
  if (engine === 'leaflet') {
    await clickMapAtPin(page, engine);
    await page.waitForTimeout(1200);
  }
  const probe = await panelProbe(page);
  console.log(engine, 'probe', probe);

  const tag = `${engine}${suffix}`;
  await shotFull(page, path.join(OUT, `${tag}-full.png`));
  await shotPanelCrop(page, path.join(OUT, `${tag}-panel-crop.png`));

  await context.close();
  return { engine, viewport, sel, probe };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--disable-dev-shm-usage']
  });
  const report = { base: BASE, at: new Date().toISOString(), runs: [] };
  try {
    for (const engine of ['maplibre', 'leaflet']) {
      report.runs.push(await runEngine(browser, engine, { width: 1440, height: 900 }));
      report.runs.push(await runEngine(browser, engine, { width: 390, height: 844 }));
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  const ml = report.runs.find((r) => r.engine === 'maplibre' && r.viewport.width === 1440);
  if (!ml?.probe?.inSlot || ml?.probe?.floatingOnMap) {
    console.error('FAIL: MapLibre thẻ lô chưa nằm trong #planInfoSlot', ml?.probe);
    process.exitCode = 1;
  } else {
    console.log('OK: MapLibre lot card in #planInfoSlot');
  }
  console.log('wrote', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
