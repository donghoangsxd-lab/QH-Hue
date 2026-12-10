#!/usr/bin/env node
/**
 * Đo phủ raster DOM: số ô ready/live, khe giữa ô kề, lệch project.
 *   node scripts/maplibre-qhc-raster/probe-raster-coverage.mjs --base=http://127.0.0.1:8791
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(path.join(root, 'package.json'));
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8791').slice(7);
const TAG = (process.argv.find((a) => a.startsWith('--tag=')) || '--tag=pr').slice(5);
const OUT = path.join(root, 'docs/screenshots/maplibre-qhc-raster-anchor');

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = require('playwright-core');
  const browser = await pw.chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${BASE}/?engine=maplibre&ll=16.465,107.585,14`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreQhcRaster, null, {
    timeout: 45000
  });
  await page.evaluate(() => { try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ } });
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    document.querySelectorAll('[data-qhc25-fold], .cn-fold').forEach((b) => {
      try {
        if (b.getAttribute('aria-expanded') !== 'true') b.click();
      } catch { /* */ }
    });
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const el = document.getElementById('chk_qhcRaster_bando_dh_ptkh_kvtdt_1_25n');
    if (el && !el.checked) {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreQhcRaster?.syncFromPanel?.();
  });
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[107.575, 16.458], [107.595, 16.472]], {
      padding: 48, duration: 0, bearing: 0, pitch: 0
    });
    await new Promise((r) => {
      const t = setTimeout(r, 8000);
      map?.once?.('idle', () => { clearTimeout(t); r(); });
    });
    try { await window.__maplibreQhcRaster?.waitTiles?.(20000); } catch { /* */ }
  });

  const stats = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const imgs = [...document.querySelectorAll('#qhcDomRaster img')];
    const ready = imgs.filter((i) => i.dataset.ready === '1' && i.style.visibility !== 'hidden');
    const pending = window.__maplibreQhcRaster?.pendingCount?.() ?? null;
    const apiReady = window.__maplibreQhcRaster?.readyCount?.() ?? null;

    // Khe giữa ô kề cùng hàng (cùng ty).
    const parsed = [];
    for (const img of ready) {
      const key = img.dataset.key || '';
      const [z, x, y] = key.split('/').map(Number);
      const tr = img.style.transform || '';
      let px = 0;
      let py = 0;
      let sx = 1;
      let sy = 1;
      const m = tr.match(/translate\(([-0-9.]+)px,\s*([-0-9.]+)px\)\s*scale\(([-0-9.]+)(?:,\s*([-0-9.]+))?\)/);
      if (m) {
        px = Number(m[1]);
        py = Number(m[2]);
        sx = Number(m[3]);
        sy = m[4] != null ? Number(m[4]) : sx;
      }
      parsed.push({
        key, z, x, y, px, py, sx, sy,
        right: px + 256 * sx,
        bottom: py + 256 * sy
      });
    }
    let maxGap = 0;
    let gapSamples = 0;
    for (const a of parsed) {
      const right = parsed.find((b) => b.z === a.z && b.y === a.y && b.x === a.x + 1);
      if (!right) continue;
      const gap = right.px - a.right;
      maxGap = Math.max(maxGap, Math.abs(gap));
      gapSamples += 1;
    }

    // Lệch NW vs project
    let maxAbs = 0;
    for (const a of parsed.slice(0, 20)) {
      const scale = 2 ** a.z;
      const lng = (a.x / scale) * 360 - 180;
      const nn = Math.PI - (2 * Math.PI * a.y) / scale;
      const lat = (180 / Math.PI) * Math.atan(Math.sinh(nn));
      const p = map.project([lng, lat]);
      maxAbs = Math.max(maxAbs, Math.hypot(a.px - p.x, a.py - p.y));
    }

    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    return {
      live: imgs.length,
      ready: ready.length,
      pending,
      apiReady,
      maxGapPx: maxGap,
      gapSamples,
      maxAbsPx: maxAbs,
      viewport: { w, h },
      zoom: map.getZoom()
    };
  });

  await page.locator('#map').screenshot({ path: path.join(OUT, `coverage-${TAG}-close.png`) });
  await page.locator('#map').screenshot({
    path: path.join(OUT, `coverage-${TAG}-close-crop.png`),
    clip: { x: 440, y: 220, width: 400, height: 320 }
  });

  const report = { tag: TAG, at: new Date().toISOString(), stats };
  await writeFile(path.join(OUT, `coverage-${TAG}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  const ok = stats.ready >= 12 && stats.maxGapPx < 2 && stats.maxAbsPx < 1.5;
  process.exit(ok ? 0 : 2);
}

main().catch((e) => { console.error(e); process.exit(1); });
