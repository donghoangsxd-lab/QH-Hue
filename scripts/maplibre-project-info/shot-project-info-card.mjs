#!/usr/bin/env node
/**
 * CB-130: chụp thẻ «Thông tin đồ án» phía trên thẻ lô (MapLibre + Leaflet).
 * Không openProject trước — chỉ chọn lô rồi assert brief xuất hiện.
 *
 *   node scripts/maplibre-project-info/shot-project-info-card.mjs --base=http://127.0.0.1:8787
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

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/project-info-card');
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

/** QHPK TT phía Nam · lô OHT.B-10 — bbox chung hai engine. */
const QHPK = {
  level: 'qhpk',
  name: 'QHPK TT phía Nam',
  slug: 'qhpk-tt-phia-nam-0f29aa49',
  code: 'OHT.B-10',
  bbox: { west: 107.5845, south: 16.4585, east: 107.5920, north: 16.4660 },
  padding: 48
};

/** QHCT pilot (Nam Giao) — một lô bất kỳ trong khung. */
const QHCT = {
  level: 'qhct',
  name: 'QHCT',
  slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
  code: '',
  bbox: { west: 107.5780, south: 16.4480, east: 107.5920, north: 16.4620 },
  padding: 48
};

async function loadPw() {
  for (const c of [
    path.join(root, 'node_modules/playwright-core'),
    'D:\\QH-Hue-maplibre-step1\\node_modules\\playwright-core',
    'playwright-core'
  ]) {
    try { return require(c); } catch { /* */ }
  }
  throw new Error('playwright-core missing');
}

async function closeIntro(page) {
  await page.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(regs.map((r) => r.unregister()));
    } catch { /* */ }
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitIdle(page, engine, ms = 20000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1800);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function openLevel(page, level) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await page.waitForSelector('#qhLevelSelect', { state: 'attached', timeout: 30000 });
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (!sel) return;
    sel.value = lv;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, level);
  await page.waitForTimeout(1200);
}

async function fitBbox(page, engine, caseDef) {
  const { bbox, padding } = caseDef;
  await page.evaluate(({ engine, bbox, padding }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.fitBounds(
        [[bbox.west, bbox.south], [bbox.east, bbox.north]],
        { padding, duration: 0, essential: true }
      );
      return;
    }
    const mapMod = window.__qhMapEngineModule || null;
    const Lmap = window.L && (window.map || window.__leafletMap);
    // mapEngine exports map on module; fallback state.
    const m = (typeof window !== 'undefined' && window.__mapRef)
      || null;
    void mapMod;
    void Lmap;
    void m;
  }, { engine, bbox, padding });

  if (engine === 'maplibre') {
    await waitIdle(page, engine, 15000);
    return;
  }
  // Leaflet: import map from mapEngine
  await page.evaluate(async ({ bbox, padding }) => {
    const mod = await import('/js/mapEngine.js');
    const map = mod.map;
    if (!map || !window.L) return;
    const b = window.L.latLngBounds(
      [bbox.south, bbox.west],
      [bbox.north, bbox.east]
    );
    map.fitBounds(b, { padding: [padding, padding], animate: false });
  }, { bbox, padding });
  await page.waitForTimeout(1500);
}

async function selectLotMl(page, caseDef) {
  return page.evaluate(async (c) => {
    const map = window.__maplibreProto?.map;
    const api = window.__maplibreLots?.api;
    if (!map || !api) return { ok: false, why: 'no-api' };

    // Bật lô đồ án (không mở brief qua openProject).
    try {
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.(c.slug, true, {
        exclusive: true,
        zoom: false,
        level: c.level
      });
    } catch { /* */ }
    await new Promise((r) => setTimeout(r, 2500));

    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /fill|qhpk|qhct|lots/i.test(id) && map.getLayer(id));
    let feats = [];
    try {
      feats = map.queryRenderedFeatures(undefined, { layers }).filter(Boolean);
    } catch { feats = []; }

    const want = String(c.code || '').toUpperCase();
    let hit = null;
    if (want) {
      hit = feats.find((f) => {
        const p = f.properties || {};
        const n = String(p.ten_lo || p.n || p.ky_hieu || p.lotCode || '').toUpperCase();
        return n === want || n.includes(want);
      });
    }
    if (!hit && c.slug) {
      hit = feats.find((f) => {
        const p = f.properties || {};
        return String(p.ma_do_an || p.s || '').includes(c.slug)
          || String(f.source || '').includes(c.slug);
      });
    }
    if (!hit && feats.length) hit = feats[0];

    if (!hit) {
      // Synthetic fallback OHT-like / first scheme
      hit = {
        type: 'Feature',
        id: `${c.slug}_probe`,
        source: `plan-${c.slug}`,
        properties: {
          id: `${c.slug}_probe`,
          ma_do_an: c.slug,
          ten_do_an: c.name,
          ten_lo: c.code || 'PROBE',
          n: c.code || 'PROBE',
          l: 'O',
          dien_tich_m2: 1200,
          cap: c.level
        },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [c.bbox.west + 0.001, c.bbox.south + 0.001],
            [c.bbox.east - 0.001, c.bbox.south + 0.001],
            [c.bbox.east - 0.001, c.bbox.north - 0.001],
            [c.bbox.west + 0.001, c.bbox.north - 0.001],
            [c.bbox.west + 0.001, c.bbox.south + 0.001]
          ]]
        }
      };
    }

    api.selectFeature(hit);
    await new Promise((r) => setTimeout(r, 800));
    const brief = document.getElementById('projectBrief');
    const host = document.getElementById('maplibreLotsPanel');
    return {
      ok: !!(host && !host.hidden && host.classList.contains('is-open')),
      briefOn: !!(brief && !brief.hidden),
      briefInSlot: brief?.parentElement?.id === 'planBriefSlot',
      lotInSlot: host?.parentElement?.id === 'planInfoSlot',
      briefLabel: brief?.getAttribute('aria-label') || '',
      eyebrow: host?.querySelector('.lp-eyebrow-label')?.textContent?.trim() || '',
      briefText: (brief?.innerText || '').slice(0, 120),
      via: hit?.properties?.ten_lo || hit?.properties?.n || 'feat',
      featN: feats.length
    };
  }, caseDef);
}

async function selectLotLf(page, caseDef) {
  return page.evaluate(async (c) => {
    const pf = await import('/js/projectFiles.js');
    const mapMod = await import('/js/mapEngine.js');
    // Bật lô + mở thẻ (Leaflet); brief qua PROJECT_INFO_EVENT (cùng sự kiện ML dùng).
    try {
      const mod = await import('/js/projectLayer.js');
      // Không openProject (mask) — chỉ bật lotProjects nếu API có.
      if (mod?.state?.lotProjects) mod.state.lotProjects.add(c.name);
    } catch { /* */ }

    let lot = null;
    if (c.code) {
      // Thử vài id thường gặp
      const ids = [c.code, c.code.replace(/\./g, '-'), 'OHT-B-10', 'OHT.B-10'];
      for (const id of ids) {
        try {
          lot = await pf.ensureCachedLot(c.name, id);
          if (lot) break;
        } catch { /* */ }
      }
    }
    if (!lot) {
      try {
        const entry = (window.state?.projectCatalog || []).find((x) => x?.slug === c.slug || x?.tenQH === c.name);
        void entry;
      } catch { /* */ }
    }

    const map = mapMod.map;
    if (lot && map && mapMod.openProjectLotAt) {
      const [lng, lat] = (() => {
        try {
          const g = lot.geometry;
          if (g?.type === 'Point') return g.coordinates;
          const ring = g?.coordinates?.[0]?.[0] || g?.coordinates?.[0];
          if (Array.isArray(ring?.[0])) {
            let sx = 0; let sy = 0; let n = 0;
            for (const p of ring) { sx += p[0]; sy += p[1]; n += 1; }
            return n ? [sx / n, sy / n] : [c.bbox.west + 0.002, c.bbox.south + 0.002];
          }
        } catch { /* */ }
        return [c.bbox.west + 0.002, c.bbox.south + 0.002];
      })();
      mapMod.openProjectLotAt(lot, map, { latlng: { lat, lng } });
    }

    // Brief phía trên thẻ lô (cùng PROJECT_INFO_EVENT).
    document.dispatchEvent(new CustomEvent(pf.PROJECT_INFO_EVENT, { detail: c.name }));
    await new Promise((r) => setTimeout(r, 600));

    const brief = document.getElementById('projectBrief');
    const slot = document.getElementById('planInfoSlot');
    const popup = slot?.querySelector('.land-lot-popup, .leaflet-popup');
    return {
      ok: !!popup,
      briefOn: !!(brief && !brief.hidden),
      briefInSlot: brief?.parentElement?.id === 'planBriefSlot',
      lotInSlot: !!popup && popup.parentElement?.id === 'planInfoSlot',
      briefLabel: brief?.getAttribute('aria-label') || '',
      eyebrow: popup?.querySelector('.lp-eyebrow-label')?.textContent?.trim() || '',
      briefText: (brief?.innerText || '').slice(0, 120),
      via: lot?.id || lot?.lotCode || 'event-only',
      featN: lot ? 1 : 0
    };
  }, caseDef);
}

async function panelShot(page, file) {
  const box = await page.evaluate(() => {
    const slot = document.getElementById('planBriefSlot');
    const info = document.getElementById('planInfoSlot');
    const panel = document.getElementById('rightPanel') || document.getElementById('layerMain');
    const els = [slot, info, panel].filter((el) => el && !el.hidden);
    if (!els.length) return null;
    let left = Infinity; let top = Infinity; let right = 0; let bottom = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
    if (!Number.isFinite(left)) return null;
    return {
      x: Math.max(0, Math.floor(left) - 8),
      y: Math.max(0, Math.floor(top) - 8),
      width: Math.min(520, Math.ceil(right - left) + 16),
      height: Math.min(900, Math.ceil(bottom - top) + 16)
    };
  });
  if (box && box.width > 40 && box.height > 40) {
    await page.screenshot({ path: file, clip: box });
  } else {
    await page.screenshot({ path: file, fullPage: false });
  }
}

async function runCase(browser, engine, caseDef, tag) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.goto(`${BASE}/?${q}&v=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!window.__maplibreProto?.map && !!document.getElementById('projectBrief'),
      { timeout: 90000 }
    );
  } else {
    await page.waitForFunction(
      () => !!document.getElementById('projectBrief'),
      { timeout: 90000 }
    );
    await page.waitForTimeout(2000);
  }
  await openLevel(page, caseDef.level);
  await fitBbox(page, engine, caseDef);
  await waitIdle(page, engine);

  const sel = engine === 'maplibre'
    ? await selectLotMl(page, caseDef)
    : await selectLotLf(page, caseDef);

  // Đợi dock brief; mở chi tiết (?) để crop thấy rõ thẻ đồ án.
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const btn = document.querySelector('#projectBrief [data-brief-help]');
    if (btn && !document.querySelector('#projectBrief.is-detail-open')) btn.click();
  });
  await page.waitForTimeout(500);

  const prefix = `${tag}-${engine}`;
  await page.screenshot({ path: path.join(OUT, `${prefix}-full.png`), fullPage: false });
  await panelShot(page, path.join(OUT, `${prefix}-panel-crop.png`));

  // Crop phóng to brief + lot
  const zoomClip = await page.evaluate(() => {
    const brief = document.getElementById('projectBrief');
    const info = document.getElementById('planInfoSlot');
    if (!brief || brief.hidden || !info) return null;
    const a = brief.getBoundingClientRect();
    const b = info.getBoundingClientRect();
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    const right = Math.max(a.right, b.right);
    const bottom = Math.max(a.bottom, Math.min(b.bottom, a.bottom + 280));
    return {
      x: Math.max(0, Math.floor(left) - 6),
      y: Math.max(0, Math.floor(top) - 6),
      width: Math.min(480, Math.ceil(right - left) + 12),
      height: Math.min(520, Math.ceil(bottom - top) + 12)
    };
  });
  if (zoomClip && zoomClip.width > 40) {
    await page.screenshot({ path: path.join(OUT, `${prefix}-brief-lot-crop.png`), clip: zoomClip });
  }

  await page.close();
  return { engine, tag, ...sel };
}

const pw = await loadPw();
await mkdir(OUT, { recursive: true });
const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true });
const report = { base: BASE, at: new Date().toISOString(), cases: [] };
try {
  for (const engine of ['maplibre', 'leaflet']) {
    report.cases.push(await runCase(browser, engine, QHPK, 'qhpk-oht'));
    report.cases.push(await runCase(browser, engine, QHCT, 'qhct'));
  }
} finally {
  await browser.close();
}

await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

const mlQhpk = report.cases.find((c) => c.engine === 'maplibre' && c.tag === 'qhpk-oht');
if (!mlQhpk?.briefOn || !mlQhpk?.briefInSlot) {
  console.error('FAIL: MapLibre QHPK thiếu brief trên planBriefSlot sau chọn lô');
  process.exit(1);
}
if (!/Thông tin đồ án/i.test(mlQhpk.briefLabel || '')) {
  console.error('FAIL: aria-label brief không khớp');
  process.exit(1);
}
console.log('shot-project-info-card: OK');
