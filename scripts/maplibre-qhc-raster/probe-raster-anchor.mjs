#!/usr/bin/env node
/**
 * Đo lệch pixel giữa transform ô DOM và map.project(NW) khi nghỉ + giữa lúc kéo.
 *   node scripts/maplibre-qhc-raster/probe-raster-anchor.mjs --base=http://127.0.0.1:8790
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8790').slice(7);
const OUT = path.join(root, 'docs/screenshots/maplibre-qhc-raster-anchor');

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreQhcRaster, null, { timeout: 45000 });
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  });
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = 'qhc25'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    document.querySelectorAll('[data-qhc25-fold], .cn-fold').forEach((b) => {
      try { if (b.getAttribute('aria-expanded') !== 'true') b.click(); } catch { /* */ }
    });
  });
  await page.waitForTimeout(500);
  const layerId = 'bando_dh_ptkh_kvtdt_1_25n';
  await page.evaluate((id) => {
    const el = document.getElementById(`chk_qhcRaster_${id}`);
    if (el && !el.checked) {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreQhcRaster?.syncFromPanel?.();
  }, layerId);
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[107.565, 16.450], [107.605, 16.480]], { padding: 48, duration: 0, bearing: 0, pitch: 0 });
    await new Promise((r) => {
      const t = setTimeout(r, 6000);
      map?.once?.('idle', () => { clearTimeout(t); r(); });
    });
    try { await window.__maplibreQhcRaster?.waitTiles?.(10000); } catch { /* */ }
  });

  const sampleErr = async (label) => page.evaluate((lab) => {
    const map = window.__maplibreProto?.map;
    const imgs = [...document.querySelectorAll('#qhcDomRaster img[data-ready="1"]')];
    const rows = [];
    for (const img of imgs.slice(0, 12)) {
      const key = img.dataset.key || '';
      const parts = key.split('/');
      if (parts.length !== 3) continue;
      const z = Number(parts[0]);
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      // World-wrap: tìm tx gần viewport.
      const n = 2 ** z;
      const c = map.getCenter();
      const approx = ((c.lng + 180) / 360) * n;
      let tx = x;
      while (tx < approx - n / 2) tx += n;
      while (tx > approx + n / 2) tx -= n;
      const scale = 2 ** z;
      const lng = (tx / scale) * 360 - 180;
      const nn = Math.PI - (2 * Math.PI * y) / scale;
      const lat = (180 / Math.PI) * Math.atan(Math.sinh(nn));
      const p = map.project([lng, lat]);
      const tr = img.style.transform || '';
      let px = 0;
      let py = 0;
      const m = tr.match(/translate\(([-0-9.]+)px,\s*([-0-9.]+)px\)/);
      if (m) { px = Number(m[1]); py = Number(m[2]); }
      else {
        const m3 = tr.match(/matrix3d\(([^)]+)\)/);
        if (m3) {
          const a = m3[1].split(',').map(Number);
          px = a[12]; py = a[13];
        }
      }
      // Scale lấy từ project — chỉ so lệch góc NW (translate).
      rows.push({
        key, dx: px - p.x, dy: py - p.y,
        abs: Math.hypot(px - p.x, py - p.y)
      });
    }
    const maxAbs = rows.reduce((a, r) => Math.max(a, r.abs), 0);
    return { label: lab, n: rows.length, maxAbs, sample: rows.slice(0, 4) };
  }, label);

  const atRest = await sampleErr('rest');
  const box = await page.locator('#map').boundingBox();
  const x0 = box.x + box.width * 0.55;
  const y0 = box.y + box.height * 0.5;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  const mid = [];
  for (let i = 1; i <= 5; i += 1) {
    await page.mouse.move(x0 - i * 35, y0, { steps: 3 });
    mid.push(await sampleErr(`drag-${i}`));
  }
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await sampleErr('after');

  // Chụp mid-drag thêm
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 - 90, y0, { steps: 8 });
  await page.locator('#map').screenshot({ path: path.join(OUT, 'maplibre-probe-mid-drag.png') });
  await page.mouse.up();
  await page.locator('#map').screenshot({ path: path.join(OUT, 'maplibre-probe-rest.png') });

  const report = { atRest, mid, after, maxDuringDrag: Math.max(0, ...mid.map((m) => m.maxAbs || 0)) };
  await writeFile(path.join(OUT, 'probe-anchor.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  const ok = (atRest.maxAbs || 0) < 1.5 && report.maxDuringDrag < 1.5;
  process.exit(ok ? 0 : 2);
}

main().catch((e) => { console.error(e); process.exit(1); });
