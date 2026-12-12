/** PORT=9001 node scripts/shot-gt25-final.mjs — GT25 proof shots, infra pins off. */
import { chromium } from 'playwright-core';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHROME = `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1255/chrome-win64/chrome.exe`;
const BASE = 'http://127.0.0.1:9001';
const OUT = path.join(__dirname, '..', 'docs', 'screenshots', 'gt25-followup');
const HUB = {
  sector: 'giao-thong', kind: 'quy-hoach', scheme: 'qhc-hue-2045',
  name: 'Công trình đầu mối giao thông',
  file: 'data/chuyen-nganh/qhc-do-thi-thua-thien-hue-1-25-000-99f3eaf1/giao-thong/quy-hoach/cong-trinh-dau-moi-giao-thong.geojson',
  id: 'gt25-gis-qhc-do-thi-thua-thien-hue-1-25-000-99f3eaf1-cong-trinh-dau-moi-giao-thong'
};

fs.mkdirSync(OUT, { recursive: true });

async function boot(page) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__maplibreAxes?.bootSyncPending === false, null, { timeout: 90000 });
  await page.evaluate(async (layer) => {
    const m = window.__maplibreProto?.map;
    window.__maplibreRoads?.setVisible?.(false);
    document.querySelector('[data-gt25-fold]')?.click();
    const gt = document.getElementById('chk_gt25');
    if (gt && !gt.checked) { gt.checked = true; gt.dispatchEvent(new Event('change', { bubbles: true })); }
    for (const k of ['roads', 'rails', 'hub']) {
      const el = document.querySelector(`[data-gt25-canvas="${k}"]`);
      if (el && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    for (const L of m.getStyle().layers) {
      if (L.id.startsWith('gt25-') || L.id.startsWith('qhc-roads-25')) continue;
      if (L.id.startsWith('infra-') || L.type === 'symbol' || L.type === 'circle') {
        try { m.setLayoutProperty(L.id, 'visibility', 'none'); } catch { /* */ }
      }
    }
    await window.__maplibreQhcRoads?.refreshGt25Roads?.();
    await window.__maplibreGt25Gis?.setLayer?.(layer, true);
  }, HUB);
  await page.waitForTimeout(3000);
}

async function go(page, lng, lat, z) {
  await page.evaluate(({ lng, lat, z }) => window.__maplibreProto.map.jumpTo({ center: [lng, lat], zoom: z }), { lng, lat, z });
  await page.waitForTimeout(4500);
}

async function snap(page, name, crop) {
  if (!crop) return page.screenshot({ path: path.join(OUT, name) });
  const vp = page.viewportSize();
  return page.screenshot({
    path: path.join(OUT, name),
    clip: { x: (vp.width - 520) / 2, y: (vp.height - 520) / 2, width: 520, height: 520 }
  });
}

const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await boot(page);
await go(page, 107.71275, 16.39872, 14); await snap(page, 'sanbay-z14.png'); await snap(page, 'crop-sanbay.png', true);
await go(page, 107.5778, 16.4565, 15); await snap(page, 'ga-z15.png'); await snap(page, 'crop-ga.png', true);
await go(page, 107.57973, 16.42488, 13); await snap(page, 'ql49-z13.png'); await snap(page, 'crop-ql49.png', true);
await go(page, 107.71275, 16.39872, 16); await snap(page, 'icon-sanbay-z16.png');
await browser.close();