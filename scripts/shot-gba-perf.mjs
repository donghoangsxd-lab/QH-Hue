/**
 * GBA perf parity + 2-min soak (MapLibre native VT + override parts).
 *   BASE_URL=http://127.0.0.1:8794 SOAK_SEC=120 node scripts/shot-gba-perf.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs/screenshots/gba-perf');
fs.mkdirSync(outDir, { recursive: true });

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8794';
const SOAK_SEC = Number(process.env.SOAK_SEC || 120);

const SITES = [
  { slug: 'vinpearl', lng: 107.59419, lat: 16.46312, id: 'vinpearl' },
  { slug: 'indochine', lng: 107.59798, lat: 16.46135, id: 'indochine' },
  { slug: 'imperial', lng: 107.59162, lat: 16.46586, id: 'imperial' }
];

async function loadChromium() {
  const local = process.env.LOCALAPPDATA || '';
  const chrome = [
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win', 'chrome.exe')
  ].find((p) => p && fs.existsSync(p));
  let mod;
  try { mod = await import('playwright-core'); } catch {
    const prefix = path.join(root, '.pw-shot');
    const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
    if (!fs.existsSync(candidate)) {
      spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], { cwd: root, stdio: 'ignore' });
    }
    mod = await import(pathToFileURL(candidate).href);
  }
  return { chromium: mod.chromium || mod.default?.chromium, chrome };
}

async function waitLoadQuiet(page) {
  await page.waitForFunction(() => {
    const n = document.getElementById('dataLoadNotice');
    if (!n) return true;
    const st = getComputedStyle(n);
    return st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0';
  }, null, { timeout: 120000 }).catch(() => { /* */ });
}

function ignorableConsole(text) {
  if (/GSI_LOGGER|accounts\.google/i.test(text)) return true;
  if (/Failed to load resource:.*\b(404|503)\b/.test(text)) return true;
  return false;
}

async function bootGba(page) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(
    () => window.__maplibreAxes?.bootSyncPending === false && !!window.__maplibreProto?.map,
    null,
    { timeout: 180000 }
  );
  await waitLoadQuiet(page);
  await page.evaluate(async () => {
    const gba = document.getElementById('chk_gba');
    if (gba) { gba.checked = true; gba.dispatchEvent(new Event('change', { bubbles: true })); }
    await window.__maplibreGba?.setVisible?.(true);
    await window.__maplibreGba?.whenReady?.();
  });
  await page.waitForFunction(() => {
    const n = window.__maplibreProto?.map?.getSource('base-gba-parts-fc')?.serialize?.()?.data?.features?.length ?? 0;
    return n > 0;
  }, null, { timeout: 180000 });
  await page.evaluate(async () => {
    const m = window.__maplibreProto.map;
    for (const L of m.getStyle().layers) {
      if (L.id.startsWith('base-gba')) continue;
      if (L.id.startsWith('qhc') || L.id.startsWith('qhpk') || L.id.startsWith('qhct')
        || L.id.startsWith('infra-') || L.id.startsWith('gt25-') || L.id.startsWith('cadastre')) {
        try { m.setLayoutProperty(L.id, 'visibility', 'none'); } catch { /* */ }
      }
    }
  });
  await page.waitForTimeout(1500);
}

async function jumpMl(page, lng, lat, z) {
  await page.evaluate(({ lng, lat, z }) => {
    window.__maplibreProto.map.jumpTo({ center: [lng, lat], zoom: z });
  }, { lng, lat, z });
  await page.waitForTimeout(2500);
  await waitLoadQuiet(page);
}

async function bootLeaflet(page) {
  await page.goto(`${BASE}/?engine=leaflet&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitLoadQuiet(page);
  await page.waitForFunction(() => !!window.L && !!document.querySelector('.leaflet-container'), null, { timeout: 120000 });
  await page.evaluate(() => {
    const gba = document.getElementById('chk_gba');
    if (gba) { gba.checked = true; gba.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(2500);
}

async function jumpLeaflet(page, lng, lat, z) {
  await page.evaluate(({ lng, lat, z }) => {
    const m = window.__qhMap || window.__leafletMap || window.map;
    if (m?.setView) m.setView([lat, lng], z, { animate: false });
  }, { lng, lat, z });
  await page.waitForTimeout(2500);
}

async function stitch(chromium, chrome, mlBuf, llBuf, outPath, label) {
  const b2 = await chromium.launch({ headless: true, executablePath: chrome, args: ['--no-sandbox'] });
  const p2 = await b2.newPage();
  await p2.setContent(`<body style="margin:0"><canvas id="c"></canvas><script>
    const ml=new Image(),ll=new Image();let n=0;
    function draw(){if(++n<2)return;const w=ml.width+ll.width,h=Math.max(ml.height,ll.height);
    const c=document.getElementById('c');c.width=w;c.height=h;const x=c.getContext('2d');
    x.fillStyle='#1e293b';x.fillRect(0,0,w,h);x.drawImage(ll,0,0);x.drawImage(ml,ll.width,0);
    x.fillStyle='#fff';x.font='14px sans-serif';x.fillText('Leaflet',8,20);x.fillText('MapLibre',ll.width+8,20);
    x.fillText(${JSON.stringify(label)},8,h-12);window.__d=c.toDataURL('image/png');}
    ml.onload=draw;ll.onload=draw;ml.src='data:image/png;base64,${mlBuf.toString('base64')}';
    ll.src='data:image/png;base64,${llBuf.toString('base64')}';
  <\/script></body>`);
  await p2.waitForFunction(() => window.__d, null, { timeout: 30000 });
  const dataUrl = await p2.evaluate(() => window.__d);
  fs.writeFileSync(outPath, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
  await b2.close();
}

async function partsStats(page, id) {
  return page.evaluate((bid) => {
    const m = window.__maplibreProto.map;
    const parts = m.queryRenderedFeatures({ layers: ['base-gba-parts-fill'] });
    return {
      partsRendered: parts.length,
      siteParts: parts.filter((f) => f.properties?.id === bid).length
    };
  }, id);
}

async function soak(page, seconds) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !ignorableConsole(msg.text())) consoleErrors.push(msg.text());
  });
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
  const heapStart = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  await jumpMl(page, 107.59419, 16.46312, 16);
  const tEnd = Date.now() + seconds * 1000;
  let steps = 0;
  while (Date.now() < tEnd) {
    await page.evaluate(() => {
      const m = window.__maplibreProto.map;
      const c = m.getCenter();
      const z = m.getZoom();
      m.easeTo({
        center: [c.lng + (Math.random() - 0.5) * 0.012, c.lat + (Math.random() - 0.5) * 0.008],
        zoom: Math.min(17.5, Math.max(13, z + (Math.random() - 0.5) * 1.2)),
        duration: 400
      });
    });
    await page.waitForTimeout(450);
    steps += 1;
  }
  await page.waitForTimeout(2000);
  const heapEnd = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  return { heapStart, heapEnd, steps, consoleErrors, pageErrors };
}

const { chromium, chrome } = await loadChromium();
const browser = await chromium.launch({
  headless: true, executablePath: chrome, args: ['--no-sandbox', '--enable-precise-memory-info']
});

const report = { base: BASE, at: new Date().toISOString(), parity: {}, soak: {} };
const clipSpec = { w: 560, h: 560 };

for (const site of SITES) {
  for (const z of [16, 17]) {
    const key = `${site.slug}-z${z}`;
    const vp = { width: 1280, height: 800 };
    const mlPage = await browser.newPage({ viewport: vp });
    await bootGba(mlPage);
    await jumpMl(mlPage, site.lng, site.lat, z);
    report.parity[key] = await partsStats(mlPage, site.id);
    const vs = mlPage.viewportSize();
    const clip = {
      x: Math.floor(vs.width / 2 - clipSpec.w / 2),
      y: Math.floor(vs.height / 2 - clipSpec.h / 2),
      width: clipSpec.w, height: clipSpec.h
    };
    const mlPng = await mlPage.screenshot({ type: 'png', clip });
    await mlPage.close();

    const llPage = await browser.newPage({ viewport: vp });
    await bootLeaflet(llPage);
    await jumpLeaflet(llPage, site.lng, site.lat, z);
    const llPng = await llPage.screenshot({ type: 'png', clip });
    await llPage.close();

    const outPath = path.join(outDir, `parity-${site.slug}-z${z}.png`);
    await stitch(chromium, chrome, mlPng, llPng, outPath, `${site.slug} z${z}`);
    report.parity[key].out = path.basename(outPath);
  }
}

const soakPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await bootGba(soakPage);
report.soak = await soak(soakPage, SOAK_SEC);
report.soak.errorCount = report.soak.consoleErrors.length + report.soak.pageErrors.length;
if (report.soak.heapStart && report.soak.heapEnd) {
  report.soak.heapDeltaPct = ((report.soak.heapEnd - report.soak.heapStart) / report.soak.heapStart) * 100;
}
await soakPage.close();
await browser.close();

fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));