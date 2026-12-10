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
  for (let i = 0; i < 12; i += 1) {
    const rep = await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc10' });
    if (rep && !rep.stale && rep.level === 'qhc10') break;
    await sleep(400);
  }
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.584, 16.463], zoom: 16.3 });
  await new Promise((r) => {
    const t = setTimeout(r, 14000);
    map.once('idle', () => { clearTimeout(t); r(); });
  });

  const pats = (map.getStyle()?.layers || [])
    .map((l) => l.id)
    .filter((id) => id.startsWith('plan-qhc_10000-pat-'));

  const detail = pats.slice(0, 8).map((id) => {
    const layer = map.getStyle().layers.find((l) => l.id === id);
    let filter = null;
    let pattern = null;
    let vis = null;
    try { filter = map.getFilter(id); } catch { /* */ }
    try { pattern = map.getPaintProperty(id, 'fill-pattern'); } catch { /* */ }
    try { vis = map.getLayoutProperty(id, 'visibility'); } catch { /* */ }
    const hasImg = pattern ? map.hasImage(pattern) : false;
    let rendered = 0;
    try {
      rendered = map.queryRenderedFeatures(
        [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
        { layers: [id] }
      ).length;
    } catch (e) {
      rendered = `err:${e.message}`;
    }
    // source features matching key
    const key = id.replace('plan-qhc_10000-pat-', '');
    let srcN = 0;
    try {
      const all = map.querySourceFeatures('plan-qhc_10000', { sourceLayer: 'lots' }) || [];
      srcN = all.filter((f) => (f.properties?.loai_dat || f.properties?.l) === key).length;
    } catch { /* */ }
    return {
      id,
      key,
      vis,
      pattern,
      hasImg,
      rendered,
      srcN,
      minzoom: layer?.minzoom,
      filter: JSON.stringify(filter)?.slice(0, 180)
    };
  });

  // Compare QHPK at same zoom if mounted
  const qhpkPats = (map.getStyle()?.layers || [])
    .map((l) => l.id)
    .filter((id) => id.startsWith('plan-qhpk_2000-pat-'));

  return {
    qhcPatN: pats.length,
    detail,
    qhpkPatN: qhpkPats.length,
    whiteN: (() => {
      try {
        return map.queryRenderedFeatures(
          [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
          { layers: ['plan-qhc_10000-white'] }
        ).length;
      } catch { return -1; }
    })(),
    imagesSample: pats.slice(0, 5).map((id) => {
      try {
        const p = map.getPaintProperty(id, 'fill-pattern');
        return { id, p, has: map.hasImage(p) };
      } catch (e) {
        return { id, err: e.message };
      }
    })
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
