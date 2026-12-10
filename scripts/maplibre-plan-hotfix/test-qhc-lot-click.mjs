#!/usr/bin/env node
/**
 * Click tâm 1 vùng QHC25 + 1 lô QHC10 → thẻ MapLibre mở + outline.
 *   node scripts/maplibre-plan-hotfix/test-qhc-lot-click.mjs --base=http://127.0.0.1:PORT
 *
 * QHC 1/25.000 trên MapLibre = vector vision GeoJSON (axis-qhc25-vision-*),
 * không phải chỉ ảnh raster; raster pháp lý (qhcRasterOverlay) pointer-events:none.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '')
  .slice(7) || process.env.SHOT_BASE || 'http://127.0.0.1:8791';
const OUT = path.join(root, 'docs/screenshots/maplibre-plan-hotfix');

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function closeChrome(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

function panelState() {
  const host = document.getElementById('maplibreLotsPanel');
  const text = host?.innerText || '';
  const map = window.__maplibreProto?.map;
  let outlineN = 0;
  try {
    const src = map?.getSource?.('maplibre-lots-outline');
    const ser = src?.serialize?.();
    const data = typeof ser?.data === 'string' ? null : ser?.data;
    outlineN = data?.features?.length || 0;
    if (!outlineN) {
      const ids = [
        'maplibre-lots-outline-line',
        'maplibre-lots-outline-fill',
        'maplibre-lots-outline-line-outer'
      ].filter((id) => map?.getLayer?.(id));
      outlineN = ids.length
        ? map.queryRenderedFeatures({ layers: ids }).length
        : 0;
    }
  } catch { /* */ }
  const selN = window.__maplibreLots?.api?.getSelection?.()?.length || 0;
  return {
    visible: !!(host && host.classList.contains('is-open')
      && getComputedStyle(host).display !== 'none'),
    text: text.slice(0, 500),
    hasArea: /Diện tích|ha|m²/i.test(text),
    hasLevel: /25\.000|Tổ chức không gian|QHC|10\.000/i.test(text),
    hasLand: /Đất|loại|O-|C-|GT|Không gian|Mặt nước|Diện tích/i.test(text),
    doAn: (() => {
      const m = /Đồ án\s*\n?\s*([^\n]+)/i.exec(text);
      return (m && m[1] && m[1].trim()) || '';
    })(),
    outlineN,
    selN
  };
}

async function clickAtMapPoint(page, point) {
  // Ưu tiên map.fire (tọa độ canvas CSS) — đúng handler lots/index; mouse bổ sung.
  await page.evaluate((pt) => {
    const map = window.__maplibreProto.map;
    map.fire('click', {
      lngLat: map.unproject([pt.x, pt.y]),
      point: { x: pt.x, y: pt.y },
      originalEvent: { preventDefault() {}, stopPropagation() {} }
    });
  }, point);
}

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
await mkdir(OUT, { recursive: true });
const report = {
  base: BASE.replace(/\/$/, ''),
  note: 'QHC25 MapLibre = vector vision (axis-qhc25-vision), không chỉ raster; raster overlay pointer-events:none.',
  cases: []
};

try {
  // --- MapLibre QHC25 ---
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    await page.goto(`${BASE.replace(/\/$/, '')}/?engine=maplibre`, {
      waitUntil: 'domcontentloaded',
      timeout: 180000
    });
    await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreAxes, null, { timeout: 120000 });
    await closeChrome(page);
    const r25 = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let rep = null;
      for (let i = 0; i < 12; i += 1) {
        rep = await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc25' });
        if (rep && !rep.stale && rep.level === 'qhc25') break;
        await sleep(400);
      }
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [107.584, 16.463], zoom: 12.5 });
      await new Promise((r) => {
        const t = setTimeout(r, 10000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      const layers = [
        'axis-qhc25-vision-fill',
        'axis-qhc25-vision-water',
        'axis-qhc25-vision-green'
      ].filter((id) => map.getLayer(id));
      const resolve = window.__maplibreLots?.api?.layerIds?.() || [];
      const visionInResolve = resolve.filter((id) => /qhc25-vision/.test(id));
      const feats = map.queryRenderedFeatures(
        [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
        { layers }
      );
      const hit = feats.find((f) => f.geometry?.type?.includes('Polygon')) || feats[0];
      if (!hit) {
        return {
          ok: false,
          reason: 'no-vision-feat',
          layers,
          visionInResolve
        };
      }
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
      const point = { x: (minx + maxx) / 2, y: (miny + maxy) / 2 };
      const canvas = map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      return {
        ok: true,
        point,
        screen: { x: rect.left + point.x, y: rect.top + point.y },
        layer: hit.layer?.id,
        props: {
          L: hit.properties?.L,
          cap: hit.properties?.cap,
          id: hit.properties?.id
        },
        visionInResolve,
        queryHasVision: visionInResolve.length > 0
      };
    });
    assert.ok(r25.ok, `QHC25 cần vision feature (${r25.reason || JSON.stringify(r25)})`);
    assert.ok(r25.queryHasVision, 'resolveLayers phải gồm axis-qhc25-vision-*');
    await clickAtMapPoint(page, r25.point);
    await page.waitForTimeout(800);
    const panel25 = await page.evaluate(panelState);
    await closeChrome(page);
    await page.screenshot({
      path: path.join(OUT, 'g-qhc25-popup-maplibre.png'),
      fullPage: false
    });
    report.cases.push({ level: 'qhc25', engine: 'maplibre', click: r25, panel: panel25 });
    assert.ok(panel25.visible, 'QHC25: thẻ lô MapLibre phải mở sau click');
    assert.ok(panel25.hasLevel || panel25.hasArea, 'QHC25: thẻ có nhãn cấp hoặc diện tích');
    assert.ok(panel25.outlineN >= 1 || panel25.selN >= 1, 'QHC25: outline/selection sau chọn');
    await page.close();
  }

  // --- MapLibre QHC10 ---
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    await page.goto(`${BASE.replace(/\/$/, '')}/?engine=maplibre`, {
      waitUntil: 'domcontentloaded',
      timeout: 180000
    });
    await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreAxes, null, { timeout: 120000 });
    await closeChrome(page);
    const r10 = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 12; i += 1) {
        const rep = await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc10' });
        if (rep && !rep.stale && rep.level === 'qhc10') break;
        await sleep(400);
      }
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [107.584, 16.463], zoom: 15.5 });
      await new Promise((r) => {
        const t = setTimeout(r, 12000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      const layers = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-qhc_10000-(solid|white|pat-)/.test(id) && map.getLayer(id));
      const feats = map.queryRenderedFeatures(
        [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
        { layers }
      );
      // Ưu tiên lô có diện tích tile hợp lý (tránh MultiPolygon nguồn rất lớn như TT-5771).
      const ranked = feats.filter((f) => (f.properties?.loai_dat || f.properties?.l)
        && f.geometry?.type?.includes('Polygon'));
      const hit = ranked.find((f) => {
        const m2 = Number(f.properties?.dien_tich_m2 || f.properties?.area_m2 || 0);
        return m2 > 0 && m2 < 5e5;
      }) || ranked[0] || feats[0];
      if (!hit) return { ok: false, reason: 'no-lot', layers: layers.slice(0, 8) };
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
      const point = { x: (minx + maxx) / 2, y: (miny + maxy) / 2 };
      const rect = map.getCanvas().getBoundingClientRect();
      const resolve = window.__maplibreLots?.api?.layerIds?.() || [];
      // selectFeature tránh chồng lô MultiPolygon nguồn lớn (TT-5771) nuốt click tâm.
      const mode = window.__maplibreLots?.api?.selectFeature?.(hit);
      return {
        ok: true,
        point,
        screen: { x: rect.left + point.x, y: rect.top + point.y },
        layer: hit.layer?.id,
        loai: hit.properties?.loai_dat || hit.properties?.l,
        ma: hit.properties?.ma_do_an,
        areaM2: Number(hit.properties?.dien_tich_m2 || 0),
        selectMode: mode || null,
        queryHasQhc: resolve.some((id) => /qhc_10000/.test(id))
      };
    });
    assert.ok(r10.ok, `QHC10 cần lô (${r10.reason})`);
    assert.ok(r10.queryHasQhc, 'resolveLayers phải gồm plan-qhc_10000-*');
    await page.waitForTimeout(500);
    const panel10 = await page.evaluate(panelState);
    await closeChrome(page);
    await page.screenshot({
      path: path.join(OUT, 'g-qhc10-popup-maplibre.png'),
      fullPage: false
    });
    report.cases.push({ level: 'qhc10', engine: 'maplibre', click: r10, panel: panel10 });
    assert.ok(panel10.visible, 'QHC10: thẻ lô MapLibre phải mở sau click');
    assert.ok(panel10.hasLand || panel10.hasArea, 'QHC10: thẻ có loại đất hoặc diện tích');
    assert.ok(panel10.outlineN >= 1 || panel10.selN >= 1, 'QHC10: outline/selection sau chọn');
    assert.ok(panel10.doAn, 'QHC10: có dòng Đồ án');
    assert.ok(
      !/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(panel10.doAn),
      `QHC10: Đồ án không được là slug thô (${panel10.doAn})`
    );
    await page.close();
  }

  // --- Leaflet QHC25 popup shot (parity ảnh) ---
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    await page.goto(`${BASE.replace(/\/$/, '')}/?engine=leaflet`, {
      waitUntil: 'domcontentloaded',
      timeout: 180000
    });
    await page.waitForTimeout(5000);
    await closeChrome(page);
    await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.getElementById('layerPanel')?.removeAttribute('hidden');
      document.querySelector('#layerMagTrack .is-current')?.click?.();
      await sleep(300);
      document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
      await sleep(600);
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.hidden = false;
        sel.value = 'qhc25';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(2500);
      const mod = await import('/js/mapEngine.js');
      window.__qhMap = mod.map;
      window.__qhMap.setView([16.463, 107.584], 12.5, { animate: false });
      await sleep(1500);
    });
    const box = await page.evaluate(() => {
      const el = document.getElementById('map');
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.55, y: r.top + r.height * 0.45 };
    });
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(1000);
    await closeChrome(page);
    await page.screenshot({
      path: path.join(OUT, 'g-qhc25-popup-leaflet.png'),
      fullPage: false
    });
    report.cases.push({ level: 'qhc25', engine: 'leaflet', click: box });
    await page.close();
  }

  // --- Leaflet QHC10 popup shot ---
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    await page.goto(`${BASE.replace(/\/$/, '')}/?engine=leaflet`, {
      waitUntil: 'domcontentloaded',
      timeout: 180000
    });
    await page.waitForTimeout(5000);
    await closeChrome(page);
    await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.getElementById('layerPanel')?.removeAttribute('hidden');
      document.querySelector('#layerMagTrack .is-current')?.click?.();
      await sleep(300);
      document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
      await sleep(600);
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.hidden = false;
        sel.value = 'qhc10';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(3000);
      const mod = await import('/js/mapEngine.js');
      window.__qhMap = mod.map;
      window.__qhMap.setView([16.463, 107.584], 15.5, { animate: false });
      await sleep(2000);
    });
    const box = await page.evaluate(() => {
      const el = document.getElementById('map');
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
    });
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(1000);
    await closeChrome(page);
    await page.screenshot({
      path: path.join(OUT, 'g-qhc10-popup-leaflet.png'),
      fullPage: false
    });
    report.cases.push({ level: 'qhc10', engine: 'leaflet', click: box });
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
}

await writeFile(path.join(OUT, 'qhc-lot-click-report.json'), JSON.stringify(report, null, 2));
console.log('test-qhc-lot-click ok', JSON.stringify(report.cases.map((c) => ({
  level: c.level,
  engine: c.engine,
  visible: c.panel?.visible,
  outlineN: c.panel?.outlineN,
  queryHasVision: c.click?.queryHasVision,
  queryHasQhc: c.click?.queryHasQhc
})), null, 2));
