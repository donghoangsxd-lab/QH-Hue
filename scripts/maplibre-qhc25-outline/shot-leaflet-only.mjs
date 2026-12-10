import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import fs from 'fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const require = createRequire(path.join(root, 'package.json'));
const pw = await (async () => {
  try { return await import('playwright-core'); } catch { return require('playwright-core'); }
})();
const chrome = path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1148/chrome-win/chrome.exe');
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: fs.existsSync(chrome) ? chrome : undefined,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
await page.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  try { localStorage.setItem('qh_map_engine', 'leaflet'); } catch { /* */ }
  navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
});
await page.goto(`${BASE}/?engine=leaflet&nocache=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
for (let i = 0; i < 60; i += 1) {
  const st = await page.evaluate(() => ({
    engine: window.__qhMapEngine || document.documentElement.dataset.engine,
    hasL: !!window.L,
    hasMap: !!window.map,
    mapType: window.map ? (window.map.getZoom ? 'leafletish' : typeof window.map) : null,
    zoom: (() => { try { return window.map?.getZoom?.(); } catch { return null; } })(),
    fit: typeof window.map?.fitBounds
  }));
  if (i % 5 === 0) console.log('wait', i, st);
  if (st.hasMap && st.fit === 'function') break;
  await page.waitForTimeout(1000);
}
const st = await page.evaluate(() => ({
  engine: window.__qhMapEngine || document.documentElement.dataset.engine,
  hasL: !!window.L,
  hasMap: !!window.map,
  fit: typeof window.map?.fitBounds,
  html: document.getElementById('map')?.className
}));
console.log('final', st);
if (st.fit !== 'function') {
  await page.screenshot({ path: path.join(OUT, 'debug-leaflet-fail.png') });
  await browser.close();
  process.exit(1);
}

await page.evaluate(() => {
  document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click();
});
await page.waitForTimeout(800);
await page.evaluate(() => {
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(5000);
await page.evaluate(() => {
  window.map.fitBounds(window.L.latLngBounds([16.45, 107.56], [16.48, 107.60]), {
    padding: [40, 40],
    animate: false
  });
});
await page.waitForTimeout(3000);
console.log('wide z', await page.evaluate(() => window.map.getZoom()));
await page.screenshot({ path: path.join(OUT, '03-qhpk-ranh-wide-leaflet.png') });
await page.evaluate(() => {
  window.map.fitBounds(window.L.latLngBounds([16.462, 107.575], [16.470, 107.585]), {
    padding: [40, 40],
    animate: false
  });
});
await page.waitForTimeout(2500);
console.log('tight z', await page.evaluate(() => window.map.getZoom()));
await page.screenshot({ path: path.join(OUT, '04-qhpk-ranh-tight-leaflet.png') });

await page.evaluate(() => {
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhc25';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const chk = document.getElementById('chk_qhc25');
  if (chk && !chk.checked) {
    chk.checked = true;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(4500);
await page.evaluate(() => {
  window.map.fitBounds(window.L.latLngBounds([16.43, 107.54], [16.50, 107.62]), {
    padding: [40, 40],
    animate: false
  });
});
await page.waitForTimeout(3000);
await page.screenshot({ path: path.join(OUT, '02b-vision-lines-leaflet.png') });
await page.screenshot({
  path: path.join(OUT, '02b-vision-dash-crop-leaflet.png'),
  clip: { x: 500, y: 220, width: 480, height: 400 }
});
await browser.close();
console.log('ok');
