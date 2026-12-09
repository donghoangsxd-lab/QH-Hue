/**
 * Vùng phục vụ / đẳng thời từ artifact precompute hoặc router runtime.
 * Khớp shape UI Leaflet: polygon, areaKm2, circleKm2, reachKm, snapM (+ lineMetrics).
 */
import { serviceReach, route as routerRoute } from '../../router.js';
import { bufferedEdgesPolygon } from './bufferEdges.js';
import { polygonAreaM2, asFeature } from './geom.js';
import { lineGradientCollection, routeToLineMetrics } from './lineMetrics.js';
import { STATUS, notAvailable } from './keys.js';

function findFacility(areas, facilityId) {
  if (!areas || !facilityId) return null;
  const id = String(facilityId);
  const item = (areas.items || []).find(it => String(it.id) === id);
  if (!item) return null;
  const bucket = areas.byType?.[item.type];
  const poly = (bucket?.polygons || []).find(p => String(p.id) === id);
  return { item, geometry: poly?.geometry || null };
}

function circleKm2(radiusM) {
  return Math.PI * (radiusM / 1000) ** 2;
}

/**
 * @param {object} store — ArtifactStore
 * @param {object} query
 * @param {string} [query.facilityId]
 * @param {number} [query.lat]
 * @param {number} [query.lng]
 * @param {number} [query.radiusM]
 * @param {number} [query.padM]
 * @param {boolean} [query.withLineMetrics]
 * @param {AbortSignal} [query.signal]
 */
export async function queryServiceArea(store, query = {}) {
  const signal = query.signal;
  const padM = query.padM ?? 40;

  if (query.facilityId) {
    // Index + 1 shard khi có serviceAreasIndex; không thì monolith analysis/*
    const loaded = await store.loadServiceAreasForFacility(query.facilityId, signal);
    if (!loaded.ok) return loaded.status === STATUS.NOT_AVAILABLE
      ? notAvailable(loaded.reason || 'service_areas_missing')
      : loaded;
    const found = findFacility(loaded.data, query.facilityId);
    if (!found) return notAvailable(`facility_not_in_artifact:${query.facilityId}`);
    const { item, geometry } = found;
    if (!geometry) return notAvailable(`facility_polygon_missing:${query.facilityId}`);
    const areaM2 = polygonAreaM2(geometry);
    const radiusM = item.radiusM || query.radiusM || loaded.facilityMeta?.radiusM || 0;
    return {
      ok: true,
      status: STATUS.OK,
      source: 'artifact',
      artifactMode: loaded.mode || 'monolith',
      indexKey: loaded.indexKey || null,
      shardKey: loaded.shardKey || null,
      polygonMethod: loaded.data.polygonMethod || 'grid_buffer_edge_trace',
      facility: {
        id: item.id,
        name: item.name,
        type: item.type,
        ward: item.ward,
        lat: item.lat,
        lng: item.lng,
        radiusM
      },
      polygon: asFeature(geometry, {
        id: item.id,
        type: item.type,
        radiusM,
        source: 'precompute'
      }),
      geometry,
      areaKm2: areaM2 / 1e6,
      circleKm2: circleKm2(radiusM),
      reachKm: null,
      snapM: item.snapM ?? null,
      radiusM,
      reachedNodes: item.reachedNodes ?? null,
      reachedEdges: item.reachedEdges ?? null,
      bytesIndex: loaded.bytesIndex ?? null,
      bytesShard: loaded.bytesShard ?? null,
      note: loaded.mode === 'shard'
        ? 'Polygon từ index + 1 shard (pack-browser). Khác OSRM 16-ray driving.'
        : 'Polygon buffer cạnh precompute (STEP 4 monolith). Khác OSRM 16-ray driving.'
    };
  }

  const lat = Number(query.lat);
  const lng = Number(query.lng);
  const radiusM = Number(query.radiusM);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !(radiusM > 0)) {
    return { ok: false, status: STATUS.ERROR, reason: 'need_facilityId_or_lat_lng_radiusM' };
  }

  const gLoad = await store.loadRoadGraph(signal);
  if (!gLoad.ok) return gLoad.status === STATUS.NOT_AVAILABLE
    ? notAvailable(gLoad.reason || 'road_graph_missing')
    : gLoad;

  const graph = gLoad.data;
  const reach = serviceReach(graph, lat, lng, radiusM, { mode: query.mode || 'walk' });
  if (!reach.nodes.length) {
    return {
      ok: true,
      status: STATUS.OK,
      source: 'router',
      polygon: null,
      geometry: null,
      areaKm2: 0,
      circleKm2: circleKm2(radiusM),
      reachKm: 0,
      snapM: reach.snap?.distM ?? null,
      radiusM,
      reachedNodes: 0,
      reachedEdges: 0,
      note: 'Không snap/không tới được nút trong bán kính.'
    };
  }

  const buf = bufferedEdgesPolygon(graph, reach.edges, padM);
  const geometry = buf.geometry;
  const areaM2 = geometry ? polygonAreaM2(geometry) : 0;
  let reachKm = 0;
  if (reach.dist) {
    for (let i = 0; i < reach.dist.length; i++) {
      if (Number.isFinite(reach.dist[i]) && reach.dist[i] <= radiusM) {
        reachKm = Math.max(reachKm, reach.dist[i]);
      }
    }
  }
  reachKm /= 1000;

  const out = {
    ok: true,
    status: STATUS.OK,
    source: 'router',
    polygonMethod: buf.method,
    polygon: geometry ? asFeature(geometry, { radiusM, source: 'router_edge_buffer' }) : null,
    geometry,
    areaKm2: areaM2 / 1e6,
    circleKm2: circleKm2(radiusM),
    reachKm,
    snapM: reach.snap?.distM ?? null,
    radiusM,
    reachedNodes: reach.nodes.length,
    reachedEdges: reach.edges.length,
    note: 'Runtime edge-buffer (cùng thuật toán STEP 4). Không gọi Overpass/OSRM.'
  };

  if (query.withLineMetrics) {
    // Tuyến minh họa: từ vài nút rìa về origin (đơn giản — UI STEP 7 vẽ line-gradient)
    const paths = edgeSamplePaths(graph, reach, lat, lng, 8);
    out.flowPaths = paths;
    out.lineMetrics = lineGradientCollection(paths, { latLngOrder: true });
  }
  return out;
}

/** Alias nghiệp vụ: đẳng thời bán kính = vùng phục vụ mạng (walk). */
export async function queryIsochrone(store, query = {}) {
  const r = await queryServiceArea(store, query);
  if (r.ok) r.kind = 'isochrone';
  return r;
}

function edgeSamplePaths(graph, reach, lat, lng, nDir) {
  if (!reach.nodes.length) return [];
  const step = 360 / nDir;
  const far = new Array(nDir).fill(null);
  const nodes = graph.nodes;
  for (const id of reach.nodes) {
    const la = nodes[id * 2], lo = nodes[id * 2 + 1];
    const d = reach.dist?.[id];
    if (!Number.isFinite(d)) continue;
    const ang = (Math.atan2(lo - lng, la - lat) * 180 / Math.PI + 360) % 360;
    const k = Math.round(ang / step) % nDir;
    if (!far[k] || d > far[k].d) far[k] = { id, d };
  }
  const paths = [];
  for (const f of far) {
    if (!f || f.d < 40) continue;
    const r = routerRoute(graph, { lat: nodes[f.id * 2], lng: nodes[f.id * 2 + 1] }, { lat, lng }, {
      mode: 'walk',
      cutoffM: f.d + 500
    });
    if (r.ok && r.path?.length >= 2) paths.push(r.path);
  }
  return paths;
}

export async function queryRoute(store, query = {}) {
  const gLoad = await store.loadRoadGraph(query.signal);
  if (!gLoad.ok) return gLoad.status === STATUS.NOT_AVAILABLE
    ? notAvailable(gLoad.reason || 'road_graph_missing')
    : gLoad;
  const r = routerRoute(gLoad.data, query.from, query.to, query.opts || {});
  if (!r.ok) return { ok: false, status: STATUS.ERROR, reason: r.reason, result: r };
  return {
    ok: true,
    status: STATUS.OK,
    result: r,
    lineMetrics: routeToLineMetrics(r)
  };
}
