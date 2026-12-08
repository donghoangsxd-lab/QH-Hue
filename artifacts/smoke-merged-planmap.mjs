/**
 * Smoke: mode merged + planMap có lớp plan-*.
 * node artifacts/smoke-merged-planmap.mjs [base]
 */
import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const chrome = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--js-flags=--expose-gc']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => {
  const t = m.text();
  if (/maplibre|error|planMap|Error|clone|thất bại|ready/i.test(t)) {
    console.log('CONSOLE', m.type(), t);
  }
});
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));

await page.goto(`${base}/?engine=maplibre&parity=1&ll=16.4625,107.5865,14`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(3000);
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
});

const info = await page.evaluate(async () => {
  const st = window.__maplibreProto;
  const map = st.map;
  await new Promise((r) => {
    map.once('idle', r);
    setTimeout(r, 8000);
  });
  const layers = (map.getStyle()?.layers || [])
    .filter((l) => String(l.id).startsWith('plan-'))
    .map((l) => l.id);
  const sources = Object.keys(map.getStyle()?.sources || {})
    .filter((s) => s.startsWith('plan-'));

  document.getElementById('btnToggleCompare')?.click();
  // Chờ createPlanMap gán __maplibreProto.planMap (có thể >5s với tile GCS)
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    if (st.planMap) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (st.planMap) {
    await new Promise((r) => {
      st.planMap.once('idle', r);
      setTimeout(r, 8000);
    });
  }

  const planMap = st.planMap;
  const planLayers = planMap
    ? (planMap.getStyle()?.layers || [])
      .filter((l) => String(l.id).startsWith('plan-'))
      .map((l) => l.id)
    : [];
  const planSources = planMap
    ? Object.keys(planMap.getStyle()?.sources || {}).filter((s) => s.startsWith('plan-'))
    : [];
  const slotAdmin = planMap ? !!planMap.getLayer('slot-admin') : false;

  return {
    mode: st.mode,
    layerCount: layers.length,
    sources,
    waitedMs: Date.now() - t0,
    hasPlanMapRef: !!planMap,
    planLayerCount: planLayers.length,
    planLayers: planLayers.slice(0, 20),
    planSources,
    slotAdmin,
    canvasPlan: !!document.querySelector('#mapPlan canvas'),
    bodyPlanOn: document.body.classList.contains('plan-on'),
    paintInfoLayers: st.planPaintInfo?.layerIds?.slice?.(0, 20) || null,
    cloneFn: typeof st.paintInfo?.cloneTo
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
process.exit(info.mode === 'merged' && info.layerCount > 0 && info.planLayerCount > 0 ? 0 : 2);
