#!/usr/bin/env node
/**
 * Chụp popup điểm HTKT (BUS-086) trên Leaflet và MapLibre — đặt cạnh nhau thành compare.png.
 * Dùng page.route inject code worktree vào server 8787; dữ liệu thật qua proxy GCS/API production.
 *
 * node scripts/shot-htkt-popup.mjs [--base=http://127.0.0.1:8787]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/htkt-popup');

const BUS_LAT = 16.460296;
const BUS_LNG = 107.599746;
const WAIT_DATA_MS = 90_000;
const ML_MIN_ZOOM = 17;

fs.mkdirSync(OUT, { recursive: true });

const pw = require(path.join(root, 'node_modules/playwright-core'));

const NEW_FILES = {
  '/js/maplibre/infraPointPopup.js': fs.readFileSync(path.join(root, 'public/js/maplibre/infraPointPopup.js'), 'utf8'),
  '/js/maplibre/infra/index.js': fs.readFileSync(path.join(root, 'public/js/maplibre/infra/index.js'), 'utf8'),
  '/js/mapEngine.js': fs.readFileSync(path.join(root, 'public/js/mapEngine.js'), 'utf8'),
  '/js/maplibre/axisLayers.js': fs.readFileSync(path.join(root, 'public/js/maplibre/axisLayers.js'), 'utf8'),
};
const NEW_CSS = {
  '/css/style.css': fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8'),
};

const PROD = 'https://qh-hue.donghoangsxd.workers.dev';

async function newPage(browser, engine) {
  const ctx = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();

  await page.route('**/gcs/**', async (route) => {
    const u = route.request().url().replace(/^https?:\/\/[^/]+/, PROD);
    try {
      const r = await route.fetch({ url: u });
      route.fulfill({ response: r });
    } catch { route.abort(); }
  });
  await page.route('**/api/**', async (route) => {
    const u = route.request().url().replace(/^https?:\/\/[^/]+/, PROD);
    try {
      const r = await route.fetch({ url: u });
      route.fulfill({ response: r });
    } catch { route.abort(); }
  });

  for (const [urlPath, content] of Object.entries(NEW_CSS)) {
    await page.route(`**${urlPath}*`, (route) => {
      route.fulfill({ status: 200, contentType: 'text/css', body: content });
    });
  }
  for (const [urlPath, content] of Object.entries(NEW_FILES)) {
    await page.route(`**${urlPath}*`, (route) => {
      route.fulfill({ status: 200, contentType: 'application/javascript', body: content });
    });
  }
  await page.route('**/maplibre/infraPointPopup.js', (route) => {
    route.fulfill({ status: 200, contentType: 'application/javascript', body: NEW_FILES['/js/maplibre/infraPointPopup.js'] });
  });

  await page.goto(`${BASE}/?engine=${engine}&intro=0`, { waitUntil: 'commit', timeout: 180_000 });

  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('intro-open', 'overview-open', 'right-collapsed');
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  }).catch(() => {});

  return page;
}

async function waitMap(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() =>
      !!window.__maplibreProto?.map && !!window.maplibregl?.Popup,
    null, { timeout: 180_000 });
    await page.waitForFunction(() => !window.__maplibreAxes?.bootSyncPending, null, { timeout: 120_000 }).catch(() => {});
    await waitMapIdle(page);
  } else {
    await page.waitForFunction(() => typeof window.L !== 'undefined', null, { timeout: 120_000 });
    await page.waitForFunction(async () => {
      try {
        const { map } = await import('/js/mapEngine.js');
        return !!(map && typeof map.fitBounds === 'function');
      } catch { return false; }
    }, null, { timeout: 90_000 }).catch(() => {});
  }
  await page.waitForTimeout(1_000);
}

async function waitMapIdle(page) {
  await page.evaluate(() => new Promise((resolve, reject) => {
    const map = window.__maplibreProto?.map;
    if (!map) { reject(new Error('ML: không có map')); return; }
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(true); } };
    const t = setTimeout(fin, 15_000);
    try {
      if (map.isStyleLoaded?.() && !map.isMoving?.()) {
        clearTimeout(t);
        fin();
        return;
      }
      map.once('idle', () => { clearTimeout(t); fin(); });
    } catch {
      clearTimeout(t);
      fin();
    }
  }));
}

async function waitData(page) {
  await page.evaluate((ms) => new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    const ok = () => { clearTimeout(t); resolve(); };
    document.addEventListener('infra:ready', ok, { once: true });
    import('/js/state.js').then(({ state }) => {
      if ((state.rawDataList || []).length) ok();
    }).catch(() => {});
  }), WAIT_DATA_MS);
}

async function switchToAxisC(page) {
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hatang', openPanel: true, keepCamera: true },
    }));
    const menuBtn = document.querySelector('#layerMagMenu [data-mag-go="hatang"]');
    menuBtn?.click();
  });
  for (let i = 0; i < 4; i++) {
    const active = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active).catch(() => '');
    if (active === 'hatang') break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.locator('#layerMagMenu [data-mag-go="hatang"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.waitForFunction(() => document.getElementById('layerMain')?.dataset?.active === 'hatang', null, { timeout: 60_000 });
  await page.waitForTimeout(800);
}

async function panToBusLf(page) {
  await page.evaluate(async ({ lat, lng }) => {
    const { map, flyToVisible } = await import('/js/mapEngine.js');
    if (typeof flyToVisible === 'function') {
      flyToVisible([lat, lng], 17, { animate: false, duration: 0 });
    } else if (map) {
      map.setView([lat, lng], 17);
    }
  }, { lat: BUS_LAT, lng: BUS_LNG }).catch(() => {});
  await page.waitForTimeout(2_000);
}

async function enableMlBusLayers(page) {
  await page.evaluate(async () => {
    const tick = (el) => {
      if (el && !el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    tick(document.getElementById('chk_c11'));
    document.querySelectorAll('input[data-cn-layer="cn_giao_thong"]').forEach(tick);
    document.querySelectorAll('#layerMain input[data-htkt-sector="giao-thong"]').forEach(tick);
    const { state } = await import('/js/state.js');
    const map = window.__maplibreProto?.map;
    if (state.rawDataList?.length) {
      try { window.__maplibreInfra?.setHtPoints?.(state.rawDataList); } catch { /* */ }
    }
    for (const id of ['infra-ht-circle', 'infra-ht-pending']) {
      if (map?.getLayer(id)) {
        try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
      }
    }
    try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
    try { window.__maplibreAxes?.syncCnFromCheckboxes?.(); } catch { /* */ }
    try {
      const level = document.getElementById('qhLevelSelect')?.value || 'QHC108';
      await window.__maplibreAxes?.syncAxisLayers?.('hatang', { level });
    } catch { /* */ }
    if (window.__maplibreInfra?.ready) await window.__maplibreInfra.ready.catch(() => {});
  });
  await waitMapIdle(page);
}

async function waitMlCameraAtBus(page) {
  await page.waitForFunction(({ lng, lat, minZoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map || map.getZoom() < minZoom - 0.1) return false;
    const c = map.getCenter();
    return Math.abs(c.lat - lat) < 0.015 && Math.abs(c.lng - lng) < 0.015;
  }, { lng: BUS_LNG, lat: BUS_LAT, minZoom: ML_MIN_ZOOM }, { timeout: 60_000 });
}

async function flyMlToBus(page) {
  const rep = await page.evaluate(async ({ lat, lng, minZoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false, reason: 'no-map' };
    try {
      if (window.__maplibreBootCamera) window.__maplibreBootCamera.userMoved = true;
    } catch { /* */ }
    try {
      window.__maplibreAxes?.flyToVisibleGl?.(lat, lng, minZoom + 1, { animate: false, duration: 0 });
    } catch { /* */ }
    try {
      map.jumpTo({ center: [lng, lat], zoom: minZoom });
    } catch { /* */ }
    await new Promise((resolve) => {
      if (map.isStyleLoaded?.() && !map.isMoving?.()) resolve();
      else map.once('idle', resolve);
      setTimeout(resolve, 12_000);
    });
    const c = map.getCenter();
    const z = map.getZoom();
    return {
      ok: Math.abs(c.lat - lat) < 0.01 && Math.abs(c.lng - lng) < 0.01 && z >= minZoom - 0.05,
      z,
      center: { lat: c.lat, lng: c.lng },
    };
  }, { lat: BUS_LAT, lng: BUS_LNG, minZoom: ML_MIN_ZOOM });

  await waitMapIdle(page);
  if (!rep?.ok) {
    throw new Error(`ML flyTo BUS-086 thất bại: ${JSON.stringify(rep)}`);
  }
  console.log('  ML flyTo ok:', rep);
}

async function openPopupLF(page) {
  const found = await page.evaluate(async ({ lat, lng }) => {
    const { state } = await import('/js/state.js');
    const { onPointClick } = await import('/js/mapEngine.js');
    const list = state.rawDataList || [];
    let hit = list.find((p) => p.id === 'BUS-086');
    if (!hit) {
      let best = null; let bestD = 1e9;
      for (const p of list) {
        if (p.type !== '13-BUS') continue;
        const d = (Number(p.lat) - lat) ** 2 + (Number(p.lng) - lng) ** 2;
        if (d < bestD) { bestD = d; best = p; }
      }
      hit = best;
    }
    if (!hit) return null;
    onPointClick(hit);
    return { id: hit.id, name: hit.name };
  }, { lat: BUS_LAT, lng: BUS_LNG });
  if (!found) throw new Error('LF: không tìm được BUS-086 trong rawDataList');
  console.log('  LF click:', found.id, found.name);
  await page.waitForSelector('.leaflet-popup.infra-popup .lp-title', { state: 'attached', timeout: 20_000 });
  await page.evaluate(() => {
    const pop = document.querySelector('.leaflet-popup.infra-popup');
    pop?.classList.remove('pp-collapsed');
    pop?.querySelector('.pp-collapsed')?.classList.remove('pp-collapsed');
  }).catch(() => {});
  await page.waitForTimeout(500);
  return found;
}

async function clickBusOnMlMap(page) {
  await page.evaluate(async () => {
    try {
      const { closeInfraPointPopup } = await import('/js/maplibre/infraPointPopup.js');
      closeInfraPointPopup();
    } catch { /* */ }
    document.querySelectorAll('.maplibregl-popup.maplibre-infra-popup').forEach((el) => el.remove());
  });

  const meta = await page.evaluate(({ lng, lat }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    const p = map.project([lng, lat]);
    const layerIds = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => {
        if (!map.getLayer(id)) return false;
        return /^(infra-cn-.+-circle|infra-ht-circle|infra-ht-pending)$/.test(id);
      });
    let feats = [];
    try { feats = map.queryRenderedFeatures([p.x, p.y], { layers: layerIds }) || []; } catch { /* */ }
    if (!feats.length) {
      const box = [[p.x - 12, p.y - 12], [p.x + 12, p.y + 12]];
      try { feats = map.queryRenderedFeatures(box, { layers: layerIds }) || []; } catch { /* */ }
    }
    return {
      x: p.x,
      y: p.y,
      zoom: map.getZoom(),
      featCount: feats.length,
      featId: feats[0]?.properties?.id || feats[0]?.properties?.objectid || null,
      layer: feats[0]?.layer?.id || null,
    };
  }, { lng: BUS_LNG, lat: BUS_LAT });

  if (!meta) throw new Error('ML: không có map khi click');
  console.log('  ML click pixel:', meta);

  const canvas = page.locator('#mapArea .maplibregl-canvas, .maplibregl-canvas').first();
  await canvas.waitFor({ state: 'visible', timeout: 10_000 });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('ML: canvas không có boundingBox');
  await page.mouse.click(box.x + meta.x, box.y + meta.y);

  await page.waitForSelector('.maplibregl-popup.maplibre-infra-popup .lp-title', { state: 'visible', timeout: 25_000 });
  const title = await page.locator('.maplibregl-popup.maplibre-infra-popup .lp-title').first().textContent();
  if (!title || title.trim().length < 2) {
    throw new Error('ML: popup mở nhưng .lp-title trống');
  }
  console.log('  ML popup title:', title.trim().slice(0, 40));
  await page.waitForTimeout(600);
}

async function shotPopupElement(page, engine) {
  if (engine === 'maplibre') {
    const loc = page.locator('.maplibregl-popup.maplibre-infra-popup').filter({
      has: page.locator('.lp-title'),
    }).last();
    await loc.waitFor({ state: 'visible', timeout: 10_000 });
    return loc.screenshot({ animations: 'disabled' });
  }
  const loc = page.locator('.leaflet-popup.infra-popup').filter({ has: page.locator('.lp-title') }).first();
  await loc.waitFor({ state: 'attached', timeout: 10_000 });
  return loc.screenshot({ animations: 'disabled' });
}

function assertPopupPngNotSolid(pngPath, label) {
  const pyPath = path.join(os.tmpdir(), `qh-assert-popup-${process.pid}.py`);
  const py = [
    'from PIL import Image',
    'import sys',
    `path = ${JSON.stringify(pngPath)}`,
    'im = Image.open(path).convert("RGB")',
    'ext = im.getextrema()',
    'spans = [ext[i][1] - ext[i][0] for i in range(3)]',
    'if max(spans) < 12:',
    '    raise SystemExit("solid extrema spans=%r ext=%r" % (spans, ext))',
    'small = im.resize((max(8, im.width // 6), max(8, im.height // 6)))',
    'n = len(small.getcolors(maxcolors=10000) or [])',
    'if n < 8:',
    '    raise SystemExit("too few colors n=%d spans=%r" % (n, spans))',
    'print("ok", spans, n)',
  ].join('\n');
  fs.writeFileSync(pyPath, py, 'utf8');
  try {
    const out = execSync(`python "${pyPath}"`, { encoding: 'utf8' });
    console.log(`  ${label} PNG check:`, out.trim());
  } catch (e) {
    const msg = (e.stderr || e.stdout || e.message || '').toString();
    throw new Error(`${label} popup ảnh không hợp lệ: ${msg}`);
  } finally {
    try { fs.unlinkSync(pyPath); } catch { /* */ }
  }
}

async function assertDomLpTitle(page) {
  const ok = await page.evaluate(() => {
    const t = document.querySelector('.maplibregl-popup.maplibre-infra-popup .lp-title');
    return !!(t && t.textContent.trim().length > 2);
  });
  if (!ok) throw new Error('ML: không có .lp-title trong DOM trước khi crop');
}

async function stitchSideBySide(page, leftBuf, rightBuf, outPath) {
  const result = await page.evaluate(async ({ left, right }) => {
    const loadImg = (b64) => new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.src = 'data:image/png;base64,' + b64;
    });
    const [imgL, imgR] = await Promise.all([loadImg(left), loadImg(right)]);
    const GAP = 16;
    const LABEL_H = 20;
    const W = imgL.width + GAP + imgR.width;
    const bodyH = Math.max(imgL.height, imgR.height);
    const H = LABEL_H + bodyH;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, W, H);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Leaflet', 4, 14);
    ctx.fillText('MapLibre', imgL.width + GAP + 4, 14);
    ctx.drawImage(imgL, 0, LABEL_H);
    ctx.drawImage(imgR, imgL.width + GAP, LABEL_H);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { left: leftBuf.toString('base64'), right: rightBuf.toString('base64') });
  fs.writeFileSync(outPath, Buffer.from(result, 'base64'));
}

async function main() {
  console.log('BASE:', BASE);
  const browser = await pw.chromium.launch({ headless: true });

  let lfPopupBuf;
  let mlPopupBuf;

  console.log('\n[LF] Mở popup...');
  {
    const page = await newPage(browser, 'leaflet');
    await waitMap(page, 'leaflet');
    await waitData(page);
    await switchToAxisC(page);
    await panToBusLf(page);
    await openPopupLF(page);
    await page.screenshot({ path: path.join(OUT, 'lf-full.png') });
    lfPopupBuf = await shotPopupElement(page, 'leaflet');
    fs.writeFileSync(path.join(OUT, 'lf-popup.png'), lfPopupBuf);
    console.log('  LF popup element shot ok');
    await page.close();
  }

  console.log('\n[ML] Mở popup (click thật)...');
  {
    const page = await newPage(browser, 'maplibre');
    await waitMap(page, 'maplibre');
    await waitData(page);
    await switchToAxisC(page);
    await enableMlBusLayers(page);
    await flyMlToBus(page);
    await waitMlCameraAtBus(page);
    await clickBusOnMlMap(page);
    await assertDomLpTitle(page);
    await page.screenshot({ path: path.join(OUT, 'ml-full.png') });
    mlPopupBuf = await shotPopupElement(page, 'maplibre');
    fs.writeFileSync(path.join(OUT, 'ml-popup.png'), mlPopupBuf);
    assertPopupPngNotSolid(path.join(OUT, 'ml-popup.png'), 'ML');
    console.log('  ML popup element shot ok');
    await page.close();
  }

  console.log('\nGhép compare.png...');
  {
    const page = await browser.newPage({ viewport: { width: 100, height: 100 } });
    await page.goto('about:blank');
    const comparePath = path.join(OUT, 'compare.png');
    await stitchSideBySide(page, lfPopupBuf, mlPopupBuf, comparePath);
    await page.close();
    assertPopupPngNotSolid(comparePath, 'compare (full)');
    const mlHalfPath = path.join(os.tmpdir(), `qh-compare-ml-half-${process.pid}.png`);
    const cropPy = path.join(os.tmpdir(), `qh-crop-compare-${process.pid}.py`);
    fs.writeFileSync(
      cropPy,
      [
        'from PIL import Image',
        `lf_w = Image.open(${JSON.stringify(path.join(OUT, 'lf-popup.png'))}).width`,
        `im = Image.open(${JSON.stringify(comparePath)})`,
        'GAP = 16',
        'x0 = lf_w + GAP',
        `im.crop((x0, 0, im.width, im.height)).save(${JSON.stringify(mlHalfPath)})`,
      ].join('\n'),
      'utf8',
    );
    execSync(`python "${cropPy}"`, { encoding: 'utf8' });
    try { fs.unlinkSync(cropPy); } catch { /* */ }
    assertPopupPngNotSolid(mlHalfPath, 'compare ML half');
    try { fs.unlinkSync(mlHalfPath); } catch { /* */ }
  }

  await browser.close();
  console.log('\nDone! Files:', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});