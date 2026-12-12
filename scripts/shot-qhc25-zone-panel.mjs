/**
 * Chụp thẻ lô QHC 1/25.000 có đoạn mô tả vùng (qhc-pop-desc).
 * BASE_URL=http://127.0.0.1:8792 node scripts/shot-qhc25-zone-panel.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs/screenshots/qhc25-zone-glossary');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8792';
const require = createRequire(path.join(root, 'package.json'));

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  return require('playwright-core');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].find((p) => fs.existsSync(p));
}

async function setLevel(page, level) {
  await page.evaluate(async (lv) => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = lv; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    try { await window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, level);
  await page.waitForTimeout(2500);
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  await setLevel(page, 'qhc25');
  await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[107.58, 16.45], [107.62, 16.48]], { padding: 48, animate: false });
  });
  await page.waitForTimeout(3500);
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
    for (let y = h * 0.3; y < h * 0.7; y += 40) {
      for (let x = w * 0.3; x < w * 0.7; x += 40) {
        const feats = map.queryRenderedFeatures([x, y], { layers });
        if (!feats.length) continue;
        map.fire('click', {
          lngLat: map.unproject([x, y]),
          point: { x, y },
          originalEvent: { button: 0, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }
        });
        return { ok: true, layer: feats[0].layer?.id, k: feats[0].properties?.k, f: feats[0].properties?.f };
      }
    }
    return { ok: false, reason: 'no-fill', layers };
  });
  if (!clickRes.ok) throw new Error(`Không click được vùng: ${JSON.stringify(clickRes)}`);
  await page.waitForFunction(
    () => (document.querySelector('#planInfoSlot .qhc-pop-desc')?.textContent?.length || 0) > 80,
    null,
    { timeout: 90000 }
  );
  const desc = await page.locator('#planInfoSlot .qhc-pop-desc').innerText();
  fs.mkdirSync(OUT, { recursive: true });
  const shot = path.join(OUT, 'panel-qhc25-urban-zone-maplibre.png');
  await page.locator('#planInfoSlot .land-popup-card, #planInfoSlot .qhc-popup').first().screenshot({ path: shot });
  fs.writeFileSync(path.join(OUT, 'probe-panel.json'), `${JSON.stringify({ clickRes, descLen: desc.length, desc }, null, 2)}\n`);
  console.log('shot-qhc25-zone-panel ok', shot, `descLen=${desc.length}`, clickRes);
} finally {
  await browser.close();
}