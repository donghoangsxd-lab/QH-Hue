import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const chrome = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.error('CONSOLE', m.text());
});

const url = `${base}/?engine=maplibre&parity=1&ll=16.4625,107.5865,14`;
console.log('goto', url);
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(2500);

const info = await page.evaluate(() => {
  const p = window.__maplibreProto;
  return {
    engine: window.__qhMapEngine || window.__QH_ENGINE__,
    hasProto: !!p?.map,
    mode: p?.mode,
    plans: p?.plans?.length,
    layers: p?.paintInfo?.layerIds?.length,
    center: p?.map ? { lat: p.map.getCenter().lat, lng: p.map.getCenter().lng, z: p.map.getZoom() } : null,
    parity: !!window.__qhParityMap?.getCenter,
    canvas: !!document.querySelector('#map canvas.maplibregl-canvas'),
    leaflet: !!document.querySelector('#map.leaflet-container'),
    notice: document.getElementById('maplibreEngineNotice')?.textContent || ''
  };
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
if (!info.hasProto || info.leaflet) process.exit(1);
