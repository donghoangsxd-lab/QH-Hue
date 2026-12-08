/** Chụp maplibre-legend.png khác z17: zoom rộng + mở tab Chú giải. */
import path from 'node:path';
import { chromium } from 'playwright-core';
import { launchOpts, pageOpts } from './chrome-ua.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const out = path.resolve('docs/screenshots/maplibre-step5');
const browser = await chromium.launch(launchOpts());
const page = await browser.newPage(pageOpts());

await page.goto(`${base}/?engine=maplibre&parity=1&ll=16.4625,107.5865,12`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 90000 });
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'right-collapsed');
});
await page.waitForTimeout(2500);

await page.evaluate(() => {
  document.querySelector('#layerMain [data-main-tab="quyhoach"]')?.click();
  document.getElementById('btnDockLegend')?.click();
  // Tab chú giải trong cụm đáy panel
  const tabs = [...document.querySelectorAll('#legendTabs button, .legend-tabs button, [data-legend-pane], [data-dock-tab]')];
  const leg = tabs.find((t) => /chú giải|chu giai|legend/i.test(t.textContent || t.getAttribute('aria-label') || ''));
  leg?.click();
  const dock = document.getElementById('legendDock')
    || document.getElementById('legendPanel')
    || document.querySelector('.legend-dock, #dockLegend');
  if (dock) {
    dock.hidden = false;
    dock.style.display = '';
  }
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, 'maplibre-legend.png'), fullPage: false });

// Leaflet đối chiếu cùng ll z12
await page.goto(`${base}/?parity=1&ll=16.4625,107.5865,12`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForSelector('#map.leaflet-container', { timeout: 60000 }).catch(() => {});
await page.evaluate(() => {
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'right-collapsed');
  document.getElementById('btnDockLegend')?.click();
});
await page.waitForTimeout(3500);
await page.screenshot({ path: path.join(out, 'leaflet-legend.png'), fullPage: false });

await browser.close();
const fs = await import('node:fs');
const a = fs.statSync(path.join(out, 'maplibre-legend.png')).size;
const b = fs.statSync(path.join(out, 'maplibre-z17-pattern.png')).size;
console.log({ legend: a, z17: b, different: a !== b });
