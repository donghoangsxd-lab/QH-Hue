#!/usr/bin/env node
/**
 * Chụp QHC10 trung tâm Huế (bờ sông Hương) + crop hatch; báo cáo fill/hatch/unknown từng đồ án.
 *
 *   node scripts/maplibre-plan-hotfix/shot-qhc10-hatch.mjs --base=http://127.0.0.1:PORT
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
/** Bbox trung tâm Huế — bờ sông Hương (west,south,east,north). */
const CENTER_BOUNDS_GL = [[107.565, 16.450], [107.605, 16.480]];
const CENTER_BOUNDS_LL = [[16.450, 107.565], [16.480, 107.605]];
const HATCH_VIEW = { lng: 107.584, lat: 16.463, z: 16.4 };
const CROP = { x: 520, y: 200, width: 480, height: 420 };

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
  });
}

async function waitIdle(page, engine, ms = 12000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1500);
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

async function openQhc10(page, engine) {
  return page.evaluate(async (engine) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(250);
    document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(700);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;
    if (engine === 'maplibre') {
      let rep = null;
      for (let i = 0; i < 12; i += 1) {
        rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' });
        if (rep && !rep.stale && rep.level === 'qhc10') break;
        await sleep(400);
      }
      if (sel) sel.value = 'qhc10';
      await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true);
      // Tick mọi đồ án QHC
      try {
        const info = window.__maplibreProto?.paintInfo;
        document.querySelectorAll('[data-ml-scheme]').forEach((el) => {
          el.checked = true;
          const slug = el.getAttribute('data-ml-scheme');
          if (slug) info?.setSchemeVisible?.(slug, true);
        });
        // Backfill nếu list chưa có checkbox
        const slugs = [...document.querySelectorAll('[data-ml-scheme]')]
          .map((el) => el.getAttribute('data-ml-scheme'))
          .filter(Boolean);
        if (slugs.length) info?.setSchemesVisible?.(slugs, true);
      } catch { /* */ }
      await sleep(1000);
      return { level: sel?.value, repLevel: rep?.level, layers: rep?.layers };
    }
    if (sel) {
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(3500);
    document.querySelectorAll('#projectList input[type=checkbox]').forEach((el) => {
      if (!el.checked) el.click();
    });
    await sleep(800);
    return { level: sel?.value, body: document.body.dataset.level };
  }, engine);
}

async function ensureLeafletMap(page) {
  return page.evaluate(async () => {
    if (window.__qhMap?.getZoom) return true;
    try {
      const mod = await import('/js/mapEngine.js');
      window.__qhMap = mod.map;
      window.__qhCenterOnCity = mod.centerOnCity;
      return !!window.__qhMap?.getZoom;
    } catch {
      return false;
    }
  });
}

async function fitCenter(page, engine) {
  if (engine === 'leaflet') await ensureLeafletMap(page);
  return page.evaluate(({ engine, CENTER_BOUNDS_GL, CENTER_BOUNDS_LL }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      map?.fitBounds(CENTER_BOUNDS_GL, {
        padding: { top: 48, bottom: 48, left: 320, right: 72 },
        duration: 0,
        essential: true
      });
      return { z: map?.getZoom?.(), c: map?.getCenter?.()?.toArray?.() };
    }
    const m = window.__qhMap;
    const b = window.L?.latLngBounds?.(CENTER_BOUNDS_LL);
    if (m && b) m.fitBounds(b, { animate: false, padding: [48, 48] });
    const c = m?.getCenter?.();
    return { z: m?.getZoom?.(), c: c ? [c.lng, c.lat] : null };
  }, { engine, CENTER_BOUNDS_GL, CENTER_BOUNDS_LL });
}

async function jumpHatch(page, engine) {
  if (engine === 'leaflet') await ensureLeafletMap(page);
  return page.evaluate(({ engine, view }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      map?.jumpTo({ center: [view.lng, view.lat], zoom: view.z });
      return { z: map?.getZoom?.() };
    }
    window.__qhMap?.setView([view.lat, view.lng], view.z, { animate: false });
    return { z: window.__qhMap?.getZoom?.() };
  }, { engine, view: HATCH_VIEW });
}

/** Quét từng bbox đồ án QHC (catalog) để đếm fill/hatch/unknown đủ 18. */
async function schemeStats(page) {
  return page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const map = window.__maplibreProto?.map;
    if (!map) return { schemes: [] };
    const solid = 'plan-qhc_10000-solid';
    const white = 'plan-qhc_10000-white';
    const pats = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.startsWith('plan-qhc_10000-pat-'));
    const patKeys = new Set(pats.map((id) => id.replace('plan-qhc_10000-pat-', '')));

    // Catalog từ index (cùng Leaflet)
    let catalog = [];
    try {
      const mod = await import('/js/maplibre/planCatalog.js');
      catalog = mod.schemesForLevel('qhc') || [];
    } catch {
      catalog = [];
    }

    const by = new Map();
    for (const row of catalog) {
      by.set(row.slug, {
        slug: row.slug,
        name: row.name,
        total: 0,
        fill: 0,
        hatch: 0,
        unknown: 0,
        renderedFill: 0,
        renderedPat: 0
      });
    }

    async function sampleViewport(slugHint) {
      let feats = [];
      try {
        feats = map.querySourceFeatures('plan-qhc_10000', { sourceLayer: 'lots' }) || [];
      } catch { /* */ }
      const seen = new Set();
      for (const f of feats) {
        const p = f.properties || {};
        const slug = String(p.ma_do_an || p.s || slugHint || '');
        if (!slug || !by.has(slug)) continue;
        const id = f.id ?? p.id ?? JSON.stringify(p).slice(0, 40);
        const stamp = `${slug}:${id}`;
        if (seen.has(stamp)) continue;
        seen.add(stamp);
        const row = by.get(slug);
        row.total += 1;
        const loai = String(p.loai_dat || p.l || '');
        if (!loai) row.unknown += 1;
        else if (patKeys.has(loai)) row.hatch += 1;
        else row.fill += 1;
      }
      try {
        const rf = map.queryRenderedFeatures(
          [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
          { layers: [solid, white].filter((id) => map.getLayer(id)) }
        );
        const rp = map.queryRenderedFeatures(
          [[0, 0], [map.getCanvas().width, map.getCanvas().height]],
          { layers: pats }
        );
        for (const f of rf) {
          const slug = String(f.properties?.ma_do_an || f.properties?.s || '');
          if (by.has(slug)) by.get(slug).renderedFill += 1;
        }
        for (const f of rp) {
          const slug = String(f.properties?.ma_do_an || f.properties?.s || '');
          if (by.has(slug)) by.get(slug).renderedPat += 1;
        }
      } catch { /* */ }
    }

    for (const row of catalog) {
      const b = row.bbox;
      if (Array.isArray(b) && b.length === 4) {
        try {
          map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {
            padding: 40,
            duration: 0,
            maxZoom: 16.5,
            essential: true
          });
        } catch {
          map.jumpTo({
            center: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2],
            zoom: 15.5
          });
        }
      } else {
        map.jumpTo({ center: [107.58, 16.46], zoom: 14 });
      }
      await new Promise((r) => {
        const t = setTimeout(r, 5000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      await sampleViewport(row.slug);
      await sleep(200);
    }

    const schemes = [...by.values()].sort((a, b) => a.slug.localeCompare(b.slug));
    return {
      schemes,
      schemeCount: schemes.length,
      patLayers: pats.length,
      totals: schemes.reduce((acc, s) => {
        acc.total += s.total;
        acc.fill += s.fill;
        acc.hatch += s.hatch;
        acc.unknown += s.unknown;
        acc.renderedFill += s.renderedFill;
        acc.renderedPat += s.renderedPat;
        return acc;
      }, { total: 0, fill: 0, hatch: 0, unknown: 0, renderedFill: 0, renderedPat: 0 })
    };
  });
}

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
await mkdir(OUT, { recursive: true });
const report = { base: BASE, center: CENTER_BOUNDS_GL, hatch: HATCH_VIEW, engines: {} };

try {
  for (const engine of ['leaflet', 'maplibre']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    await page.goto(`${BASE}/?engine=${engine}`, {
      waitUntil: 'domcontentloaded',
      timeout: 180000
    });
    if (engine === 'maplibre') {
      await page.waitForFunction(
        () => !!window.__maplibreProto?.map || window.__qhMapEngine === 'maplibre',
        null,
        { timeout: 120000 }
      ).catch(() => {});
    } else {
      await page.waitForFunction(
        () => !!document.querySelector('#map.leaflet-container') || window.__qhMapEngine === 'leaflet',
        null,
        { timeout: 120000 }
      ).catch(() => {});
    }
    await closeChrome(page);
    const open = await openQhc10(page, engine);
    const fit = await fitCenter(page, engine);
    await waitIdle(page, engine);
    await closeChrome(page);
    const overview = path.join(OUT, `f-qhc10-center-${engine}.png`);
    await page.screenshot({ path: overview, fullPage: false });

    const hatchJump = await jumpHatch(page, engine);
    await waitIdle(page, engine, 14000);
    await closeChrome(page);
    const hatchFull = path.join(OUT, `f-qhc10-hatch-${engine}.png`);
    const hatchCrop = path.join(OUT, `f-qhc10-hatch-${engine}-crop.png`);
    await page.screenshot({ path: hatchFull, fullPage: false });
    await page.screenshot({ path: hatchCrop, clip: CROP });

    let stats = null;
    if (engine === 'maplibre') stats = await schemeStats(page);

    report.engines[engine] = {
      open,
      fit,
      hatchJump,
      overview,
      hatchFull,
      hatchCrop,
      stats
    };
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
}

const outJson = path.join(OUT, 'qhc10-hatch-report.json');
await writeFile(outJson, JSON.stringify(report, null, 2));
console.log('shot-qhc10-hatch ok', OUT);
const st = report.engines.maplibre?.stats;
if (st?.schemes) {
  console.log('schemes', st.schemes.length, 'patLayers', st.patLayers,
    'renderedFill', st.renderedFill, 'renderedPat', st.renderedPat, 'z', st.zoom);
  for (const s of st.schemes) {
    console.log('-', s.slug, 'total', s.total, 'fill', s.fill, 'hatch', s.hatch, 'unknown', s.unknown);
  }
}
