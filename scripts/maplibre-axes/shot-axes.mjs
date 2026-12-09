#!/usr/bin/env node
/**
 * Chụp A–F MapLibre + Leaflet sau click thật (dock/mag + droplist).
 * Không gọi __maplibreShowAxis / showAxis / setLevel nội bộ.
 *
 *   node scripts/maplibre-axes/shot-axes.mjs --base=https://cursor-maplibre-axes-panels-188c-qh-hue.donghoangsxd.workers.dev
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

const AXES = [
  { id: 'hanhchinh', file: 'a-hanh-chinh', body: '#axisWardList' },
  { id: 'quyhoach', file: 'b-quy-hoach', body: '#projectList, #qhc25Layers' },
  { id: 'hatang', file: 'c-htkt', body: '#browseNganh' },
  { id: 'xahoi', file: 'd-htxh', body: '#xahoiList' },
  { id: 'kientruc', file: 'e-kien-truc', body: '#axisKienTruc' },
  { id: 'dautu', file: 'f-dau-tu', body: '#axisDauTu, #dtList' }
];

async function loadPw() {
  try {
    return require(path.join(root, 'node_modules/playwright-core'));
  } catch {
    return require('playwright-core');
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitMapIdle(page, ms = 8000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    // Gỡ phủ #mapPlan trống nếu còn sót.
    if (!document.body.classList.contains('compare-on')) {
      document.body.classList.remove('plan-on');
    }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function mapProbe(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false, reason: 'no-map' };
    const planOn = document.body.classList.contains('plan-on');
    const compareOn = document.body.classList.contains('compare-on');
    const satVis = map.getLayer('basemap-sat-fill')
      ? map.getLayoutProperty('basemap-sat-fill', 'visibility')
      : 'missing';
    let feats = 0;
    let planFeats = 0;
    try {
      const c = map.project(map.getCenter());
      const box = [[c.x - 80, c.y - 80], [c.x + 80, c.y + 80]];
      const all = map.queryRenderedFeatures(box);
      feats = all.length;
      planFeats = all.filter((f) => String(f.layer?.id || '').startsWith('plan-')).length;
    } catch { /* */ }
    const info = window.__maplibreProto?.paintInfo;
    const qhpk = info?.isPlanVisible?.('qhpk_2000');
    const qhc = info?.isPlanVisible?.('qhc_10000');
    return {
      ok: satVis !== 'none' && !(planOn && !compareOn),
      satVis,
      planOn,
      compareOn,
      covered: planOn && !compareOn,
      feats,
      planFeats,
      qhpk,
      qhc,
      level: document.getElementById('qhLevelSelect')?.value || '',
      active: document.getElementById('layerMain')?.dataset?.active || ''
    };
  });
}

async function openAxis(page, axis) {
  const dock = page.locator(`#axisDock [data-axis-dock="${axis}"]`);
  if (await dock.count()) await dock.first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(200);
  const on = await page.evaluate(
    (want) => document.getElementById('layerMain')?.dataset?.active === want,
    axis
  );
  if (!on) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(120);
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(400);
  await waitMapIdle(page);
}

async function shotEngine(browser, engine) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent: UA
  });
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&intro=0`
    : `${BASE}/?intro=0`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180000 });
    await page.waitForFunction(
      () => !!window.__maplibreAxes || document.getElementById('layerMain')?.dataset?.active,
      null,
      { timeout: 90000 }
    ).catch(() => {});
    await waitMapIdle(page, 12000);
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map.leaflet-container'), null, { timeout: 180000 });
  }
  await closeIntro(page);
  await page.waitForTimeout(600);

  const results = [];
  for (const ax of AXES) {
    await openAxis(page, ax.id);
    if (engine === 'maplibre' && ax.id === 'quyhoach') {
      // Mặc định list B thường là qhc25 (không lô PMTiles) — chọn qhpk để ảnh thấy lớp.
      await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
      await waitMapIdle(page, 10000);
    }
    const meta = await page.evaluate((want) => {
      const active = document.getElementById('layerMain')?.dataset?.active;
      const pane = document.querySelector(`#layerMain [data-main-pane="${want}"]`);
      const text = (pane?.innerText || '').replace(/\s+/g, ' ').trim();
      return { active, textLen: text.length, head: text.slice(0, 100) };
    }, ax.id);
    const probe = engine === 'maplibre' ? await mapProbe(page) : null;
    const file = `${engine}-${ax.file}.png`;
    await page.screenshot({ path: path.join(OUT, file), fullPage: false });
    results.push({ engine, axis: ax.id, file, ...meta, probe });
  }

  if (engine === 'maplibre') {
    // Toggle lớp trục C: tắt/bật sector CN qua checkbox thật + GL visibility.
    await openAxis(page, 'hatang');
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [107.5905, 16.4637], zoom: 13 }); } catch { /* */ }
    });
    await waitMapIdle(page, 8000);
    // Bật một lớp CN nếu có API.
    await page.evaluate(() => {
      const api = window.__maplibreInfra;
      if (api?.setLayerVisible) {
        for (const key of ['cn_giao_thong', 'cn_cap_nuoc', 'cn_sdd', 'cn_cap_dien']) {
          try { api.setLayerVisible(key, true); } catch { /* */ }
        }
      }
      const chk = document.querySelector(
        '#browseNganh input[type="checkbox"][data-cn-layer], #browseNganh input[type="checkbox"]'
      );
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await waitMapIdle(page, 8000);
    const beforeProbe = await mapProbe(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-before-toggle.png'), fullPage: false });
    const toggled = await page.evaluate(() => {
      const api = window.__maplibreInfra;
      const keys = ['cn_giao_thong', 'cn_cap_nuoc', 'cn_sdd', 'cn_cap_dien'];
      if (api?.setLayerVisible) {
        for (const key of keys) {
          try { api.setLayerVisible(key, false); } catch { /* */ }
        }
      }
      const chk = document.querySelector(
        '#browseNganh input[type="checkbox"][data-cn-layer], #browseNganh input[type="checkbox"]'
      );
      if (!chk) return { ok: !!api, via: 'api-only', was: true, now: false };
      const was = chk.checked;
      chk.checked = false;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, id: chk.id || chk.getAttribute('data-cn-layer') || 'anon', was, now: chk.checked };
    });
    await waitMapIdle(page, 8000);
    const afterProbe = await mapProbe(page);
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-after-toggle.png'), fullPage: false });
    results.push({
      engine,
      axis: 'hatang-toggle',
      file: 'maplibre-c-after-toggle.png',
      toggled,
      beforeProbe,
      afterProbe
    });
  }

  // Droplist B: QHC25 (không lô gộp) → QHPK (lô màu) — khác rõ trên GL.
  await openAxis(page, 'quyhoach');
  await page.locator('#qhLevelSelect').selectOption('qhc25').catch(() => {});
  await waitMapIdle(page, 8000);
  const p25 = engine === 'maplibre' ? await mapProbe(page) : null;
  await page.screenshot({ path: path.join(OUT, `${engine}-b-qhc25.png`), fullPage: false });
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await waitMapIdle(page, 10000);
  const ppk = engine === 'maplibre' ? await mapProbe(page) : null;
  await page.screenshot({ path: path.join(OUT, `${engine}-b-qhpk.png`), fullPage: false });
  results.push({ engine, axis: 'b-levels', qhc25: p25, qhpk: ppk });

  const paintMs = engine === 'maplibre'
    ? await page.evaluate(() => window.__maplibreMetrics?.afterLoad?.ms ?? null)
    : null;

  await page.close();
  return { results, paintMs };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.CHROME_CHANNEL || undefined,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const report = { base: BASE, at: new Date().toISOString(), engines: {} };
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
