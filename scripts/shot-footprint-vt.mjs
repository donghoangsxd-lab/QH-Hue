/**
 * Footprint VT evidence: screenshots + 3-min soak + metrics.
 *   BASE_URL=http://127.0.0.1:8787 node scripts/shot-footprint-vt.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs/screenshots/footprint-vt');
fs.mkdirSync(outDir, { recursive: true });

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const REPORT_PATH = path.join(outDir, 'report.json');

/** Trung tâm Kinh thành Huế */
const HUE_CENTER = { lng: 107.5955, lat: 16.4642 };
/** Vinpearl / Indochine tower */
const BIG_LOT = { lng: 107.59419, lat: 16.46312 };

async function loadChromium() {
  const local = process.env.LOCALAPPDATA || '';
  const chrome = [
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win', 'chrome.exe')
  ].find((p) => p && fs.existsSync(p));
  let mod;
  try {
    mod = await import('playwright-core');
  } catch {
    const prefix = path.join(root, '.pw-shot');
    const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
    if (!fs.existsSync(candidate)) {
      spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
        cwd: root, stdio: 'ignore'
      });
    }
    mod = await import(pathToFileURL(candidate).href);
  }
  const chromium = mod.chromium || mod.default?.chromium;
  return { chromium, chrome };
}

async function waitLoadQuiet(page) {
  await page.waitForFunction(() => {
    const n = document.getElementById('dataLoadNotice');
    if (!n) return true;
    const st = getComputedStyle(n);
    return st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0';
  }, null, { timeout: 120000 }).catch(() => { /* */ });
}

async function bootGba(page) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(
    () => window.__maplibreAxes?.bootSyncPending === false && !!window.__maplibreProto?.map,
    null,
    { timeout: 120000 }
  );
  await waitLoadQuiet(page);
  await page.evaluate(async () => {
    const m = window.__maplibreProto.map;
    for (const L of m.getStyle().layers) {
      if (L.id.startsWith('base-gba')) continue;
      if (L.id.startsWith('qhc') || L.id.startsWith('qhpk') || L.id.startsWith('qhct')
        || L.id.startsWith('infra-') || L.id.startsWith('gt25-') || L.id.startsWith('cadastre')) {
        try { m.setLayoutProperty(L.id, 'visibility', 'none'); } catch { /* */ }
      }
    }
    const gba = document.getElementById('chk_gba');
    if (gba && !gba.checked) gba.checked = true;
    await window.__maplibreGba?.setVisible?.(true);
    await window.__maplibreGba?.whenReady?.();
  });
  await page.waitForFunction(() => {
    const src = window.__maplibreProto?.map?.getSource('base-gba-parts-fc');
    return src && src._data && src._data.features && src._data.features.length > 0;
  }, null, { timeout: 120000 });
}

async function jump(page, lng, lat, z, wantParts = false) {
  await page.evaluate(({ lng, lat, z }) => {
    window.__maplibreProto.map.jumpTo({ center: [lng, lat], zoom: z });
  }, { lng, lat, z });
  await page.waitForFunction(
    (wantParts) => {
      const m = window.__maplibreProto?.map;
      if (!m) return false;
      try {
        const a = m.queryRenderedFeatures({ layers: ['base-gba-fill'] }).length;
        if (!a) return false;
        if (!wantParts) return true;
        return m.queryRenderedFeatures({ layers: ['base-gba-parts-fill'] }).length > 0;
      } catch {
        return false;
      }
    },
    wantParts,
    { timeout: 90000 }
  );
  await page.waitForTimeout(1000);
  await waitLoadQuiet(page);
}

async function countFeats(page) {
  return page.evaluate(() => {
    const m = window.__maplibreProto?.map;
    if (!m) return -1;
    try {
      const vt = m.queryRenderedFeatures({ layers: ['base-gba-fill'] }).length;
      const parts = m.queryRenderedFeatures({ layers: ['base-gba-parts-fill'] }).length;
      return { vt, parts };
    } catch {
      return -1;
    }
  });
}

async function measureFirstPaint(page) {
  await page.evaluate(() => {
    window.__gbaFpStart = performance.now();
    const gba = document.getElementById('chk_gba');
    if (gba) { gba.checked = false; gba.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(500);
  const t0 = Date.now();
  await page.evaluate(() => {
    const gba = document.getElementById('chk_gba');
    if (gba) { gba.checked = true; gba.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForFunction(
    () => {
      const m = window.__maplibreProto?.map;
      if (!m) return false;
      try {
        const n = m.queryRenderedFeatures({ layers: ['base-gba-fill'] }).length;
        if (n > 0) {
          window.__gbaFirstPaintMs = performance.now() - (window.__gbaFpStart || 0);
          return true;
        }
      } catch { /* */ }
      return false;
    },
    null,
    { timeout: 120000 }
  );
  const ms = await page.evaluate(() => window.__gbaFirstPaintMs || -1);
  return { ms, wallMs: Date.now() - t0 };
}

async function soak(page, seconds) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  const heapStart = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const tEnd = Date.now() + seconds * 1000;
  let steps = 0;
  while (Date.now() < tEnd) {
    await page.evaluate(() => {
      const m = window.__maplibreProto.map;
      const c = m.getCenter();
      const z = m.getZoom();
      const dx = (Math.random() - 0.5) * 0.012;
      const dy = (Math.random() - 0.5) * 0.008;
      const nz = Math.min(17.5, Math.max(13, z + (Math.random() - 0.5) * 1.2));
      m.easeTo({ center: [c.lng + dx, c.lat + dy], zoom: nz, duration: 400 });
    });
    await page.waitForTimeout(450);
    steps += 1;
  }
  await page.waitForTimeout(2000);
  const heapEnd = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  return { heapStart, heapEnd, steps, errors };
}

const { chromium, chrome } = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome,
  args: ['--no-sandbox', '--enable-precise-memory-info']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

const report = {
  base: BASE,
  at: new Date().toISOString(),
  beforeVt: { source: 'PR2969ba2d setData path', z15Feats: 6686, z16Feats: 3464, setDataIdle30s: 0 },
  afterVt: {},
  parity: {},
  soak: {}
};

await bootGba(page);

for (const z of [15, 16]) {
  await jump(page, HUE_CENTER.lng, HUE_CENTER.lat, z, true);
  const feats = await countFeats(page);
  report.afterVt[`z${z}`] = { center: HUE_CENTER, feats };
  await page.screenshot({ path: path.join(outDir, `maplibre-hue-z${z}.png`) });
}

const fp15 = await measureFirstPaint(page);
await jump(page, HUE_CENTER.lng, HUE_CENTER.lat, 15);
report.afterVt.firstPaintZ15Ms = fp15.ms;

await jump(page, HUE_CENTER.lng, HUE_CENTER.lat, 16);
const fp16 = await measureFirstPaint(page);
report.afterVt.firstPaintZ16Ms = fp16.ms;

for (const z of [14, 15, 16, 17]) {
  await jump(page, BIG_LOT.lng, BIG_LOT.lat, z);
  await waitLoadQuiet(page);
  const vp = page.viewportSize();
  const clip = { x: Math.floor(vp.width / 2 - 280), y: Math.floor(vp.height / 2 - 280), width: 560, height: 560 };
  await page.screenshot({ path: path.join(outDir, `biglot-tileedge-z${z}.png`), clip });
}

report.soak = await soak(page, 180);
report.afterVt.setDataCount = await page.evaluate(() => window.__gbaSetDataCount ?? 0);
await page.close();

async function bootLeaflet(page) {
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitLoadQuiet(page);
  await page.waitForFunction(() => !!window.L && !!document.querySelector('.leaflet-container'), null, { timeout: 120000 });
  await page.evaluate(() => {
    const gba = document.getElementById('chk_gba');
    if (gba && !gba.checked) { gba.checked = true; gba.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(2000);
}

async function jumpLeaflet(page, lng, lat, z) {
  await page.evaluate(({ lng, lat, z }) => {
    const m = window.__qhMap || window.__leafletMap || window.map;
    if (m?.setView) m.setView([lat, lng], z, { animate: false });
  }, { lng, lat, z });
  await page.waitForTimeout(2500);
  await waitLoadQuiet(page);
}

async function stitchSideBySide(mlBuf, llBuf, outPath) {
  const b2 = await chromium.launch({ headless: true, executablePath: chrome, args: ['--no-sandbox'] });
  const p2 = await b2.newPage();
  const mlB64 = mlBuf.toString('base64');
  const llB64 = llBuf.toString('base64');
  await p2.setContent(`<body style="margin:0"><canvas id="c"></canvas><script>
    const ml=new Image(),ll=new Image();let n=0;
    function draw(){if(++n<2)return;const w=ml.width+ll.width,h=Math.max(ml.height,ll.height);
    const c=document.getElementById('c');c.width=w;c.height=h;const ctx=c.getContext('2d');
    ctx.fillStyle='#1e293b';ctx.fillRect(0,0,w,h);ctx.drawImage(ll,0,0);ctx.drawImage(ml,ll.width,0);
    ctx.fillStyle='#fff';ctx.font='14px sans-serif';ctx.fillText('Leaflet',8,20);ctx.fillText('MapLibre',ll.width+8,20);
    window.__done=c.toDataURL('image/png');}
    ml.onload=draw;ll.onload=draw;ml.src='data:image/png;base64,${mlB64}';ll.src='data:image/png;base64,${llB64}';
  <\/script></body>`);
  await p2.waitForFunction(() => window.__done, null, { timeout: 30000 });
  const dataUrl = await p2.evaluate(() => window.__done);
  fs.writeFileSync(outPath, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
  await b2.close();
}

for (const z of [15, 16, 17]) {
  const mlPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await bootGba(mlPage);
  await jump(mlPage, HUE_CENTER.lng, HUE_CENTER.lat, z, true);
  report.parity[`z${z}`] = await mlPage.evaluate(() => {
    const parts = window.__maplibreProto.map.queryRenderedFeatures({ layers: ['base-gba-parts-fill'] });
    const cnt = (id) => parts.filter((f) => f.properties?.id === id).length;
    return { partsRendered: parts.length, vinpearl: cnt('vinpearl'), indochine: cnt('indochine'), imperial: cnt('imperial') };
  });
  const mlPng = await mlPage.screenshot({ type: 'png' });
  await mlPage.close();

  const llPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await bootLeaflet(llPage);
  await jumpLeaflet(llPage, HUE_CENTER.lng, HUE_CENTER.lat, z + 1);
  const llPng = await llPage.screenshot({ type: 'png' });
  await llPage.close();

  await stitchSideBySide(mlPng, llPng, path.join(outDir, `parity-z${z}.png`));
}

fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

await browser.close();