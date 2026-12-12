#!/usr/bin/env node
/** node scripts/shot-qhc-small-fixes.mjs --base=http://127.0.0.1:8787 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLotCiteText,
  resolveLotCiteMeta,
  QHC25_CITE
} from '../public/js/lotCiteCore.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc-small-fixes');
const HUE_CENTER = { lat: 16.4637, lng: 107.5909, z: 15 };
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

await mkdir(OUT, { recursive: true });

const centerMeta = resolveLotCiteMeta({
  tenQH: 'QHC đô thị trung tâm Thừa Thiên Huế 1/10.000',
  slug: 'qhc-trung-tam',
  catalogScheme: 'qhc-trung-tam',
  pickLevel: 'qhc10'
}, { schemes: [], soTay: [] });
const qhc10Copy = buildLotCiteText({
  pickLevel: 'qhc10',
  projectFullName: centerMeta.planFullName,
  agency: 'Thủ tướng Chính phủ',
  decision: centerMeta.decision,
  decisionDate: centerMeta.decisionDate,
  landUse: 'Đất dịch vụ - công cộng đô thị'
});
const qhc25Copy = buildLotCiteText({
  pickLevel: 'qhc25',
  zoneName: 'Khu vực phát triển công nghiệp và công nghệ cao',
  zoneDesc: 'Bao gồm các chức năng nghiên cứu, phát triển công nghệ sạch và công nghiệp hỗ trợ;',
  decision: QHC25_CITE.decision,
  decisionDate: QHC25_CITE.decisionDate
});
await writeFile(path.join(OUT, 'cite-qhc10.txt'), qhc10Copy, 'utf8');
await writeFile(path.join(OUT, 'cite-qhc25-industrial.txt'), qhc25Copy, 'utf8');
await writeFile(path.join(OUT, 'copy-text.html'), `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"></head><body>
<h1>QHC10</h1><p>${qhc10Copy}</p><h1>QHC25</h1><p>${qhc25Copy}</p></body></html>`, 'utf8');

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

async function bootMap() {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.body.classList.remove('right-collapsed');
    document.getElementById('layerPanel')?.classList.remove('is-collapsed', 'collapsed');
  });
  await page.waitForFunction(
    () => window.__maplibreProto?.map?.loaded?.() || window.__maplibreProto?.map?.isStyleLoaded?.(),
    { timeout: 180000 }
  );
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', { detail: { id: 'quyhoach', openPanel: true } }));
  });
  await page.waitForTimeout(600);
}

async function setLevel(level) {
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, level);
  await page.waitForTimeout(1500);
}

await bootMap();
await setLevel('qhc10');
await page.evaluate(() => {
  document.querySelectorAll('[data-ml-scheme]').forEach((c) => { c.checked = true; });
  const head = document.getElementById('chk_qhc10head');
  if (head) head.checked = true;
});
await page.waitForTimeout(500);
await page.locator('#projectList, #layerPanel').first().screenshot({
  path: path.join(OUT, 'qhc10-list-panel.png')
});

await page.evaluate(({ lat, lng, z }) => {
  window.__maplibreProto.map.jumpTo({ center: [lng, lat], zoom: z });
}, HUE_CENTER);
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(OUT, 'qhc10-hatch-z15-map.png'), fullPage: false });

await page.evaluate(() => {
  window.__maplibreSchemeBridge?.setSchemeLotsGl?.('qhc-trung-tam', true, { zoom: false, level: 'qhc10' });
});
await page.waitForTimeout(2000);
const pt = await page.evaluate(() => {
  const map = window.__maplibreProto?.map;
  if (!map) return null;
  const c = map.getCenter();
  return map.project([c.lng, c.lat]);
});
if (pt) {
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(1500);
}
const card = page.locator('.land-popup, .lp-card, #lotCardSlot .land-popup').first();
if (await card.count()) {
  await card.screenshot({ path: path.join(OUT, 'qhc10-lot-panel.png') });
} else {
  await page.screenshot({ path: path.join(OUT, 'qhc10-lot-panel-fallback.png') });
}

await setLevel('qhc25');
await page.evaluate(() => {
  const chk = document.getElementById('chk_qhc25');
  if (chk && !chk.checked) chk.click();
});
await page.evaluate(({ lat, lng }) => {
  window.__maplibreProto.map.jumpTo({ center: [lng, lat], zoom: 12 });
}, { lat: 16.44, lng: 107.55 });
await page.waitForTimeout(2000);
await page.mouse.click(720, 450);
await page.waitForTimeout(1200);
const citeBtn = page.locator('.pp-cite-btn, [data-lot-cite]').first();
if (await citeBtn.count()) {
  await citeBtn.click();
  await page.waitForTimeout(800);
}
await page.screenshot({ path: path.join(OUT, 'qhc25-lot-copy-ui.png') });

await browser.close();
const report = {
  base: BASE,
  errs: errs.slice(0, 20),
  qhc10CopySnippet: qhc10Copy.slice(0, 120),
  qhc25HasLowerParen: /\(bao gồm/.test(qhc25Copy)
};
await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log('shot ok', errs.length ? `(${errs.length} console errors)` : '');