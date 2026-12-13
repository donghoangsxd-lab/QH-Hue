/**
 * MapLibre STEP 7 — Hạ tầng & phân tích.
 *
 *   import { initInfra } from './maplibre/infra/index.js';
 *   const infra = initInfra(map, { manifest, beforeId });
 *   infra.showRadius([lng, lat], 500);
 *   await infra.showIsochrone([lng, lat], { radiusM: 800 });
 *   infra.setLayerVisible('infra-ht-circle', true);
 *   infra.clear(); infra.destroy();
 *
 * Không sửa boot.js trong PR này — gắn 3–5 dòng sau khi bước 5 merge (docs/maplibre-infra.md).
 * Phân tích nặng: createAnalysisClient() — không GEE/Overpass/OSRM lúc chạy.
 * Vòng bán kính: geo.circle / bufferCircle theo mét (không pixel).
 */

import { createAnalysisClient } from '../../workers/analysis.js';
import { createGeoClient } from '../../workers/geo.js';
import { bufferCircle } from '../../workers/lib/measure.js';
import {
  SRC,
  LAYER,
  EMPTY_FC,
  CN_LAYER_KEYS,
  ISO_FILL,
  ISO_FILL_OPACITY,
  ISO_LINE,
  ISO_FALLBACK_FILL,
  ISO_FALLBACK_LINE,
  ISO_FALLBACK_OPACITY,
  RADIUS_FILL,
  RADIUS_OUTER_OPACITY,
  RADIUS_INNER_OPACITY,
  RADIUS_WORLD_RING,
  INFRA_BEFORE_DEFAULT,
  colorForHtType
} from './constants.js';
import {
  resolveLayerEntry,
  availableCnLayers,
  analysisArtifactUrls,
  probeUrl
} from './manifest.js';
import {
  ensureAnalysisLayers,
  addCnPmtilesLayer,
  addRoadsPmtiles,
  writeSource,
  setLayerVisible as setVis,
  removeInfraArtifacts
} from './layers.js';
import { registerInfraIcons, htIconId } from './icons.js';
import { initHtPieCluster } from '../htPieCluster.js';
import { isApproved } from '../../utils.js';
import { isSketchSessionActive } from '../sketchSession.js';

function lngLatPair(lngLat) {
  if (!lngLat) return null;
  if (Array.isArray(lngLat)) {
    const a = +lngLat[0];
    const b = +lngLat[1];
    // [lng,lat] nếu |lng|>90 hoặc [lat,lng] Leaflet-ish
    if (Math.abs(a) <= 90 && Math.abs(b) > 90) return { lng: b, lat: a };
    return { lng: a, lat: b };
  }
  if (lngLat.lng != null && lngLat.lat != null) {
    return { lng: +lngLat.lng, lat: +lngLat.lat };
  }
  return null;
}

/**
 * Ghim đỏ = chưa duyệt — khớp Leaflet createPointMarker → isApproved(p.status).
 * rawDataList mang `status` (TRUE/FALSE); không đoán từ type.
 */
function resolveApproved(p) {
  if (p.approved != null) return isApproved(p.approved);
  // status boolean / TRUE|FALSE (HTXH); bỏ qua 'quy_hoach' của chung cư.
  if (p.status != null && p.status !== 'quy_hoach') return isApproved(p.status);
  if (p.TrangThai != null) return isApproved(p.TrangThai);
  return true;
}

/** Checkbox trục HTKT → mã loại (khớp axesUi CHK_TO_TYPES) — snap click khi symbol chưa hit-test. */
const HTKT_CHK_TYPES = {
  chk_c1: ['1-CV'],
  chk_c2: ['2-BDX'],
  chk_c3: ['3-MN'],
  chk_c4: ['4-TH'],
  chk_c5: ['5-THCS'],
  chk_c10: ['6-THPT'],
  chk_c6: ['7-YT'],
  chk_c7: ['8-VH'],
  chk_c8: ['9-TM'],
  chk_c9: ['12-CSD'],
  chk_c11: ['13-BUS'],
  chk_c12: ['10-PCCC'],
  chk_c13: ['11-NT'],
  chk_nt_grave: ['11-NT'],
  chk_nt_funeral: ['11-NT'],
  chk_c14: ['14-NOXH']
};

function activeHtTypesSet() {
  const types = new Set();
  for (const [chk, codes] of Object.entries(HTKT_CHK_TYPES)) {
    if (document.getElementById(chk)?.checked) {
      codes.forEach((c) => types.add(c));
    }
  }
  return types;
}

/** Điểm sheet gần pixel click nhất (trục C), khi queryRenderedFeatures không bắt được symbol. */
function nearestSheetInfraAtPixel(map, point, list, pxTol = 24) {
  const allowed = activeHtTypesSet();
  if (!allowed.size) return null;
  let best = null;
  let bestD = pxTol;
  for (const p of list || []) {
    const type = p.type || p.code || '';
    if (!allowed.has(type)) continue;
    const lng = Number(p.lng ?? p.Longitude ?? p.longitude);
    const lat = Number(p.lat ?? p.Latitude ?? p.latitude);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const q = map.project([lng, lat]);
    const d = Math.hypot(q.x - point.x, q.y - point.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function pointFeature(p) {
  const lng = Number(p.lng ?? p.Longitude ?? p.longitude);
  const lat = Number(p.lat ?? p.Latitude ?? p.latitude);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const approved = resolveApproved(p);
  const type = p.type || p.Nhom_HaTang || p.code || '';
  const kind = p.kind || '';
  const plan = p.status === 'quy_hoach' || p.plan === true;
  return {
    type: 'Feature',
    properties: {
      id: p.id || p.ID_DoiTuong || '',
      name: p.name || p.Ten_CongTrinh || '',
      type,
      kind,
      status: p.status ?? '',
      plan,
      approved,
      TrangThai: approved,
      color: p.color || colorForHtType(type, approved),
      icon: htIconId(type, approved),
      sector: p.sector || '',
      dtGroup: p.dtGroup || p.groupId || '',
      groupId: p.groupId || p.dtGroup || '',
      radiusM: p.radiusM || p.radius || null,
      sort: approved ? 1 : 0
    },
    geometry: { type: 'Point', coordinates: [lng, lat] }
  };
}

function toPointFc(list) {
  const features = [];
  for (const p of list || []) {
    const f = pointFeature(p);
    if (f) features.push(f);
  }
  return { type: 'FeatureCollection', features };
}

function circlePolygon(lng, lat, meters, steps = 64) {
  const ring = bufferCircle([lng, lat], meters, { steps });
  return {
    type: 'Feature',
    properties: { meters: +meters, role: 'radius-inner' },
    geometry: { type: 'Polygon', coordinates: [ring] }
  };
}

/** Âm bản Leaflet addNegativeRing: phủ ngoài vòng + trong vòng + viền nét đứt. */
function negativeRingFeatures(lng, lat, meters, ring) {
  const closed = ring?.length
    ? ring
    : bufferCircle([lng, lat], meters, { steps: 64 });
  const outer = {
    type: 'Feature',
    properties: {
      meters: +meters,
      role: 'radius-outer',
      fill: RADIUS_FILL,
      fillOpacity: RADIUS_OUTER_OPACITY
    },
    geometry: {
      type: 'Polygon',
      coordinates: [RADIUS_WORLD_RING, closed]
    }
  };
  const inner = {
    type: 'Feature',
    properties: {
      meters: +meters,
      role: 'radius-inner',
      fill: RADIUS_FILL,
      fillOpacity: RADIUS_INNER_OPACITY,
      areaM2: null
    },
    geometry: { type: 'Polygon', coordinates: [closed] }
  };
  return { outer, inner, ring: closed };
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {object} [opts]
 * @param {object|string} [opts.manifest]
 * @param {string} [opts.beforeId]
 * @param {object} [opts.analysis] — createAnalysisClient sẵn
 * @param {object} [opts.geo] — createGeoClient sẵn
 * @param {object} [opts.analysisOpts] — opts cho createAnalysisClient
 * @param {string} [opts.dataBase]
 * @param {string} [opts.fileBase]
 * @param {boolean} [opts.probePmtiles=false]
 * @param {boolean} [opts.exposeGlobal=true]
 * @param {object[]} [opts.htPoints]
 * @param {object[]} [opts.apartments]
 * @param {object} [opts.investFc]
 */
export function initInfra(map, opts = {}) {
  if (!map) throw new Error('initInfra: cần map MapLibre');

  const beforeId = opts.beforeId || INFRA_BEFORE_DEFAULT;
  const manifest = opts.manifest || null;
  const dataBase = opts.dataBase || '/data/';
  const disabled = new Set();
  const layerIndex = new Map(); // logical id → map layer id(s)
  const sourceIds = [];
  const layerIds = [];

  const geo = opts.geo || createGeoClient({ forceInline: !!opts.forceInlineGeo });
  const analysisOpts = {
    forceInline: !!opts.forceInlineAnalysis,
    dataBase,
    // UI mặc định: GCS MapLibre (precompute); ArtifactStore fallback data/data-manifest.json.
    manifestUrl: opts.manifestUrl || '/gcs/maplibre/data-manifest.json',
    manifestFallbackUrl: opts.manifestFallbackUrl || 'data/data-manifest.json',
    ...(opts.analysisOpts || {})
  };
  if (manifest) {
    const arts = analysisArtifactUrls(manifest, { dataBase });
    if (Object.keys(arts).length) {
      analysisOpts.artifactUrls = { ...(analysisOpts.artifactUrls || {}), ...arts };
    }
  }
  const analysis = opts.analysis || createAnalysisClient(analysisOpts);

  const iconsReady = registerInfraIcons(map).catch((err) => {
    console.warn('[maplibre-infra] registerInfraIcons', err);
    return { ok: [], fail: [String(err)] };
  });

  const base = ensureAnalysisLayers(map, beforeId);
  sourceIds.push(...base.sourceIds);
  layerIds.push(...base.layerIds);

  // Đăng ký alias setLayerVisible
  const register = (logical, ids) => {
    layerIndex.set(logical, ids);
    for (const id of ids) layerIndex.set(id, [id]);
  };
  register('htktMarkers', [LAYER.htCircle, LAYER.htPending]);
  register('ht', [LAYER.htCircle, LAYER.htPending]);
  register('heatmap', [LAYER.heatmap]);
  register('apartmentLayer', [LAYER.apartment]);
  register('apartment', [LAYER.apartment]);
  register('investLayer', [LAYER.investFill, LAYER.investLine]);
  register('invest', [LAYER.investFill, LAYER.investLine]);
  register('radius', [LAYER.radiusFill, LAYER.radiusLine]);
  register('isochrone', [LAYER.isoFill, LAYER.isoLine]);
  register('flow', [LAYER.flowLine]);
  register('line-gradient', [LAYER.flowLine]);
  register('coverage', [LAYER.coverageFill]);
  register('flood', [LAYER.floodDot]);
  register('parcel', [LAYER.parcelFill, LAYER.parcelLine]);
  register('capNuocQhc', []); // gắn sau nếu có CN

  // PMTiles chuyên ngành + roads — thiếu file/HEAD fail → tắt êm (không lỗi console)
  const cnReady = [];
  const shouldProbe = opts.probePmtiles !== false;
  async function tryMount(id, entry, adder) {
    if (!entry) {
      disabled.add(id);
      return false;
    }
    if (shouldProbe) {
      const ok = await probeUrl(entry.url);
      if (!ok) {
        disabled.add(id);
        return false;
      }
    }
    const added = adder(entry);
    if (!added?.ok) {
      disabled.add(id);
      return false;
    }
    sourceIds.push(added.sourceId);
    layerIds.push(...added.layerIds);
    register(id, added.layerIds);
    cnReady.push(id);
    return true;
  }
  async function mountPmtiles() {
    if (!manifest) return;
    const resolveOpts = { dataBase, fileBase: opts.fileBase, pmtilesProtocol: true };
    const cnIds = availableCnLayers(manifest, CN_LAYER_KEYS);
    for (const id of cnIds) {
      const entry = resolveLayerEntry(manifest, id, resolveOpts);
      const ok = await tryMount(id, entry, (e) => addCnPmtilesLayer(map, id, e, beforeId));
      if (ok && id === 'cn_cap_nuoc') register('capNuocQhc', layerIndex.get(id));
    }
    const roads = resolveLayerEntry(manifest, 'roads', resolveOpts);
    await tryMount('roads', roads, (e) => addRoadsPmtiles(map, e, beforeId));
  }

  const ready = Promise.all([iconsReady, mountPmtiles()]).then(() => {
    try {
      document.dispatchEvent(new CustomEvent('maplibre-infra:cn-ready', {
        detail: { cn: [...cnReady] }
      }));
    } catch { /* */ }
  });

  // Pie / cụm phường trục D (Leaflet createRenderer) — module riêng, hook 1 dòng.
  const htPie = initHtPieCluster(map);

  if (opts.htPoints) {
    writeSource(map, SRC.htPoints, toPointFc(opts.htPoints));
    htPie.setPoints?.(opts.htPoints);
  }
  if (opts.apartments) writeSource(map, SRC.apartment, toPointFc(opts.apartments));
  if (opts.investFc) writeSource(map, SRC.invest, opts.investFc);

  let destroyed = false;

  /** Click icon → sheet infra (onPointClick) hoặc điểm CN PMTiles (popup neo tại điểm). */
  const onInfraClick = (e) => {
    if (destroyed) return;
    if (isSketchSessionActive()) return;
    const cnLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /^infra-cn-.+-circle$/.test(id) && map.getLayer(id));
    const layers = [LAYER.htCircle, LAYER.htPending, LAYER.apartment, ...cnLayers]
      .filter((id) => map.getLayer(id));
    if (!layers.length) return;
    let feats = [];
    try { feats = map.queryRenderedFeatures(e.point, { layers }) || []; } catch { return; }
    if (!feats.length) {
      const pad = 14;
      try {
        feats = map.queryRenderedFeatures(
          [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]],
          { layers }
        ) || [];
      } catch { /* */ }
    }
    if (!feats.length && document.getElementById('layerMain')?.dataset?.active === 'hatang') {
      import('../../state.js').then(({ state }) => {
        const hit = nearestSheetInfraAtPixel(map, e.point, state.rawDataList);
        if (!hit) return;
        import('../../mapEngine.js').then(({ onPointClick }) => {
          if (typeof onPointClick === 'function') onPointClick(hit, map);
        });
      }).catch(() => {});
      return;
    }
    if (!feats.length) return;
    const feat = feats[0];
    const props = feat.properties || {};
    const lid = feat.layer?.id || '';
    if (/^infra-cn-.+-circle$/.test(lid)) {
      const cnKey = lid.replace(/^infra-cn-/, '').replace(/-circle$/, '');
      const CN_KEY_TO_TYPE = {
        cn_giao_thong: '15-GT', cn_cap_nuoc: '16-CN', cn_cap_dien: '17-CD',
        cn_san_nen_thoat_mua: '18-SM', cn_thoat_nuoc_thai: '19-XL',
        cn_chat_thai_ran_nghia_trang: '20-CTR', cn_thong_tin_lien_lac: '21-TT',
      };
      let type = CN_KEY_TO_TYPE[cnKey] || '15-GT';
      if (cnKey === 'cn_giao_thong') {
        const loai = String(props.loaicongtrinh || props.loai || props.type || '').toLowerCase();
        if (/tr[aạ]m\s*d[uừ]ng|bus\s*stop|xe\s*bu[yý]t/.test(loai)) type = '13-BUS';
      }
      const pName = props.tencongtrinh || props.tendoituong || props.ten || props.name || 'Công trình hạ tầng';
      const banKinh = Number(props.bankinhphucvu) || 0;
      const adaptedPoint = {
        id: `cn_${cnKey}_${props.objectid || props.id || [e.lngLat.lng.toFixed(5), e.lngLat.lat.toFixed(5)].join('_')}`,
        name: pName,
        Ten_CongTrinh: pName,
        type,
        lat: e.lngLat.lat,
        lng: e.lngLat.lng,
        status: 'TRUE',
        TrangThai: 'TRUE',
        Ten_XaPhuong: props.ten_xa || props.ten_phuong || props.xa || props.phuong || props.vitri || '',
        QuyMo_HT: props.caphangcongtrinh || props.loaicongtrinh || props.loai || props.cap || '',
        QuyMo_QH: '',
        BanKinh: banKinh,
        Nhom_HaTang: 'C',
        scenario: 'HT',
      };
      import('../../mapEngine.js').then(({ onPointClick }) => {
        if (typeof onPointClick === 'function') onPointClick(adaptedPoint, map);
      }).catch(() => {});
      return;
    }
    const id = props.id;
    if (!id) return;
    Promise.all([
      import('../../state.js'),
      import('../../mapEngine.js')
    ]).then(([{ state }, me]) => {
      const list = [...(state.rawDataList || []), ...(state.planDataList || [])];
      const hit = list.find((p) => p.id === id || p.ID_DoiTuong === id);
      if (hit && typeof me.onPointClick === 'function') me.onPointClick(hit);
    }).catch(() => {});
  };
  map.on('click', onInfraClick);

  function setLayerVisible(id, on) {
    if (destroyed) return false;
    if (disabled.has(id)) return false;
    const ids = layerIndex.get(id) || (map.getLayer(id) ? [id] : null);
    if (!ids || !ids.length) return false;
    let any = false;
    for (const lid of ids) {
      if (setVis(map, lid, !!on)) any = true;
    }
    return any;
  }

  /**
   * Vòng bán kính theo mét (geodesic) — không dùng pixel.
   * @param {Array|[lng,lat]|{lng,lat}} lngLat
   * @param {number} meters
   */
  async function showRadius(lngLat, meters) {
    if (destroyed) return null;
    const ll = lngLatPair(lngLat);
    const m = +meters;
    if (!ll || !(m > 0)) return null;

    let ring = null;
    let areaM2 = null;
    try {
      // Ưu tiên geo Worker (cùng thuật toán turf.circle)
      const circled = await geo.circle([ll.lng, ll.lat], m);
      ring = circled?.ring || circled?.coordinates || null;
      areaM2 = circled?.m2 || null;
    } catch {
      ring = null;
    }
    if (!ring?.length) {
      const fallback = circlePolygon(ll.lng, ll.lat, m);
      ring = fallback.geometry.coordinates[0];
    }

    const { outer, inner } = negativeRingFeatures(ll.lng, ll.lat, m, ring);
    if (areaM2 != null) inner.properties.areaM2 = areaM2;

    writeSource(map, SRC.radius, { type: 'FeatureCollection', features: [outer, inner] });
    setLayerVisible('radius', true);
    // Trả inner (cùng shape vòng mét) — caller / smoke đọc meters + ringLen
    return inner;
  }

  /**
   * Đẳng thời / vùng phục vụ qua analysis Worker (artifact hoặc Dijkstra + edge buffer).
   * @param {Array|{lng,lat}} lngLat
   * @param {{ radiusM?: number, facilityId?: string, withLineMetrics?: boolean, color?: string }} [isoOpts]
   */
  async function showIsochrone(lngLat, isoOpts = {}) {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    const ll = lngLatPair(lngLat);
    const radiusM = +isoOpts.radiusM || 800;
    const query = isoOpts.facilityId
      ? { facilityId: isoOpts.facilityId, withLineMetrics: isoOpts.withLineMetrics !== false }
      : { lat: ll?.lat, lng: ll?.lng, radiusM, withLineMetrics: isoOpts.withLineMetrics !== false };

    if (!query.facilityId && (!ll || !(radiusM > 0))) {
      return { ok: false, reason: 'bad-query' };
    }

    let result;
    try {
      result = await analysis.isochrone(query);
    } catch (err) {
      result = { ok: false, status: 'error', reason: err?.message || String(err) };
    }

    // Thiếu artifact / graph → vòng chim bay (cùng fallback Leaflet), không gọi OSRM.
    if (!result?.ok) {
      if (ll) {
        const feat = circlePolygon(ll.lng, ll.lat, radiusM);
        feat.properties.fill = ISO_FALLBACK_FILL;
        feat.properties.fillOpacity = ISO_FALLBACK_OPACITY;
        feat.properties.line = ISO_FALLBACK_LINE;
        feat.properties.fallback = true;
        feat.properties.reason = result?.reason || result?.status || 'not-available';
        writeSource(map, SRC.isochrone, { type: 'FeatureCollection', features: [feat] });
        setLayerVisible('isochrone', true);
        // Vẫn vẽ radius nét đứt
        await showRadius(ll, radiusM);
        return { ok: true, fallback: true, reason: feat.properties.reason, feature: feat };
      }
      return result;
    }

    const geom = result.polygon?.geometry || result.geometry || result.polygon;
    const feature = {
      type: 'Feature',
      properties: {
        fill: isoOpts.color || ISO_FILL,
        fillOpacity: ISO_FILL_OPACITY,
        line: ISO_LINE,
        areaKm2: result.areaKm2,
        circleKm2: result.circleKm2,
        snapM: result.snapM,
        radiusM: result.radiusM || radiusM,
        source: result.source || 'artifact'
      },
      geometry: geom?.type ? geom : geom
    };
    if (result.polygon?.type === 'Feature') {
      feature.geometry = result.polygon.geometry;
      Object.assign(feature.properties, result.polygon.properties || {});
      feature.properties.fill = isoOpts.color || ISO_FILL;
      feature.properties.fillOpacity = ISO_FILL_OPACITY;
      feature.properties.line = ISO_LINE;
    }

    writeSource(map, SRC.isochrone, { type: 'FeatureCollection', features: [feature] });
    setLayerVisible('isochrone', true);

    // line-gradient từ flow / route metrics nếu có
    if (result.lineMetricsFeature) {
      writeSource(map, SRC.flow, {
        type: 'FeatureCollection',
        features: [result.lineMetricsFeature]
      });
      setLayerVisible('flow', true);
    } else if (result.flowPaths?.length && analysis.sync?.lineGradientCollection) {
      const fc = analysis.sync.lineGradientCollection(result.flowPaths, { latLngOrder: true });
      writeSource(map, SRC.flow, fc);
      setLayerVisible('flow', true);
    } else if (ll && isoOpts.withLineMetrics !== false && analysis.sync?.lineGradientFeature) {
      // Đường line-gradient từ tâm → điểm trên vòng (lineMetrics: true đã set trên source)
      const ring = bufferCircle([ll.lng, ll.lat], Math.min(radiusM, 400), { steps: 32 });
      const edge = ring[Math.floor(ring.length / 4)] || ring[0];
      const path = [[ll.lng, ll.lat], edge];
      if (path[1]) {
        const lg = analysis.sync.lineGradientFeature(path, { latLngOrder: false });
        writeSource(map, SRC.flow, { type: 'FeatureCollection', features: [lg] });
        setLayerVisible('flow', true);
        result.lineMetricsFeature = lg;
      }
    }

    if (ll) await showRadius(ll, radiusM);
    return { ok: true, ...result, feature };
  }

  /** Lưới phủ 200 m trong polygon (analysis.coverage). */
  async function showCoverage(polygon, covOpts = {}) {
    if (destroyed) return { ok: false };
    const res = await analysis.coverage({
      polygon,
      codes: covOpts.codes,
      includeCells: true,
      signal: covOpts.signal
    });
    if (!res?.ok) {
      writeSource(map, SRC.coverage, EMPTY_FC);
      return res;
    }
    const cells = res.cells || res.featureCollection || null;
    if (cells) writeSource(map, SRC.coverage, cells);
    setLayerVisible('coverage', true);
    return res;
  }

  /** Điểm ngập từ flood-table artifact. */
  async function showFlood(query = {}) {
    if (destroyed) return { ok: false };
    const res = await analysis.floodBins(query);
    if (!res?.ok) {
      writeSource(map, SRC.flood, EMPTY_FC);
      return res;
    }
    const features = (res.points || [])
      .filter((p) => p && (p.flooded || (p.elev > 0 && p.elev < (query.levelM || 99))))
      .map((p) => ({
        type: 'Feature',
        properties: { elev: p.elev, depth: p.depth, id: p.id || p.facilityId || '' },
        geometry: { type: 'Point', coordinates: [+p.lng, +p.lat] }
      }));
    writeSource(map, SRC.flood, { type: 'FeatureCollection', features });
    setLayerVisible('flood', true);
    return res;
  }

  /** Tô thửa / highlight parcel GeoJSON. */
  function showParcel(fcOrFeature, color) {
    if (destroyed) return false;
    let fc = fcOrFeature;
    if (fcOrFeature?.type === 'Feature') {
      fc = { type: 'FeatureCollection', features: [fcOrFeature] };
    }
    if (fc?.features && color) {
      fc = {
        type: 'FeatureCollection',
        features: fc.features.map((f) => ({
          ...f,
          properties: { ...(f.properties || {}), color }
        }))
      };
    }
    writeSource(map, SRC.parcel, fc || EMPTY_FC);
    setLayerVisible('parcel', true);
    return true;
  }

  /** Gán FeatureCollection / danh sách điểm HT. */
  function setHtPoints(listOrFc) {
    if (destroyed) return false;
    const fc = listOrFc?.type === 'FeatureCollection' ? listOrFc : toPointFc(listOrFc);
    const ok = writeSource(map, SRC.htPoints, fc);
    // Pie cluster D: đồng bộ danh sách đầy đủ (ntKind / ward) khi caller truyền mảng.
    if (Array.isArray(listOrFc)) htPie?.setPoints?.(listOrFc);
    else htPie?.scheduleRefresh?.();
    return ok;
  }

  function setApartments(listOrFc) {
    if (destroyed) return false;
    const fc = listOrFc?.type === 'FeatureCollection' ? listOrFc : toPointFc(listOrFc);
    return writeSource(map, SRC.apartment, fc);
  }

  function setInvest(fc) {
    if (destroyed) return false;
    return writeSource(map, SRC.invest, fc || EMPTY_FC);
  }

  /**
   * Vẽ line-gradient từ path (đảm bảo source lineMetrics: true).
   * @param {Array} path — [[lng,lat]|[lat,lng]]
   */
  function showLineGradient(path, lgOpts = {}) {
    if (destroyed) return null;
    const feat = analysis.sync.lineGradientFeature(path, lgOpts);
    writeSource(map, SRC.flow, { type: 'FeatureCollection', features: [feat] });
    setLayerVisible('flow', true);
    return feat;
  }

  function clear() {
    if (destroyed) return;
    for (const sid of [
      SRC.radius, SRC.isochrone, SRC.flow, SRC.coverage, SRC.flood, SRC.parcel
    ]) {
      writeSource(map, sid, EMPTY_FC);
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try { map.off('click', onInfraClick); } catch { /* */ }
    try { htPie?.destroy?.(); } catch { /* */ }
    clear();
    writeSource(map, SRC.htPoints, EMPTY_FC);
    writeSource(map, SRC.apartment, EMPTY_FC);
    writeSource(map, SRC.invest, EMPTY_FC);
    removeInfraArtifacts(map, { sourceIds: [...new Set(sourceIds)], layerIds: [...new Set(layerIds)] });
    try { analysis.dispose?.(); } catch { /* */ }
    try { geo.dispose?.(); } catch { /* */ }
    if (opts.exposeGlobal !== false && typeof window !== 'undefined' && window.__maplibreInfra === api) {
      delete window.__maplibreInfra;
    }
  }

  const api = {
    setLayerVisible,
    showRadius,
    showIsochrone,
    showCoverage,
    showFlood,
    showParcel,
    showLineGradient,
    setHtPoints,
    setApartments,
    setInvest,
    clear,
    destroy,
    ready,
    analysis,
    geo,
    htPie,
    getDisabled: () => [...disabled],
    getCnLayers: () => [...cnReady],
    getLayerIds: () => [...layerIds],
    getSourceIds: () => [...sourceIds],
    iconsReady,
    SRC,
    LAYER
  };

  if (opts.exposeGlobal !== false && typeof window !== 'undefined') {
    window.__maplibreInfra = api;
  }

  return api;
}

export {
  SRC,
  LAYER,
  toPointFc,
  circlePolygon,
  lngLatPair,
  colorForHtType
};
