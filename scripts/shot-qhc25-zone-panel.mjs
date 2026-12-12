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
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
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

async function openQuyHoach(page) {
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click(); } catch { /* */ }
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
  });
  await page.waitForTimeout(500);
}

async function setLevel(page, level) {
  await page.evaluate(async (lv) => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = lv; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    try { await window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, level);
  await page.waitForFunction(
    (lv) => {
      const map = window.__maplibreProto?.map;
      if (!map) return false;
      if (lv !== 'qhc25') return document.body.dataset.level === lv;
      return !!map.getLayer('axis-qhc25-vision-fill') && !!map.getSource('axis-qhc25-vision');
    },
    level,
    { timeout: 120000 }
  ).catch(() => {});
  await page.waitForTimeout(3500);
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
  for (let i = 0; i < 30; i += 1) {
    const ready = await page.evaluate(() => !!(window.__maplibreAxes && window.__maplibreContext));
    if (ready) break;
    await page.waitForTimeout(1000);
  }
  await openQuyHoach(page);
  await setLevel(page, 'qhc25');
  await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[107.54, 16.44], [107.64, 16.50]], { padding: 48, animate: false });
  });
  await page.waitForTimeout(3500);
  const clickRes = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const api = window.__maplibreLots?.api;
    if (!map) return { ok: false, reason: 'no-map' };
    const layers = [
      'axis-qhc25-vision-fill',
      'axis-qhc25-vision-water',
      'axis-qhc25-vision-green'
    ].filter((id) => map.getLayer(id));
    const isUrban = (f) => {
      const p = f?.properties || {};
      return Number(p.f) === 13;
    };
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    for (let y = h * 0.15; y < h * 0.85; y += 22) {
      for (let x = w * 0.15; x < w * 0.85; x += 22) {
        const feats = map.queryRenderedFeatures([x, y], { layers });
        const feat = feats.find(isUrban);
        if (!feat) continue;
        if (api?.selectFeature) {
          api.clear?.();
          api.selectFeature?.(feat);
        } else {
          map.fire('click', {
            lngLat: map.unproject([x, y]),
            point: { x, y },
            originalEvent: { button: 0, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }
          });
        }
        return { ok: true, layer: feat.layer?.id, k: feat.properties?.k, f: feat.properties?.f };
      }
    }
    return { ok: false, reason: 'no-urban-f13', layers };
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