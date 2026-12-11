#!/usr/bin/env node
/**
 * Chụp LF/ML CÙNG tâm + zoom — GT25 / QHC10 / QHCT / QHPK ranh.
 *
 * SHOT_BASE=https://…workers.dev CHROME_PATH=… node scripts/shot-gt25-clip.mjs
 * OUT=docs/screenshots/gt25-clip
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright-core'); }
  catch {
    try { return require('playwright'); }
    catch (e) { throw new Error(`Cần playwright-core hoặc playwright: ${e.message}`); }
  }
}
const { chromium } = loadPlaywright();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-clip');
const PORT = Number(process.env.PORT || 8787);
const BASE = (process.env.SHOT_BASE || process.env.BASE || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || (fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'))
    ? path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
    : undefined);
const ZOOM_TOL = 0.08;
const CENTER_TOL = 0.0008; // ~80m

fs.mkdirSync(OUT, { recursive: true });
console.log('BASE', BASE, 'CHROME', CHROME || '(bundled)');

/** Khung cố định — LF/ML cùng center [lng,lat] + zoom. */
const FRAMES = {
  gt25z13: {
    name: 'gt25-kinhthanh-z13',
    level: 'qhc25',
    center: [107.57, 16.495],
    zoom: 13,
    enableGt25: true,
    countLayers: ['qhc-roads-25-stroke', 'qhc-roads-25-casing']
  },
  gt25z15: {
    name: 'gt25-kinhthanh-z15',
    level: 'qhc25',
    center: [107.57, 16.495],
    zoom: 15,
    enableGt25: true,
    countLayers: ['qhc-roads-25-stroke', 'qhc-roads-25-casing']
  },
  gt25far: {
    name: 'gt25-phuvang',
    level: 'qhc25',
    center: [107.70, 16.42],
    zoom: 13,
    enableGt25: true,
    countLayers: ['qhc-roads-25-stroke', 'qhc-roads-25-casing']
  },
  qhc10z16: {
    name: 'qhc10-thuhoa-z16',
    level: 'qhc10',
    center: [107.590, 16.468],
    zoom: 16,
    countLayers: null // lô fill/outline QHC10
  },
  qhc10z17: {
    name: 'qhc10-thuhoa-z17',
    level: 'qhc10',
    center: [107.590, 16.468],
    zoom: 17,
    countLayers: null
  },
  // Đàn Nam Giao (QHCT) — bbox [107.57547,16.42794,107.59386,16.44891]; không dùng 16.452 (ngoài bbox).
  qhctNamGiaoZ16: {
    name: 'qhct-namgiao-z16-select',
    level: 'qhct',
    center: [107.585, 16.438],
    zoom: 16,
    selectLot: true,
    schemeSlug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
    countLayers: null
  },
  qhctNamGiaoZ17: {
    name: 'qhct-namgiao-z17-select',
    level: 'qhct',
    center: [107.585, 16.438],
    zoom: 17,
    selectLot: true,
    schemeSlug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
    countLayers: null
  },
  qhpkCity: {
    name: 'qhpk-ranh-city',
    level: 'qhpk',
    center: [107.58, 16.45],
    zoom: 12,
    countLayers: ['axis-qhpk-catalog-ranh-line', 'axis-qhpk-catalog-ranh-fill', 'plan-ranh_do_an-ranh']
  },
  qhpkKinh: {
    name: 'qhpk-ranh-kinhthanh',
    level: 'qhpk',
    center: [107.57, 16.495],
    zoom: 15,
    countLayers: ['axis-qhpk-catalog-ranh-line', 'axis-qhpk-catalog-ranh-fill', 'plan-ranh_do_an-ranh']
  }
};

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.querySelector('#btnCloseIntro, .intro-close')?.click();
    document.querySelectorAll('.intro-panel, #introPanel').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  }).catch(() => {});
}

async function resolveLeafletMap(page) {
  return page.evaluate(async () => {
    if (window.__shotLeafletMap?.setView) return true;
    try {
      const mod = await import('./js/mapEngine.js');
      if (mod?.map?.setView) {
        window.__shotLeafletMap = mod.map;
        return true;
      }
    } catch { /* */ }
    return !!(window.__shotLeafletMap?.setView);
  });
}

async function waitEngineReady(page, engine) {
  if (engine === 'maplibre') {
    // Đợi axes stub + bootSyncPending=false — nếu setLevel sớm, initMapLevel ghi đè về qhc25.
    await page.waitForFunction(() => {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      const axes = window.__maplibreAxes;
      return !!(m && typeof m.jumpTo === 'function' && axes?.applyLevelToGl && axes.bootSyncPending === false);
    }, null, { timeout: 180000 });
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map.leaflet-container'), null, { timeout: 120000 });
    for (let i = 0; i < 40; i++) {
      if (await resolveLeafletMap(page)) break;
      await page.waitForTimeout(1000);
    }
    const ok = await resolveLeafletMap(page);
    if (!ok) throw new Error('Không lấy được Leaflet map từ mapEngine.js');
  }
  await closeIntro(page);
  await page.waitForTimeout(1500);
}

function mlMapExpr() {
  return `window.__maplibreProto?.map || window.__maplibreMap`;
}

async function setLevel(page, engine, level) {
  await page.evaluate(async ({ eng, lv }) => {
    document.querySelector('[data-main-tab="quyhoach"]')?.click();
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;

    // 1) mapLevel.setLevel — nguồn sự thật
    let via = 'select';
    try {
      const ml = await import('/js/mapLevel.js');
      if (typeof ml.setLevel === 'function') {
        ml.setLevel(lv, { keepView: true });
        via = 'mapLevel';
      }
    } catch { /* */ }
    if (via !== 'mapLevel' && sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }

    if (eng === 'maplibre') {
      const info = window.__maplibreProto?.paintInfo || window.__maplibrePaintInfo;
      const axes = window.__maplibreAxes;
      try { axes?.applyLevelToGl?.(lv); } catch { /* */ }
      // Bật nguồn gộp theo cấp — tránh clearSchemeVisibility + sync tắt fill.
      const SOURCE = {
        qhc10: 'qhc_10000',
        qhpk: 'qhpk_2000',
        qhct: 'qhct_500',
        qhc25: null
      };
      const src = SOURCE[lv];
      if (src && info?.setPlanVisible) {
        try {
          info.setPlanVisible('qhpk_2000', src === 'qhpk_2000');
          info.setPlanVisible('qhc_10000', src === 'qhc_10000');
          info.setPlanVisible('qhct_500', src === 'qhct_500');
          info.setPlanVisible(src, true);
          info.resync?.();
        } catch { /* */ }
      }
      try { await axes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
      if (lv === 'qhpk') {
        try {
          await axes?.ensureQhpkCatalogRanh?.(true, {
            map: window.__maplibreProto?.map || window.__maplibreMap,
            paintInfo: () => info
          });
        } catch { /* */ }
      }
      if (lv === 'qhc10' || lv === 'qhct') {
        // Không bấm btnAxisAll — nút đó có thể tắt hết đồ án → filter ma_do_an=__none__.
        try {
          if (lv === 'qhc10') await axes?.ensureQhc10CatalogRanh?.(true);
          if (lv === 'qhct') await axes?.ensureQhctCatalogRanh?.(true);
        } catch { /* */ }
        try { info?.clearSchemeVisibility?.(); } catch { /* */ }
        document.querySelectorAll('#maplibreSchemeList [data-ml-scheme], #projectList [data-ml-scheme]').forEach((el) => {
          if (!el.checked) {
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          const slug = el.getAttribute('data-ml-scheme');
          if (slug) {
            try { info?.setSchemeVisible?.(slug, true); } catch { /* */ }
          }
        });
        try { info?.clearSchemeVisibility?.(); } catch { /* */ }
        try { info?.resync?.(); } catch { /* */ }
      }
      window.__shotLevelVia = via;
    }
  }, { eng: engine, lv: level });
  await page.waitForTimeout(3000);
  // Xác nhận cấp
  const got = await page.evaluate(() => ({
    sel: document.getElementById('qhLevelSelect')?.value,
    via: window.__shotLevelVia || null
  }));
  if (got.sel !== level) {
    console.warn('  level mismatch after set', got, 'want', level);
    // Ép lần 2
    await page.evaluate((lv) => {
      import('/js/mapLevel.js').then((ml) => ml.setLevel?.(lv, { keepView: true })).catch(() => {});
      window.__maplibreAxes?.applyLevelToGl?.(lv);
    }, level);
    await page.waitForTimeout(1500);
  }
}

async function enableGt25(page, engine) {
  await page.evaluate(() => {
    const head = document.getElementById('chk_gt25');
    if (head) {
      head.checked = true;
      head.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelectorAll('[data-gt25-canvas]').forEach((el) => {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // Tắt vision polygon nếu đang đè mạng GT
    const vision = document.getElementById('chk_qhc25');
    if (vision && vision.checked) {
      // Giữ level qhc25 nhưng có thể bỏ tick sơ đồ nếu tách được — không tắt chk_qhc25 (cấp).
    }
  });
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      try { await window.__maplibreAxes?.ensureQhc25Vision?.(false); } catch { /* */ }
      try { await window.__maplibreQhcRoads?.refreshGt25?.(); } catch { /* */ }
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      for (const id of ['qhc-roads-25-stroke', 'qhc-roads-25-casing', 'qhc-roads-25-shield']) {
        if (m?.getLayer?.(id)) {
          try { m.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
        }
      }
    });
  }
  await page.waitForTimeout(2500);
}

async function jumpTo(page, engine, center, zoom) {
  await page.evaluate(({ eng, center: c, zoom: z }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m) return;
      try { m.stop?.(); } catch { /* */ }
      // Gỡ listener fitCity / easeTo có thể kéo zoom về 13
      try { m.scrollZoom?.enable?.(); } catch { /* */ }
      m.__shotWant = { c, z };
      if (!m.__shotLock) {
        m.__shotLock = true;
        const guard = () => {
          const want = m.__shotWant;
          if (!want) return;
          const cur = m.getZoom?.();
          const cc = m.getCenter?.();
          if (cur == null || !cc) return;
          if (Math.abs(cur - want.z) > 0.05
            || Math.abs(cc.lng - want.c[0]) > 0.0005
            || Math.abs(cc.lat - want.c[1]) > 0.0005) {
            m.jumpTo({ center: want.c, zoom: want.z });
          }
        };
        m.on('moveend', guard);
        m.__shotGuard = guard;
      }
      m.jumpTo({ center: c, zoom: z });
      // Ép lại ngay (một số hook ghi đè sync)
      m.setZoom?.(z);
      m.setCenter?.(c);
      m.resize?.();
      return;
    }
    const map = window.__shotLeafletMap || window.__leafletMap;
    if (!map?.setView) return;
    map.setView([c[1], c[0]], z, { animate: false });
  }, { eng: engine, center, zoom });
  await page.waitForTimeout(500);
  if (engine === 'maplibre') {
    for (let i = 0; i < 5; i++) {
      const ok = await page.evaluate(({ c, z }) => {
        const m = window.__maplibreProto?.map || window.__maplibreMap;
        if (!m) return false;
        const cur = m.getZoom?.();
        const cc = m.getCenter?.();
        if (cur == null || !cc) return false;
        if (Math.abs(cur - z) <= 0.08
          && Math.abs(cc.lng - c[0]) <= 0.0008
          && Math.abs(cc.lat - c[1]) <= 0.0008) return true;
        m.__shotWant = { c, z };
        m.jumpTo({ center: c, zoom: z });
        m.setZoom?.(z);
        m.setCenter?.(c);
        return false;
      }, { c: center, z: zoom });
      if (ok) break;
      await page.waitForTimeout(600);
    }
    await page.evaluate(() => new Promise((resolve) => {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m) return resolve();
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      const t = setTimeout(finish, 4000);
      try { m.once('idle', () => { clearTimeout(t); finish(); }); }
      catch { clearTimeout(t); finish(); }
    }));
  }
  await page.waitForTimeout(600);
}

async function readView(page, engine) {
  return page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m) return null;
      const c = m.getCenter?.();
      const style = m.getStyle?.();
      const layerIds = (style?.layers || []).map((l) => l.id);
      return {
        zoom: m.getZoom?.(),
        center: c ? [c.lng, c.lat] : null,
        level: document.getElementById('qhLevelSelect')?.value || null,
        layerSample: layerIds.filter((id) =>
          /qhc-roads|qhpk|qhct|ranh|plan-/.test(id)).slice(0, 40)
      };
    }
    const map = window.__shotLeafletMap || window.__leafletMap;
    if (!map?.getCenter) return null;
    const c = map.getCenter();
    return {
      zoom: map.getZoom?.(),
      center: c ? [c.lng, c.lat] : null,
      level: document.getElementById('qhLevelSelect')?.value || null,
      layerSample: []
    };
  }, engine);
}

function viewOk(want, got) {
  if (!got?.center || got.zoom == null) return { ok: false, reason: 'no-view' };
  const dz = Math.abs(got.zoom - want.zoom);
  const dLng = Math.abs(got.center[0] - want.center[0]);
  const dLat = Math.abs(got.center[1] - want.center[1]);
  if (dz > ZOOM_TOL) return { ok: false, reason: `zoom ${got.zoom}≠${want.zoom}` };
  if (dLng > CENTER_TOL || dLat > CENTER_TOL) {
    return { ok: false, reason: `center ${got.center}≠${want.center}` };
  }
  return { ok: true, dz, dLng, dLat };
}

async function countRendered(page, engine, layerIds) {
  return page.evaluate(({ eng, layers }) => {
    if (eng !== 'maplibre') return { eng, n: -1 };
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    if (!m) return { eng, n: 0 };
    const canvas = m.getCanvas?.();
    const w = canvas?.width || 800;
    const h = canvas?.height || 600;
    const geom = [[0, 0], [w, h]];
    let ids = (layers || []).filter((id) => m.getLayer?.(id));
    // Chỉ đếm layer đang visible
    ids = ids.filter((id) => {
      try { return m.getLayoutProperty(id, 'visibility') !== 'none'; }
      catch { return true; }
    });
    if (!ids.length) {
      const all = (m.getStyle?.()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-(qhc_10000|qhct_500|qhpk_2000)-(solid|line|highlight)/i.test(id));
      ids = all.filter((id) => {
        try { return m.getLayoutProperty(id, 'visibility') !== 'none'; }
        catch { return true; }
      }).slice(0, 8);
    }
    try {
      const feats = ids.length ? m.queryRenderedFeatures(geom, { layers: ids }) : [];
      return { eng, n: feats.length, layers: ids, zoom: m.getZoom?.() };
    } catch (e) {
      return { eng, n: 0, err: String(e), layers: ids };
    }
  }, { eng: engine, layers: layerIds || [] });
}

async function selectLot(page, engine, lng, lat) {
  if (engine === 'maplibre') {
    await page.evaluate(({ lng: x, lat: y }) => {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m) return;
      const pt = m.project([x, y]);
      // Click thật trên canvas
      const canvas = m.getCanvas?.();
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const ev = {
          bubbles: true,
          clientX: rect.left + pt.x,
          clientY: rect.top + pt.y,
          buttons: 1
        };
        canvas.dispatchEvent(new MouseEvent('click', ev));
      }
      m.fire('click', {
        lngLat: { lng: x, lat: y },
        point: pt,
        originalEvent: { shiftKey: false, preventDefault() {}, stopPropagation() {} }
      });
    }, { lng, lat });
  } else {
    await page.evaluate(({ lng: x, lat: y }) => {
      const map = window.__shotLeafletMap || window.__leafletMap;
      if (!map || !window.L) return;
      const latlng = window.L.latLng(y, x);
      map.fire('click', { latlng, containerPoint: map.latLngToContainerPoint(latlng) });
    }, { lng, lat });
  }
  await page.waitForTimeout(1500);
}

function cropCenterPng(srcPath, destPath, size = 420) {
  const buf = fs.readFileSync(srcPath);
  const png = PNG.sync.read(buf);
  const w = png.width;
  const h = png.height;
  const cw = Math.min(size, w);
  const ch = Math.min(size, h);
  const left = Math.max(0, Math.floor((w - cw) / 2));
  const top = Math.max(0, Math.floor((h - ch) / 2));
  const out = new PNG({ width: cw, height: ch });
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = ((top + y) * w + (left + x)) << 2;
      const di = (y * cw + x) << 2;
      out.data[di] = png.data[si];
      out.data[di + 1] = png.data[si + 1];
      out.data[di + 2] = png.data[si + 2];
      out.data[di + 3] = png.data[si + 3];
    }
  }
  fs.writeFileSync(destPath, PNG.sync.write(out));
  return { width: cw, height: ch, left, top, srcW: w, srcH: h };
}

function md5File(p) {
  return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
}

async function openEngine(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = `${BASE}/?engine=${engine}&intro=0&_=${Date.now()}`;
  console.log('open', engine, url);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitEngineReady(page, engine);
  return page;
}

async function shotOnPage(page, frame, engine) {
  console.log('→', frame.name, engine);
  await setLevel(page, engine, frame.level);
  if (frame.enableGt25) await enableGt25(page, engine);

  let view = null;
  let ok = { ok: false };
  for (let i = 0; i < 3; i++) {
    await jumpTo(page, engine, frame.center, frame.zoom);
    view = await readView(page, engine);
    ok = viewOk(frame, view);
    if (ok.ok && view?.level === frame.level) break;
    if (ok.ok && view?.level !== frame.level) {
      console.warn('  level drift', view.level, '→ re-set', frame.level);
      await setLevel(page, engine, frame.level);
      continue;
    }
    console.warn('  retry jump', engine, ok.reason, view);
  }
  if (!ok.ok) console.warn('  WARN view mismatch', frame.name, engine, ok, view);

  if (frame.schemeSlug && engine === 'maplibre') {
    await page.evaluate((slug) => {
      const info = window.__maplibreProto?.paintInfo;
      // Hiện mọi đồ án (clear) rồi ưu tiên bật slug mục tiêu + tick UI.
      try { info?.clearSchemeVisibility?.(); } catch { /* */ }
      try { info?.setSchemeVisible?.(slug, true); } catch { /* */ }
      const chk = document.querySelector(`#maplibreSchemeList [data-ml-scheme="${slug}"]`);
      if (chk) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // Click tên đồ án để zoom/ensure (parity UI)
      document.querySelector(`#maplibreSchemeList [data-ml-zoom="${slug}"]`)?.click();
      try { info?.resync?.(); } catch { /* */ }
    }, frame.schemeSlug);
    await page.waitForTimeout(2000);
    // Jump lại tâm trong bbox (click zoom có thể lệch)
    await jumpTo(page, engine, frame.center, frame.zoom);
    await page.waitForTimeout(800);
  }

  if (frame.selectLot) {
    // Chọn lô lớn nhất trong viewport (không chỉ click đúng tâm — tránh miss)
    if (engine === 'maplibre') {
      await page.evaluate(async () => {
        const map = window.__maplibreProto?.map || window.__maplibreMap;
        const lots = window.__maplibreLots?.api;
        if (!map) return;
        const layers = (map.getStyle()?.layers || []).map((l) => l.id)
          .filter((id) => /plan-qhct_500-(solid|pat-|white)/i.test(id));
        const live = layers.filter((id) => {
          try { return map.getLayoutProperty(id, 'visibility') !== 'none'; }
          catch { return true; }
        });
        const w = map.getCanvas()?.width || 1440;
        const h = map.getCanvas()?.height || 900;
        const feats = live.length
          ? map.queryRenderedFeatures([[w * 0.25, h * 0.25], [w * 0.75, h * 0.75]], { layers: live })
          : [];
        const byId = new Map();
        for (const f of feats) {
          const id = String(f.id ?? f.properties?.id ?? '');
          if (!id) continue;
          const area = Number(f.properties?.dien_tich_m2 || 0);
          const loai = String(f.properties?.loai_dat || '');
          if (/^GT$/i.test(loai)) continue;
          const prev = byId.get(id);
          if (!prev || area > prev.area) byId.set(id, { f, area });
        }
        const best = [...byId.values()].sort((a, b) => b.area - a.area)[0];
        if (best && lots?.selectFeature) lots.selectFeature(best.f);
        else if (best) {
          const pt = map.project(map.getCenter());
          map.fire('click', {
            lngLat: map.getCenter(),
            point: pt,
            originalEvent: { shiftKey: false, preventDefault() {}, stopPropagation() {} }
          });
        }
        try { lots?.refreshSelectionGeom?.(); } catch { /* */ }
      });
      await page.waitForTimeout(1200);
    } else {
      await selectLot(page, engine, frame.center[0], frame.center[1]);
    }
    await jumpTo(page, engine, frame.center, frame.zoom);
    view = await readView(page, engine);
  }

  if (frame.level === 'qhpk' && engine === 'maplibre') {
    await page.evaluate(async () => {
      try {
        await window.__maplibreAxes?.ensureQhpkCatalogRanh?.(true, {
          map: window.__maplibreProto?.map || window.__maplibreMap,
          paintInfo: () => window.__maplibreProto?.paintInfo || window.__maplibrePaintInfo
        });
      } catch { /* */ }
    });
    await page.waitForTimeout(1000);
  }

  const count = await countRendered(page, engine, frame.countLayers);
  const file = path.join(OUT, `${frame.name}-${engine}.png`);
  await page.screenshot({ path: file, fullPage: false, type: 'png' });

  return {
    file,
    md5: md5File(file),
    bytes: fs.statSync(file).size,
    want: { center: frame.center, zoom: frame.zoom, level: frame.level },
    view,
    viewOk: ok.ok && view?.level === frame.level,
    count
  };
}

const report = {
  at: new Date().toISOString(),
  base: BASE,
  frames: FRAMES,
  shots: {},
  md5: {},
  counts: {}
};

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME || undefined,
  args: ['--use-gl=angle', '--js-flags=--expose-gc']
});
let pageMl = null;
let pageLf = null;
try {
  pageMl = await openEngine(browser, 'maplibre');
  pageLf = await openEngine(browser, 'leaflet');

  const ONLY = (process.env.SHOT_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const [key, frame] of Object.entries(FRAMES)) {
    if (ONLY.length && !ONLY.includes(key)) continue;
    try {
      const maplibre = await shotOnPage(pageMl, frame, 'maplibre');
      const leaflet = await shotOnPage(pageLf, frame, 'leaflet');
      const cropPath = path.join(OUT, `${key}-ml-crop.png`);
      const cropMeta = cropCenterPng(maplibre.file, cropPath, 420);
      const crop = {
        file: cropPath,
        md5: md5File(cropPath),
        bytes: fs.statSync(cropPath).size,
        ...cropMeta
      };
      if (crop.md5 === maplibre.md5) console.error('FAIL crop==full', frame.name);
      console.log('  ML', maplibre.view, 'n=', maplibre.count?.n, 'md5', maplibre.md5.slice(0, 8));
      console.log('  LF', leaflet.view, 'md5', leaflet.md5.slice(0, 8));
      console.log('  crop', crop.width, 'x', crop.height, crop.md5.slice(0, 8));
      report.shots[key] = { key, name: frame.name, maplibre, leaflet, crop };
      report.md5[`${frame.name}-maplibre`] = maplibre.md5;
      report.md5[`${frame.name}-leaflet`] = leaflet.md5;
      report.md5[`${key}-ml-crop`] = crop.md5;
      report.counts[key] = maplibre.count?.n;
    } catch (err) {
      console.error('FAIL frame', key, err?.message || err);
      report.shots[key] = { error: String(err?.message || err) };
    }
  }
} finally {
  try { await pageMl?.close(); } catch { /* */ }
  try { await pageLf?.close(); } catch { /* */ }
  await browser.close();
}

const gtHashes = [
  report.md5['gt25-kinhthanh-z13-maplibre'],
  report.md5['gt25-kinhthanh-z15-maplibre'],
  report.md5['gt25-phuvang-maplibre']
].filter(Boolean);
report.checks = {
  gtMlDistinct: gtHashes.length === 3 && new Set(gtHashes).size === 3,
  cropDistinctFromFull: Object.values(report.shots).every((s) => !s.crop || s.crop.md5 !== s.maplibre?.md5),
  countsVary: new Set(Object.values(report.counts).filter((n) => typeof n === 'number' && n >= 0)).size > 1,
  allViewsOk: Object.values(report.shots).every((s) => s.error || (s.maplibre?.viewOk && s.leaflet?.viewOk)),
  noErrors: Object.values(report.shots).every((s) => !s.error)
};

fs.writeFileSync(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ checks: report.checks, counts: report.counts, md5: report.md5 }, null, 2));
if (!report.checks.gtMlDistinct || !report.checks.cropDistinctFromFull || !report.checks.noErrors) {
  process.exitCode = 2;
}
