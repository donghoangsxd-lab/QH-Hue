import path from 'path';
import { createRequire } from 'module';
import fs from 'fs';

const require = createRequire(path.join(process.cwd(), 'package.json'));
const pw = await import('playwright-core').catch(() => require('playwright-core'));
const chrome = path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1148/chrome-win/chrome.exe');
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: fs.existsSync(chrome) ? chrome : undefined,
  args: ['--use-gl=swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 200)));
await page.addInitScript(() => {
  try {
    localStorage.setItem('qhhue_intro_off', '1');
    localStorage.setItem('qh_map_engine', 'leaflet');
  } catch { /* */ }
});
await page.goto(`http://127.0.0.1:8787/?engine=leaflet&nocache=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForTimeout(10000);
const info = await page.evaluate(() => {
  const m = window.map;
  const found = [];
  for (const k of Object.keys(window)) {
    try {
      const v = window[k];
      if (v && typeof v.fitBounds === 'function' && typeof v.getZoom === 'function') {
        found.push({ k, zoom: v.getZoom() });
      }
    } catch { /* */ }
  }
  return {
    engine: window.__qhMapEngine || document.documentElement.dataset.engine,
    mapCtor: m?.constructor?.name,
    mapKeys: m ? Object.keys(m).slice(0, 25) : [],
    mapProto: m ? Object.getOwnPropertyNames(Object.getPrototypeOf(m) || {}).slice(0, 25) : [],
    found,
    leafletId: document.getElementById('map')?._leaflet_id
  };
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
