// Độ phủ hạ tầng trong chế độ xem thông tin đồ án: buffer bán kính QCVN từ lô TT16,
// cắt theo ranh → overlay xanh/đỏ; ước dân số đất ở ngoài bán kính.
import { map } from './mapEngine.js';
import { planMap } from './planMap.js';
import { cachedLots } from './projectFiles.js';
import { reviewRowsFor, REVIEW_ROWS, COVER_TYPE_PATTERNS, coverPatternOf, coverPeopleSplit } from './projectReviewCore.js';
import { parkTierOf } from './state.js';
import { isLevelPair } from './splitPair.js';
import { isMapLibreEngine, showCoverGl, clearCoverGl, setCoverPairProbe } from './maplibre/projectCoverGl.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const COVER_PANE = 'projectCoverPane';
// Trên lô đất (z 440) và quầng (z 445), dưới mask ngoài ranh (z 620).
const COVER_Z = 520;
const IN_STYLE = { color: '#00c853', weight: 1.25, opacity: 1, fillColor: '#00c853', fillOpacity: 0.9 };
const OUT_STYLE = { color: '#e53935', weight: 1.25, opacity: 1, fillColor: '#e53935', fillOpacity: 0.9 };
const ZONE_IN = { stroke: false, fillColor: '#00c853', fillOpacity: 0.5 };
const ZONE_OUT = { stroke: false, fillColor: '#e53935', fillOpacity: 0.5 };
const ZONE_EDGE = { color: '#ffffff', weight: 3, opacity: 1, fill: false, dashArray: '10 6' };

const HOUSING_PATTERNS = new Set(['O-NO', 'O-HH', 'O-LX']);
const ROW_BY_KEY = Object.fromEntries(REVIEW_ROWS.map(r => [r.key, r]));

const coverLayers = new Map();
setCoverPairProbe(isLevelPair);

function shownMaps() {
  const list = [];
  if (map) list.push(map);
  // body.plan-on: #mapPlan phủ kín lên #map (z 1). Chia đôi thì isLevelPair. Overlay phải nằm trên bản đồ đang thấy.
  const planOn = typeof document !== 'undefined' && document.body.classList.contains('plan-on');
  if (planMap && (planOn || isLevelPair()) && !list.includes(planMap)) list.push(planMap);
  return list;
}

function feat(geom) {
  return geom?.type === 'Feature' ? geom : turf.feature(geom);
}

function geomOf(f) {
  return f?.type === 'Feature' ? f.geometry : f;
}

/** Turf 6: hai Feature; Turf 7: FeatureCollection — dùng được cả CDN (6.5) và @turf/turf Node (7). */
function polyPair(op, a, b) {
  const fa = feat(a);
  const fb = feat(b);
  try {
    const hit = turf[op](fa, fb);
    if (hit) return hit;
  } catch (e) { /* API v7 */ }
  try {
    return turf[op](turf.featureCollection([fa, fb]));
  } catch (e2) {
    return null;
  }
}

let housingMemo = null;

function housingUnionOf(list) {
  if (housingMemo && housingMemo.list === list) return housingMemo;
  const housingFeats = [];
  list.forEach(lot => {
    if (!lot?.geometry) return;
    if (!HOUSING_PATTERNS.has(patternOf(lot))) return;
    try { housingFeats.push(feat(lot.geometry)); } catch (e) { /* bỏ lô lỗi */ }
  });
  const housingUnion = unionAll(housingFeats);
  let housingM2 = 0;
  if (housingUnion) {
    try { housingM2 = geodesicAreaM2(housingUnion); } catch (e) { housingM2 = 0; }
  }
  housingMemo = { list, housingUnion, housingM2 };
  return housingMemo;
}

function unionAll(features) {
  const list = (features || []).filter(Boolean).map(feat);
  if (!list.length || typeof turf === 'undefined') return null;
  let level = list;
  const failed = [];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 >= level.length) { next.push(level[i]); continue; }
      const u = polyPair('union', level[i], level[i + 1]);
      if (u) next.push(u);
      else { next.push(level[i]); failed.push(level[i + 1]); }
    }
    level = next;
  }
  let acc = level[0] || null;
  failed.forEach(f => {
    if (!acc) { acc = f; return; }
    acc = polyPair('union', acc, f) || acc;
  });
  return acc;
}

function lotCenter(lot) {
  const lat = Number(lot.lat);
  const lng = Number(lot.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return [lng, lat];
  if (!lot.geometry || typeof turf === 'undefined') return null;
  try {
    const c = turf.centroid(feat(lot.geometry));
    const [x, y] = c?.geometry?.coordinates || [];
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
  } catch (e) {
    return null;
  }
}

function lotAreaM2(lot) {
  const a = Number(lot.area);
  if (a > 0) return a;
  if (!lot.geometry || typeof turf === 'undefined') return 0;
  try { return geodesicAreaM2(feat(lot.geometry)); } catch (e) { return 0; }
}

function radiusForType(typeKey, lot) {
  if (typeKey === 'CV_DT' || typeKey === 'CV_DV') {
    return parkTierOf(lotAreaM2(lot), typeKey === 'CV_DT' ? 'Cấp đô thị' : 'Cấp đơn vị ở').radius;
  }
  const row = ROW_BY_KEY[typeKey];
  return row && row.radius > 0 ? row.radius : 0;
}

function patternOf(lot) {
  return coverPatternOf(lot.layer, lot.name || lot.lotCode || '');
}

function reviewKindOf(level) {
  return level === 'QHC' ? 'QHC' : 'QHPK';
}

/** Options droplist: dòng thẩm định có bán kính, bỏ sumOf / radius 0. */
export function listCoverTypes(kind, pop) {
  return reviewRowsFor(reviewKindOf(kind), pop)
    .filter(r => !r.sumOf && (Number(r.radius) > 0 || r.key === 'CV_DT'))
    .map(r => ({ key: r.key, label: r.label, radius: r.radius }));
}

/**
 * Tính vùng phủ / khoảng trống và ước dân số đất ở chưa tiếp cận.
 * @returns {null|{ coveredGeom, gapGeom, housingM2, gapHousingM2, coveredHousingM2, housingCoverPct, densityHa, coveredHa, gapHa, peopleServed, peopleUnserved, facilityCount, radiusM, popUsed, label }}
 */
export function computeProjectCover({ boundary, lots, typeKey, pop, label }) {
  if (!boundary || !typeKey || typeof turf === 'undefined') return null;
  const patterns = COVER_TYPE_PATTERNS[typeKey];
  if (!patterns?.length) return null;
  const want = new Set(patterns);
  const row = ROW_BY_KEY[typeKey];
  const people = Number(pop?.qh) > 0 ? Number(pop.qh) : (Number(pop?.ht) > 0 ? Number(pop.ht) : 0);
  const list = Array.isArray(lots) ? lots : [];

  const facilities = [];
  list.forEach(lot => {
    if (!lot?.geometry) return;
    if (!want.has(patternOf(lot))) return;
    const center = lotCenter(lot);
    const radius = radiusForType(typeKey, lot);
    if (!center || !(radius > 0)) return;
    facilities.push({ center, radius, geometry: geomOf(lot.geometry) });
  });

  const buffers = facilities.map(({ center, radius }) => {
    try { return turf.buffer(turf.point(center), radius, { units: 'meters' }); } catch (e) { return null; }
  }).filter(Boolean);

  const host = feat(boundary);
  const coveredUnion = unionAll(buffers);
  let coveredGeom = null;
  let gapGeom = null;
  if (coveredUnion) {
    coveredGeom = geomOf(polyPair('intersect', coveredUnion, host));
    gapGeom = geomOf(polyPair('difference', host, coveredUnion));
  } else {
    gapGeom = geomOf(host);
  }

  const housed = housingUnionOf(list);
  const housingUnion = housed.housingUnion;
  let housingM2 = housed.housingM2;
  let gapHousingM2 = 0;
  let coveredHousingM2 = 0;
  let housingCoveredGeom = null;
  let housingGapGeom = null;
  if (housingUnion) {
    if (coveredGeom) {
      const hit = polyPair('intersect', housingUnion, feat(coveredGeom));
      housingCoveredGeom = hit ? geomOf(hit) : null;
      try { coveredHousingM2 = hit ? geodesicAreaM2(hit) : 0; } catch (e) { coveredHousingM2 = 0; }
    }
    if (gapGeom) {
      const miss = polyPair('intersect', housingUnion, feat(gapGeom));
      housingGapGeom = miss ? geomOf(miss) : null;
    } else if (!coveredGeom) {
      housingGapGeom = geomOf(housingUnion);
    }
    gapHousingM2 = Math.max(0, housingM2 - coveredHousingM2);
  }

  const housingCoverPct = housingM2 > 0
    ? Math.round(Math.min(100, coveredHousingM2 / housingM2 * 100) * 10) / 10
    : null;
  const peopleSplit = coverPeopleSplit(housingM2, coveredHousingM2, people);
  if (housingCoverPct === 100 && peopleSplit.peopleUnserved != null) {
    peopleSplit.peopleServed = Math.round(people);
    peopleSplit.peopleUnserved = 0;
    peopleSplit.gapHa = 0;
  }
  const radiusM = row?.radius || (facilities[0]?.radius) || 0;

  return {
    coveredGeom,
    gapGeom,
    housingCoveredGeom,
    housingGapGeom,
    housingM2,
    gapHousingM2,
    coveredHousingM2,
    housingCoverPct,
    ...peopleSplit,
    facilityCount: facilities.length,
    facilityGeoms: facilities.map(f => f.geometry).filter(Boolean),
    radiusM,
    popUsed: people,
    label: label || row?.label || typeKey
  };
}

function ensurePane(m) {
  let pane = m.getPane(COVER_PANE);
  if (!pane) pane = m.createPane(COVER_PANE);
  pane.style.zIndex = String(COVER_Z);
  pane.style.pointerEvents = 'none';
  return pane;
}

function syncCoverLegend(on, label) {
  const el = document.getElementById('coverLegend');
  if (!el) return;
  el.hidden = !on;
  const fac = document.getElementById('coverLegendFac');
  if (fac) fac.hidden = !(on && isMapLibreEngine());
  const title = document.getElementById('coverLegendTitle');
  if (title) title.textContent = label ? `Độ phủ trên đất ở · ${label}` : 'Độ phủ trên đất ở';
}

function setLandMuted(on) {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('cover-mode', !!on);
}

function paintGeom(group, geom, style) {
  if (!geom) return;
  try {
    group.addLayer(L.geoJSON(geom, {
      style,
      interactive: false,
      pane: COVER_PANE
    }));
  } catch (e) { /* geom lỗi */ }
}

/** Vẽ overlay xanh/đỏ trên mọi bản đồ đang hiện; gỡ lớp cũ trước. */
export function showProjectCover(result) {
  clearProjectCover();
  if (!result) return;
  // MapLibre (mặc định): vẽ bằng lớp GeoJSON; Leaflet cũ giữ nhánh L.featureGroup bên dưới.
  if (isMapLibreEngine()) {
    showCoverGl(result);
    setLandMuted(false);
    syncCoverLegend(true, result.label);
    return;
  }
  const onHousing = result.housingCoveredGeom || result.housingGapGeom;
  const gap = onHousing ? result.housingGapGeom : result.gapGeom;
  const covered = onHousing ? result.housingCoveredGeom : result.coveredGeom;
  shownMaps().forEach(m => {
    ensurePane(m);
    const group = L.featureGroup();
    paintGeom(group, result.gapGeom, ZONE_OUT);
    paintGeom(group, result.coveredGeom, ZONE_IN);
    paintGeom(group, gap, OUT_STYLE);
    paintGeom(group, covered, IN_STYLE);
    paintGeom(group, result.coveredGeom, ZONE_EDGE);
    group.addTo(m);
    coverLayers.set(m, group);
  });
  setLandMuted(true);
  syncCoverLegend(true, result.label);
}

/** Gỡ overlay độ phủ trên mọi bản đồ. */
export function clearProjectCover() {
  clearCoverGl();
  coverLayers.forEach((group, m) => {
    try {
      group.clearLayers();
      m.removeLayer(group);
    } catch (e) { /* đã gỡ */ }
  });
  coverLayers.clear();
  setLandMuted(false);
  syncCoverLegend(false);
}

/** Lô đã cache của đồ án (HT+QH có geometry). */
export function coverLotsOf(tenQH) {
  return cachedLots(tenQH);
}
