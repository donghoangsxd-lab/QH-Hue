#!/usr/bin/env node
/**
 * Chụp A–F MapLibre + Leaflet sau click thật (dock/mag + droplist).
 * Không gọi __maplibreShowAxis / showAxis / setLevel nội bộ.
 *
 *   node scripts/maplibre-axes/shot-axes.mjs --base=http://127.0.0.1:8790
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

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8790').replace(/\/$/, '');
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

async function waitMapIdle(page) {
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, 2500);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }).catch(() => {});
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
  await page.waitForTimeout(500);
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
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
    await page.waitForFunction(() => !!window.__maplibreAxes || !!window.__maplibreInfra, null, { timeout: 60000 }).catch(() => {});
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map.leaflet-container'), null, { timeout: 120000 });
  }
  await closeIntro(page);
  await page.waitForTimeout(800);

  const results = [];
  for (const ax of AXES) {
    await openAxis(page, ax.id);
    const meta = await page.evaluate((want) => {
      const active = document.getElementById('layerMain')?.dataset?.active;
      const pane = document.querySelector(`#layerMain [data-main-pane="${want}"]`);
      const text = (pane?.innerText || '').replace(/\s+/g, ' ').trim();
      return { active, textLen: text.length, head: text.slice(0, 100) };
    }, ax.id);
    const file = `${engine}-${ax.file}.png`;
    await page.screenshot({ path: path.join(OUT, file), fullPage: false });
    results.push({ engine, axis: ax.id, file, ...meta });
  }

  // Toggle một lớp trục C (MapLibre + Leaflet): bật/tắt checkbox đầu trong browseNganh nếu có.
  if (engine === 'maplibre') {
    await openAxis(page, 'hatang');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-before-toggle.png'), fullPage: false });
    const toggled = await page.evaluate(() => {
      const chk = document.querySelector('#browseNganh input[type="checkbox"], #htktToolPicks input[type="checkbox"], #layerPaneHaTang input[type="checkbox"]');
      if (!chk) return { ok: false };
      const was = chk.checked;
      chk.checked = !was;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, id: chk.id || chk.getAttribute('data-cn-layer') || 'anon', was, now: chk.checked };
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-after-toggle.png'), fullPage: false });
    results.push({ engine, axis: 'hatang-toggle', file: 'maplibre-c-after-toggle.png', toggled });
  }

  // Droplist B: QHC108 → QHPK sau click selectOption.
  await openAxis(page, 'quyhoach');
  await page.locator('#qhLevelSelect').selectOption('qhc25').catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${engine}-b-qhc25.png`), fullPage: false });
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${engine}-b-qhpk.png`), fullPage: false });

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
