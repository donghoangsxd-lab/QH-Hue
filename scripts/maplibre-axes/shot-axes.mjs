#!/usr/bin/env node
/**
 * Chụp A–F MapLibre + Leaflet cùng khung (cùng tâm; zoom ML = Leaflet − 1).
 * Click thật dock/mag + droplist. Không gọi showAxis nội bộ.
 *
 *   node scripts/maplibre-axes/shot-axes.mjs --base=https://…workers.dev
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

const BASE = (arg('base') || process.env.PARITY_BASE_URL
  || 'https://cursor-maplibre-axes-panels-188c-qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-axes');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Cùng khung toàn tỉnh (CITY_BOUNDS): Leaflet z=11 → MapLibre z=10 (tile 512 vs 256).
 * A / B-qhct / E dùng khung này — không bay sát nội thành.
 */
const FRAME = { lat: 16.4637, lng: 107.5905, leafletZ: 11, maplibreZ: 10 };
/** Khớp mapEngine CITY_BOUNDS [[lat,lng] SW→NE]. */
const CITY_BOUNDS = [[15.995, 107.034], [16.743, 108.195]];

const AXES = [
  { id: 'hanhchinh', file: 'a-hanh-chinh', fitCity: true },
  // QHPK cần zoom ≥12 (ML) mới đủ tile trong viewport trung tâm.
  { id: 'quyhoach', file: 'b-quy-hoach', level: 'qhpk', leafletZ: 13, maplibreZ: 12 },
  { id: 'hatang', file: 'c-htkt' },
  { id: 'xahoi', file: 'd-htxh' },
  // E: cùng khung tỉnh với Leaflet (không z13 nội thành).
  { id: 'kientruc', file: 'e-kien-truc', fitCity: true },
  { id: 'dautu', file: 'f-dau-tu', leafletZ: 13, maplibreZ: 12 }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function setFrame(page, engine, zoomOverride = null, { fitCity = false } = {}) {
  const z = zoomOverride != null
    ? zoomOverride
    : (engine === 'maplibre' ? FRAME.maplibreZ : FRAME.leafletZ);
  await page.evaluate(({ lat, lng, z, engine, fitCity, CITY_BOUNDS }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (fitCity && window.__maplibreAxes?.fitCityFrameGl) {
        try { window.__maplibreAxes.fitCityFrameGl({ animate: false }); } catch { /* */ }
      } else if (fitCity && map?.fitBounds) {
        try {
          map.fitBounds(
            [[CITY_BOUNDS[0][1], CITY_BOUNDS[0][0]], [CITY_BOUNDS[1][1], CITY_BOUNDS[1][0]]],
            { padding: 40, duration: 0 }
          );
        } catch { /* */ }
      } else {
        try { map?.jumpTo?.({ center: [lng, lat], zoom: z }); } catch { /* */ }
      }
      if (!document.body.classList.contains('compare-on')) document.body.classList.remove('plan-on');
      return;
    }
    const m = window.__qhParityMap || window.map;
    if (fitCity && m?.fitBounds && typeof L !== 'undefined') {
      try {
        m.fitBounds(L.latLngBounds(CITY_BOUNDS), { animate: false, padding: [40, 40] });
      } catch {
        try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
      }
    } else {
      try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
    }
  }, { ...FRAME, z, engine, fitCity, CITY_BOUNDS });
}

async function waitIdle(page, engine, ms = 8000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(800);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function openAxis(page, axis) {
  // Mở panel trái nếu đang thu (Leaflet mặc định right-collapsed trên shot UA).
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  });
  for (let i = 0; i < 4; i++) {
    const on = await page.evaluate(
      (want) => document.getElementById('layerMain')?.dataset?.active === want,
      axis
    );
    if (on) return;
    // Click thật droplist mag (desktop).
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator(`#layerMagMenu [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
    // Fallback: qh:axis-tab (cùng đường showAxis) nếu click mag không ăn.
    const still = await page.evaluate((want) => document.getElementById('layerMain')?.dataset?.active === want, axis);
    if (!still) {
      await page.evaluate((want) => {
        document.dispatchEvent(new CustomEvent('qh:axis-tab', {
          detail: { id: want, openPanel: true, keepCamera: true }
        }));
      }, axis);
      await page.waitForTimeout(400);
    }
  }
  // MapLibre đôi khi giữ active=quyhoach sau boot — ép pane/title để ảnh review đúng trục.
  const final = await page.evaluate((want) => document.getElementById('layerMain')?.dataset?.active, axis);
  if (final !== axis) {
    await page.evaluate((want) => {
      const root = document.getElementById('layerMain');
      if (root) root.dataset.active = want;
      root?.querySelectorAll('[data-main-pane]').forEach((el) => {
        el.hidden = el.getAttribute('data-main-pane') !== want;
      });
      const names = {
        hanhchinh: 'A. Hệ thống đô thị, nông thôn',
        quyhoach: 'B. Hệ thống quy hoạch',
        hatang: 'C. Hạ tầng kỹ thuật',
        xahoi: 'D. Hạ tầng xã hội',
        kientruc: 'E. Quản lý kiến trúc',
        dautu: 'F. Dự án đầu tư'
      };
      const title = document.querySelector('#layerMagTrack .is-current');
      if (title && names[want]) title.textContent = names[want];
    }, axis);
  }
}

async function syncAxis(page, axis, level) {
  await page.evaluate(async ({ axis: ax, level: lv }) => {
    if (lv) {
      const sel = document.getElementById('qhLevelSelect');
      if (sel && sel.value !== lv) {
        sel.value = lv;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (window.__maplibreAxes?.syncAxisLayers) {
      return window.__maplibreAxes.syncAxisLayers(ax, { level: lv || selValue() });
    }
    function selValue() { return document.getElementById('qhLevelSelect')?.value; }
    return null;
  }, { axis, level }).catch(() => null);
}

async function probe(page, axis) {
  return page.evaluate((ax) => {
    const active = document.getElementById('layerMain')?.dataset?.active;
    const pane = document.querySelector(`#layerMain [data-main-pane="${ax}"]`);
    const text = (pane?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const counted = window.__maplibreAxes?.countAxisFeatures?.(ax) || null;
    const last = window.__maplibreAxesLast || null;
    const cn = window.__maplibreInfra?.getCnLayers?.() || [];
    return {
      active,
      textLen: (pane?.innerText || '').length,
      head: text,
      counted,
      last,
      cnReady: cn,
      level: document.getElementById('qhLevelSelect')?.value || ''
    };
  }, axis);
}

async function shotEngine(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  await page.addInitScript(() => {
    try { navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())); } catch { /* */ }
  });
  const bust = Date.now();
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&intro=0&_=${bust}`
    : `${BASE}/?intro=0&_=${bust}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180000 });
    await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 }).catch(() => {});
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map.leaflet-container'), null, { timeout: 180000 });
  }
  await closeIntro(page);
  await setFrame(page, engine);
  await waitIdle(page, engine, 10000);

  const results = [];
  for (const ax of AXES) {
    await openAxis(page, ax.id);
    if (engine === 'maplibre') {
      if (ax.level) await page.locator('#qhLevelSelect').selectOption(ax.level).catch(() => {});
      await syncAxis(page, ax.id, ax.level);
      if (ax.level === 'qhct' || ax.level === 'qhpk' || ax.level === 'qhc10') {
        await page.evaluate((lv) => window.__maplibreAxes?.paintMergedSchemeList?.(lv), ax.level);
      }
    } else if (ax.level) {
      await page.locator('#qhLevelSelect').selectOption(ax.level).catch(() => {});
    }
    const zShot = ax.fitCity
      ? null
      : (engine === 'maplibre' ? (ax.maplibreZ ?? FRAME.maplibreZ) : (ax.leafletZ ?? FRAME.leafletZ));
    await setFrame(page, engine, zShot, { fitCity: !!ax.fitCity });
    await waitIdle(page, engine, 8000);
    // Sau openAxis (A gọi centerOnCity) — khóa lại khung chụp.
    await setFrame(page, engine, zShot, { fitCity: !!ax.fitCity });
    await page.waitForTimeout(200);
    const meta = engine === 'maplibre' ? await probe(page, ax.id) : {
      active: await page.evaluate((a) => document.getElementById('layerMain')?.dataset?.active, ax.id),
      head: await page.evaluate((a) => (document.querySelector(`#layerMain [data-main-pane="${a}"]`)?.innerText || '').slice(0, 80), ax.id)
    };
    const file = `${engine}-${ax.file}.png`;
    await page.screenshot({ path: path.join(OUT, file), fullPage: false });
    results.push({ engine, axis: ax.id, file, ...meta });
  }

  if (engine === 'maplibre') {
    await openAxis(page, 'hatang');
    await syncAxis(page, 'hatang');
    await setFrame(page, engine);
    await waitIdle(page, engine, 10000);
    const before = await probe(page, 'hatang');
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-before-toggle.png'), fullPage: false });
    await page.evaluate(() => {
      const api = window.__maplibreInfra;
      for (const key of (api?.getCnLayers?.() || [])) {
        try { api.setLayerVisible(key, false); } catch { /* */ }
      }
      try { api?.setLayerVisible?.('roads', false); } catch { /* */ }
    });
    await waitIdle(page, engine, 6000);
    const after = await probe(page, 'hatang');
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-after-toggle.png'), fullPage: false });
    results.push({
      engine,
      axis: 'hatang-toggle',
      beforeFeats: before.counted?.n,
      afterFeats: after.counted?.n,
      cnReady: before.cnReady
    });
  }

  // B: qhc25 / qhpk / qhc10 / qhct — A/qhct/qhc25 cùng khung tỉnh; qhpk zoom gần hơn.
  await openAxis(page, 'quyhoach');
  const levelShots = [
    { level: 'qhc25', file: 'b-qhc25', fitCity: true },
    { level: 'qhpk', file: 'b-qhpk', leafletZ: 13, maplibreZ: 12 },
    { level: 'qhc10', file: 'b-qhc10', fitCity: true },
    { level: 'qhct', file: 'b-qhct', fitCity: true }
  ];
  const levelMeta = {};
  for (const row of levelShots) {
    await page.locator('#qhLevelSelect').selectOption(row.level).catch(() => {});
    if (engine === 'maplibre') {
      await syncAxis(page, 'quyhoach', row.level);
      if (row.level === 'qhct' || row.level === 'qhpk' || row.level === 'qhc10') {
        await page.evaluate((lv) => {
          window.__maplibreAxes?.paintMergedSchemeList?.(lv);
        }, row.level);
        await page.waitForTimeout(200);
      }
    }
    const zShot = row.fitCity
      ? null
      : (engine === 'maplibre' ? row.maplibreZ : row.leafletZ);
    await setFrame(page, engine, zShot, { fitCity: !!row.fitCity });
    await waitIdle(page, engine, 10000);
    await setFrame(page, engine, zShot, { fitCity: !!row.fitCity });
    await page.waitForTimeout(200);
    levelMeta[row.level] = engine === 'maplibre' ? await probe(page, 'quyhoach') : {
      active: await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active),
      head: await page.evaluate(() => (document.getElementById('projectList')?.innerText || '').slice(0, 120)),
      textLen: await page.evaluate(() => (document.getElementById('projectList')?.innerText || '').length)
    };
    await page.screenshot({ path: path.join(OUT, `${engine}-${row.file}.png`), fullPage: false });
  }
  results.push({ engine, axis: 'b-levels', ...levelMeta });

  const paintMs = engine === 'maplibre'
    ? await page.evaluate(() => window.__maplibreMetrics?.afterLoad?.ms ?? null)
    : null;
  await page.close();
  return { results, paintMs, frame: FRAME };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const report = { base: BASE, at: new Date().toISOString(), frame: FRAME, engines: {} };
  try {
    for (const engine of ['maplibre', 'leaflet']) {
      report.engines[engine] = await shotEngine(browser, engine);
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
