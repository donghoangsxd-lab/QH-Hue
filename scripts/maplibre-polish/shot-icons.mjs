#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre cùng tâm; ML zoom = Leaflet − 1; đóng Giới thiệu.
 * Crop phóng to C/D; ảnh bật GBA; ảnh pitch 3D MapLibre.
 *
 *   node scripts/maplibre-polish/shot-icons.mjs --base=http://127.0.0.1:8792
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-polish');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const FRAME_CITY = { lat: 16.4637, lng: 107.5905, leafletZ: 13, maplibreZ: 12 };
const FRAME_CLOSE = { lat: 16.4637, lng: 107.5905, leafletZ: 17, maplibreZ: 16 };

const SHOTS = [
  { axis: 'hatang', file: 'c-htkt', frame: FRAME_CITY, enableCn: true, crop: true },
  { axis: 'xahoi', file: 'd-htxh', frame: FRAME_CITY, enableHt: true },
  { axis: 'xahoi', file: 'd-htxh-close', frame: FRAME_CLOSE, enableHt: true, crop: true },
  { axis: 'dautu', file: 'f-dau-tu', frame: FRAME_CITY, enableInvestPins: true },
  { axis: 'kientruc', file: 'e-kien-truc', frame: FRAME_CITY }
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

async function bindLeafletMap(page) {
  return page.evaluate(async () => {
    try {
      const { map } = await import('./js/mapEngine.js');
      window.__qhParityMap = map;
      window.__qhParityBindMap = () => map;
      return !!(map && typeof map.setView === 'function');
    } catch {
      return false;
    }
  });
}

async function setFrame(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  const got = await page.evaluate(({ lat, lng, z, engine }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [lng, lat], zoom: z, pitch: 0 }); } catch { /* */ }
      if (!document.body.classList.contains('compare-on')) document.body.classList.remove('plan-on');
      const c = map?.getCenter?.();
      return { zoom: map?.getZoom?.(), lat: c?.lat, lng: c?.lng };
    }
    const m = (typeof window.__qhParityBindMap === 'function'
      ? window.__qhParityBindMap()
      : window.__qhParityMap);
    try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
    const c = m?.getCenter?.();
    return { zoom: m?.getZoom?.(), lat: c?.lat, lng: c?.lng };
  }, { ...frame, z, engine });
  return got;
}

async function waitIdle(page, engine, ms = 10000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1400);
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
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator(`#layerMagMenu [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
    await page.evaluate((want) => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: want, openPanel: true, keepCamera: true }
      }));
    }, axis);
    await page.waitForTimeout(400);
  }
  if (page.url().includes('engine=maplibre')) {
    await page.evaluate(async (ax) => {
      try { await window.__maplibreAxes?.syncAxisLayers?.(ax); } catch { /* */ }
    }, axis);
    await page.waitForTimeout(600);
  }
}

async function enableLayers(page, shot) {
  await page.evaluate((shot) => {
    if (shot.enableHt) {
      for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
        const el = document.getElementById(`chk_${k}`);
        if (el && !el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
      for (const lyr of ['infra-ht-circle', 'infra-ht-pending', 'infra-apartment-circle']) {
        const map = window.__maplibreProto?.map;
        try {
          if (map?.getLayer(lyr)) map.setLayoutProperty(lyr, 'visibility', 'visible');
        } catch { /* */ }
      }
    }
    if (shot.enableCn) {
      document.querySelectorAll('input[data-cn-layer], input[data-cn-scheme]').forEach((el) => {
        if (!el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    }
    if (shot.enableInvestPins) {
      const box = document.getElementById('chk_invest');
      if (box && !box.checked) {
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.querySelectorAll('input[data-invest-pin]').forEach((el) => {
        if (!el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      const lyr = 'axis-invest-circle';
      const map = window.__maplibreProto?.map;
      if (map?.getLayer(lyr)) {
        try {
          map.setLayoutProperty(lyr, 'visibility', 'visible');
          map.setFilter(lyr, null);
        } catch { /* */ }
      }
    }
    if (shot.enableGba) {
      const gba = document.getElementById('chk_gba');
      if (gba && !gba.checked) {
        gba.checked = true;
        gba.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (shot.forceGbaOff) {
      const gba = document.getElementById('chk_gba');
      if (gba?.checked) {
        gba.checked = false;
        gba.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }, shot);
}

async function openPage(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const bust = Date.now();
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&_=${bust}`
    : `${BASE}/?_=${bust}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 }).catch(() => {});
    try { await page.waitForFunction(() => !!window.__maplibreInfra, { timeout: 60000 }); } catch { /* */ }
    try {
      await page.evaluate(async () => {
        await window.__maplibreInfra?.iconsReady;
        await window.__maplibreInfra?.ready;
      });
    } catch { /* */ }
  } else {
    await page.waitForTimeout(2500);
    await bindLeafletMap(page);
  }
  await closeIntro(page);
  return page;
}

async function cropCenter(page, outPath, size = 420) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return false;
  const w = Math.min(size, box.width);
  const h = Math.min(size, box.height);
  await page.locator('#map').screenshot({
    path: outPath,
    clip: {
      x: (box.width - w) / 2,
      y: (box.height - h) / 2,
      width: w,
      height: h
    }
  });
  return true;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-gl=angle', '--ignore-gpu-blocklist']
  });
  const report = { base: BASE, at: new Date().toISOString(), shots: [] };

  for (const engine of ['leaflet', 'maplibre']) {
    const page = await openPage(browser, engine);
    for (const shot of SHOTS) {
      await openAxis(page, shot.axis);
      await enableLayers(page, { ...shot, forceGbaOff: true });
      if (engine === 'maplibre') {
        try {
          await page.evaluate(async (axis) => {
            await window.__maplibreAxes?.syncAxisLayers?.(axis);
          }, shot.axis);
        } catch { /* */ }
      }
      await setFrame(page, engine, shot.frame);
      await waitIdle(page, engine);
      await enableLayers(page, { ...shot, forceGbaOff: true });
      // Chốt lại khung sau enable (một số trục Leaflet bay zoom).
      const view = await setFrame(page, engine, shot.frame);
      await waitIdle(page, engine, 6000);
      await page.waitForTimeout(700);
      const name = `${engine}-${shot.file}.png`;
      await page.locator('#map').screenshot({ path: path.join(OUT, name) });
      const meta = await page.evaluate((engine) => {
        if (engine === 'maplibre') {
          const map = window.__maplibreProto?.map;
          const c = map?.getCenter?.();
          const layers = (map?.getStyle?.()?.layers || [])
            .filter((l) => l.type === 'symbol' && /infra-ht|infra-apartment|axis-invest|axis-arch|infra-cn-.*-circle/.test(l.id))
            .map((l) => l.id);
          let icons = 0;
          try {
            for (const id of layers) icons += (map.queryRenderedFeatures({ layers: [id] }) || []).length;
          } catch { /* */ }
          const b3dVis = !!window.__maplibreBuildings3d?.api?.isVisible?.();
          return {
            engine: 'maplibre',
            zoom: map?.getZoom?.(),
            center: c ? { lat: c.lat, lng: c.lng } : null,
            pitch: map?.getPitch?.(),
            symbolLayers: layers,
            renderedIcons: icons,
            buildings3dVisible: b3dVis,
            gbaChecked: !!document.getElementById('chk_gba')?.checked,
            iconsMeta: window.__maplibreInfraIcons || null
          };
        }
        const m = window.__qhParityMap;
        const c = m?.getCenter?.();
        return {
          engine: 'leaflet',
          zoom: m?.getZoom?.(),
          center: c ? { lat: c.lat, lng: c.lng } : null,
          gbaChecked: !!document.getElementById('chk_gba')?.checked
        };
      }, engine);
      report.shots.push({ file: name, axis: shot.axis, wanted: shot.frame, view, ...meta });
      console.log('shot', name, 'z', meta.zoom, 'icons', meta.renderedIcons ?? '', 'gba', meta.gbaChecked);

      if (shot.crop) {
        const cropName = `${engine}-${shot.file}-crop.png`;
        await cropCenter(page, path.join(OUT, cropName), 440);
        report.shots.push({ file: cropName, axis: shot.axis, crop: true, engine });
        console.log('crop', cropName);
      }
    }

    if (engine === 'maplibre') {
      // Ảnh bật lớp công trình (GBA) — cận trung tâm.
      await openAxis(page, 'xahoi');
      await enableLayers(page, { enableHt: true, enableGba: true });
      await setFrame(page, 'maplibre', FRAME_CLOSE);
      await waitIdle(page, 'maplibre');
      await page.waitForTimeout(2000);
      const gbaFile = 'maplibre-d-htxh-close-gba-on.png';
      await page.locator('#map').screenshot({ path: path.join(OUT, gbaFile) });
      const gbaMeta = await page.evaluate(() => ({
        zoom: window.__maplibreProto?.map?.getZoom?.(),
        gba: !!document.getElementById('chk_gba')?.checked,
        b3d: !!window.__maplibreBuildings3d?.api?.isVisible?.()
      }));
      report.shots.push({ file: gbaFile, ...gbaMeta });
      console.log('shot', gbaFile, gbaMeta);

      // Ảnh pitch 3D (không iframe).
      await enableLayers(page, { enableHt: true, forceGbaOff: true });
      await setFrame(page, 'maplibre', FRAME_CLOSE);
      await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        const slot = window.__maplibreBuildings3d || (window.__maplibreBuildings3d = {});
        slot.pitchMode = true;
        slot.gbaWasChecked = false;
        try { map?.easeTo?.({ pitch: 60, zoom: Math.max(map.getZoom() || 0, 15), duration: 0 }); } catch { /* */ }
        try { slot.api?.show?.(); } catch { /* */ }
      });
      await waitIdle(page, 'maplibre');
      await page.waitForTimeout(1800);
      const t3d = 'maplibre-pitch-3d.png';
      await page.locator('#map').screenshot({ path: path.join(OUT, t3d) });
      const t3dMeta = await page.evaluate(() => ({
        zoom: window.__maplibreProto?.map?.getZoom?.(),
        pitch: window.__maplibreProto?.map?.getPitch?.(),
        pitchMode: !!window.__maplibreBuildings3d?.pitchMode,
        b3d: !!window.__maplibreBuildings3d?.api?.isVisible?.(),
        gba: !!document.getElementById('chk_gba')?.checked,
        hasIframe: !!document.querySelector('.view3d-panel, .view3d-frame')
      }));
      report.shots.push({ file: t3d, ...t3dMeta });
      console.log('shot', t3d, t3dMeta);
    }

    await page.close();
  }

  for (const shot of SHOTS) {
    try {
      await copyFile(
        path.join(OUT, `maplibre-${shot.file}.png`),
        path.join(OUT, `after-maplibre-${shot.file}.png`)
      );
    } catch { /* */ }
  }

  await writeFile(path.join(OUT, 'shot-icons-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('done', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
