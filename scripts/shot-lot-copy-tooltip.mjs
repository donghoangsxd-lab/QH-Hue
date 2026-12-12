/**
 * Chụp tooltip «Đã trích xuất thông tin quy hoạch» sau khi bấm chép (MapLibre, app thật).
 * BASE_URL=https://…workers.dev node scripts/shot-lot-copy-tooltip.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs/screenshots/lot-copy-tooltip');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const require = createRequire(path.join(root, 'package.json'));

const PIN = { lat: 16.46664439, lng: 107.57386672 };
const BBOX = { west: 107.5732, south: 16.4661, east: 107.5745, north: 16.46715 };

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  return require('playwright-core');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].find((p) => p && fs.existsSync(p));
}

async function openQhpk(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    document.dispatchEvent(new CustomEvent('qh:axis-tab', { detail: { id: 'quyhoach', openPanel: true } }));
  });
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = 'qhpk'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const input = document.getElementById('layerSearch');
    if (input) {
      input.value = 'Kinh thành';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#projectList label, #projectList .project-row')];
    const hit = rows.find((el) => /kinh thành/i.test(el.textContent || ''));
    const chk = hit?.querySelector('input[type=checkbox]') || hit?.closest('label')?.querySelector('input[type=checkbox]');
    if (chk && !chk.checked) chk.click();
  });
  await page.waitForTimeout(6000);
}

async function selectLot(page) {
  await page.evaluate(({ bbox, pin }) => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[bbox.west, bbox.south], [bbox.east, bbox.north]], { padding: 48, animate: false, maxZoom: 17 });
    map?.setCenter?.([pin.lng, pin.lat]);
  }, { bbox: BBOX, pin: PIN });
  await page.waitForTimeout(4000);
  const box = await page.locator('#map').boundingBox();
  if (!box) return { ok: false, reason: 'no-map-box' };
  for (let dy = -40; dy <= 40; dy += 20) {
    for (let dx = -40; dx <= 40; dx += 20) {
      const pt = await page.evaluate(({ pin, dx, dy }) => {
        const p = window.__maplibreProto?.map?.project?.([pin.lng, pin.lat]);
        return p ? { x: p.x + dx, y: p.y + dy } : null;
      }, { pin: PIN, dx, dy });
      if (!pt) continue;
      await page.mouse.click(box.x + pt.x, box.y + pt.y);
      await page.waitForTimeout(900);
      const has = await page.locator('[data-lot-cite]').count();
      if (has) {
        return { ok: true, via: 'mouse', dx, dy };
      }
    }
  }
  return page.evaluate(({ pin }) => {
    const map = window.__maplibreProto?.map;
    const api = window.__maplibreLots?.api;
    if (!map || !api) return { ok: false, reason: 'no-api' };
    const pt = map.project([pin.lng, pin.lat]);
    const layers = (typeof api.layerIds === 'function' ? api.layerIds() : [])
      .filter((id) => map.getLayer(id));
    const feats = map.queryRenderedFeatures(pt, { layers }) || [];
    const top = feats[0];
    if (!top) return { ok: false, reason: 'no-feat', layers: layers.length };
    api.clear?.();
    api.selectFeature?.(top);
    return { ok: true, via: 'api', code: top.properties?.ky_hieu || top.properties?.lot || '' };
  }, { pin: PIN });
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
  await page.waitForFunction(
    () => !!(window.__maplibreProto?.map && window.__maplibreLots?.api),
    null,
    { timeout: 180000 }
  );
  await openQhpk(page);
  const sel = await selectLot(page);
  if (!sel.ok) throw new Error(`Không chọn được lô: ${JSON.stringify(sel)}`);
  await page.waitForSelector('[data-lot-cite]', { timeout: 60000 });
  const cite = page.locator('[data-lot-cite]').first();
  await cite.scrollIntoViewIfNeeded();
  await cite.click({ force: true });
  await page.waitForSelector('#ppCiteCopyTip.is-visible', { timeout: 10000 });
  await page.waitForTimeout(200);
  fs.mkdirSync(OUT, { recursive: true });
  const clip = await page.evaluate(() => {
    const host = document.getElementById('maplibreLotsPanel')
      || document.querySelector('#planInfoSlot .land-popup-card');
    const tip = document.getElementById('ppCiteCopyTip');
    const a = host?.getBoundingClientRect();
    const b = tip?.getBoundingClientRect();
    if (!a || !b) return null;
    const x = Math.max(0, Math.min(a.left, b.left) - 12);
    const y = Math.max(0, Math.min(a.top, b.top) - 12);
    const x2 = Math.min(window.innerWidth, Math.max(a.right, b.right) + 12);
    const y2 = Math.min(window.innerHeight, Math.max(a.bottom, b.bottom) + 12);
    return { x, y, width: x2 - x, height: y2 - y };
  });
  const outDesk = path.join(OUT, 'lot-copy-tooltip-desktop.png');
  if (clip) await page.screenshot({ path: outDesk, clip });
  else await page.locator('#planInfoSlot').screenshot({ path: outDesk });
  console.log('shot-lot-copy-tooltip ok', outDesk, sel);
} finally {
  await browser.close();
}