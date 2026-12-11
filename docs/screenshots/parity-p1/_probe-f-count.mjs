import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(root, 'node_modules/playwright-core'));
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASE = process.argv[2] || 'http://127.0.0.1:8792';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.evaluate(() => {
  localStorage.setItem('qhhue_intro_off', '1');
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 90000 });
await page.waitForTimeout(2500);
await page.evaluate(() => {
  document.body.classList.remove('right-collapsed');
  document.dispatchEvent(new CustomEvent('qh:axis-tab', {
    detail: { id: 'dautu', openPanel: true, keepCamera: true }
  }));
});
let title = '';
for (let i = 0; i < 50; i++) {
  title = await page.evaluate(() => document.getElementById('dtMagLabel')?.textContent || '');
  if (/\(\d+\s*dự án\)/i.test(title)) {
    const n = Number((title.match(/\((\d+)/) || [])[1] || 0);
    if (n >= 340) break;
  }
  await page.waitForTimeout(400);
}
const meta = await page.evaluate(() => ({
  title: document.getElementById('dtMagLabel')?.textContent,
  all: document.querySelector('#dtGroupPick option[value="all"]')?.textContent,
  rows: document.querySelectorAll('#dtList .dt-name-btn').length,
  apt: typeof window.__qhAptLayerInit
}));
console.log(JSON.stringify(meta, null, 2));
await page.screenshot({
  path: path.join(root, 'docs/screenshots/parity-p1/f-list-maplibre.jpg'),
  type: 'jpeg',
  quality: 74
});
await browser.close();
