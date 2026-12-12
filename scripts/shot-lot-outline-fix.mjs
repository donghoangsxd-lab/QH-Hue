#!/usr/bin/env node
/**
 * Minh hoạ PR lot-outline-fix trên Workers preview (dữ liệu thật).
 * node scripts/shot-lot-outline-fix.mjs
 *   --base=https://cursor-lot-outline-fix-3020-qh-hue.donghoangsxd.workers.dev
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));

function arg(name, fb = '') {
  const h = process.argv.find((a) => a.startsWith(`--${name}=`));
  return h ? h.slice(name.length + 3) : fb;
}

const BASE = (arg('base') || process.env.SHOT_BASE
  || 'https://cursor-lot-outline-fix-3020-qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/lot-outline-fix');
const SHELL_EXPECT = '20261213a';
const SOAK_MS = Number(process.env.SOAK_MS) || 180_000;

const QHPK_SCHEME = 'qhpk-tt-phia-nam-0f29aa49';
const QHPK_SEARCH = 'TT phía Nam';
/** Khu TT phía nam — lô TH.A-01, VH.A-03… (Thuận Hóa). */
const QHPK_CENTER = [107.5879, 16.4617];
const QHCT_OVERLAP = 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce';

/** dinhhuong.json features[3134] — xã A Lưới (vùng k=12). */
const QHC25_BBOX = [107.15256, 16.06668, 107.43519, 16.37745];
const QHC25_CENTER = [107.28636453375266, 16.207227720251726];
const QHC25_GENERATE_ID = 3134;
const QHC25_AREA_HA_EXPECT = 14770.865;

/** Feature vision đã enrich (index mảng = generateId) — khớp features[3134] raw dinhhuong.json. */
function visionEnrichedFeatureAt(enrichedIndex) {
  const raw = JSON.parse(fs.readFileSync(
    path.join(root, 'public/data/qhc2045/dinhhuong.json'),
    'utf8'
  ));
  let ei = -1;
  for (const f of raw.features || []) {
    const p = f?.properties || {};
    const L = p.L;
    if (L !== 'v' && L !== 'n' && L !== 'x' && L !== 'r') continue;
    if (L === 'n' && Number(p.k) === 2) continue;
    ei += 1;
    if (ei !== enrichedIndex) continue;
    return {
      type: 'Feature',
      id: enrichedIndex,
      geometry: f.geometry,
      properties: {
        ...p,
        id: enrichedIndex + 1,
        cap: 'qhc25',
        pickLevel: 'qhc25',
        ma_do_an: 'qhc-hue-2045'
      }
    };
  }
  throw new Error(`không tìm thấy vision enriched index ${enrichedIndex}`);
}

const QHC25_SELECT_FEAT = visionEnrichedFeatureAt(QHC25_GENERATE_ID);

function loadPw() {
  const cands = [
    path.join(root, 'node_modules/playwright-core'),
    'playwright-core'
  ];
  let last;
  for (const c of cands) {
    try { return require(c); } catch (e) { last = e; }
  }
  throw last || new Error('playwright-core missing');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe')
  ].filter(Boolean).find((p) => fs.existsSync(p));
}

async function waitShell(base) {
  const url = `${base}/js/gbaVersion.js`;
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    try {
      const t = await fetch(url, { cache: 'no-store' }).then((r) => r.text());
      const m = /SHELL_V\s*=\s*'([^']+)'/.exec(t);
      if (m?.[1] === SHELL_EXPECT) return m[1];
      console.log('[waitShell]', m?.[1] || 'no-match', '≠', SHELL_EXPECT);
    } catch (err) {
      console.log('[waitShell] fetch err', err?.message || err);
    }
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error(`preview chưa có SHELL_V ${SHELL_EXPECT}`);
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitIdle(page, ms = 12_000) {
  await page.evaluate((timeout) => new Promise((resolve) => {
    const map = window.__maplibreProto?.map;
    if (!map) return setTimeout(resolve, 800);
    const t = setTimeout(resolve, timeout);
    map.once('idle', () => { clearTimeout(t); resolve(); });
  }), ms).catch(() => {});
  await sleep(400);
}

async function prepPage(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll(
      '#overviewPanel, #introOverlay, #whatsNewPanel, .ov-root'
    ).forEach((el) => { el.hidden = true; el.style.display = 'none'; });
    document.body.classList.remove('right-collapsed', 'panel-collapsed', 'intro-open', 'overview-open');
  });
}

async function waitBoot(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180_000 });
  for (let i = 0; i < 40; i += 1) {
    const ok = await page.evaluate(() => !!(window.__maplibreAxes && window.__maplibreContext));
    if (ok) break;
    await sleep(1000);
  }
  await page.waitForFunction(
    () => !!window.__maplibreAxes?.applyLevelToGl && !!window.__maplibreSchemeBridge?.setSchemeLotsGl,
    null,
    { timeout: 120_000 }
  );
}

/** Boot MapLibre qhpk tắt lại sau map idle (race sync trục B mặc định) — gọi lại sau mỗi idle. */
async function armQhpk(page, { scheme = QHPK_SCHEME, withQhct = null } = {}) {
  await page.evaluate(({ scheme: s, qhct }) => {
    window.__maplibreShowAxis?.('quyhoach');
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreAxes?.applyLevelToGl?.('qhpk');
    window.__maplibreSchemeBridge?.setSchemeLotsGl?.(s, true, {
      exclusive: true,
      zoom: false,
      level: 'qhpk'
    });
    const info = window.__maplibreProto?.paintInfo;
    if (qhct) {
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.setPlanVisible?.(qhct, true);
      info?.setSchemeVisible?.(qhct, true);
    }
    info?.resync?.();
  }, { scheme, qhct: withQhct });
}

async function rearmQhpkOnly(page, scheme = QHPK_SCHEME) {
  await page.evaluate((s) => {
    window.__maplibreAxes?.applyLevelToGl?.('qhpk');
    const info = window.__maplibreProto?.paintInfo;
    info?.setSchemeVisible?.(s, true);
    info?.resync?.();
  }, scheme);
}

async function jumpQhpk(page, lng, lat, zoom) {
  await page.evaluate(({ lng, lat, zoom }) => {
    const map = window.__maplibreProto?.map;
    map?.stop();
    map?.jumpTo({ center: [lng, lat], zoom, animate: false });
  }, { lng, lat, zoom });
  await waitIdle(page, 20_000);
  await rearmQhpkOnly(page);
  await page.evaluate(({ lng, lat, zoom }) => {
    const map = window.__maplibreProto?.map;
    map?.stop();
    map?.jumpTo({ center: [lng, lat], zoom, animate: false });
  }, { lng, lat, zoom });
  await sleep(3000);
}

async function openQuyHoach(page) {
  await page.evaluate(() => {
    window.__maplibreShowAxis?.('quyhoach');
    window.showAxis?.('quyhoach');
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
  });
  await sleep(500);
}

async function armQhc25(page) {
  await page.evaluate(async () => {
    window.__maplibreShowAxis?.('quyhoach');
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreAxes?.applyLevelToGl?.('qhc25');
    let rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
    if (rep?.stale) {
      await new Promise((r) => setTimeout(r, 500));
      rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
    }
    return rep?.stale;
  });
}

async function fitBbox(page, bbox) {
  await page.evaluate((b) => {
    const [w, s, e, n] = b;
    const map = window.__maplibreProto?.map;
    map?.fitBounds([[w, s], [e, n]], { padding: 56, animate: false, duration: 0 });
  }, bbox);
  await waitIdle(page, 14_000);
}

async function diagQhpkAtCenter(page, schemeSlug) {
  return page.evaluate((slug) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false };
    const c = map.getCenter();
    const p = map.project(c);
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhpk_2000-(solid|white|pat-|line)/.test(id));
    const fillLayers = layers.filter((id) => /solid|white|pat-/.test(id));
    const feats = map.queryRenderedFeatures(p, { layers: fillLayers });
    const schemeLots = feats.filter((f) => {
      const ma = String(f.properties?.ma_do_an || f.properties?.s || '');
      return ma === slug || ma.includes('tt-phia-nam');
    });
    const lineSrc = map.getSource('plan-qhpk_2000-outline');
    const lineData = lineSrc?._data;
    const lineFeats = lineData?.features?.length ?? 0;
    const sampleCodes = schemeLots.slice(0, 5).map((f) => f.properties?.ma || f.properties?.m || f.properties?.ten);
    return {
      zoom: map.getZoom(),
      center: [c.lng, c.lat],
      hatchFeats: feats.length,
      schemeLots: schemeLots.length,
      lotCodes: sampleCodes,
      lineGeoJsonFeats: lineFeats,
      lineLayer: !!map.getLayer('plan-qhpk_2000-line')
    };
  }, schemeSlug);
}

async function selectQhc25Zone(page, featPayload) {
  return page.evaluate(async (feat) => {
    const api = window.__maplibreLots?.api;
    if (!api?.selectFeature) return { ok: false, reason: 'no-api' };
    const wired = {
      ...feat,
      source: 'axis-qhc25-vision',
      layer: { id: 'axis-qhc25-vision-fill' }
    };
    api.clear?.();
    api.selectFeature(wired);
    await new Promise((r) => setTimeout(r, 2000));
    const panel = document.getElementById('maplibreLotsPanel');
    const areaText = document.querySelector('#planInfoSlot')?.innerText || '';
    return {
      ok: true,
      id: wired.id,
      propsId: wired.properties?.id,
      k: wired.properties?.k,
      panelOpen: !!panel?.classList.contains('is-open'),
      areaSnippet: areaText.match(/[\d.,]+\s*ha/i)?.[0] || areaText.slice(0, 240)
    };
  }, featPayload);
}

async function runSoak(page, report) {
  console.log('[soak] start', SOAK_MS, 'ms');
  const waypoints = [
    { lng: 107.59, lat: 16.4637, z: 14 },
    { lng: 107.286, lat: 16.207, z: 11 },
    { lng: 107.58, lat: 16.47, z: 17 },
    { lng: 107.612, lat: 16.456, z: 16 },
    { lng: 107.25, lat: 16.25, z: 12 }
  ];
  const t0 = Date.now();
  let step = 0;
  while (Date.now() - t0 < SOAK_MS) {
    const wp = waypoints[step % waypoints.length];
    await jumpQhpk(page, wp.lng, wp.lat, wp.z + (step % 3) * 0.5);
    step += 1;
    await sleep(2500);
  }
  report.soak = { ms: SOAK_MS, steps: step };
}

const shell = await waitShell(BASE);
console.log('preview SHELL_V', shell);

const { chromium } = loadPw();
const browser = await chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: [
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--disable-dev-shm-usage'
  ]
});

const report = {
  base: BASE,
  shell,
  shots: [],
  consoleErrors: []
};
const consoleErrors = [];

fs.mkdirSync(OUT, { recursive: true });

const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block'
});
const page = await context.newPage();
page.setDefaultTimeout(180_000);
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    const t = msg.text();
    if (/favicon|404.*\.png/i.test(t)) return;
    consoleErrors.push(t.slice(0, 300));
  }
});
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${(err?.message || err).slice(0, 300)}`));

try {
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await waitBoot(page);
  await prepPage(page);

  // --- (a) QHPK Thuận Hóa z15–z18 ---
  await armQhpk(page);
  console.log('[qhpk] armed', QHPK_SCHEME);
  for (const z of [15, 16, 17, 18]) {
    await jumpQhpk(page, QHPK_CENTER[0], QHPK_CENTER[1], z);
    const diag = await diagQhpkAtCenter(page, QHPK_SCHEME);
    const name = `qhpk-thuan-hoa-z${z}.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, name) });
    report.shots.push({ file: name, z, diag });
    console.log(name, diag);
  }

  // --- (c) QHPK + QHCT z17 ---
  await armQhpk(page, { withQhct: QHCT_OVERLAP });
  await jumpQhpk(page, QHPK_CENTER[0], QHPK_CENTER[1], 17);
  const overlapName = 'qhpk-qhct-overlap-z17.png';
  await page.locator('#map').screenshot({ path: path.join(OUT, overlapName) });
  report.shots.push({ file: overlapName, note: 'qhpk+qhct overlap' });

  // --- (b) QHC25 zone 3134 ---
  await armQhc25(page);
  await page.waitForFunction(
    () => !!window.__maplibreProto?.map?.getSource('axis-qhc25-vision'),
    null,
    { timeout: 120_000 }
  ).catch(() => {});

  for (const z of [10, 12, 14]) {
    await fitBbox(page, QHC25_BBOX);
    await page.evaluate(({ lng, lat, zoom }) => {
      window.__maplibreProto?.map?.jumpTo({ center: [lng, lat], zoom, animate: false });
    }, { lng: QHC25_CENTER[0], lat: QHC25_CENTER[1], zoom: z });
    await waitIdle(page, 12_000);
    await armQhc25(page);
    const sel = await selectQhc25Zone(page, QHC25_SELECT_FEAT);
    await waitIdle(page, 8000);
    const mapName = `qhc25-zone3134-z${z}.png`;
    await page.screenshot({ path: path.join(OUT, mapName), fullPage: false });
    const cardName = `qhc25-zone3134-z${z}-card.png`;
    const slot = page.locator('#planInfoSlot');
    if (await slot.count()) {
      await slot.first().screenshot({ path: path.join(OUT, cardName) }).catch(async () => {
        await page.screenshot({ path: path.join(OUT, cardName) });
      });
    }
    report.shots.push({
      file: mapName,
      card: cardName,
      z,
      select: sel,
      areaExpectHa: QHC25_AREA_HA_EXPECT
    });
    console.log(mapName, sel);
    await page.evaluate(() => window.__maplibreLots?.api?.clear?.());
    await sleep(400);
  }

  // --- soak 3 phút ---
  await runSoak(page, report);
  report.consoleErrors = [...new Set(consoleErrors)];
  report.consoleErrorCount = report.consoleErrors.length;

  fs.writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log('shot-lot-outline-fix ok', OUT, 'consoleErrors=', report.consoleErrorCount);
} finally {
  await browser.close();
}