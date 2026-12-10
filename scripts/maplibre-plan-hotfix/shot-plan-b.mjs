#!/usr/bin/env node
/**
 * Chụp cặp MapLibre / Leaflet cùng khung — hotfix trục B.
 * Cùng tâm; MapLibre zoom = Leaflet zoom − 1; cùng tab/đồ án; kèm crop.
 *
 *   node scripts/maplibre-plan-hotfix/shot-plan-b.mjs --base=http://127.0.0.1:PORT
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-plan-hotfix');
const CROP = { x: 520, y: 220, width: 420, height: 420 };

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function closeChrome(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll('.maplibre-lots-toast, .toast, .data-load-notice').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.getElementById('dataLoadNotice')?.setAttribute('hidden', '');
  });
}

async function waitIdle(page, engine, ms = 10000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1200);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, timeout);
      try { map.once('idle', () => { clearTimeout(t); resolve(); }); }
      catch { clearTimeout(t); resolve(); }
    });
  }, ms);
}

/** Cùng tâm [lng, lat]; Leaflet z; MapLibre z−1. */
async function setFrame(page, engine, { lng, lat, leafletZoom }) {
  const z = engine === 'maplibre' ? Math.max(1, leafletZoom - 1) : leafletZoom;
  await page.evaluate(({ engine, lng, lat, z }) => {
    if (engine === 'maplibre') {
      window.__maplibreProto?.map?.jumpTo?.({ center: [lng, lat], zoom: z });
      return;
    }
    const m = window.map || window.__qhParityMap;
    m?.setView?.([lat, lng], z, { animate: false });
  }, { engine, lng, lat, z });
  return { lng, lat, z, leafletZoom };
}

async function openAxisB(page, engine, level) {
  const open = await page.evaluate(async ({ engine, level }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    const mag = document.getElementById('layerMag');
    const btn = [...(mag?.querySelectorAll('[data-axis], button') || [])]
      .find((el) => el.dataset?.axis === 'quyhoach' || /quyhoach|quy\s*hoạch/i.test(el.textContent || ''));
    btn?.click?.();
    const sel = document.getElementById('qhLevelSelect');
    if (engine === 'maplibre') {
      let rep = null;
      for (let i = 0; i < 10; i += 1) {
        rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level });
        if (rep && !rep.stale && rep.level === level) break;
        await sleep(500);
      }
      if (sel) sel.value = level;
      if (level === 'qhc10') {
        await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true);
      }
      await sleep(1500);
      return { level: sel?.value, repLevel: rep?.level, stale: !!rep?.stale, layers: rep?.layers };
    }
    if (sel && sel.value !== level) {
      sel.value = level;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(1500);
    return { level: sel?.value };
  }, { engine, level });
  await page.waitForTimeout(600);
  return open;
}

/** Chọn đồ án trên cả hai engine (Leaflet tick / MapLibre bridge). */
async function selectScheme(page, engine, { slug, nameHint, level }) {
  return page.evaluate(async ({ engine, slug, nameHint, level }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (engine === 'maplibre') {
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
        exclusive: true, zoom: false, level
      });
      await sleep(800);
      return { slug, via: 'bridge' };
    }
    const box = document.getElementById('projectList');
    const rows = [...(box?.querySelectorAll('[data-project], .project-row, label, li') || [])];
    const hit = rows.find((el) => {
      const id = el.getAttribute('data-project') || el.dataset?.slug || '';
      const t = el.textContent || '';
      return id === slug || (nameHint && t.includes(nameHint));
    });
    const chk = hit?.querySelector?.('input[type=checkbox]') || hit;
    chk?.click?.();
    await sleep(800);
    return { slug, via: 'leaflet-list', found: !!hit };
  }, { engine, slug, nameHint, level });
}

/** Mô phỏng click ranh — MapLibre query features; Leaflet click outline. */
async function clickRanh(page, engine, { lng, lat, leafletZoom }) {
  await setFrame(page, engine, { lng, lat, leafletZoom });
  await page.waitForTimeout(800);
  if (engine === 'maplibre') {
    return page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const map = window.__maplibreProto?.map;
      await sleep(1000);
      const fill = 'axis-qhct-catalog-ranh-fill';
      if (!map?.getLayer(fill)) return { err: 'no-fill' };
      const canvas = map.getCanvas();
      const feats = map.queryRenderedFeatures(
        [[0, 0], [canvas.width, canvas.height]],
        { layers: [fill] }
      );
      const f = feats.find((x) => x?.properties?.slug || x?.properties?.ma_do_an);
      if (!f) return { err: 'no-feat', n: feats.length };
      const slug = f.properties.slug || f.properties.ma_do_an;
      let flng; let flat;
      try {
        const g = f.geometry;
        const c = g.type === 'Polygon' ? g.coordinates[0][0]
          : g.type === 'MultiPolygon' ? g.coordinates[0][0][0] : null;
        if (c) { flng = c[0]; flat = c[1]; }
      } catch { /* */ }
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
        exclusive: true, zoom: true, level: 'qhct'
      });
      await sleep(1200);
      if (map.getZoom() < 14.5) {
        map.jumpTo({
          zoom: 14.8,
          center: Number.isFinite(flng) ? [flng, flat] : map.getCenter()
        });
      }
      await sleep(800);
      return {
        slug,
        z: map.getZoom(),
        picked: !!document.querySelector('#projectList .project-row.is-picked, #projectList .is-picked')
      };
    });
  }
  return page.evaluate(async ({ lng, lat }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const m = window.map || window.__qhParityMap;
    // Thử click trung tâm khung; fallback tick dòng đầu QHCT trong list.
    const pt = m?.latLngToContainerPoint?.([lat, lng]);
    if (pt && m?.fire) {
      try {
        m.fire('click', { latlng: { lat, lng }, containerPoint: pt, originalEvent: { preventDefault() {} } });
      } catch { /* */ }
    }
    await sleep(600);
    const box = document.getElementById('projectList');
    const row = box?.querySelector?.('.project-row, [data-project], label');
    const chk = row?.querySelector?.('input[type=checkbox]') || row;
    chk?.click?.();
    await sleep(1000);
    return {
      via: 'leaflet',
      picked: !!document.querySelector('#projectList .is-picked, #projectList .project-row.is-picked'),
      text: (row?.textContent || '').slice(0, 80)
    };
  }, { lng, lat });
}

async function shotPair(browser, name, prepare) {
  const report = { name, maplibre: null, leaflet: null };
  for (const engine of ['maplibre', 'leaflet']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    const q = engine === 'leaflet' ? '?engine=leaflet' : '?engine=maplibre';
    await page.goto(`${BASE}/${q}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => {
      if (window.__qhMapEngine === 'leaflet' || window.__qhMapEngine === 'maplibre') return true;
      return !!window.__maplibreProto?.map || !!document.querySelector('#map.leaflet-container');
    }, null, { timeout: 120000 }).catch(() => {});
    await closeChrome(page);
    await page.waitForTimeout(800);
    const meta = await prepare(page, engine);
    await waitIdle(page, engine, 12000);
    await closeChrome(page);
    const file = path.join(OUT, `${name}-${engine}.png`);
    await page.screenshot({ path: file, fullPage: false });
    report[engine] = { file, ...meta };
    if (meta?.crop) {
      const cropFile = path.join(OUT, `${name}-${engine}-crop.png`);
      await page.screenshot({ path: cropFile, clip: meta.crop });
      report[engine].cropFile = cropFile;
    }
    await page.close();
  }
  return report;
}

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
await mkdir(OUT, { recursive: true });
const reports = [];

try {
  // (a) QH756 toàn tỉnh — cùng khung tỉnh
  reports.push(await shotPair(browser, 'a-qh756-tinh', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qh756');
    const frame = await setFrame(page, engine, { lng: 107.6, lat: 16.4, leafletZoom: 9 });
    await waitIdle(page, engine);
    return { level: 'qh756', open, frame, crop: CROP };
  }));

  // (b) QHC 1/10.000 overview — chưa chọn đồ án: ranh polygon đỏ + nhãn
  reports.push(await shotPair(browser, 'b-qhc10-all', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhc10');
    const frame = await setFrame(page, engine, { lng: 107.7, lat: 16.35, leafletZoom: 10 });
    await waitIdle(page, engine);
    const diag = await page.evaluate((eng) => {
      const sel = document.getElementById('qhLevelSelect')?.value;
      if (eng !== 'maplibre') return { sel };
      const map = window.__maplibreProto?.map;
      const ids = (map?.getStyle?.()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /qhc10-catalog|ranh_do_an|qhc_10000/i.test(id));
      const catalog = window.__maplibreAxes?.countQhc10RanhProjects?.();
      return { sel, layerIds: ids.slice(0, 24), catalog, z: map?.getZoom?.() };
    }, engine);
    return { level: 'qhc10', open, frame, diag, crop: CROP };
  }));

  // (c) QHC10 Khe Tre — cùng tâm + chọn đồ án
  reports.push(await shotPair(browser, 'c-qhc10-khe-tre', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhc10');
    const frame = await setFrame(page, engine, { lng: 107.72, lat: 16.18, leafletZoom: 13 });
    const sel = await selectScheme(page, engine, {
      slug: 'qhc-khe-tre-4a4803cd',
      nameHint: 'Khe Tre',
      level: 'qhc10'
    });
    await waitIdle(page, engine);
    return { level: 'qhc10', open, frame, sel, crop: CROP };
  }));

  // (d) QHPK Kim Long
  reports.push(await shotPair(browser, 'd-qhpk-selected', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhpk');
    const frame = await setFrame(page, engine, { lng: 107.545, lat: 16.47, leafletZoom: 16 });
    const sel = await selectScheme(page, engine, {
      slug: 'qhpk-kim-long-b479902d',
      nameHint: 'Kim Long',
      level: 'qhpk'
    });
    await waitIdle(page, engine);
    return { level: 'qhpk', open, frame, sel, crop: CROP };
  }));

  // (e) QHCT click ranh — cả hai engine
  reports.push(await shotPair(browser, 'e-qhct-click', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhct');
    const frame = await setFrame(page, engine, { lng: 107.59, lat: 16.46, leafletZoom: 13 });
    const picked = await clickRanh(page, engine, { lng: 107.59, lat: 16.46, leafletZoom: 15 });
    // Đồng bộ khung sau zoom chọn
    if (engine === 'maplibre' && picked?.slug) {
      await page.waitForTimeout(500);
    } else {
      await setFrame(page, engine, { lng: 107.59, lat: 16.46, leafletZoom: 15 });
    }
    await waitIdle(page, engine);
    return { level: 'qhct', open, frame, picked, crop: CROP };
  }));
} finally {
  await browser.close().catch(() => {});
}

await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify({ base: BASE, reports }, null, 2));
console.log('shot-plan-b ok', OUT);
for (const r of reports) {
  console.log('-', r.name,
    'mlZ=', r.maplibre?.frame?.z,
    'llZ=', r.leaflet?.frame?.z,
    'ml=', path.basename(r.maplibre?.file || ''),
    'll=', path.basename(r.leaflet?.file || ''));
}
