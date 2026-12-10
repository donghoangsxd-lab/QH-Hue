#!/usr/bin/env node
/**
 * Chụp MapLibre ↔ Leaflet: brief đồ án + thẻ lô YT.A-01 chỉ tiêu; Chú giải swatch nền trắng.
 * Đóng Giới thiệu; fitBounds cùng bbox + padding.
 *
 *   node scripts/maplibre-qhpk-panel/shot-qhpk-panel-chitieu.mjs --base=http://127.0.0.1:8787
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
const OUT = arg('out') || path.join(root, 'docs/screenshots/qhpk-panel-chitieu');
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

/** Lô YT.A-01 · QHPK TT phía Nam (~66.742 m²). */
const LOT = {
  lng: 107.58700883,
  lat: 16.46233790,
  bbox: { west: 107.5850, south: 16.4605, east: 107.5895, north: 16.4640 },
  padding: 48
};

async function loadPw() {
  const candidates = [
    path.join(root, 'node_modules/playwright-core'),
    'D:\\QH-Hue-maplibre-step1\\node_modules\\playwright-core',
    'playwright-core'
  ];
  let last;
  for (const c of candidates) {
    try { return require(c); } catch (err) { last = err; }
  }
  throw last || new Error('playwright-core missing');
}

async function closeIntro(page) {
  await page.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(regs.map((r) => r.unregister()));
    } catch { /* */ }
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitIdle(page, engine, ms = 20000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(2000);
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

async function openQhpk(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
    const panel = document.getElementById('rightPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await page.waitForSelector('#qhLevelSelect', { state: 'attached', timeout: 30000 });
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (!sel) return;
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(1200);
}

async function fitShared(page, engine) {
  return page.evaluate(({ engine, bbox, padding }) => {
    const { west, south, east, north } = bbox;
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      map.stop?.();
      map.resize?.();
      map.fitBounds([[west, south], [east, north]], {
        padding, duration: 0, essential: true, maxZoom: 17
      });
      return { zoom: map.getZoom(), center: map.getCenter() };
    }
    const map = window.map || window.__leafletMap;
    if (!map?.fitBounds) return null;
    map.fitBounds([[south, west], [north, east]], { padding: [padding, padding], maxZoom: 17, animate: false });
    const c = map.getCenter();
    return { zoom: map.getZoom(), center: { lng: c.lng, lat: c.lat } };
  }, { engine, bbox: LOT.bbox, padding: LOT.padding });
}

async function prepareScheme(page, engine) {
  return page.evaluate(async ({ engine, lng, lat }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return { ok: false, reason: 'no-map' };
      try {
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.(
          'qhpk-tt-phia-nam-0f29aa49',
          true,
          { exclusive: true, zoom: false, level: 'qhpk' }
        );
      } catch { /* */ }
      try {
        const mod = await import('/js/projectLayer.js');
        mod.openProjectByName?.('QHPK TT phía Nam');
      } catch { /* */ }
      await new Promise((r) => {
        const t = setTimeout(r, 4000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      // Chọn đúng lô YT.A-01 qua API (tránh click trúng lớp QHC25 đè lên).
      // searchRenderedLots chưa khớp ten_lo — query lớp qhpk_2000 trực tiếp.
      const api = window.__maplibreLots?.api;
      const layerIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-qhpk_2000-(solid|pattern)/.test(id) && map.getLayer(id));
      let feats = [];
      try { feats = layerIds.length ? (map.queryRenderedFeatures({ layers: layerIds }) || []) : []; } catch { feats = []; }
      let yt = feats.find((f) => {
        const p = f.properties || {};
        return String(p.ten_lo || p.n || '') === 'YT.A-01'
          || String(p.id || '').endsWith('_YT-108');
      });
      // Tile chưa kịp render sau fitBounds: chọn bằng feature tổng hợp (đủ props enrich).
      if (!yt) {
        yt = {
          type: 'Feature',
          // selection.featRef bắt buộc có source (promoteId plan-qhpk_2000).
          source: 'plan-qhpk_2000',
          sourceLayer: 'lots',
          id: 'qhpk-tt-phia-nam-0f29aa49_YT-108',
          properties: {
            id: 'qhpk-tt-phia-nam-0f29aa49_YT-108',
            ma_do_an: 'qhpk-tt-phia-nam-0f29aa49',
            cap: 'qhpk',
            loai_dat: '7-YT',
            ten_lo: 'YT.A-01',
            dien_tich_m2: 66742.4,
            layer_goc: 'HT_DAT_HTXH_Yte',
            trang_thai: 'quy_hoach'
          },
          geometry: { type: 'Point', coordinates: [lng, lat] }
        };
      }
      if (api?.selectFeature) {
        api.selectFeature(yt);
        return {
          ok: true,
          via: feats.length ? 'selectFeature' : 'selectSynthetic',
          id: yt.properties?.id,
          ten_lo: yt.properties?.ten_lo,
          featN: feats.length
        };
      }
      return { ok: false, reason: 'no-lots-api', featN: feats.length, layerIds };
    }
    // Leaflet: mapEngine.export map (không gắn window.map).
    let mapMod = null;
    for (let i = 0; i < 60; i++) {
      try {
        mapMod = await import('/js/mapEngine.js');
        if (mapMod.map) break;
      } catch { /* */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    try {
      const mod = await import('/js/projectLayer.js');
      mod.openProjectByName?.('QHPK TT phía Nam');
    } catch { /* */ }
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const pf = await import('/js/projectFiles.js');
      const lot = await pf.ensureCachedLot('QHPK TT phía Nam', 'YT-108');
      const map = mapMod?.map;
      if (lot && map && mapMod.openProjectLotAt) {
        mapMod.openProjectLotAt(lot, map, { latlng: { lat, lng } });
        return { ok: true, via: 'openProjectLotAt', id: lot.id, area: lot.area || lot.plan };
      }
      return { ok: !!lot, via: 'cached-only', hasMap: !!map, lotId: lot?.id || null };
    } catch (err) {
      return { ok: false, via: 'leaflet-err', err: String(err?.message || err) };
    }
  }, { engine, lng: LOT.lng, lat: LOT.lat });
}

async function readPanelState(page, engine) {
  return page.evaluate((engine) => {
    const brief = document.getElementById('projectBrief');
    if (engine === 'maplibre') {
      const host = document.getElementById('maplibreLotsPanel');
      const metrics = [...(host?.querySelectorAll('.lp-metric b') || [])].map((b) => b.textContent?.trim());
      return {
        ok: !!(host && host.classList.contains('is-open')),
        inSlot: host?.parentElement?.id === 'planInfoSlot',
        briefOn: !!(brief && !brief.hidden),
        briefInSlot: brief?.parentElement?.id === 'planBriefSlot',
        metrics,
        eyebrow: host?.querySelector('.lp-eyebrow-label')?.textContent?.trim() || '',
        metricsText: host?.querySelector('.lp-metrics')?.innerText?.replace(/\s+/g, ' ').slice(0, 240) || ''
      };
    }
    const slot = document.getElementById('planInfoSlot');
    const card = slot?.querySelector('.land-popup-card, .leaflet-popup');
    const metrics = [...(card?.querySelectorAll('.lp-metric b') || [])].map((b) => b.textContent?.trim());
    return {
      ok: !!card,
      briefOn: !!(brief && !brief.hidden),
      briefInSlot: brief?.parentElement?.id === 'planBriefSlot',
      metrics,
      metricsText: card?.querySelector('.lp-metrics')?.innerText?.replace(/\s+/g, ' ').slice(0, 240) || ''
    };
  }, engine);
}

async function openLegend(page) {
  await page.evaluate(() => {
    document.getElementById('btnLegend')?.click();
    document.querySelector('[data-fold="legend"]')?.click();
    const tab = document.getElementById('tabLegend')
      || document.querySelector('[data-layer-tab="legend"]')
      || document.querySelector('#btnTabLegend');
    tab?.click?.();
    // Đảm bảo pane QHPK
    document.querySelector('[data-legend-set="QHPK"]')?.click();
  });
  await page.waitForTimeout(600);
}

async function legendSwatchBg(page) {
  return page.evaluate(() => {
    const sw = document.querySelector('#tabLegend .tt16-swatch, #parcelLegend .tt16-swatch, .tt16-swatch');
    if (!sw) return null;
    const cs = getComputedStyle(sw);
    return { bg: cs.backgroundColor, sample: sw.getAttribute('style')?.slice(0, 80) || '' };
  });
}

async function cropPanel(page, outPath) {
  const box = await page.evaluate(() => {
    const el = document.getElementById('rightPanel') || document.getElementById('layerPanel');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 900) };
  });
  if (!box || box.width < 40) {
    await page.screenshot({ path: outPath, fullPage: false });
    return;
  }
  await page.screenshot({
    path: outPath,
    clip: {
      x: Math.max(0, box.x),
      y: Math.max(0, box.y),
      width: Math.min(box.width, 480),
      height: box.height
    }
  });
}

async function cropLegend(page, outPath) {
  const box = await page.evaluate(() => {
    const el = document.getElementById('tabLegend')
      || document.getElementById('legendFold')
      || document.querySelector('#parcelLegend');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 320) };
  });
  if (!box || box.width < 20) {
    await page.screenshot({ path: outPath, fullPage: false });
    return;
  }
  await page.screenshot({
    path: outPath,
    clip: {
      x: Math.max(0, box.x),
      y: Math.max(0, box.y),
      width: box.width,
      height: Math.max(80, box.height)
    }
  });
}

async function runEngine(browser, engine) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  const url = `${BASE}/?engine=${engine}&v=${Date.now()}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(2500);
  await openQhpk(page);
  await waitIdle(page, engine);
  await fitShared(page, engine);
  await waitIdle(page, engine, 12000);
  const prep = await prepareScheme(page, engine);
  // Chờ infra Sheet (facility YT-108) — enrich lazy phụ thuộc infra:ready.
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const { state } = await import('/js/state.js');
      if ((state.rawDataList || []).length) return;
      await new Promise((r) => {
        const t = setTimeout(r, 20000);
        document.addEventListener('infra:ready', () => { clearTimeout(t); r(); }, { once: true });
      });
    }).catch(() => {});
  }
  if (prep?.clientX != null && prep?.clientY != null) {
    await page.mouse.click(prep.clientX, prep.clientY);
    await page.waitForTimeout(3500);
  }
  // Mở chi tiết brief (?) nếu đang thu — hiện quyết định / quy mô như Leaflet.
  await page.evaluate(() => {
    const btn = document.querySelector('#projectBrief [data-brief-help]');
    if (btn && !document.querySelector('#projectBrief.is-detail-open')) btn.click();
  }).catch(() => {});
  await page.waitForTimeout(600);
  // Đợi enrich đổ chỉ tiêu (facility YT-108 → 40 / 7 / 2.8).
  if (engine === 'maplibre') {
    await page.waitForFunction(() => {
      const host = document.getElementById('maplibreLotsPanel');
      if (!host?.classList.contains('is-open')) return false;
      const eyebrow = host.querySelector('.lp-eyebrow-label')?.textContent || '';
      if (!/YT\.A-01|QHPK/i.test(eyebrow)) return false;
      const vals = [...host.querySelectorAll('.lp-metric b')].map((b) => (b.textContent || '').trim());
      // Diện tích + ít nhất một chỉ tiêu ≠ —
      return vals.length >= 4 && vals[0] !== '—' && vals.slice(1).some((v) => v && v !== '—');
    }, { timeout: 20000 }).catch(() => {});
  } else {
    await page.waitForFunction(() => {
      const slot = document.getElementById('planInfoSlot');
      const card = slot?.querySelector('.land-popup-card, .leaflet-popup-content');
      const text = card?.innerText || '';
      return /YT\.A-01|66/.test(text);
    }, { timeout: 20000 }).catch(() => {});
  }
  const sel = await readPanelState(page, engine);
  await waitIdle(page, engine, 8000);
  await page.screenshot({ path: path.join(OUT, `${engine}-full.png`), fullPage: false });
  await cropPanel(page, path.join(OUT, `${engine}-panel-crop.png`));
  await openLegend(page);
  // Trước: nền xám đậm cũ (để so); Sau: CSS #fff hiện tại.
  await page.evaluate(() => {
    document.querySelectorAll('.tt16-swatch').forEach((el) => {
      el.style.setProperty('background-color', 'rgba(15, 23, 42, 0.6)', 'important');
    });
  });
  await cropLegend(page, path.join(OUT, `${engine}-legend-before.png`));
  await page.evaluate(() => {
    document.querySelectorAll('.tt16-swatch').forEach((el) => {
      el.style.removeProperty('background-color');
    });
  });
  const sw = await legendSwatchBg(page);
  await cropLegend(page, path.join(OUT, `${engine}-legend-after.png`));
  await context.close();
  return { engine, prep, sel, sw };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--disable-gpu', '--no-sandbox']
  });
  const report = { base: BASE, at: new Date().toISOString(), engines: [] };
  try {
    for (const engine of ['maplibre', 'leaflet']) {
      console.log('shot', engine);
      const r = await runEngine(browser, engine);
      report.engines.push(r);
      console.log(JSON.stringify(r, null, 2));
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log('OUT', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
