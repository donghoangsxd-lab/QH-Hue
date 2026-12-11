#!/usr/bin/env node
/**
 * Chụp LF/ML cùng khung — GT25 clip + QHC10 tile + chọn lô Đại Nội + ranh QHPK.
 * Cùng bbox + padding; không dựa zoom số.
 *
 * node scripts/shot-gt25-clip.mjs
 * OUT=docs/screenshots/gt25-clip PORT=8787
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright-core'); }
  catch {
    try { return require('playwright'); }
    catch (e) { throw new Error(`Cần playwright-core hoặc playwright: ${e.message}`); }
  }
}
const { chromium } = loadPlaywright();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-clip');
const PORT = Number(process.env.PORT || 8787);
const BASE = (process.env.SHOT_BASE || process.env.BASE || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || (fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'))
    ? path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
    : undefined);

fs.mkdirSync(OUT, { recursive: true });
console.log('BASE', BASE, 'CHROME', CHROME || '(bundled)');

/** Kinh thành / Hương Sơ / Dương Nỗ — GT25. */
const GT25_BBOX = [107.54, 16.47, 107.60, 16.52];
/** Thuận Hóa / Vỹ Dạ cạnh sông — QHC10 seam. */
const QHC10_BBOX = [107.585, 16.465, 107.595, 16.472];
/** Đại Nội — chọn lô QHCT. */
const DAINOI = { lng: 107.578, lat: 16.469 };
/** Phú Vang / Hương Thủy — khung xa. */
const FAR_BBOX = [107.70, 16.40, 107.85, 16.52];
/** Toàn TP — ranh QHPK z12. */
const CITY_BBOX = [107.45, 16.35, 107.75, 16.55];

const PAD = { top: 40, bottom: 40, left: 40, right: 40 };

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    const btn = document.querySelector('#btnCloseIntro, .intro-close, [data-close-intro]');
    if (btn) btn.click();
    document.querySelectorAll('.intro-panel, #introPanel, .faq-panel.open').forEach((el) => {
      el.classList.remove('open');
      el.hidden = true;
      el.style.display = 'none';
    });
  }).catch(() => {});
}

async function waitMapIdle(page, ms = 12000) {
  await page.waitForFunction(() => {
    const eng = window.__qhMapEngine;
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      return !!(m && !m.isMoving?.() && m.loaded?.());
    }
    return !!(window.L && document.querySelector('#map'));
  }, { timeout: ms }).catch(() => {});
  await page.waitForTimeout(800);
}

async function fitBbox(page, bbox) {
  await page.evaluate(({ bbox: b, pad }) => {
    const eng = window.__qhMapEngine;
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m?.fitBounds) return;
      m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, duration: 0 });
      m.resize?.();
      return;
    }
    const map = window.map || window.__leafletMap;
    if (map?.fitBounds) {
      map.fitBounds([[b[1], b[0]], [b[3], b[2]]], { padding: [pad.top, pad.right] });
    }
  }, { bbox, pad: PAD });
  await waitMapIdle(page);
}

async function setLevel(page, level) {
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, level);
  await page.waitForTimeout(600);
}

async function enableGt25(page) {
  await page.evaluate(() => {
    const head = document.getElementById('chk_gt25');
    if (head && !head.checked) {
      head.checked = true;
      head.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelectorAll('[data-gt25-canvas]').forEach((el) => {
      if (!el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  });
  await page.waitForTimeout(1500);
}

async function countGt(page) {
  return page.evaluate(() => {
    const eng = window.__qhMapEngine;
    if (eng !== 'maplibre') return { eng, n: -1 };
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    const api = window.__maplibreQhcRoads;
    if (!m) return { eng, n: 0 };
    try {
      const layers = ['qhc-roads-25-stroke', 'qhc-roads-25-casing'].filter((id) => m.getLayer(id));
      const n = layers.length ? m.queryRenderedFeatures({ layers }).length : 0;
      return { eng, n, layers: layers.length, api: !!api };
    } catch (e) {
      return { eng, n: 0, err: String(e) };
    }
  });
}

async function shotPair(browser, name, setup) {
  const results = {};
  for (const engine of ['maplibre', 'leaflet']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const url = engine === 'leaflet'
      ? `${BASE}/?engine=leaflet`
      : `${BASE}/?engine=maplibre`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await closeIntro(page);
    await waitMapIdle(page, 20000);
    await setup(page, engine);
    await waitMapIdle(page);
    const file = path.join(OUT, `${name}-${engine}.png`);
    await page.screenshot({ path: file, fullPage: false });
    results[engine] = file;
    if (engine === 'maplibre' && name.includes('gt25')) {
      results.count = await countGt(page);
    }
    await page.close();
  }
  return results;
}

async function cropCenter(src, dest, size = 420) {
  // Dùng sharp nếu có; không thì copy full.
  try {
    const { default: sharp } = await import('sharp');
    const img = sharp(src);
    const meta = await img.metadata();
    const w = meta.width || 1440;
    const h = meta.height || 900;
    const left = Math.max(0, Math.floor((w - size) / 2));
    const top = Math.max(0, Math.floor((h - size) / 2));
    await img.extract({ left, top, width: Math.min(size, w), height: Math.min(size, h) }).toFile(dest);
  } catch {
    fs.copyFileSync(src, dest);
  }
}

const report = { at: new Date().toISOString(), base: BASE, shots: {} };

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME || undefined,
  args: ['--use-gl=angle']
});
try {
  report.shots.gt25z13 = await shotPair(browser, 'gt25-kinhthanh-z13', async (page) => {
    await setLevel(page, 'qhc25');
    await enableGt25(page);
    await fitBbox(page, GT25_BBOX);
  });

  report.shots.gt25z15 = await shotPair(browser, 'gt25-kinhthanh-z15', async (page) => {
    await setLevel(page, 'qhc25');
    await enableGt25(page);
    // Cùng bbox hẹp hơn ≈ z15
    await fitBbox(page, [107.555, 16.48, 107.575, 16.495]);
  });

  report.shots.gt25far = await shotPair(browser, 'gt25-phuvang', async (page) => {
    await setLevel(page, 'qhc25');
    await enableGt25(page);
    await fitBbox(page, FAR_BBOX);
  });

  report.shots.qhc10z16 = await shotPair(browser, 'qhc10-thuhoa-z16', async (page) => {
    await setLevel(page, 'qhc10');
    await page.evaluate(() => {
      const c = document.getElementById('chk_qhc10') || document.querySelector('[data-level="qhc10"]');
      // bật mọi đồ án QHC10 qua axis all nếu có
      document.getElementById('btnAxisAll')?.click();
    });
    await fitBbox(page, QHC10_BBOX);
  });

  report.shots.qhc10z17 = await shotPair(browser, 'qhc10-thuhoa-z17', async (page) => {
    await setLevel(page, 'qhc10');
    await fitBbox(page, [107.588, 16.466, 107.592, 16.470]);
  });

  async function enableQhpkRanh(page) {
    // Đợi axes boot — setLevel sớm bị initMapLevel ghi đè về qhc25.
    await page.waitForFunction(
      () => !!(window.__maplibreAxes?.applyLevelToGl || window.__qhMapEngine === 'leaflet'),
      { timeout: 60000 }
    ).catch(() => {});
    await page.evaluate(async () => {
      document.querySelector('[data-main-tab="quyhoach"]')?.click();
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.hidden = false;
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
      try {
        await window.__maplibreAxes?.ensureQhpkCatalogRanh?.(true, {
          map: window.__maplibreProto?.map || window.__maplibreMap,
          paintInfo: () => window.__maplibreProto?.paintInfo || window.__maplibrePaintInfo
        });
      } catch { /* */ }
    });
    await page.waitForTimeout(2000);
  }

  report.shots.qhpkCity = await shotPair(browser, 'qhpk-ranh-city', async (page) => {
    await enableQhpkRanh(page);
    await fitBbox(page, CITY_BBOX);
  });

  report.shots.qhpkKinh = await shotPair(browser, 'qhpk-ranh-kinhthanh', async (page) => {
    await enableQhpkRanh(page);
    await fitBbox(page, GT25_BBOX);
  });

  report.shots.dainoi = await shotPair(browser, 'qhct-dainoi-select', async (page, engine) => {
    await setLevel(page, 'qhct');
    await fitBbox(page, [107.574, 16.466, 107.582, 16.472]);
    await page.waitForTimeout(1000);
    if (engine === 'maplibre') {
      await page.evaluate(({ lng, lat }) => {
        const m = window.__maplibreProto?.map || window.__maplibreMap;
        if (!m) return;
        const pt = m.project([lng, lat]);
        m.fire('click', { lngLat: { lng, lat }, point: pt, originalEvent: { shiftKey: false } });
      }, DAINOI);
      await page.waitForTimeout(800);
    }
  });
} finally {
  await browser.close();
}

// Crops
for (const [key, pair] of Object.entries(report.shots)) {
  if (!pair?.maplibre) continue;
  const crop = path.join(OUT, `${key}-ml-crop.png`);
  await cropCenter(pair.maplibre, crop);
  pair.crop = crop;
}

fs.writeFileSync(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
