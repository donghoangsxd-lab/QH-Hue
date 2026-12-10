#!/usr/bin/env node
/**
 * Click tâm 1 vùng QHC25 + 1 lô QHC10 → thẻ MapLibre mở.
 *   node scripts/maplibre-plan-hotfix/test-qhc-lot-click.mjs --base=http://127.0.0.1:PORT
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

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
await mkdir(OUT, { recursive: true });
const report = { base: BASE.replace(/\/$/, ''), cases: [] };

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
      const layers = ['axis-qhc25-vision-fill', 'axis-qhc25-vision-green']
        .filter((id) => map.getLayer(id));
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
          queryN: window.__maplibreLots?.api?.layerIds?.()?.length
            ?? null,
          planningN: null
        };
      }
      // Tâm bbox pixel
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
      const cx = rect.left + point.x;
      const cy = rect.top + point.y;
      return {
        ok: true,
        point,
        screen: { x: cx, y: cy },
        layer: hit.layer?.id,
        props: {
          L: hit.properties?.L,
          cap: hit.properties?.cap,
          n: hit.properties?.n
        },
        queryLayers: window.__maplibreLots?.api?.layerIds?.() || []
      };
    });
    assert.ok(r25.ok, `QHC25 cần vision feature (${r25.reason || JSON.stringify(r25)})`);
    await page.mouse.click(r25.screen.x, r25.screen.y);
    await page.waitForTimeout(800);
    const panel25 = await page.evaluate(() => {
      const host = document.getElementById('maplibreLotPanel')
        || document.querySelector('.maplibre-lot-card, #maplibreLotPopup');
      const text = host?.innerText || '';
      const outline = !!window.__maplibreProto?.map?.getSource?.('maplibre-lots-outline');
      let outlineN = 0;
      try {
        const d = window.__maplibreProto.map.getSource('maplibre-lots-outline')?._data;
        outlineN = d?.features?.length || 0;
      } catch { /* */ }
      return {
        visible: !!(host && !host.hidden && getComputedStyle(host).display !== 'none'),
        text: text.slice(0, 400),
        hasArea: /Diện tích|ha|m²/i.test(text),
        hasLevel: /25\.000|Tổ chức không gian|QHC/i.test(text),
        outlineN
      };
    });
    await closeChrome(page);
    await page.screenshot({
      path: path.join(OUT, 'g-qhc25-popup-maplibre.png'),
      fullPage: false
    });
    report.cases.push({ level: 'qhc25', engine: 'maplibre', click: r25, panel: panel25 });
    assert.ok(panel25.visible, 'QHC25: thẻ lô MapLibre phải mở sau click');
    assert.ok(panel25.hasLevel || panel25.hasArea, 'QHC25: thẻ có nhãn cấp hoặc diện tích');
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
      const hit = feats.find((f) => (f.properties?.loai_dat || f.properties?.l)
        && f.geometry?.type?.includes('Polygon')) || feats[0];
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
      return {
        ok: true,
        screen: { x: rect.left + point.x, y: rect.top + point.y },
        layer: hit.layer?.id,
        loai: hit.properties?.loai_dat || hit.properties?.l,
        ma: hit.properties?.ma_do_an,
        queryHasQhc: (window.__maplibreLots?.api?.layerIds?.() || [])
          .some((id) => /qhc_10000/.test(id))
      };
    });
    assert.ok(r10.ok, `QHC10 cần lô (${r10.reason})`);
    assert.ok(r10.queryHasQhc, 'resolveLayers phải gồm plan-qhc_10000-*');
    await page.mouse.click(r10.screen.x, r10.screen.y);
    await page.waitForTimeout(900);
    const panel10 = await page.evaluate(() => {
      const host = document.querySelector('.maplibre-lot-card')
        || document.getElementById('maplibreLotPanel');
      const text = host?.innerText || '';
      return {
        visible: !!(host && !host.hidden && getComputedStyle(host).display !== 'none'),
        text: text.slice(0, 400),
        hasLand: /Đất|loại|O-|C-|GT|Diện tích/i.test(text)
      };
    });
    await closeChrome(page);
    await page.screenshot({
      path: path.join(OUT, 'g-qhc10-popup-maplibre.png'),
      fullPage: false
    });
    report.cases.push({ level: 'qhc10', engine: 'maplibre', click: r10, panel: panel10 });
    assert.ok(panel10.visible, 'QHC10: thẻ lô MapLibre phải mở sau click');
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
    // Click center of map canvas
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
} finally {
  await browser.close().catch(() => {});
}

await writeFile(path.join(OUT, 'qhc-lot-click-report.json'), JSON.stringify(report, null, 2));
console.log('test-qhc-lot-click ok', JSON.stringify(report.cases.map((c) => ({
  level: c.level,
  engine: c.engine,
  visible: c.panel?.visible,
  queryHasQhc: c.click?.queryHasQhc
})), null, 2));
