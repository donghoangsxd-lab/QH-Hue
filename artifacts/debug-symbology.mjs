import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://127.0.0.1:8790';
const chrome = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => {
  if (/maplibre|symbology|error|Error/i.test(m.text())) console.log('C', m.type(), m.text());
});
page.on('pageerror', (e) => console.log('PE', e.message));

await page.goto(`${base}/?engine=maplibre&parity=1&ll=16.4625,107.5865,14`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(8000);
await page.evaluate(() => {
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open');
});

const info = await page.evaluate(async () => {
  const st = window.__maplibreProto;
  const map = st.map;
  await new Promise((r) => { map.once('idle', r); setTimeout(r, 10000); });
  try { st.paintInfo?.resync?.(); } catch (e) { return { err: String(e) }; }
  await new Promise((r) => setTimeout(r, 1000));

  const sources = {};
  for (const id of ['plan-qhc_10000', 'plan-qhpk_2000', 'plan-qhct_500', 'plan-ranh_do_an']) {
    let n = -1;
    try {
      n = (map.querySourceFeatures(id, { sourceLayer: id.includes('ranh') ? 'ranh' : 'lots' }) || []).length;
    } catch (e) {
      n = `err:${e.message}`;
    }
    sources[id] = {
      exists: !!map.getSource(id),
      loaded: (() => { try { return map.isSourceLoaded(id); } catch { return null; } })(),
      n
    };
  }
  const layers = (map.getStyle()?.layers || [])
    .filter((l) => String(l.id).startsWith('plan-'))
    .map((l) => ({
      id: l.id,
      vis: map.getLayoutProperty(l.id, 'visibility'),
      filter: map.getFilter(l.id)
    }));

  return {
    mode: st.mode,
    symbology: window.__maplibreSymbology,
    sources,
    layers: layers.slice(0, 20),
    paintLayerIds: st.paintInfo?.layerIds?.length,
    sampleProps: (() => {
      try {
        const f = map.querySourceFeatures('plan-qhpk_2000', { sourceLayer: 'lots' })[0];
        return f ? { id: f.id, props: f.properties } : null;
      } catch (e) {
        return String(e);
      }
    })()
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
