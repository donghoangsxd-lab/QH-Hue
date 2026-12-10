#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8790').slice(7);
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function loadPw() {
  for (const c of [
    path.join(root, 'node_modules/playwright-core'),
    'D:\\QH-Hue-maplibre-step1\\node_modules\\playwright-core',
    'playwright-core'
  ]) {
    try { return require(c); } catch { /* */ }
  }
  throw new Error('playwright-core missing');
}

const pw = loadPw();
const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.goto(`${BASE}/?engine=maplibre&v=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
  });
  // Chờ boot MapLibre + initProjectBrief (app.js return sớm).
  await page.waitForFunction(
    () => !!document.getElementById('projectBrief') && !!window.__maplibreProto?.map,
    { timeout: 90000 }
  ).catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.evaluate(async () => {
    const { state } = await import('/js/state.js');
    if ((state.rawDataList || []).length) return;
    await new Promise((r) => {
      const t = setTimeout(r, 25000);
      document.addEventListener('infra:ready', () => { clearTimeout(t); r(); }, { once: true });
    });
  });
  const info = await page.evaluate(async () => {
    const { state } = await import('/js/state.js');
    const enrich = await import('/js/maplibre/lots/enrich.js');
    const map = window.__maplibreProto?.map;
    window.__maplibreSchemeBridge?.setSchemeLotsGl?.(
      'qhpk-tt-phia-nam-0f29aa49',
      true,
      { exclusive: true, zoom: false, level: 'qhpk' }
    );
    await new Promise((r) => setTimeout(r, 1500));
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.includes('plan-qhpk_2000'));
    const feats = map.queryRenderedFeatures({ layers }) || [];
    const yt = feats.find((f) => String(f.properties?.ten_lo || '') === 'YT.A-01'
      || String(f.properties?.id || '').endsWith('_YT-108'));
    const got = yt ? await enrich.enrichLotMetrics(yt, []) : null;
    const mod = await import('/js/projectLayer.js');
    const ok = mod.openProjectByName?.('QHPK TT phía Nam');
    await new Promise((r) => setTimeout(r, 900));
    const brief = document.getElementById('projectBrief');
    return {
      catalogLen: (state.projectCatalog || []).length,
      rawLen: (state.rawDataList || []).length,
      hasBriefEl: !!brief,
      briefHidden: brief?.hidden,
      briefParent: brief?.parentElement?.id,
      focused: state.focusedProject,
      openOk: ok,
      yt: yt ? { id: yt.properties.id, ten_lo: yt.properties.ten_lo } : null,
      enrich: got ? { source: got.source, plan: got.plan, facility: got.facility?.id } : null,
      briefText: brief?.innerText?.replace(/\s+/g, ' ').slice(0, 280)
    };
  });
  console.log(JSON.stringify(info, null, 2));
} finally {
  await browser.close();
}
