#!/usr/bin/env node
/**
 * CB-137: chụp LF/ML cùng khung trục A (đô thị).
 *   node scripts/maplibre-axis-a/shot-axis-a-urban.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/axisA-fix');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CITY_BOUNDS = [[15.995, 107.034], [16.743, 108.195]];
const HUE_BOUNDS = [[16.35, 107.45], [16.55, 107.70]];
/** Ven ranh trắng loại I (phía tây lõi / giáp Hương Trà), không zoom giữa thành nội. */
const HUE_EDGE = [[16.43, 107.44], [16.51, 107.52]];
const III_BOUNDS = [[16.15, 107.15], [16.65, 107.95]];
const PAD = { top: 48, bottom: 48, left: 300, right: 56 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open', 'right-collapsed');
    document.getElementById('btnCloseOverview')?.click();
    document.getElementById('dataLoadNotice')?.remove();
  });
}

async function waitEngine(page, engine) {
  await page.waitForFunction((eng) => {
    if (eng === 'maplibre') {
      return !!window.__maplibreProto?.map && window.__qhMapEngine === 'maplibre';
    }
    // window.map là #map (HTMLDivElement) — instance Leaflet chỉ từ mapEngine.js
    return window.__qhMapEngine === 'leaflet' && typeof window.L !== 'undefined';
  }, engine, { timeout: 180000 });
  // Chờ axes API (có thể bootSyncPending còn true nếu /api lỗi trên static server).
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes?.paintUrbanOnMap, null, {
      timeout: 120000
    }).catch(() => {});
    await page.waitForTimeout(2000);
  } else {
    // Không dùng waitForFunction(async) — một số bản Playwright không resolve Promise predicate.
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const ok = await page.evaluate(async () => {
        try {
          const { map } = await import('/js/mapEngine.js');
          return !!(map && typeof map.fitBounds === 'function');
        } catch {
          return false;
        }
      }).catch(() => false);
      if (ok) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(1500);
  }
}

async function openAxisA(page, engine, { clearPick = true } = {}) {
  await page.evaluate(async ({ eng, clearPick }) => {
    document.body.classList.remove('right-collapsed');
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hanhchinh', openPanel: true, keepCamera: true }
    }));
    await new Promise((r) => setTimeout(r, 600));
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = 'dothi';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-admin-tab="dothi"]')?.click();
    document.body.classList.add('dothi-browse');
    const urban = document.getElementById('chk_urban');
    if (urban) {
      urban.checked = true;
      urban.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // Bỏ chọn đô thị để khung ranh trắng loại I không bị lớp scope cyan che.
    if (clearPick) {
      try {
        const gp = await import('/js/generalPlanUi.js');
        gp.clearUrbanMapPick?.();
      } catch { /* */ }
      try { window.__maplibreAxes?.clearUrbanScope?.(); } catch { /* */ }
      document.querySelectorAll('#gpList .axis-area.active, #gpList [data-gp-pick].active').forEach((el) => {
        el.classList.remove('active', 'is-active');
      });
      document.getElementById('adminInfoCard')?.remove();
      document.querySelector('.admin-info-card, #adminPickCard, [data-admin-card]')?.remove();
    }
    if (eng === 'maplibre' && window.__maplibreAxes?.paintUrbanOnMap) {
      const map = window.__maplibreProto?.map;
      await window.__maplibreAxes.paintUrbanOnMap(map, 'ht');
      await window.__maplibreAxes.applyBaseBoundVisibility?.();
      if (clearPick) window.__maplibreAxes?.clearUrbanScope?.();
    }
  }, { eng: engine, clearPick });
  await page.waitForTimeout(1200);
}

async function fitSame(page, engine, bounds) {
  await page.evaluate(async ({ eng, bounds, PAD }) => {
    const sw = bounds[0];
    const ne = bounds[1];
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds(
        [[sw[1], sw[0]], [ne[1], ne[0]]],
        { padding: PAD, duration: 0, essential: true }
      );
      return;
    }
    const { map } = await import('/js/mapEngine.js');
    if (map?.fitBounds && typeof L !== 'undefined') {
      map.fitBounds(L.latLngBounds(bounds), {
        animate: false,
        paddingTopLeft: [PAD.left, PAD.top],
        paddingBottomRight: [PAD.right, PAD.bottom]
      });
    }
  }, { eng: engine, bounds, PAD });
}

async function waitIdle(page, engine) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1500);
    return;
  }
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 12000);
      const done = () => { clearTimeout(t); resolve(); };
      if (map.loaded() && !map.isMoving()) return done();
      map.once('idle', done);
    });
  });
  await page.waitForTimeout(400);
}

async function shot(page, file, clip) {
  const opts = { path: file, fullPage: false };
  if (clip) opts.clip = clip;
  await page.screenshot(opts);
}

async function withEngine(browser, engine, fn) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: UA,
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/?engine=${engine}&intro=0`, {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await prep(page);
  await waitEngine(page, engine);
  await openAxisA(page, engine);
  const out = await fn(page);
  await context.close();
  return out;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.PW_CHANNEL || 'chrome'
  });
  const report = { base: BASE, files: [] };

  try {
    const frames = [
      { name: 'province-urban', bounds: CITY_BOUNDS },
      { name: 'crop-sia-aloi', bounds: III_BOUNDS, clip: { x: 380, y: 160, width: 560, height: 460 } },
      { name: 'hue-z11', bounds: HUE_BOUNDS },
      { name: 'hue-edge-z13', bounds: HUE_EDGE }
    ];

    for (const frame of frames) {
      for (const engine of ['maplibre', 'leaflet']) {
        const file = path.join(OUT, `${frame.name}-${engine}.png`);
        await withEngine(browser, engine, async (page) => {
          await fitSame(page, engine, frame.bounds);
          await waitIdle(page, engine);
          // Ép lại trục A sau fit (boot đôi khi nhảy về B)
          await openAxisA(page, engine);
          await fitSame(page, engine, frame.bounds);
          await waitIdle(page, engine);
          await shot(page, file, frame.clip);
        });
        report.files.push(file);
      }
    }

    // Click list Sịa + map Phú Lộc
    for (const engine of ['maplibre', 'leaflet']) {
      await withEngine(browser, engine, async (page) => {
        await fitSame(page, engine, CITY_BOUNDS);
        await waitIdle(page, engine);
        await openAxisA(page, engine, { clearPick: false });
        await page.evaluate(() => {
          const btn = [...document.querySelectorAll('#gpList [data-gp-pick]')]
            .find((el) => el.dataset.gpPick === 'sia' || /S[iị]a/i.test(el.textContent || ''));
          btn?.click();
        });
        await page.waitForTimeout(1500);
        await waitIdle(page, engine);
        await shot(page, path.join(OUT, `click-list-sia-${engine}.png`));

        if (engine === 'maplibre') {
          await page.evaluate(async () => {
            const { selectAdminUrban } = await import('/js/adminMapPick.js');
            const { urbanStatusFeature } = await import('/js/urbanAreaLayer.js');
            const u = await urbanStatusFeature('phu-loc');
            if (u) selectAdminUrban(u);
          });
          await page.waitForTimeout(1500);
          await waitIdle(page, engine);
          await shot(page, path.join(OUT, 'click-map-phu-loc-maplibre.png'));
        }
      });
    }

    await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
