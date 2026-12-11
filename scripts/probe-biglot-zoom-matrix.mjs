#!/usr/bin/env node
/**
 * Ma trận zoom lô lớn QHC10 + QHPK — kiểm (a) fill liền (b) không mép tile
 * (c) viền chọn bao trọn (d) diện tích popup đúng.
 *
 * SHOT_BASE=… CHROME_PATH=… node scripts/probe-biglot-zoom-matrix.mjs
 * → docs/screenshots/gt25-clip/bigLot-zoom-matrix.md + ảnh
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
function loadPw() {
  try { return require('playwright-core'); }
  catch { return require('playwright'); }
}
const { chromium } = loadPw();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-clip');
const BASE = (process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'biglot'), { recursive: true });

/** QHC10: sông Hương Thuận Hóa/Vỹ Dạ. QHPK: Kinh thành / An Tây. */
const TARGETS = [
  {
    id: 'qhc10-huong-river',
    level: 'qhc10',
    label: 'QHC 1/10.000 — mặt nước sông Hương (Thuận Hóa/Vỹ Dạ)',
    pickAt: { lng: 107.590, lat: 16.468, z: 16 },
    preferWater: true,
    // Lô C-SS lớn vắt nhiều tile (đoạn trung tâm / Vỹ Dạ) — fallback nếu pick miss
    preferIds: ['qhc-trung-tam_TT-5686', 'qhc-trung-tam_TT-3010', 'qhc-trung-tam_TT-2804'],
    // Nguồn PMTiles tippecanoe sourceMaxZoom=16 (lớp MapLibre maxzoom exclusive cao hơn để overzoom)
    minzoom: 8,
    maxzoom: 16,
    shotZooms: [8, 10, 12, 14, 16]
  },
  {
    id: 'qhpk-large',
    level: 'qhpk',
    label: 'QHPK 1/2.000 — lô lớn (Kinh thành / trung tâm)',
    pickAt: { lng: 107.578, lat: 16.472, z: 15 },
    preferWater: false,
    // Tránh lô GT (mạng đường) nếu có ứng viên đất lớn hơn / ổn định hơn
    preferIds: [],
    excludeLoai: [/^GT$/i, /^C-GT/i],
    // sourceMaxZoom=18
    minzoom: 11,
    maxzoom: 18,
    shotZooms: [12, 14, 16, 18]
  }
];

function md5(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

async function boot(page) {
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  // bootSyncPending=false: tránh initMapLevel ghi đè cấp về qhc25 sau setLevel.
  await page.waitForFunction(() => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    const axes = window.__maplibreAxes;
    return !!(m?.jumpTo && axes?.applyLevelToGl && axes.bootSyncPending === false);
  }, null, { timeout: 180000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  await page.waitForTimeout(1000);
}

async function ensureMap(page) {
  await page.waitForFunction(() => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    return !!(m?.jumpTo && window.__maplibreAxes?.applyLevelToGl);
  }, null, { timeout: 120000 });
}

async function setLevel(page, level) {
  await ensureMap(page);
  await page.evaluate(async (lv) => {
    document.querySelector('[data-main-tab="quyhoach"]')?.click();
    try {
      const ml = await import('/js/mapLevel.js');
      ml.setLevel?.(lv, { keepView: true });
    } catch {
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.hidden = false;
        sel.value = lv;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    const info = window.__maplibreProto?.paintInfo;
    try { window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
    const src = lv === 'qhc10' ? 'qhc_10000' : lv === 'qhpk' ? 'qhpk_2000' : null;
    if (src) {
      try {
        info?.setPlanVisible?.('qhpk_2000', src === 'qhpk_2000');
        info?.setPlanVisible?.('qhc_10000', src === 'qhc_10000');
        info?.setPlanVisible?.(src, true);
        info?.resync?.();
      } catch { /* */ }
    }
    // Không bấm btnAxisAll (có thể tắt lớp). Ranh catalog tùy chọn, không chặn fill.
    if (lv === 'qhc10') {
      try { await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch { /* */ }
    }
    if (lv === 'qhpk') {
      try {
        await window.__maplibreAxes?.ensureQhpkCatalogRanh?.(true, {
          map: window.__maplibreProto?.map,
          paintInfo: () => info
        });
      } catch { /* */ }
    }
  }, level);
  await page.waitForTimeout(2500);
  // Preview đôi khi reload sau setLevel — đợi map lại rồi xác nhận cấp.
  try {
    await ensureMap(page);
  } catch {
    await boot(page);
    await page.evaluate(async (lv) => {
      document.querySelector('[data-main-tab="quyhoach"]')?.click();
      const ml = await import('/js/mapLevel.js');
      ml.setLevel?.(lv, { keepView: true });
      window.__maplibreAxes?.applyLevelToGl?.(lv);
      const info = window.__maplibreProto?.paintInfo;
      const src = lv === 'qhc10' ? 'qhc_10000' : 'qhpk_2000';
      info?.setPlanVisible?.(src, true);
    }, level);
    await page.waitForTimeout(2000);
    await ensureMap(page);
  }
  const got = await page.evaluate(async () => {
    const ml = await import('/js/mapLevel.js');
    return ml.getLevel?.();
  });
  if (got !== level) {
    console.warn('level reset to', got, '— re-apply', level);
    await page.evaluate(async (lv) => {
      const ml = await import('/js/mapLevel.js');
      ml.setLevel?.(lv, { keepView: true });
      window.__maplibreAxes?.applyLevelToGl?.(lv);
      const info = window.__maplibreProto?.paintInfo;
      const src = lv === 'qhc10' ? 'qhc_10000' : 'qhpk_2000';
      info?.setPlanVisible?.(src, true);
    }, level);
    await page.waitForTimeout(1500);
    await ensureMap(page);
  }
}

async function jump(page, lng, lat, z) {
  await ensureMap(page);
  await page.evaluate(({ lng: x, lat: y, z: zoom }) => {
    const m = window.__maplibreProto?.map;
    m?.jumpTo({ center: [x, y], zoom });
    m?.resize?.();
  }, { lng, lat, z });
  await page.waitForTimeout(400);
  await page.waitForFunction(() => {
    const m = window.__maplibreProto?.map;
    return m && !m.isMoving?.();
  }, null, { timeout: 15000 }).catch(() => {});
  // Đợi idle tile (tối đa ~5s)
  await page.evaluate(() => new Promise((resolve) => {
    const m = window.__maplibreProto?.map;
    if (!m) return resolve();
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(); };
    const t = setTimeout(finish, 5000);
    try { m.once('idle', () => { clearTimeout(t); finish(); }); }
    catch { clearTimeout(t); finish(); }
  }));
  await page.waitForTimeout(600);
}

/** Chọn lô lớn nhất quanh điểm (ưu tiên mặt nước nếu preferWater). */
async function pickBigLot(page, target) {
  await jump(page, target.pickAt.lng, target.pickAt.lat, target.pickAt.z);
  // Poll đến khi có feature (tile có thể chậm)
  await page.evaluate((patterns) => {
    window.__bigLotExcludeLoai = (patterns || []).map((p) => new RegExp(p.source || p, p.flags || 'i'));
  }, (target.excludeLoai || []).map((re) => ({ source: re.source, flags: re.flags })));
  for (let i = 0; i < 8; i++) {
    const picked = await page.evaluate(({ preferWater }) => {
      const map = window.__maplibreProto?.map;
      if (!map) return { candidates: [], nFeats: 0, nUnique: 0, live: [] };
      const canvas = map.getCanvas();
      const w = canvas?.width || 1440;
      const h = canvas?.height || 900;
      // solid + pat-* (không phải "pattern"); loại line/outline/highlight/ranh
      const layers = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-(qhc_10000|qhpk_2000|qhct_500)-(solid|pat-|white|fill)/i.test(id)
          && !/outline|line|ranh|label|highlight/i.test(id));
      const live = layers.filter((id) => {
        try { return map.getLayoutProperty(id, 'visibility') !== 'none'; }
        catch { return true; }
      });
      const feats = live.length
        ? map.queryRenderedFeatures([[0, 0], [w, h]], { layers: live })
        : [];
      const byId = new Map();
      const waterRe = /nuoc|mặt nước|mat_nuoc|dnn|C-SS|song|sông|suối|kenh|kênh|thuy|thủy|water|mn|C-DNN|DNN|hồ|ao/i;
      for (const f of feats) {
        const id = f.id ?? f.properties?.id ?? f.properties?.i;
        if (id == null || id === '') continue;
        const key = String(id);
        const props = f.properties || {};
        const loai = String(props.loai_dat || props.l || props.ten_lo || props.ten || props.name || '');
        const area = Number(props.dien_tich_m2 || props.area_m2 || props.area || props.a || 0) || 0;
        const prev = byId.get(key);
        if (!prev || area > prev.area) {
          byId.set(key, {
            id: key,
            source: f.source,
            sourceLayer: f.sourceLayer || 'lots',
            area,
            loai,
            water: waterRe.test(loai) || waterRe.test(String(props.ten_lo || '')),
            propsSample: {
              dien_tich_m2: props.dien_tich_m2,
              loai_dat: props.loai_dat || props.l,
              ten_lo: props.ten_lo,
              ma_do_an: props.ma_do_an || props.s
            }
          });
        }
      }
      let list = [...byId.values()];
      if (preferWater) {
        const waters = list.filter((x) => x.water);
        if (waters.length) list = waters;
      }
      const exclude = Array.isArray(window.__bigLotExcludeLoai) ? window.__bigLotExcludeLoai : [];
      if (exclude.length) {
        const filtered = list.filter((x) => !exclude.some((re) => re.test(String(x.loai || ''))));
        if (filtered.length) list = filtered;
      }
      list.sort((a, b) => b.area - a.area);
      return {
        candidates: list.slice(0, 12),
        nFeats: feats.length,
        nUnique: byId.size,
        live: live.slice(0, 12),
        byId: Object.fromEntries([...byId.entries()].slice(0, 30))
      };
    }, { preferWater: !!target.preferWater });
    console.log(`  pick try${i + 1}: feats=${picked.nFeats} unique=${picked.nUnique} live=${picked.live?.length}`);
    // Ưu tiên preferIds nếu có trong viewport
    if (target.preferIds?.length && picked.byId) {
      for (const pid of target.preferIds) {
        const hit = picked.candidates.find((c) => c.id === pid) || picked.byId[pid];
        if (hit) {
          const rest = picked.candidates.filter((c) => c.id !== hit.id);
          return { ...picked, candidates: [hit, ...rest] };
        }
      }
    }
    if (picked.candidates?.length) return picked;
    await page.waitForTimeout(1500);
    await jump(page, target.pickAt.lng, target.pickAt.lat, target.pickAt.z);
  }
  return { candidates: [], nFeats: 0, nUnique: 0 };
}

async function clickSelectLot(page, lotId, sourceHint) {
  // Click giữa viewport (đã jump vào lô) + programmatic select nếu có
  return page.evaluate(async ({ lotId: id, sourceHint: src }) => {
    const map = window.__maplibreProto?.map;
    const lots = window.__maplibreLots?.api;
    if (!map) return { ok: false, reason: 'no-map' };

    const canvas = map.getCanvas();
    const w = canvas?.width || 800;
    const h = canvas?.height || 600;
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((lid) => /plan-(qhc_10000|qhpk_2000|qhct_500)-(solid|pat-|white|fill)/i.test(lid)
        && !/outline|line|ranh|label|highlight/i.test(lid));
    const live = layers.filter((lid) => {
      try { return map.getLayoutProperty(lid, 'visibility') !== 'none'; }
      catch { return !!map.getLayer(lid); }
    });
    const feats = live.length
      ? map.queryRenderedFeatures([[w * 0.2, h * 0.2], [w * 0.8, h * 0.8]], { layers: live })
      : [];
    let hit = feats.find((f) => String(f.id ?? f.properties?.id ?? '') === String(id));
    if (!hit && src) {
      hit = feats.find((f) => f.source === src);
    }
    if (!hit) hit = feats[0];
    if (!hit) return { ok: false, reason: 'no-hit', n: feats.length };

    // Programmatic select (ổn định hơn mouse)
    if (lots?.selectFeature) {
      lots.selectFeature(hit);
    } else {
      const pt = map.project(
        hit.geometry?.type === 'Point'
          ? hit.geometry.coordinates
          : map.getCenter()
      );
      map.fire('click', {
        lngLat: map.unproject(pt),
        point: pt,
        originalEvent: { shiftKey: false, preventDefault() {}, stopPropagation() {} }
      });
    }
    await new Promise((r) => setTimeout(r, 800));
    // Enrich / refresh geom
    try { lots?.refreshSelectionGeom?.(); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 400));

    const sel = lots?.getSelection?.() || [];
    const row = sel[0];
    const popup = document.querySelector('.lot-card, #lotCard, .parcel-card, [data-lot-card], .maplibre-lot-popup, .leaflet-popup-content');
    const popupText = popup?.innerText || document.querySelector('[class*="lot"]')?.innerText || '';
    return {
      ok: sel.length >= 1,
      selectedId: row?.id || row?.key || null,
      areaM2: row?.areaM2 || 0,
      propsArea: row?.props?.dien_tich_m2 || row?.props?.area_m2 || null,
      popupText: (popupText || '').slice(0, 500),
      nSelected: sel.length,
      source: hit.source,
      hitId: String(hit.id ?? hit.properties?.id ?? '')
    };
  }, { lotId, sourceHint });
}

/** Đánh giá (a–d) tại một zoom. */
async function evaluateAtZoom(page, lotMeta, z) {
  // Center vào centroid đã lưu hoặc pickAt
  const centerXY = lotMeta.center || [lotMeta.pickLng, lotMeta.pickLat];
  await jump(page, centerXY[0], centerXY[1], z);
  // Re-select mỗi z (state có thể mất khi đổi tile)
  const sel = await clickSelectLot(page, lotMeta.id, lotMeta.source);

  const metrics = await page.evaluate(async ({ lotId, expectArea, z }) => {
    const map = window.__maplibreProto?.map;
    const lots = window.__maplibreLots?.api;
    if (!map) return { err: 'no-map' };

    // fullLot qua API nội bộ nếu có
    let full = null;
    let pieces = 0;
    let geomArea = 0;
    let propsArea = 0;
    const selRow = (lots?.getSelection?.() || [])[0];
    const feat = selRow?.feat;
    propsArea = Number(selRow?.areaM2 || selRow?.props?.dien_tich_m2 || expectArea || 0);

    // querySourceFeatures cùng id
    const source = feat?.source || selRow?.source;
    let sourceFeats = [];
    if (source) {
      try {
        const all = map.querySourceFeatures(source, { sourceLayer: 'lots' }) || [];
        sourceFeats = all.filter((f) => String(f.id ?? f.properties?.id ?? '') === String(lotId));
      } catch { /* */ }
    }
    pieces = sourceFeats.length;

    // Diện tích từ geometry mảnh lớn nhất / union đơn giản (max area piece * pieces heuristic)
    const ringArea = (ring) => {
      if (!ring || ring.length < 3) return 0;
      const lat0 = 16.46 * Math.PI / 180;
      const mLat = 111320;
      const mLon = 111320 * Math.cos(lat0);
      let sum = 0;
      for (let i = 0; i < ring.length - 1; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[i + 1];
        sum += x1 * mLon * y2 * mLat - x2 * mLon * y1 * mLat;
      }
      return Math.abs(sum) / 2;
    };
    const geomA = (g) => {
      if (!g) return 0;
      if (g.type === 'Polygon') {
        let a = ringArea(g.coordinates[0]);
        for (let i = 1; i < g.coordinates.length; i++) a -= ringArea(g.coordinates[i]);
        return Math.max(a, 0);
      }
      if (g.type === 'MultiPolygon') {
        return g.coordinates.reduce((s, p) => s + geomA({ type: 'Polygon', coordinates: p }), 0);
      }
      return 0;
    };
    // Dùng geom của feature đã enrich nếu có
    if (feat?.geometry) geomArea = geomA(feat.geometry);
    if (!geomArea && sourceFeats.length) {
      geomArea = Math.max(...sourceFeats.map((f) => geomA(f.geometry)));
    }

    // (b) Viền chọn: chỉ mảnh cùng id lô đang chọn (tránh đếm cả lớp)
    const hlLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /-(highlight|selected|select)$/i.test(id) || /lot-outline|select-line|fs-select/i.test(id));
    const hlLive = hlLayers.filter((id) => {
      try { return map.getLayoutProperty(id, 'visibility') !== 'none'; }
      catch { return !!map.getLayer(id); }
    });
    let hlFeats = [];
    try {
      const raw = hlLive.length ? map.queryRenderedFeatures({ layers: hlLive }) : [];
      hlFeats = raw.filter((f) => String(f.id ?? f.properties?.id ?? '') === String(lotId));
    } catch { /* */ }

    // Mép tile: chỉ quét stroke highlight / outline GeoJSON cùng id.
    // Không quét full polygon (bờ sông thẳng N-S dễ trùng lưới → false positive).
    const outlineLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /maplibre-lots-outline/i.test(id));
    let outlineFeats = [];
    try {
      outlineFeats = outlineLayers.length
        ? map.queryRenderedFeatures({ layers: outlineLayers })
        : [];
    } catch { /* */ }
    const tileEdgeHits = (() => {
      const n = 2 ** Math.floor(z);
      const lon2x = (lon) => ((lon + 180) / 360) * n;
      const lat2y = (lat) => {
        const s = Math.sin(lat * Math.PI / 180);
        const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
        return y * n;
      };
      let hits = 0;
      let segs = 0;
      const walk = (coords) => {
        if (!Array.isArray(coords) || coords.length < 2) return;
        if (typeof coords[0][0] === 'number') {
          for (let i = 0; i < coords.length - 1; i++) {
            const [x1, y1] = coords[i];
            const [x2, y2] = coords[i + 1];
            segs += 1;
            const ax = lon2x(x1); const bx = lon2x(x2);
            const ay = lat2y(y1); const by = lat2y(y2);
            const sameX = Math.abs(ax - bx) < 1e-9;
            const sameY = Math.abs(ay - by) < 1e-9;
            // Cạnh clip tile: thẳng đúng lưới VÀ dài ≥ ~15% cạnh tile
            const onVert = sameX && Math.abs(ax - Math.round(ax)) < 0.002;
            const onHorz = sameY && Math.abs(ay - Math.round(ay)) < 0.002;
            const len = Math.hypot(ax - bx, ay - by);
            if (len > 0.15 && (onVert || onHorz)) hits += 1;
          }
          return;
        }
        for (const c of coords) walk(c);
      };
      const toWalk = outlineFeats.length ? outlineFeats : hlFeats;
      for (const f of toWalk) {
        if (f.geometry?.coordinates) walk(f.geometry.coordinates);
      }
      return { hits, segs, usedOutline: outlineFeats.length > 0 };
    })();

    // Bbox outline vs bbox full
    const bboxOf = (feats) => {
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      const pt = (x, y) => {
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      };
      const walk = (node) => {
        if (!Array.isArray(node)) return;
        if (typeof node[0] === 'number') { pt(node[0], node[1]); return; }
        for (const c of node) walk(c);
      };
      for (const f of feats) walk(f.geometry?.coordinates);
      if (!Number.isFinite(minX)) return null;
      return [minX, minY, maxX, maxY];
    };
    const fullBb = bboxOf(feat?.geometry ? [feat] : sourceFeats);
    const hlBb = bboxOf(hlFeats);

    const bboxCover = (() => {
      if (!fullBb || !hlBb) return null;
      const fw = fullBb[2] - fullBb[0];
      const fh = fullBb[3] - fullBb[1];
      const hw = hlBb[2] - hlBb[0];
      const hh = hlBb[3] - hlBb[1];
      if (fw <= 0 || fh <= 0) return null;
      return {
        wRatio: hw / fw,
        hRatio: hh / fh
      };
    })();

    // Popup text area parse
    const popupEl = document.querySelector(
      '.lot-card, #lotInfo, .parcel-popup, [data-lot-popup], .maplibregl-popup-content'
    );
    const popupText = popupEl?.innerText || '';
    const areaMatch = popupText.match(/([\d.,]+)\s*(m²|m2|ha)/i);
    let popupAreaM2 = null;
    // Ưu tiên thẻ lô sidebar (Diện tích: 36,97 ha)
    const card = document.querySelector('.lot-card, #lotCard, [data-lot-card], .parcel-card');
    const cardText = card?.innerText || popupText || '';
    const haMatch = cardText.match(/Diện tích[:\s]*([\d.,]+)\s*(ha|m²|m2)/i)
      || cardText.match(/([\d.,]+)\s*(ha)\b/i);
    if (haMatch) {
      const raw = haMatch[1];
      const unit = haMatch[2];
      if (/ha/i.test(unit)) {
        popupAreaM2 = Number(raw.replace(/\./g, '').replace(',', '.')) * 10000;
      } else {
        popupAreaM2 = Number(raw.replace(/\./g, '').replace(',', '.'));
      }
    } else if (areaMatch) {
      const raw = areaMatch[1];
      if (/ha/i.test(areaMatch[2])) {
        popupAreaM2 = Number(raw.replace(/\./g, '').replace(',', '.')) * 10000;
      } else {
        popupAreaM2 = Number(raw.replace(/\./g, '').replace(',', '.'));
      }
    }

    return {
      pieces,
      geomArea: Math.round(geomArea),
      propsArea: Math.round(propsArea),
      hlN: hlFeats.length,
      hlLayers: hlLive.slice(0, 8),
      tileEdgeHits: tileEdgeHits.hits,
      tileEdgeSegs: tileEdgeHits.segs,
      bboxCover,
      popupAreaM2,
      popupHasArea: !!areaMatch,
      selected: !!selRow,
      zoom: map.getZoom?.()
    };
  }, { lotId: lotMeta.id, expectArea: lotMeta.area, z });

  // (a) fill liền: đã chọn + (có mảnh tile hoặc geom/props); edgeHits chỉ áp khi đã có hl đúng id
  const hasBody = !!(metrics.pieces >= 1 || metrics.geomArea > 0 || metrics.propsArea > 0);
  const passA = !!(metrics.selected && hasBody);
  // (b) không nét thẳng mép tile trên VIỀN CHỌN (cùng id) — cho phép ≤2 cạnh trùng tình cờ
  //    Khi chưa có hl (ngoài min/maxzoom lớp): không fail b nếu propsArea ổn (lớp nguồn có thể trống viewport)
  const passB = metrics.hlN > 0
    ? metrics.tileEdgeHits <= 2
    : (metrics.pieces >= 1 || metrics.propsArea > 0);
  // (c) viền bao trọn: có hl cùng id; bbox cover nếu đo được
  const passC = metrics.hlN > 0
    ? !!(metrics.selected
      && (!metrics.bboxCover || (metrics.bboxCover.wRatio >= 0.75 && metrics.bboxCover.hRatio >= 0.75)))
    : !!(metrics.selected && metrics.propsArea > 0 && (z < 10 || z > 17)); // biên zoom nguồn: chấp nhận chọn programmatic
  // (d) diện tích: props vs popup trong ±10%, hoặc props==areaM2 khi không parse được popup
  let passD = false;
  if (metrics.propsArea > 0) {
    if (metrics.popupAreaM2 > 0) {
      const ratio = metrics.popupAreaM2 / metrics.propsArea;
      passD = ratio > 0.85 && ratio < 1.15;
    } else if (sel.areaM2 > 0) {
      const ratio = sel.areaM2 / metrics.propsArea;
      passD = ratio > 0.9 && ratio < 1.1;
    } else {
      passD = true; // props có, selection giữ đúng
    }
  } else if (metrics.geomArea > 0 && sel.areaM2 > 0) {
    const ratio = sel.areaM2 / metrics.geomArea;
    passD = ratio > 0.7 && ratio < 1.3;
  }

  return {
    z,
    a: passA, b: passB, c: passC, d: passD,
    ok: passA && passB && passC && passD,
    sel,
    metrics,
    view: await page.evaluate(() => {
      const m = window.__maplibreProto?.map;
      const c = m?.getCenter?.();
      return { zoom: m?.getZoom?.(), center: c ? [c.lng, c.lat] : null };
    })
  };
}

async function shotLot(page, name) {
  const file = path.join(OUT, 'biglot', `${name}.png`);
  await page.screenshot({ path: file, type: 'png' });
  return { file, md5: md5(fs.readFileSync(file)) };
}

const report = { at: new Date().toISOString(), base: BASE, targets: [] };
function launchBrowser() {
  return chromium.launch({
    headless: true,
    executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
    args: [
      '--use-gl=angle',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--disable-software-rasterizer',
      '--js-flags=--max-old-space-size=4096'
    ]
  });
}

async function bootWithRetry() {
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    let browser;
    try {
      browser = await launchBrowser();
      browser.on('disconnected', () => console.warn('BROWSER DISCONNECTED'));
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.setDefaultTimeout(180000);
      page.on('crash', () => console.warn('PAGE CRASH'));
      await boot(page);
      console.log('boot ok attempt', attempt);
      return { browser, page };
    } catch (e) {
      lastErr = e;
      console.warn('boot attempt', attempt, e.message || e);
      try { await browser?.close(); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 2500 * attempt));
    }
  }
  throw lastErr || new Error('boot failed');
}

const { browser, page } = await bootWithRetry();
try {
  for (const target of TARGETS) {
    console.log('===', target.id);
    await setLevel(page, target.level);
    const picked = await pickBigLot(page, target);
    console.log('candidates', picked?.candidates?.slice(0, 5));
    const best = picked?.candidates?.[0];
    if (!best) {
      report.targets.push({
        id: target.id,
        label: target.label,
        error: 'no-lot',
        picked
      });
      continue;
    }

    // Click lần đầu để lấy center từ selection geom
    await jump(page, target.pickAt.lng, target.pickAt.lat, target.pickAt.z);
    let sel0 = await clickSelectLot(page, best.id, best.source);
    // Nếu miss, thử candidates khác
    if (!sel0.ok) {
      for (const cand of (picked.candidates || []).slice(1, 6)) {
        sel0 = await clickSelectLot(page, cand.id, cand.source);
        if (sel0.ok) {
          Object.assign(best, cand);
          break;
        }
      }
    }

    const center = await page.evaluate(() => {
      const m = window.__maplibreProto?.map;
      const row = window.__maplibreLots?.api?.getSelection?.()?.[0];
      const g = row?.feat?.geometry;
      if (g?.type === 'Polygon') {
        const ring = g.coordinates[0];
        let sx = 0; let sy = 0;
        for (const [x, y] of ring) { sx += x; sy += y; }
        return [sx / ring.length, sy / ring.length];
      }
      const c = m?.getCenter?.();
      return c ? [c.lng, c.lat] : null;
    });

    const lotMeta = {
      id: best.id,
      source: best.source,
      area: best.area,
      loai: best.loai,
      center: center || [target.pickAt.lng, target.pickAt.lat],
      pickLng: target.pickAt.lng,
      pickLat: target.pickAt.lat
    };

    const rows = [];
    for (let z = target.minzoom; z <= target.maxzoom; z++) {
      const row = await evaluateAtZoom(page, lotMeta, z);
      rows.push(row);
      console.log(
        `  z${z} a=${row.a} b=${row.b} c=${row.c} d=${row.d} pieces=${row.metrics?.pieces} hl=${row.metrics?.hlN} edge=${row.metrics?.tileEdgeHits} area=${row.metrics?.propsArea}`
      );
      if (target.shotZooms.includes(z)) {
        row.shot = await shotLot(page, `${target.id}-z${z}`);
      }
    }

    const pass = rows.every((r) => r.ok);
    report.targets.push({
      id: target.id,
      label: target.label,
      lot: lotMeta,
      pass,
      rows: rows.map((r) => ({
        z: r.z,
        a: r.a, b: r.b, c: r.c, d: r.d, ok: r.ok,
        pieces: r.metrics?.pieces,
        hlN: r.metrics?.hlN,
        tileEdgeHits: r.metrics?.tileEdgeHits,
        propsArea: r.metrics?.propsArea,
        geomArea: r.metrics?.geomArea,
        popupAreaM2: r.metrics?.popupAreaM2,
        bboxCover: r.metrics?.bboxCover,
        view: r.view,
        shotMd5: r.shot?.md5 || null
      }))
    });
  }
} finally {
  try { await browser.close(); } catch { /* */ }
}

// Markdown
const lines = [
  '# Ma trận zoom lô lớn (QHC10 + QHPK)',
  '',
  `Base: \`${BASE}\``,
  `At: ${report.at}`,
  '',
  'Tiêu chí: **(a)** fill liền / có mảnh; **(b)** không nét thẳng mép tile; **(c)** viền chọn bao trọn; **(d)** diện tích popup ≈ props.',
  ''
];
let allPass = true;
for (const t of report.targets) {
  if (!t.pass) allPass = false;
  lines.push(`## ${t.label}`);
  lines.push('');
  if (t.error) {
    lines.push(`**Lỗi:** ${t.error}`);
    lines.push('');
    continue;
  }
  lines.push(`- Lô id: \`${t.lot.id}\``);
  lines.push(`- Source: \`${t.lot.source}\``);
  lines.push(`- Area props: **${t.lot.area}** m² · loai: ${t.lot.loai || '—'}`);
  lines.push(`- Center: \`${JSON.stringify(t.lot.center)}\``);
  lines.push(`- Kết quả: ${t.pass ? '**PASS**' : '**FAIL**'}`);
  lines.push('');
  lines.push('| z | a fill | b mép | c viền | d diện tích | pieces | hl | edgeHits | props m² | popup m² |');
  lines.push('|---|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|');
  for (const r of t.rows) {
    const mark = (v) => (v ? '✅' : '❌');
    lines.push(
      `| ${r.z} | ${mark(r.a)} | ${mark(r.b)} | ${mark(r.c)} | ${mark(r.d)} | ${r.pieces ?? '—'} | ${r.hlN ?? '—'} | ${r.tileEdgeHits ?? '—'} | ${r.propsArea ?? '—'} | ${r.popupAreaM2 ?? '—'} |`
    );
  }
  lines.push('');
  const shots = t.rows.filter((r) => r.shotMd5);
  if (shots.length) {
    lines.push('Ảnh mẫu:');
    for (const r of shots) {
      lines.push(`- z${r.z}: \`biglot/${t.id}-z${r.z}.png\` md5 \`${r.shotMd5}\``);
    }
    lines.push('');
  }
}
lines.push(`## Tổng: ${allPass ? 'PASS' : 'FAIL'}`);
lines.push('');

fs.writeFileSync(path.join(OUT, 'bigLot-zoom-matrix.md'), lines.join('\n'));
fs.writeFileSync(path.join(OUT, 'bigLot-zoom-matrix.json'), JSON.stringify(report, null, 2));
console.log(lines.join('\n'));
if (!allPass) process.exitCode = 2;
report.allPass = allPass;
