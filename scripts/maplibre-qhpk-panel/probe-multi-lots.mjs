#!/usr/bin/env node
/** So ≥5 lô / ≥3 đồ án QHPK: enrich MapLibre vs facility Sheet. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8790').slice(7);
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const pw = require(path.join(root, 'node_modules/playwright-core') !== root
  ? (() => { try { return path.join(root, 'node_modules/playwright-core'); } catch { return 'D:/QH-Hue-maplibre-step1/node_modules/playwright-core'; } })()
  : 'D:/QH-Hue-maplibre-step1/node_modules/playwright-core');

let Playwright;
try { Playwright = require(path.join(root, 'node_modules/playwright-core')); }
catch { Playwright = require('D:/QH-Hue-maplibre-step1/node_modules/playwright-core'); }

/** Lô INFRA đã biết có plan trên Sheet (id promote = slug_rawId). */
const SAMPLES = [
  { scheme: 'qhpk-tt-phia-nam-0f29aa49', name: 'QHPK TT phía Nam', rawId: 'YT-108', ten_lo: 'YT.A-01' },
  { scheme: 'qhpk-tt-phia-nam-0f29aa49', name: 'QHPK TT phía Nam', rawId: 'THPT-01', ten_lo: null },
  { scheme: 'qhpk-an-cuu-4f8a1c2e', name: null, rawId: null, skip: true }
];

const browser = await Playwright.chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => { try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ } });
await page.goto(`${BASE}/?engine=maplibre&v=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.evaluate(async () => {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
    await Promise.all(regs.map((r) => r.unregister()));
  } catch { /* */ }
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
await page.waitForFunction(() => !!window.__maplibreLots?.api, { timeout: 90000 });
await page.evaluate(async () => {
  const { state } = await import('/js/state.js');
  if ((state.rawDataList || []).length) return;
  await new Promise((r) => {
    const t = setTimeout(r, 25000);
    document.addEventListener('infra:ready', () => { clearTimeout(t); r(); }, { once: true });
  });
});

const report = await page.evaluate(async () => {
  const { state } = await import('/js/state.js');
  const enrich = await import('/js/maplibre/lots/enrich.js');
  const { schemesForLevel } = await import('/js/facetStore.js').catch(() => ({ schemesForLevel: () => [] }));
  let schemes = [];
  try {
    const { allSchemeCatalog } = await import('/js/maplibre/planCatalog.js');
    schemes = (allSchemeCatalog?.() || []).filter((s) => s.level === 'qhpk' || String(s.slug || '').startsWith('qhpk-'));
  } catch { /* */ }

  // Lấy tối đa 3 đồ án, mỗi đồ án vài facility có plan từ Sheet (cùng tenQH).
  const byProject = new Map();
  for (const p of [...(state.rawDataList || []), ...(state.planDataList || [])]) {
    if (!p?.plan || p.plan.coverage == null) continue;
    const ten = String(p.tenQH || '').trim();
    if (!ten || !/^QHPK\b/i.test(ten)) continue;
    if (!byProject.has(ten)) byProject.set(ten, []);
    const arr = byProject.get(ten);
    if (arr.length < 3) arr.push(p);
  }
  const projects = [...byProject.entries()].slice(0, 3);
  const rows = [];
  for (const [tenQH, facilities] of projects) {
    const slugRow = schemes.find((s) => s.name === tenQH);
    const slug = slugRow?.slug || '';
    for (const fac of facilities) {
      const feat = {
        type: 'Feature',
        source: 'plan-qhpk_2000',
        id: slug ? `${slug}_${fac.id}` : fac.id,
        properties: {
          id: slug ? `${slug}_${fac.id}` : String(fac.id),
          ma_do_an: slug,
          ten_lo: fac.lotCode || fac.name || fac.id,
          loai_dat: fac.type || '',
          dien_tich_m2: fac.size || fac.sizeQH || 0
        }
      };
      const got = await enrich.enrichLotMetrics(feat, slugRow ? [slugRow] : []);
      rows.push({
        tenQH,
        id: fac.id,
        sheet: fac.plan,
        enrich: got?.plan || null,
        source: got?.source || null,
        match: !!(got?.plan
          && Number(got.plan.coverage) === Number(fac.plan.coverage)
          && Number(got.plan.floors) === Number(fac.plan.floors)
          && Number(got.plan.far) === Number(fac.plan.far))
      });
    }
  }
  return {
    projectN: projects.length,
    lotN: rows.length,
    okN: rows.filter((r) => r.match).length,
    rows
  };
});

console.log(JSON.stringify(report, null, 2));
await browser.close();
if (report.projectN < 3 || report.lotN < 5 || report.okN < 5) {
  console.error('FAIL multi-lot parity');
  process.exit(1);
}
console.log('multi-lot ok');
