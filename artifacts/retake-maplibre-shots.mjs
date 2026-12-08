/**
 * Chỉ chụp lại ảnh MapLibre (không soak) — sau khi sửa symbology/planMap.
 * node artifacts/retake-maplibre-shots.mjs [base]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const chrome = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const outDir = path.resolve('docs/screenshots/maplibre-step5');
fs.mkdirSync(outDir, { recursive: true });

const LL = {
  z14: '16.4625,107.5865,14',
  z17: '16.4625,107.5865,17'
};

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitReady(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await closeIntro(page);
  await page.waitForFunction(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return false;
    return ['plan-qhc_10000', 'plan-qhpk_2000', 'plan-qhct_500']
      .some((id) => {
        try { return map.getSource(id) && map.isSourceLoaded(id); } catch { return false; }
      });
  }, null, { timeout: 120000 }).catch(() => {});
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    const paint = window.__maplibreProto.paintInfo;
    for (let i = 0; i < 12; i += 1) {
      try { paint?.resync?.(); } catch { /* */ }
      await new Promise((r) => {
        map.once('idle', r);
        setTimeout(r, 2500);
      });
      const n = window.__maplibreSymbology?.total || 0;
      if (n > 80) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  });
}

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z14}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await waitReady(page);
const mode = await page.evaluate(() => window.__maplibreProto?.mode);
const sym = await page.evaluate(() => window.__maplibreSymbology);
console.log('mode', mode, 'symbology', sym);
await page.screenshot({ path: path.join(outDir, 'maplibre-z14-solid.png'), fullPage: false });

await page.goto(`${base}/?engine=maplibre&parity=1&ll=${LL.z17}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await waitReady(page);
await page.screenshot({ path: path.join(outDir, 'maplibre-z17-pattern.png'), fullPage: false });

await page.evaluate(() => {
  document.body.classList.remove('right-collapsed');
  document.getElementById('btnDockLegend')?.click();
  document.querySelector('#layerMain [data-main-tab="quyhoach"]')?.click();
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(outDir, 'maplibre-legend.png'), fullPage: false });

await page.evaluate(() => document.getElementById('btnToggleCompare')?.click());
await page.waitForFunction(() => !!window.__maplibreProto?.planMap, null, { timeout: 45000 });
await page.evaluate(async () => {
  const st = window.__maplibreProto;
  for (let i = 0; i < 6; i += 1) {
    try { st.paintInfo?.resync?.(); } catch { /* */ }
    try { st.planPaintInfo?.resync?.(); } catch { /* */ }
    await new Promise((r) => {
      st.planMap.once('idle', r);
      setTimeout(r, 2500);
    });
    const n = (st.planMap.getStyle()?.layers || [])
      .filter((l) => String(l.id).startsWith('plan-')).length;
    if (n > 13) break;
  }
});
await page.waitForTimeout(1500);
const planN = await page.evaluate(() => {
  const pm = window.__maplibreProto?.planMap;
  return (pm?.getStyle()?.layers || []).filter((l) => String(l.id).startsWith('plan-')).length;
});
console.log('planMap layers', planN);
await page.screenshot({ path: path.join(outDir, 'maplibre-split.png'), fullPage: false });

await browser.close();
console.log('retake →', outDir);
