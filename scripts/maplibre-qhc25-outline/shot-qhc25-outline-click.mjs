/**
 * Chụp đối chiếu QHC 1/25 + ranh QHPK + menu chuột phải (MapLibre vs Leaflet).
 * Dùng cùng fitBounds bbox + padding — không dựa số zoom.
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';

const CITY_BBOX = [107.18, 16.18, 107.72, 16.62]; // toàn TP Huế
const ALUOI_BBOX = [107.30, 16.18, 107.42, 16.30]; // Xã A Lưới 4
const CENTER_QHPK_BBOX = [107.56, 16.45, 107.60, 16.48]; // trung tâm Huế
const PAD = { top: 40, bottom: 40, left: 40, right: 40 };

const require = createRequire(path.join(root, 'package.json'));

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  try { return require('playwright-core'); } catch { /* */ }
  const cand = path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
  if (fs.existsSync(cand)) return import('file:///' + cand.replace(/\\/g, '/'));
  throw new Error('playwright-core missing');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  const cands = [
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1129', 'chrome-win', 'chrome.exe')
  ];
  return cands.find((p) => fs.existsSync(p));
}

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  });
}

async function waitMapIdle(page, ms = 2500) {
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const ml = window.__maplibreProto?.map;
    if (ml) {
      await new Promise((r) => {
        if (!ml.isMoving?.() && !ml.isZooming?.()) return r();
        ml.once('idle', r);
        setTimeout(r, 4000);
      });
      return;
    }
    await new Promise((r) => setTimeout(r, 600));
  });
  await page.waitForTimeout(ms);
}

async function fitBbox(page, bbox, engine) {
  await page.evaluate(({ bbox: b, pad, engine: eng }) => {
    const [w, s, e, n] = b;
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.fitBounds([[w, s], [e, n]], { padding: pad, animate: false, duration: 0 });
      return;
    }
    const Lmap = window.map || window.__qhParityMap;
    if (Lmap?.fitBounds && window.L) {
      Lmap.fitBounds(window.L.latLngBounds([s, w], [n, e]), { padding: [pad.top, pad.left], animate: false });
    }
  }, { bbox, pad: PAD, engine });
  await waitMapIdle(page, 1200);
}

async function openQuyHoach(page) {
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click(); } catch { /* */ }
  });
  await page.waitForTimeout(400);
}

async function setLevel(page, level) {
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
  }, level);
  await page.waitForTimeout(900);
}

async function openPage(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = `${BASE}/?engine=${engine}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 }).catch(() => {});
    // axes + context: wireBoot có thể chậm; đợi tối đa ~25s
    for (let i = 0; i < 25; i += 1) {
      const ready = await page.evaluate(() => !!(window.__maplibreAxes && window.__maplibreContext));
      if (ready) break;
      await page.waitForTimeout(1000);
    }
  } else {
    await page.waitForFunction(() => !!(window.map || window.L), null, { timeout: 90000 }).catch(() => {});
  }
  await waitMapIdle(page, 1500);
  return page;
}

async function shot(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log('shot', name);
  return file;
}

async function cropAround(page, name, clip) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, clip });
  console.log('crop', name);
}

async function probeVision(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false };
    const layers = (map.getStyle()?.layers || [])
      .filter((l) => /qhc25-vision|ranh_do_an|qhpk|qhct-catalog/.test(l.id))
      .map((l) => ({
        id: l.id,
        type: l.type,
        source: l.source,
        vis: map.getLayoutProperty(l.id, 'visibility'),
        color: l.paint?.['line-color'] || l.paint?.['fill-color'],
        width: l.paint?.['line-width'],
        dash: l.paint?.['line-dasharray']
      }));
    const cx = map.getContainer().clientWidth / 2;
    const cy = map.getContainer().clientHeight / 2;
    const feats = map.queryRenderedFeatures([cx, cy], {
      layers: layers.map((l) => l.id).filter((id) => map.getLayer(id))
    }).slice(0, 8).map((f) => ({
      layer: f.layer?.id,
      source: f.source,
      sourceLayer: f.sourceLayer,
      L: f.properties?.L,
      k: f.properties?.k,
      n: f.properties?.n,
      _line: f.properties?._line,
      _lineW: f.properties?._lineW,
      _lineSolid: f.properties?._lineSolid,
      cap: f.properties?.cap
    }));
    return { ok: true, layers, feats, zoom: map.getZoom() };
  });
}

async function main() {
  const pw = await loadPw();
  const exe = chromePath();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: exe || undefined
  });

  try {
    // --- A: toàn TP QHC25 ---
    for (const engine of ['maplibre', 'leaflet']) {
      const page = await openPage(browser, engine);
      await openQuyHoach(page);
      await setLevel(page, 'qhc25');
      await fitBbox(page, CITY_BBOX, engine);
      await shot(page, `01-city-qhc25-${engine}.png`);
      if (engine === 'maplibre') {
        const probe = await probeVision(page);
        fs.writeFileSync(path.join(OUT, 'probe-city-maplibre.json'), JSON.stringify(probe, null, 2));
        console.log('probe layers', probe.layers?.length, 'feats@center', probe.feats?.length);
      }
      await page.close();
    }

    // --- A Lưới 4 ---
    for (const engine of ['maplibre', 'leaflet']) {
      const page = await openPage(browser, engine);
      await openQuyHoach(page);
      await setLevel(page, 'qhc25');
      await fitBbox(page, ALUOI_BBOX, engine);
      await shot(page, `02-aluoi4-qhc25-${engine}.png`);
      if (engine === 'maplibre') {
        // crop giữa khung (vùng nét đỏ / đường xanh)
        await cropAround(page, '02-aluoi4-crop-maplibre.png', {
          x: 480, y: 220, width: 480, height: 420
        });
        const probe = await probeVision(page);
        fs.writeFileSync(path.join(OUT, 'probe-aluoi-maplibre.json'), JSON.stringify(probe, null, 2));
      }
      await page.close();
    }

    // --- D: ranh QHPK trung tâm z~14 và ~16 (cùng bbox, padding) ---
    for (const engine of ['maplibre', 'leaflet']) {
      const page = await openPage(browser, engine);
      await openQuyHoach(page);
      await setLevel(page, 'qhpk');
      await fitBbox(page, CENTER_QHPK_BBOX, engine);
      await shot(page, `03-qhpk-ranh-wide-${engine}.png`);
      // thu hẹp bbox ≈ zoom lớn hơn
      const tight = [107.575, 16.462, 107.585, 16.470];
      await fitBbox(page, tight, engine);
      await shot(page, `04-qhpk-ranh-tight-${engine}.png`);
      await page.close();
    }

    // --- B: click QHC25 mở thẻ ---
    {
      const page = await openPage(browser, 'maplibre');
      await openQuyHoach(page);
      await setLevel(page, 'qhc25');
      await fitBbox(page, [107.58, 16.45, 107.62, 16.48], 'maplibre');
      const clickRes = await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (!map) return { ok: false, reason: 'no-map' };
        const layers = [
          'axis-qhc25-vision-fill',
          'axis-qhc25-vision-water',
          'axis-qhc25-vision-green'
        ].filter((id) => map.getLayer(id));
        const w = map.getContainer().clientWidth;
        const h = map.getContainer().clientHeight;
        // quét lưới tìm fill
        for (let y = h * 0.3; y < h * 0.7; y += 40) {
          for (let x = w * 0.3; x < w * 0.7; x += 40) {
            const feats = map.queryRenderedFeatures([x, y], { layers });
            if (!feats.length) continue;
            map.fire('click', {
              lngLat: map.unproject([x, y]),
              point: { x, y },
              originalEvent: { button: 0, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }
            });
            return {
              ok: true,
              layer: feats[0].layer?.id,
              L: feats[0].properties?.L,
              n: feats[0].properties?.n,
              planInfo: !!document.getElementById('planInfoSlot')?.innerHTML?.trim(),
              bodyClass: document.body.className
            };
          }
        }
        return { ok: false, reason: 'no-fill', layers };
      });
      await page.waitForTimeout(800);
      const after = await page.evaluate(() => ({
        planInfoOpen: document.body.classList.contains('plan-info-open'),
        slotHtml: (document.getElementById('planInfoSlot')?.innerText || '').slice(0, 200),
        host: !!document.getElementById('maplibreLotsPanel')
      }));
      fs.writeFileSync(path.join(OUT, 'probe-click-qhc25.json'), JSON.stringify({ clickRes, after }, null, 2));
      await shot(page, '05-click-qhc25-panel-maplibre.png');
      await page.close();
      console.log('click', clickRes, after);
    }

    // --- C: context menu ---
    for (const engine of ['maplibre', 'leaflet']) {
      const page = await openPage(browser, engine);
      await fitBbox(page, CENTER_QHPK_BBOX, engine);
      await page.evaluate(() => {
        const el = document.getElementById('map');
        const r = el.getBoundingClientRect();
        const x = r.left + r.width * 0.55;
        const y = r.top + r.height * 0.45;
        const target = document.elementFromPoint(x, y) || el;
        target.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, view: window
        }));
      });
      await page.waitForTimeout(500);
      const menu = await page.evaluate(() => {
        const m = document.querySelector('.map-ctx-menu');
        if (!m) return { ok: false };
        return {
          ok: true,
          items: [...m.querySelectorAll('[data-act]')].map((b) => b.dataset.act)
        };
      });
      fs.writeFileSync(path.join(OUT, `probe-menu-${engine}.json`), JSON.stringify(menu, null, 2));
      await shot(page, `06-context-menu-${engine}.png`);
      await page.close();
      console.log('menu', engine, menu);
    }
  } finally {
    await browser.close();
  }
  console.log('done →', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
