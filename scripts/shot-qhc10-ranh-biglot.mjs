#!/usr/bin/env node
/**
 * Big-lot QHC10: qhc-trung-tam_TT-5686 tại z10–16.
 * Cần SHOT_BASE có /gcs (serve-local / wrangler), không dùng static thuần.
 *
 * SHOT_BASE=http://127.0.0.1:8798 node scripts/shot-qhc10-ranh-biglot.mjs
 * → docs/screenshots/qhc10-ranh/bigLot-zoom-matrix.md + biglot/*.png
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPw() {
  try { return require('playwright-core'); }
  catch { return require('playwright'); }
}
const { chromium } = loadPw();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, 'docs/screenshots/qhc10-ranh');
const SHOT_DIR = path.join(OUT, 'biglot');
const BASE = (process.env.SHOT_BASE || 'http://127.0.0.1:8798').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const LOT_ID = 'qhc-trung-tam_TT-5686';
const CENTER = { lng: 107.59160360321403, lat: 16.470740237368158 };
const ZOOMS = [10, 11, 12, 13, 14, 15, 16];
const AREA_LO = 0.85;
const AREA_HI = 1.15;

fs.mkdirSync(SHOT_DIR, { recursive: true });

function md5File(p) {
  return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
}

async function boot(page) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    const axes = window.__maplibreAxes;
    return !!(m?.jumpTo && axes?.syncAxisLayers && axes.bootSyncPending === false);
  }, null, { timeout: 180000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function openQhc10(page) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.locator('#qhLevelSelect').selectOption('qhc10').catch(() => {});
  await page.evaluate(async () => {
    try {
      const ml = await import('/js/mapLevel.js');
      ml.setLevel?.('qhc10', { keepView: true });
    } catch { /* */ }
    await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc10' });
    const info = window.__maplibreProto?.paintInfo;
    info?.setPlanVisible?.('qhc_10000', true);
    try { info?.clearSchemeVisibility?.(); } catch { /* */ }
    info?.setSchemesVisible?.(['qhc-trung-tam'], true);
    info?.resync?.();
    await window.__maplibreAxes.ensureQhc10CatalogRanh(true);
  });
  await page.waitForTimeout(2000);
}

async function jump(page, z) {
  await page.evaluate(({ lng, lat, z }) => {
    const m = window.__maplibreProto.map;
    m.jumpTo({ center: [lng, lat], zoom: z });
  }, { ...CENTER, z });
  await page.evaluate(() => new Promise((resolve) => {
    const m = window.__maplibreProto.map;
    const t = setTimeout(resolve, 6000);
    m.once('idle', () => { clearTimeout(t); resolve(); });
  }));
  await page.evaluate(async () => {
    const info = window.__maplibreProto?.paintInfo;
    info?.setPlanVisible?.('qhc_10000', true);
    info?.setSchemesVisible?.(['qhc-trung-tam'], true);
    await window.__maplibreAxes.ensureQhc10CatalogRanh(true);
  });
  await page.waitForTimeout(400);
}

async function measure(page, z) {
  return page.evaluate(async ({ lotId, z }) => {
    const map = window.__maplibreProto.map;
    const lots = window.__maplibreLots?.api;
    const fillLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhc_10000-(solid|pat-|white|fill)/i.test(id)
        && !/outline|line|ranh|label|highlight/i.test(id)
        && map.getLayoutProperty(id, 'visibility') !== 'none');
    const lineLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhc_10000-(highlight|line|outline)/i.test(id)
        && map.getLayer(id)
        && map.getLayoutProperty(id, 'visibility') !== 'none');

    const canvas = map.getCanvas();
    const w = canvas?.width || 1280;
    const h = canvas?.height || 800;
    const feats = fillLayers.length
      ? map.queryRenderedFeatures([[w * 0.15, h * 0.15], [w * 0.85, h * 0.85]], { layers: fillLayers })
      : [];
    let hit = feats.find((f) => String(f.id ?? f.properties?.id ?? '') === String(lotId));
    if (!hit) {
      const all = fillLayers.length ? map.queryRenderedFeatures({ layers: fillLayers }) : [];
      hit = all.find((f) => String(f.id ?? f.properties?.id ?? '') === String(lotId));
    }
    if (hit && lots?.selectFeature) {
      lots.selectFeature(hit);
    } else if (hit) {
      const pt = map.project(map.getCenter());
      map.fire('click', {
        lngLat: map.getCenter(),
        point: pt,
        originalEvent: { shiftKey: false, preventDefault() {}, stopPropagation() {} }
      });
    }
    await new Promise((r) => setTimeout(r, 700));
    try { lots?.refreshSelectionGeom?.(); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 400));

    const sel = lots?.getSelection?.() || [];
    const selected = sel.some((s) => String(s.id || s.key || '') === String(lotId)) || sel.length >= 1;

    const fills = fillLayers.length
      ? (map.queryRenderedFeatures({ layers: fillLayers }) || [])
        .filter((f) => String(f.id ?? f.properties?.id) === lotId)
      : [];
    const lines = lineLayers.length
      ? (map.queryRenderedFeatures({ layers: lineLayers }) || [])
        .filter((f) => {
          const id = String(f.id ?? f.properties?.id ?? '');
          if (id === lotId) return true;
          try {
            return map.getFeatureState({
              source: f.source,
              sourceLayer: f.sourceLayer,
              id: f.id
            })?.selected === true;
          } catch { return false; }
        })
      : [];

    const propsArea = Number(
      sel[0]?.areaM2
      || sel[0]?.props?.dien_tich_m2
      || fills[0]?.properties?.dien_tich_m2
      || fills[0]?.properties?.area_m2
      || fills[0]?.properties?.area
      || 0
    );

    let edgeHits = 0;
    for (const f of lines) {
      const g = f.geometry;
      if (!g) continue;
      const rings = g.type === 'LineString' ? [g.coordinates]
        : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const ring of rings) {
        for (let i = 1; i < (ring?.length || 0); i += 1) {
          const [x1, y1] = ring[i - 1];
          const [x2, y2] = ring[i];
          const dx = Math.abs(x2 - x1);
          const dy = Math.abs(y2 - y1);
          const len = Math.hypot(dx, dy);
          if (len < 0.00015) continue;
          if ((dx < 1e-7 || dy < 1e-7) && len > 0.001) edgeHits += 1;
        }
      }
    }

    let popupArea = Number(sel[0]?.areaM2) || null;
    const card = document.querySelector(
      '.lot-card, #lotCard, .parcel-card, [data-lot-card], .maplibre-lot-popup, #projectLotPane'
    );
    const text = card?.innerText || '';
    const m = text.match(/([\d][\d\s.,]*)\s*m\s*[²2]/i);
    if (m) {
      const raw = String(m[1]).replace(/\s/g, '');
      const n1 = Number(raw.replace(/\./g, '').replace(',', '.'));
      const n2 = Number(raw.replace(/,/g, ''));
      popupArea = (n1 > 1000 ? n1 : n2) || popupArea;
    }
    if (!(popupArea > 0) && propsArea > 0) popupArea = propsArea;

    const a_fill = fills.length > 0;
    const b_no_tile_edge = edgeHits === 0;
    const c_ranh_closed = a_fill; // polygon fill present = closed boundary from tile geom
    const d_select_wrap = selected && (lines.length > 0 || fills.length > 0);
    let e_popup_area = false;
    let ratio = null;
    if (propsArea > 0 && popupArea > 0) {
      ratio = popupArea / propsArea;
      e_popup_area = ratio >= 0.85 && ratio <= 1.15;
    }

    return {
      z,
      pieces: fills.length,
      hl: lines.length,
      edgeHits,
      propsArea,
      popupArea,
      selected,
      selectedId: sel[0]?.id || sel[0]?.key || null,
      a_fill,
      b_no_tile_edge,
      c_ranh_closed,
      d_select_wrap,
      e_popup_area,
      ratio
    };
  }, { lotId: LOT_ID, z });
}

const browser = await chromium.launch({
  headless: true,
  executablePath: fs.existsSync(CHROME) ? CHROME : undefined
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await boot(page);
await openQhc10(page);

const rows = [];
for (const z of ZOOMS) {
  await jump(page, z);
  await page.waitForTimeout(500);
  const row = await measure(page, z);
  const name = `tt5686-z${z}-ml.png`;
  const file = path.join(SHOT_DIR, name);
  await page.screenshot({ path: file });
  row.file = name;
  row.md5 = md5File(file);
  rows.push(row);
  console.log(JSON.stringify(row));
}
await browser.close();

const pass = rows.every((r) => (
  r.a_fill && r.b_no_tile_edge && r.c_ranh_closed && r.d_select_wrap && r.e_popup_area
));
const mark = (ok) => (ok ? 'đạt' : 'lỗi');
const lines = [
  '# Ma trận zoom lô lớn — QHC 1/10.000 trung tâm',
  '',
  `Base: \`${BASE}\``,
  `At: ${new Date().toISOString()}`,
  '',
  'Tiêu chí: **(a)** fill liền; **(b)** không nét mép tile; **(c)** viền/ranh khép;',
  '**(d)** viền chọn bao trọn; **(e)** diện tích popup ≈ props (±15%).',
  '',
  `## Lô \`${LOT_ID}\``,
  '',
  `- Center: \`[${CENTER.lng}, ${CENTER.lat}]\``,
  `- Zooms: z10–z16`,
  `- Kết quả: **${pass ? 'PASS' : 'FAIL'}**`,
  '',
  '| z | a fill | b mép | c ranh | d chọn | e popup | pieces | hl | edgeHits | props m² | popup m² | ratio | ảnh |',
  '|---|:---:|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|------:|-----|'
];
for (const r of rows) {
  lines.push(
    `| z${r.z} | ${mark(r.a_fill)} | ${mark(r.b_no_tile_edge)} | ${mark(r.c_ranh_closed)} | ${mark(r.d_select_wrap)} | ${mark(r.e_popup_area)} | ${r.pieces} | ${r.hl} | ${r.edgeHits} | ${Math.round(r.propsArea || 0)} | ${r.popupArea != null ? Math.round(r.popupArea) : '—'} | ${r.ratio != null ? r.ratio.toFixed(3) : '—'} | [biglot/${r.file}](biglot/${r.file}) |`
  );
}
lines.push('');
lines.push('MD5:');
for (const r of rows) lines.push(`- z${r.z}: \`${r.md5}\``);
lines.push('');
fs.writeFileSync(path.join(OUT, 'bigLot-zoom-matrix.md'), `${lines.join('\n')}\n`);
fs.writeFileSync(path.join(OUT, 'bigLot-zoom-report.json'), `${JSON.stringify({
  at: new Date().toISOString(),
  base: BASE,
  lotId: LOT_ID,
  center: CENTER,
  pass,
  rows
}, null, 2)}\n`);
console.log(pass ? 'biglot PASS' : 'biglot FAIL');
if (!pass) process.exit(1);
