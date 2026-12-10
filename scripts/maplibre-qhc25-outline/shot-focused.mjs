import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(path.join(root, 'package.json'));

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  return require('playwright-core');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe')
  ].find((p) => fs.existsSync(p));
}

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
  });
}

async function waitMl(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  for (let i = 0; i < 50; i += 1) {
    const st = await page.evaluate(() => ({
      ctx: !!window.__maplibreContext,
      axes: !!window.__maplibreAxes,
      vision: !!window.__maplibreProto?.map?.getLayer?.('axis-qhc25-vision-fill'),
      engine: window.__qhMapEngine
    }));
    if (i % 5 === 0) console.log('wait', i, st);
    if (st.ctx && (st.vision || st.axes || st.engine === 'maplibre')) break;
    await page.waitForTimeout(1000);
  }
}

async function fit(page, bbox) {
  await page.evaluate((b) => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, animate: false, duration: 0 });
  }, bbox);
  await page.waitForTimeout(1500);
}

async function setLevel(page, level) {
  await page.evaluate(async (lv) => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { await window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, level);
  await page.waitForTimeout(2000);
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitMl(page);

  await setLevel(page, 'qhc25');
  // hiện vision nếu đã add
  await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    for (const id of [
      'axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green',
      'axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash'
    ]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    }
  });

  const layerProbe = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const ids = (map?.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /qhc25-vision|ranh_do_an/.test(id));
    return ids.map((id) => {
      const row = { id, vis: map.getLayoutProperty(id, 'visibility') };
      try { row.dash = map.getPaintProperty(id, 'line-dasharray'); } catch { /* */ }
      try { row.color = map.getPaintProperty(id, 'line-color'); } catch { /* */ }
      try { row.width = map.getPaintProperty(id, 'line-width'); } catch { /* */ }
      return row;
    });
  });
  fs.writeFileSync(path.join(OUT, 'probe-live.json'), JSON.stringify(layerProbe, null, 2));
  console.log('layers', layerProbe);

  await fit(page, [107.18, 16.18, 107.72, 16.62]);
  await page.screenshot({ path: path.join(OUT, '01-city-qhc25-maplibre.png') });

  await fit(page, [107.30, 16.18, 107.42, 16.30]);
  await page.screenshot({ path: path.join(OUT, '02-aluoi4-qhc25-maplibre.png') });
  await page.screenshot({
    path: path.join(OUT, '02-aluoi4-crop-maplibre.png'),
    clip: { x: 480, y: 220, width: 480, height: 420 }
  });

  // query features near center for A Luoi
  const aluoiFeats = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return [];
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.includes('qhc25-vision') && map.getLayer(id));
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    const pts = [[w * 0.45, h * 0.45], [w * 0.55, h * 0.5], [w * 0.4, h * 0.55]];
    const out = [];
    for (const [x, y] of pts) {
      const feats = map.queryRenderedFeatures([x, y], { layers }).slice(0, 5);
      out.push({
        x, y,
        feats: feats.map((f) => ({
          layer: f.layer?.id,
          source: f.source,
          L: f.properties?.L,
          k: f.properties?.k,
          n: f.properties?.n,
          _line: f.properties?._line,
          _lineW: f.properties?._lineW,
          _lineSolid: f.properties?._lineSolid
        }))
      });
    }
    return out;
  });
  fs.writeFileSync(path.join(OUT, 'probe-aluoi-maplibre.json'), JSON.stringify(aluoiFeats, null, 2));

  // click
  await fit(page, [107.58, 16.45, 107.62, 16.48]);
  const click = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const layers = ['axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green']
      .filter((id) => map?.getLayer(id));
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    for (let y = h * 0.25; y < h * 0.75; y += 28) {
      for (let x = w * 0.25; x < w * 0.75; x += 28) {
        const feats = map.queryRenderedFeatures([x, y], { layers });
        if (!feats.length) continue;
        map.fire('click', {
          lngLat: map.unproject([x, y]),
          point: { x, y },
          originalEvent: {
            button: 0,
            preventDefault() {},
            stopPropagation() {},
            stopImmediatePropagation() {}
          }
        });
        return { ok: true, layer: feats[0].layer?.id, L: feats[0].properties?.L, n: feats[0].properties?.n };
      }
    }
    return { ok: false, layers };
  });
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => ({
    planInfoOpen: document.body.classList.contains('plan-info-open'),
    text: (document.getElementById('planInfoSlot')?.innerText || '').slice(0, 300),
    host: !!document.querySelector('#planInfoSlot .maplibre-lots-host, #maplibreLotsPanel')
  }));
  fs.writeFileSync(path.join(OUT, 'probe-click-qhc25.json'), JSON.stringify({ click, after }, null, 2));
  console.log('click', click, after);
  await page.screenshot({ path: path.join(OUT, '05-click-qhc25-panel-maplibre.png') });

  // menu
  await page.evaluate(() => {
    document.querySelector('.map-ctx-menu')?.remove();
    const el = document.getElementById('map');
    const r = el.getBoundingClientRect();
    const x = r.left + r.width * 0.55;
    const y = r.top + r.height * 0.45;
    const t = document.elementFromPoint(x, y) || el;
    t.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, view: window
    }));
  });
  await page.waitForTimeout(700);
  const menu = await page.evaluate(() => {
    const m = document.querySelector('.map-ctx-menu');
    return m
      ? { ok: true, items: [...m.querySelectorAll('[data-act]')].map((b) => b.dataset.act) }
      : { ok: false };
  });
  fs.writeFileSync(path.join(OUT, 'probe-menu-maplibre.json'), JSON.stringify(menu, null, 2));
  console.log('menu', menu);
  await page.screenshot({ path: path.join(OUT, '06-context-menu-maplibre.png') });

  // QHPK ranh
  await setLevel(page, 'qhpk');
  await fit(page, [107.56, 16.45, 107.60, 16.48]);
  const ranh = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const id = 'plan-ranh_do_an-ranh';
    if (!map?.getLayer(id)) return { ok: false, layers: (map?.getStyle()?.layers || []).map((l) => l.id).filter((x) => /ranh/.test(x)) };
    const row = { ok: true, vis: map.getLayoutProperty(id, 'visibility') };
    try { row.color = map.getPaintProperty(id, 'line-color'); } catch { /* */ }
    try { row.width = map.getPaintProperty(id, 'line-width'); } catch { /* */ }
    try { row.dash = map.getPaintProperty(id, 'line-dasharray'); } catch { /* */ }
    return row;
  });
  fs.writeFileSync(path.join(OUT, 'probe-ranh-style.json'), JSON.stringify(ranh, null, 2));
  console.log('ranh', ranh);
  await page.screenshot({ path: path.join(OUT, '03-qhpk-ranh-wide-maplibre.png') });
  await fit(page, [107.575, 16.462, 107.585, 16.470]);
  await page.screenshot({ path: path.join(OUT, '04-qhpk-ranh-tight-maplibre.png') });

  // Leaflet menu + aluoi for compare
  const leaf = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await leaf.goto(`${BASE}/?engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(leaf);
  await leaf.waitForFunction(() => !!window.map, null, { timeout: 90000 }).catch(() => {});
  await leaf.waitForTimeout(3000);
  await leaf.evaluate(() => {
    try {
      document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click();
    } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await leaf.waitForTimeout(2000);
  await leaf.evaluate(() => {
    const m = window.map;
    if (m?.fitBounds && window.L) {
      m.fitBounds(window.L.latLngBounds([16.18, 107.30], [16.30, 107.42]), {
        padding: [40, 40],
        animate: false
      });
    }
  });
  await leaf.waitForTimeout(2000);
  await leaf.screenshot({ path: path.join(OUT, '02-aluoi4-qhc25-leaflet.png') });

  await leaf.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await leaf.waitForTimeout(2000);
  await leaf.evaluate(() => {
    const m = window.map;
    if (m?.fitBounds && window.L) {
      m.fitBounds(window.L.latLngBounds([16.45, 107.56], [16.48, 107.60]), {
        padding: [40, 40],
        animate: false
      });
    }
  });
  await leaf.waitForTimeout(1500);
  await leaf.screenshot({ path: path.join(OUT, '03-qhpk-ranh-wide-leaflet.png') });
  await leaf.evaluate(() => {
    const m = window.map;
    if (m?.fitBounds && window.L) {
      m.fitBounds(window.L.latLngBounds([16.462, 107.575], [16.470, 107.585]), {
        padding: [40, 40],
        animate: false
      });
    }
  });
  await leaf.waitForTimeout(1200);
  await leaf.screenshot({ path: path.join(OUT, '04-qhpk-ranh-tight-leaflet.png') });

  await leaf.evaluate(() => {
    const el = document.getElementById('map');
    const r = el.getBoundingClientRect();
    const x = r.left + r.width * 0.55;
    const y = r.top + r.height * 0.45;
    const t = document.elementFromPoint(x, y) || el;
    t.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, view: window
    }));
  });
  await leaf.waitForTimeout(600);
  const menuL = await leaf.evaluate(() => {
    const m = document.querySelector('.map-ctx-menu');
    return m
      ? { ok: true, items: [...m.querySelectorAll('[data-act]')].map((b) => b.dataset.act) }
      : { ok: false };
  });
  fs.writeFileSync(path.join(OUT, 'probe-menu-leaflet.json'), JSON.stringify(menuL, null, 2));
  await leaf.screenshot({ path: path.join(OUT, '06-context-menu-leaflet.png') });
  await leaf.close();
  await page.close();
} finally {
  await browser.close();
}
console.log('done →', OUT);
