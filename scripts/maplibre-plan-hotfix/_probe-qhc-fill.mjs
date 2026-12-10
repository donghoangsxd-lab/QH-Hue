import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { launchBrowser } = await import(pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href);
const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
await page.goto('http://127.0.0.1:8791/?engine=maplibre', {
  waitUntil: 'domcontentloaded',
  timeout: 180000
});
await page.waitForFunction(
  () => !!window.__maplibreProto?.map && !!window.__maplibreAxes,
  null,
  { timeout: 120000 }
);

const info = await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const paint = (map, id, prop) => {
    try { return map.getPaintProperty(id, prop); } catch { return null; }
  };
  const layout = (map, id, prop) => {
    try { return map.getLayoutProperty(id, prop); } catch { return null; }
  };
  for (let i = 0; i < 12; i += 1) {
    const rep = await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc10' });
    if (rep && !rep.stale && rep.level === 'qhc10') break;
    await sleep(400);
  }
  await window.__maplibreAxes.ensureQhc10CatalogRanh?.(true);
  const map = window.__maplibreProto.map;

  const q = (ids) => {
    const ok = ids.filter((id) => map.getLayer(id));
    if (!ok.length) return 0;
    try {
      return map.queryRenderedFeatures(
        [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
        { layers: ok }
      ).length;
    } catch (e) {
      return `err:${e.message}`;
    }
  };

  async function atZoom(z) {
    map.jumpTo({ center: [107.584, 16.463], zoom: z });
    await new Promise((r) => {
      const t = setTimeout(r, 12000);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
    const solid = 'plan-qhc_10000-solid';
    const white = 'plan-qhc_10000-white';
    const line = 'plan-qhc_10000-line';
    const pats = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.startsWith('plan-qhc_10000-pat-'));
    const sample = map.queryRenderedFeatures(
      [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
      { layers: [solid, white, line, ...pats].filter((id) => map.getLayer(id)) }
    ).slice(0, 5).map((f) => ({
      layer: f.layer?.id,
      loai: f.properties?.loai_dat || f.properties?.l,
      ma: String(f.properties?.ma_do_an || '').slice(0, 40)
    }));
    return {
      z: map.getZoom(),
      solid: q([solid]),
      white: q([white]),
      line: q([line]),
      catalog: q(['axis-qhc10-catalog-ranh-line', 'axis-qhc10-catalog-ranh-fill']),
      patN: pats.length,
      patFeats: q(pats),
      solidOp: paint(map, solid, 'fill-opacity'),
      whiteOp: paint(map, white, 'fill-opacity'),
      solidVis: layout(map, solid, 'visibility'),
      whiteVis: layout(map, white, 'visibility'),
      lineVis: layout(map, line, 'visibility'),
      sample,
      pats: pats.slice(0, 12)
    };
  }

  const z15 = await atZoom(15.5);
  const z16 = await atZoom(16.2);
  return {
    z15,
    z16,
    sym: window.__maplibreSymbology || null,
    checkedN: document.querySelectorAll('[data-ml-scheme]:checked').length,
    totalSchemes: document.querySelectorAll('[data-ml-scheme]').length,
    unchecked: [...document.querySelectorAll('[data-ml-scheme]:not(:checked)')]
      .map((el) => el.getAttribute('data-ml-scheme'))
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
