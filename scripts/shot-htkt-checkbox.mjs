/**
 * Playwright e2e: trục C (Hạ tầng kỹ thuật) tick/untick checkbox — LF & ML — Vỹ Dạ z16.
 *
 * Chạy: node scripts/shot-htkt-checkbox.mjs
 * Server: overlay static HTTP (worktree JS ưu tiên, main repo fallback cho data).
 *
 * Biến môi trường:
 *   PUBLIC_DIR        — thư mục public/ có code đã sửa (mặc định: ../public)
 *   PUBLIC_FALLBACK   — thư mục public/ fallback cho data files
 *
 * FAIL nếu:
 *   - Ảnh tick và untick trùng md5 (lớp không đổi khi bật/tắt)
 *   - ML feature count = 0 khi #chk_bound tick (overlay-admin-line không render)
 *
 * Ảnh lưu tại docs/screenshots/htkt-checkbox/ — cặp LF | ML cạnh nhau.
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// PRIMARY: code đã sửa (worktree hoặc main repo)
const PUBLIC_PRIMARY = process.env.PUBLIC_DIR
  ? process.env.PUBLIC_DIR
  : join(__dirname, '..', 'public');

// FALLBACK: main repo public/ cho data files (ward-boundary.json, icons, css...)
const PUBLIC_FALLBACK = process.env.PUBLIC_FALLBACK
  ? process.env.PUBLIC_FALLBACK
  : null;

const SHOTS_DIR = process.env.SHOTS_DIR
  ? process.env.SHOTS_DIR
  : join(__dirname, '..', 'docs', 'screenshots', 'htkt-checkbox');

// Port 8000 ∈ STATIC_DEV_PORTS → app tự route tới production API
const PORT = 8000;
const VY_DA_LAT = 16.4576;
const VY_DA_LNG = 107.595;
const ZOOM = 16;
const WAIT_MAP_MS = 15000;  // chờ bản đồ ổn định sau navigate
const WAIT_TILE_MS = 5000;  // chờ tile/data sau tick checkbox

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pmtiles': 'application/octet-stream',
  '.geojson': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

/** Overlay static server: PRIMARY trước, FALLBACK sau. */
function startServer() {
  return new Promise((resolve, reject) => {
    const srv = createServer((req, res) => {
      let p = req.url.split('?')[0].replace(/\.\./g, '');
      if (p === '/' || p === '') p = '/index.html';
      const ext = extname(p).toLowerCase();
      const ct = MIME[ext] || 'application/octet-stream';

      // Tìm file trong PRIMARY rồi FALLBACK
      const candidates = [PUBLIC_PRIMARY];
      if (PUBLIC_FALLBACK) candidates.push(PUBLIC_FALLBACK);

      for (const base of candidates) {
        const full = join(base, p);
        if (existsSync(full)) {
          res.setHeader('Content-Type', ct);
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Access-Control-Allow-Origin', '*');
          createReadStream(full).pipe(res);
          return;
        }
      }
      res.writeHead(404); res.end('Not found');
    });
    srv.on('error', reject);
    srv.listen(PORT, '127.0.0.1', () => resolve(srv));
  });
}

function md5(buf) {
  return createHash('md5').update(buf).digest('hex');
}

async function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

/** Chụp ảnh vào file, trả về md5. */
async function snap(page, outPath) {
  const buf = await page.screenshot({ type: 'png', fullPage: false });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, buf);
  return md5(buf);
}

/** Đặt view bản đồ về Vỹ Dạ z16 theo engine. */
async function flyToVyDa(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(([lat, lng, zoom]) => {
      const map = window.__maplibreProto?.map;
      if (map) map.flyTo({ center: [lng, lat], zoom, duration: 0 });
    }, [VY_DA_LAT, VY_DA_LNG, ZOOM]);
  } else {
    await page.evaluate(([lat, lng, zoom]) => {
      const lf = window.mapEngine?.map || window._lfMap || window.map;
      if (lf && lf.setView) lf.setView([lat, lng], zoom);
    }, [VY_DA_LAT, VY_DA_LNG, ZOOM]);
  }
  await wait(2000);
}

/** Đếm feature trên các layer MapLibre bằng queryRenderedFeatures. */
async function countMlFeatures(page, layerIds) {
  return page.evaluate((ids) => {
    const map = window.__maplibreProto?.map;
    if (!map) return 0;
    const canvas = map.getCanvas();
    const w = canvas?.width || 800;
    const h = canvas?.height || 600;
    const live = ids.filter(id => {
      try { return !!map.getLayer(id); } catch { return false; }
    });
    if (!live.length) return 0;
    try {
      return map.queryRenderedFeatures([[0, 0], [w, h]], { layers: live }).length;
    } catch { return 0; }
  }, layerIds);
}

/** Tick/untick một checkbox và chờ render. */
async function setCheck(page, selector, checked) {
  const found = await page.evaluate(({ sel, val }) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    if (el.checked !== val) {
      el.checked = val;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }, { sel: selector, val: checked });
  if (!found) console.warn(`    warn: không tìm thấy ${selector}`);
  await wait(WAIT_TILE_MS);
}

/** Kích hoạt trục C (hatang) và chờ panel. */
async function activateHatang(page) {
  await page.evaluate(() => {
    const btn = document.querySelector('[data-axis-dock="hatang"]');
    if (btn) btn.click();
  });
  await wait(3000);
}

/** Lấy selector CN scheme đầu tiên trong #browseNganh. */
async function firstCnSchemeSelector(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#browseNganh input[data-cn-scheme]:not([disabled])');
    if (!el) return null;
    return `input[data-cn-scheme="${CSS.escape(el.dataset.cnScheme)}"]`;
  });
}

/** Chạy test cho một engine (leaflet hoặc maplibre). */
async function runEngine(page, engine, failures) {
  const engineTag = engine === 'maplibre' ? 'ml' : 'lf';
  console.log(`\n=== Engine: ${engine.toUpperCase()} ===`);

  await activateHatang(page);

  const cnSel = await firstCnSchemeSelector(page);
  if (cnSel) console.log(`  CN scheme selector: ${cnSel}`);
  else console.log(`  CN scheme: không có (data chưa tải)`);

  /**
   * 3 checkbox kiểm tra:
   *   1. #chk_bound  — ranh phường/xã (overlay-admin-line, ML fail nếu count=0)
   *   2. CN scheme   — PMTiles (ML: countAxisFeatures; skip nếu không có)
   *   3. #chk_c11    — Trạm xe buýt (infra-ht-circle; ảnh diff; không fail count)
   */
  const checks = [
    { sel: '#chk_bound', name: 'chk_bound', layers: ['overlay-admin-line'], failOnCount: true },
    cnSel
      ? { sel: cnSel, name: 'cn_scheme', layers: null, useCnCount: true, failOnCount: false }
      : null,
    { sel: '#chk_c11', name: 'chk_c11', layers: ['infra-ht-circle', 'infra-ht-pending'], failOnCount: false },
  ].filter(Boolean);

  for (const cb of checks) {
    console.log(`  Checkbox: ${cb.name} (${cb.sel})`);

    // Đảm bảo unticked, chụp off
    await setCheck(page, cb.sel, false);
    await flyToVyDa(page, engine);
    const offPath = join(SHOTS_DIR, `${engineTag}-${cb.name}-off.png`);
    const md5Off = await snap(page, offPath);
    console.log(`    off: ${cb.name}-off.png [${md5Off}]`);

    // Tick, chụp on
    await setCheck(page, cb.sel, true);
    await flyToVyDa(page, engine);
    const onPath = join(SHOTS_DIR, `${engineTag}-${cb.name}-on.png`);
    const md5On = await snap(page, onPath);
    console.log(`    on:  ${cb.name}-on.png  [${md5On}]`);

    // So md5
    if (md5Off === md5On) {
      const msg = `FAIL [${engine}] ${cb.name}: ảnh tick/untick trùng md5 (${md5On})`;
      console.error(`  ✗ ${msg}`);
      failures.push(msg);
    } else {
      console.log(`    ✓ Ảnh khác nhau`);
    }

    // ML feature count (chỉ fail nếu failOnCount = true)
    if (engine === 'maplibre') {
      let featureCount = 0;
      if (cb.useCnCount) {
        featureCount = await page.evaluate(() =>
          window.__maplibreAxes?.countAxisFeatures?.('hatang')?.n ?? 0
        );
      } else if (cb.layers) {
        featureCount = await countMlFeatures(page, cb.layers);
      }
      const countLabel = featureCount === 0 ? '0 (data chưa tải hoặc layer ẩn)' : featureCount;
      console.log(`    ML feature count: ${countLabel}`);
      if (featureCount === 0 && cb.failOnCount) {
        const msg = `FAIL [maplibre] ${cb.name}: feature count = 0 khi tick`;
        console.error(`  ✗ ${msg}`);
        failures.push(msg);
      } else if (featureCount > 0) {
        console.log(`    ✓ Feature count ${featureCount} > 0`);
      }
    }

    // Untick để restore
    await setCheck(page, cb.sel, false);
  }
}

async function main() {
  mkdirSync(SHOTS_DIR, { recursive: true });
  console.log(`PUBLIC_PRIMARY: ${PUBLIC_PRIMARY}`);
  if (PUBLIC_FALLBACK) console.log(`PUBLIC_FALLBACK: ${PUBLIC_FALLBACK}`);
  console.log(`SHOTS dir: ${SHOTS_DIR}`);

  let srv;
  let browser;
  const failures = [];

  try {
    srv = await startServer();
    console.log(`Static server: http://localhost:${PORT}/`);

    // --disable-web-security: bỏ CORS block khi app gọi production API từ localhost:8000
    browser = await chromium.launch({
      headless: true,
      args: ['--disable-web-security', '--disable-features=IsolateOrigins,site-per-process'],
    });

    for (const engine of ['leaflet', 'maplibre']) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();

      page.on('pageerror', (err) => {
        if (!/ResizeObserver|loading chunk|ChunkLoadError/.test(err.message)) {
          console.warn(`[${engine}] page error: ${err.message.substring(0, 120)}`);
        }
      });

      const url = `http://localhost:${PORT}/?engine=${engine}`;
      console.log(`\nNavigating: ${url}`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

      // Chờ app init: đợi #layerMain có data-active hoặc map canvas xuất hiện
      try {
        await page.waitForSelector('#layerMain[data-active], #mapid .leaflet-pane, .maplibregl-canvas', {
          timeout: WAIT_MAP_MS
        });
        console.log(`  Map initialized`);
      } catch {
        console.warn(`  Timeout chờ map init — tiếp tục`);
      }
      await wait(3000);
      await flyToVyDa(page, engine);

      await runEngine(page, engine, failures);
      await ctx.close();
    }

  } finally {
    if (browser) await browser.close().catch(() => {});
    if (srv) srv.close();
  }

  // Tóm tắt ảnh
  console.log('\n--- Ảnh đã chụp ---');
  try {
    const { readdirSync } = await import('node:fs');
    readdirSync(SHOTS_DIR).sort().forEach(f => console.log(` ${f}`));
  } catch { /* */ }

  if (failures.length) {
    console.error('\n=== KẾT QUẢ: FAIL ===');
    failures.forEach(f => console.error(' -', f));
    process.exit(1);
  } else {
    console.log('\n=== KẾT QUẢ: PASS ===');
    console.log(`Ảnh lưu tại: ${SHOTS_DIR}`);
  }
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
