/**
 * Chụp MapLibre hoa văn TT16: mặc định slider 0 (nền trong suốt) và slider 100 (nền trắng).
 * Cặp cạnh: trái = 0%, phải = 100%. Tắt nhà/3D, đóng droplist.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { launchBrowser } from '../tests/parity/lib/browser.mjs';

const PNG = createRequire(import.meta.url)('pngjs').PNG;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || 'http://127.0.0.1:8792').replace(/\/$/, '');
const outDir = path.join(root, 'docs', 'screenshots', 'maplibre-tt16');
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORT = { width: 1280, height: 800 };
const Z_LEAFLET = 17;
const Z_MAPLIBRE = Z_LEAFLET - 1;
const Z = Z_MAPLIBRE;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TARGETS = [
  { id: 'dat-hon-hop', keys: ['C-HH', 'O-HH'], search: [[107.5848, 16.4688], [107.5835, 16.4615], [107.585, 16.46], [107.5905, 16.4637], [107.575, 16.47], [107.58, 16.465]] },
  { id: 'dat-o', keys: ['O-NO', 'C-DVO'], search: [[107.5865, 16.4625], [107.5893, 16.4652], [107.591, 16.464]] },
  { id: 'cay-xanh', keys: ['1-CV', 'C-CXDT', 'CX-HC'], search: [[107.5853, 16.4635], [107.5888, 16.4655], [107.582, 16.466]] },
  { id: 'dat-cong-cong', keys: ['CC-DV', 'C-DVCC', 'CQ'], search: [[107.5855, 16.461], [107.5912, 16.4632], [107.587, 16.462]] }
];

function sideBySide(leftBuf, rightBuf) {
  const L = PNG.sync.read(leftBuf);
  const R = PNG.sync.read(rightBuf);
  const gap = 6;
  const w = L.width + gap + R.width;
  const h = Math.max(L.height, R.height);
  const out = new PNG({ width: w, height: h });
  out.data.fill(240);
  const blit = (src, ox) => {
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const si = (src.width * y + x) << 2;
        const di = (out.width * y + (x + ox)) << 2;
        out.data[di] = src.data[si];
        out.data[di + 1] = src.data[si + 1];
        out.data[di + 2] = src.data[si + 2];
        out.data[di + 3] = 255;
      }
    }
  };
  blit(L, 0);
  blit(R, L.width + gap);
  return PNG.sync.write(out);
}

/** Đếm pixel gần trắng trong crop tâm — tự soi trước khi push. */
function countNearWhite(buf, min = 235) {
  const png = PNG.sync.read(buf);
  let white = 0;
  let n = 0;
  const { width, height, data } = png;
  const x0 = Math.floor(width * 0.35);
  const x1 = Math.floor(width * 0.65);
  const y0 = Math.floor(height * 0.35);
  const y1 = Math.floor(height * 0.65);
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (width * y + x) << 2;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      n += 1;
      if (r >= min && g >= min && b >= min) white += 1;
    }
  }
  return { white, n, ratio: n ? white / n : 0 };
}

async function closeUi(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open', 'mag-open');
    document.body.classList.add('right-collapsed');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    const menu = document.getElementById('layerMagMenu');
    if (menu) {
      menu.classList.remove('is-open');
      menu.hidden = true;
      menu.setAttribute('hidden', '');
    }
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll('.engine-notice, #engineNotice, #maplibreLotsPanel').forEach((el) => {
      el.style.display = 'none';
    });
  });
}

async function ensureQhpkVisible(page) {
  await page.evaluate(() => {
    const info = window.__maplibreProto?.paintInfo;
    if (!info?.setPlanVisible) return;
    for (const p of info.plans || []) {
      if (p.kind === 'boundary') continue;
      const on = p.slug === 'qhpk_2000' || p.level === 'qhpk' || /qhpk/i.test(p.slug || '');
      info.setPlanVisible(p.slug, on);
    }
    info.setPlanVisible?.('ranh_do_an', true);
    info.enableSync?.();
    info.resync?.();
  });
}

async function setOpacityPct(page, pct) {
  await page.evaluate(async (v) => {
    const range = document.getElementById('lotOpacity');
    if (range) {
      range.value = String(v);
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try {
      const mod = await import('./js/tt16Symbols.js');
      mod.setLotOpacity?.(v / 100);
    } catch { /* */ }
    await new Promise((r) => setTimeout(r, 120));
    try {
      const info = window.__maplibreProto?.paintInfo;
      info?.setOpacity?.(0.8 * (v / 100));
    } catch { /* */ }
  }, pct);
}

async function hideBuildings(page) {
  await page.evaluate(() => {
    try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
    try {
      const map = window.__maplibreProto?.map;
      for (const l of map?.getStyle()?.layers || []) {
        if (/bldg|building|gba|fill-extrusion|nha/i.test(l.id) && map.getLayer(l.id)) {
          try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
        }
      }
    } catch { /* */ }
    for (const id of ['chk_gba', 'chk_bldg', 'chk_buildings', 'chk_nha']) {
      const el = document.getElementById(id);
      if (el?.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });
}

async function forceFullBleed(page) {
  await page.evaluate(() => {
    document.body.classList.add('right-collapsed', 'panel-collapsed');
    document.getElementById('rpDock')?.classList.add('is-collapsed');
    for (const sel of ['#axisPanel', '.axis-panel', '#maplibreProtoBar', '#engineNotice', '.engine-notice']) {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.display = 'none';
      });
    }
    const el = document.getElementById('map');
    if (el) {
      el.style.setProperty('position', 'fixed', 'important');
      el.style.setProperty('left', '0', 'important');
      el.style.setProperty('top', '0', 'important');
      el.style.setProperty('width', '1280px', 'important');
      el.style.setProperty('height', '800px', 'important');
      el.style.setProperty('margin', '0', 'important');
      el.style.setProperty('z-index', '1', 'important');
    }
    window.__maplibreProto?.map?.resize?.();
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
}

async function prepare(page, ll = null) {
  const bust = Date.now();
  const q = ll
    ? `?engine=maplibre&parity=1&ll=${ll.lat},${ll.lng},${ll.z || Z}&_=${bust}`
    : `?engine=maplibre&parity=1&_=${bust}`;
  await page.goto(`${base}/${q}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await waitMap(page);
  await page.waitForTimeout(800);
  await closeUi(page);
  try {
    await page.evaluate(() => {
      if (typeof window.__maplibreShowAxis === 'function') window.__maplibreShowAxis('quyhoach');
      else document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
    });
  } catch { /* navigation race */ }
  await waitMap(page);
  await page.waitForTimeout(400);
  await closeUi(page);
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  try {
    await page.evaluate(async () => {
      try {
        const { setLevel } = await import('./js/mapLevel.js');
        setLevel('qhpk', { keepView: true });
      } catch { /* */ }
    });
  } catch { /* */ }
  await waitMap(page);
  await page.waitForTimeout(2000);
  await ensureQhpkVisible(page);
  await hideBuildings(page);
  await forceFullBleed(page);
  await ensureQhpkVisible(page);
  await page.waitForTimeout(600);
  try {
    await page.evaluate(() => window.__maplibreProto?.map?.resize?.());
  } catch { /* */ }
  await waitMap(page);
  await page.waitForTimeout(400);
}

async function jump(page, lat, lng, z) {
  await ensureQhpkVisible(page);
  const view = await page.evaluate(async ({ lat, lng, z }) => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [lng, lat], zoom: z, pitch: 0, bearing: 0 });
    const info = window.__maplibreProto.paintInfo;
    if (info?.setPlanVisible) {
      for (const p of info.plans || []) {
        if (p.kind === 'boundary') continue;
        const on = p.slug === 'qhpk_2000' || p.level === 'qhpk' || /qhpk/i.test(p.slug || '');
        info.setPlanVisible(p.slug, on);
      }
      info.setPlanVisible?.('ranh_do_an', true);
    }
    info?.enableSync?.();
    info?.resync?.();
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, 5000);
    });
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      try {
        const layers = (map.getStyle()?.layers || [])
          .map((l) => l.id)
          .filter((id) => /plan-qhpk.*-(solid|white|pat-)/.test(id));
        const vis = layers.filter((id) => {
          try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return false; }
        });
        if (vis.length && map.queryRenderedFeatures({ layers: vis }).length > 0) break;
      } catch { /* */ }
      await new Promise((r) => setTimeout(r, 400));
      info?.resync?.();
    }
    try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng, z: map.getZoom() };
  }, { lat, lng, z });
  await ensureQhpkVisible(page);
  await hideBuildings(page);
  await closeUi(page);
  await ensureQhpkVisible(page);
  await page.waitForTimeout(400);
  return view;
}

async function findSpot(page, target) {
  const want = target.keys;
  for (const [lng, lat] of target.search) {
    await jump(page, lat, lng, Z);
    await setOpacityPct(page, 100);
    const hit = await page.evaluate((keys) => {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const patIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => String(id).includes('-pat-') && map.getLayer(id));
      const w = map.getContainer().clientWidth;
      const h = map.getContainer().clientHeight;
      for (let fy = 0.3; fy <= 0.7; fy += 0.05) {
        for (let fx = 0.3; fx <= 0.7; fx += 0.05) {
          let feats = [];
          try {
            feats = map.queryRenderedFeatures([w * fx, h * fy], { layers: patIds });
          } catch { feats = []; }
          for (const f of feats) {
            const st = map.getFeatureState({
              source: f.source,
              sourceLayer: f.sourceLayer,
              id: f.id
            });
            const key = st?.sk || f.properties?.loai_dat || f.properties?.l;
            if (!key || !keys.includes(key)) continue;
            const ll = map.unproject([w * fx, h * fy]);
            return { key, lat: ll.lat, lng: ll.lng };
          }
        }
      }
      try {
        const srcs = (map.getStyle()?.sources || {});
        for (const sid of Object.keys(srcs)) {
          if (!sid.startsWith('plan-')) continue;
          const feats = map.querySourceFeatures(sid, { sourceLayer: 'lots' }) || [];
          for (const f of feats) {
            const key = f.properties?.loai_dat || f.properties?.l;
            if (!key || !keys.includes(key)) continue;
            const g = f.geometry;
            if (!g) continue;
            let c = null;
            if (g.type === 'Point') c = g.coordinates;
            else if (g.type === 'Polygon') c = g.coordinates[0][0];
            else if (g.type === 'MultiPolygon') c = g.coordinates[0][0][0];
            if (c) return { key, lat: c[1], lng: c[0] };
          }
        }
      } catch { /* */ }
      return null;
    }, want);
    if (hit) return { id: target.id, ...hit, fromQuery: true };
  }
  const [lng, lat] = target.search[0];
  return { id: target.id, key: want[0], lat, lng, fromQuery: false };
}

async function mapShot(page, cropSide = null) {
  const map = page.locator('#map').first();
  await map.waitFor({ state: 'visible', timeout: 30000 });
  if (!cropSide) return map.screenshot({ type: 'png' });
  const box = await map.boundingBox();
  if (!box) return map.screenshot({ type: 'png' });
  const side = Math.min(cropSide, Math.floor(box.width) - 4, Math.floor(box.height) - 4);
  return page.screenshot({
    type: 'png',
    clip: {
      x: Math.round(box.x + (box.width - side) / 2),
      y: Math.round(box.y + (box.height - side) / 2),
      width: side,
      height: side
    }
  });
}

const report = {
  generatedAt: new Date().toISOString(),
  base,
  viewport: VIEWPORT,
  zoomMaplibre: Z_MAPLIBRE,
  note: 'pair-*-slider0-vs-100: trái MapLibre slider 0 (nền trong suốt), phải slider 100 (nền trắng)',
  spots: [],
  shots: [],
  selfCheck: []
};

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: VIEWPORT, userAgent: UA });

await prepare(page);
const spots = [];
for (const t of TARGETS) spots.push(await findSpot(page, t));
report.spots = spots;
console.log('spots', JSON.stringify(spots));

let failSelf = 0;
for (const spot of spots) {
  await prepare(page, { lat: spot.lat, lng: spot.lng, z: Z_MAPLIBRE });
  await jump(page, spot.lat, spot.lng, Z_MAPLIBRE);
  await forceFullBleed(page);
  await hideBuildings(page);
  await closeUi(page);
  await jump(page, spot.lat, spot.lng, Z_MAPLIBRE);
  await forceFullBleed(page);

  await setOpacityPct(page, 0);
  await page.waitForTimeout(1000);
  const full0 = await mapShot(page);
  const crop0 = await mapShot(page, 320);

  await setOpacityPct(page, 100);
  await page.waitForTimeout(1000);
  const full100 = await mapShot(page);
  const crop100 = await mapShot(page, 320);

  fs.writeFileSync(path.join(outDir, `pair-${spot.id}-slider0-vs-100.png`), sideBySide(full0, full100));
  fs.writeFileSync(path.join(outDir, `pair-${spot.id}-slider0-vs-100-crop.png`), sideBySide(crop0, crop100));
  fs.writeFileSync(path.join(outDir, `maplibre-${spot.id}-slider0.png`), full0);
  fs.writeFileSync(path.join(outDir, `maplibre-${spot.id}-slider100.png`), full100);
  fs.writeFileSync(path.join(outDir, `maplibre-${spot.id}-slider0-crop.png`), crop0);
  fs.writeFileSync(path.join(outDir, `maplibre-${spot.id}-slider100-crop.png`), crop100);

  const c0 = countNearWhite(crop0);
  const c100 = countNearWhite(crop100);
  // Slider 0: ít pixel trắng (nền trong suốt). Slider 100: nhiều hơn rõ.
  const ok0 = c0.ratio < 0.35;
  const ok100 = c100.ratio > c0.ratio + 0.08 || c100.white >= 8;
  const check = {
    id: spot.id,
    key: spot.key,
    slider0: c0,
    slider100: c100,
    ok0,
    ok100,
    ok: ok0 && ok100
  };
  report.selfCheck.push(check);
  if (!check.ok) failSelf += 1;
  console.log('self-check', spot.id, check);

  report.shots.push({
    id: spot.id,
    key: spot.key,
    ll: [spot.lat, spot.lng, Z_MAPLIBRE],
    fromQuery: spot.fromQuery
  });
  console.log('shot', spot.id, spot.key);
}

fs.writeFileSync(path.join(outDir, 'shot-report.json'), JSON.stringify(report, null, 2));
await browser.close();
console.log('done', report.shots.length, 'pairs; selfFail=', failSelf);
if (failSelf) process.exitCode = 1;
