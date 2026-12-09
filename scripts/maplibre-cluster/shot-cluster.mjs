#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre pie cụm trục D.
 * MapLibre zoom = Leaflet − 1; đóng Giới thiệu; crop phóng to.
 *
 *   node scripts/maplibre-cluster/shot-cluster.mjs --base=http://127.0.0.1:8795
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

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8795').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-cluster');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const FRAMES = [
  { name: 'city-pie', lat: 16.4637, lng: 107.5905, leafletZ: 10, maplibreZ: 9, expectMode: 'pie' },
  { name: 'ward-pie', lat: 16.4637, lng: 107.5905, leafletZ: 12, maplibreZ: 11, expectMode: 'pie' },
  { name: 'icons', lat: 16.4637, lng: 107.5905, leafletZ: 16, maplibreZ: 15, expectMode: 'icon' }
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

async function openXahoi(page, engine) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  });
  for (let i = 0; i < 5; i++) {
    const on = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active === 'xahoi');
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator('#layerMagMenu [data-mag-go="xahoi"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'xahoi', openPanel: true, keepCamera: true }
      }));
    });
    await page.waitForTimeout(400);
  }
  await page.evaluate((engine) => {
    for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
      const el = document.getElementById(`chk_${k}`);
      if (el && !el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (engine === 'maplibre') {
      try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
      try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
    }
  }, engine);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      try { await window.__maplibreAxes?.syncAxisLayers?.('xahoi'); } catch { /* */ }
    });
    // Poll sync (tránh waitForFunction async bị resolve sớm).
    for (let i = 0; i < 45; i++) {
      const n = await page.evaluate(async () => {
        try {
          const { state } = await import('./js/state.js');
          return (state.rawDataList || []).length;
        } catch { return 0; }
      });
      if (n > 100) break;
      await page.waitForTimeout(1000);
    }
    await page.evaluate(async () => {
      const { state } = await import('./js/state.js');
      const list = state.rawDataList || [];
      if (list.length) {
        window.__maplibreInfra?.setHtPoints?.(list);
        window.__maplibreHtPie?.setPoints?.(list);
      }
      window.__maplibreAxes?.applyHtPointFilter?.();
      window.__maplibreHtPie?.refresh?.();
    }).catch(() => {});
    await page.waitForTimeout(1200);
  } else {
    // Preview :8795 không thuộc STATIC_DEV_PORTS → /api/gee 404.
    // Luôn nạp lại production + touch-groups (giống app.js / loadInfraForGl) để số pie khớp MapLibre.
    await page.evaluate(async () => {
      try {
        const { state, bumpDataVersion } = await import('./js/state.js');
        const me = await import('./js/mapEngine.js');
        const { applyTouchGroups, setTouchAlias } = await import('./js/touchGroups.js');
        let res = await fetch('/api/gee').catch(() => null);
        if (!res?.ok) res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee');
        if (!res?.ok) throw new Error(`gee ${res?.status}`);
        const data = await res.json();
        let raw = data.rawDataList || [];
        let plan = data.planDataList || [];
        let groups = [];
        try {
          const gRes = await fetch('data/infra-touch-groups.json');
          if (gRes.ok) {
            const gData = await gRes.json();
            groups = Array.isArray(gData.groups) ? gData.groups : [];
          }
        } catch { /* */ }
        setTouchAlias(groups);
        raw = applyTouchGroups(raw, groups);
        plan = applyTouchGroups(plan, groups);
        state.rawDataList = raw;
        state.planDataList = plan;
        bumpDataVersion();
        for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
          const el = document.getElementById(`chk_${k}`);
          if (el && !el.checked) {
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
        me.renderGroupedPoints?.();
      } catch (err) {
        console.warn('leaflet infra', err);
      }
    });
    await page.waitForTimeout(2500);
  }
  await page.waitForTimeout(800);
}

async function setFrame(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  for (let attempt = 0; attempt < 4; attempt++) {
    const got = await page.evaluate(({ lat, lng, z, engine }) => {
      if (engine === 'maplibre') {
        const map = window.__maplibreProto?.map;
        try { map?.jumpTo?.({ center: [lng, lat], zoom: z, pitch: 0 }); } catch { /* */ }
        try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
        const c = map?.getCenter?.();
        return {
          zoom: map?.getZoom?.(),
          lat: c?.lat,
          lng: c?.lng,
          mode: window.__maplibreHtPie?.getMode?.() || null,
          axis: document.getElementById('layerMain')?.dataset?.active || null
        };
      }
      const m = window.__qhParityMap;
      try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
      try { m?.fire?.('zoomend'); m?.fire?.('moveend'); } catch { /* */ }
      const c = m?.getCenter?.();
      return {
        zoom: m?.getZoom?.(),
        lat: c?.lat,
        lng: c?.lng,
        mode: document.getElementById('map')?.classList.contains('ward-pie-mode') ? 'pie' : 'icon',
        axis: document.getElementById('layerMain')?.dataset?.active || null
      };
    }, { ...frame, z, engine });
    await page.waitForTimeout(700);
    if (engine === 'maplibre') {
      await page.evaluate(async () => {
        const map = window.__maplibreProto?.map;
        if (!map) return;
        window.__maplibreHtPie?.refresh?.();
        await new Promise((r) => {
          const t = setTimeout(r, 2500);
          map.once('idle', () => { clearTimeout(t); r(); });
        });
      }).catch(() => {});
    }
    const check = await page.evaluate((engine) => {
      if (engine === 'maplibre') {
        const map = window.__maplibreProto?.map;
        return {
          zoom: map?.getZoom?.(),
          mode: window.__maplibreHtPie?.getMode?.() || null,
          axis: document.getElementById('layerMain')?.dataset?.active || null
        };
      }
      const m = window.__qhParityMap;
      return {
        zoom: m?.getZoom?.(),
        mode: document.getElementById('map')?.classList.contains('ward-pie-mode') ? 'pie' : 'icon',
        axis: document.getElementById('layerMain')?.dataset?.active || null
      };
    }, engine);
    const zoomOk = Math.abs((check.zoom || 0) - z) < 0.35;
    const modeOk = !frame.expectMode || check.mode === frame.expectMode;
    const axisOk = check.axis === 'xahoi';
    if (zoomOk && modeOk && axisOk) return { ...got, ...check, ok: true };
    if (!axisOk) await openXahoi(page, engine);
  }
  const last = await page.evaluate((engine) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      const c = map?.getCenter?.();
      let pieN = 0;
      try {
        const canvas = map.getCanvas();
        pieN = map.queryRenderedFeatures([[0, 0], [canvas.width, canvas.height]], { layers: ['infra-ht-pie'] }).length;
      } catch { /* */ }
      return {
        zoom: map?.getZoom?.(),
        lat: c?.lat,
        lng: c?.lng,
        mode: window.__maplibreHtPie?.getMode?.() || null,
        pieN,
        axis: document.getElementById('layerMain')?.dataset?.active || null
      };
    }
    const m = window.__qhParityMap;
    const c = m?.getCenter?.();
    return {
      zoom: m?.getZoom?.(),
      lat: c?.lat,
      lng: c?.lng,
      mode: document.getElementById('map')?.classList.contains('ward-pie-mode') ? 'pie' : 'icon',
      axis: document.getElementById('layerMain')?.dataset?.active || null
    };
  }, engine);
  return { ...last, ok: false };
}

async function cropCenter(page, outPath, size = 420) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return false;
  const w = Math.min(size, box.width);
  const h = Math.min(size, box.height);
  // clip theo viewport (page.screenshot) — locator.screenshot clip từng ra full 1440×900.
  await page.screenshot({
    path: outPath,
    type: 'png',
    clip: {
      x: box.x + (box.width - w) / 2,
      y: box.y + (box.height - h) / 2,
      width: w,
      height: h
    }
  });
  return true;
}

async function openPage(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const q = engine === 'maplibre' ? 'engine=maplibre' : '';
  await page.goto(`${BASE}/?${q}${q ? '&' : ''}_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
    try {
      await page.evaluate(async () => {
        await window.__maplibreInfra?.iconsReady;
        await window.__maplibreInfra?.ready;
      });
    } catch { /* */ }
  } else {
    await page.waitForTimeout(2800);
    await page.evaluate(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        window.__qhParityMap = map;
      } catch { /* */ }
    });
  }
  await closeIntro(page);
  return page;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-gl=angle', '--ignore-gpu-blocklist']
  });
  const report = { base: BASE, frames: [], at: new Date().toISOString() };

  for (const engine of ['leaflet', 'maplibre']) {
    const page = await openPage(browser, engine);
    await openXahoi(page, engine);
    for (const frame of FRAMES) {
      await openXahoi(page, engine);
      const got = await setFrame(page, engine, frame);
      await page.waitForTimeout(500);
      const file = path.join(OUT, `${engine}-${frame.name}.png`);
      await page.locator('#map').screenshot({ path: file, type: 'png' });
      const crop = path.join(OUT, `${engine}-${frame.name}-crop.png`);
      await cropCenter(page, crop).catch(() => {});
      report.frames.push({ engine, name: frame.name, targetZ: engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ, got });
      console.log(engine, frame.name, got);
    }
    await page.close();
  }

  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('wrote', path.join(OUT, 'shot-report.json'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
