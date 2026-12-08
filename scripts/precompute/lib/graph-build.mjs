/**
 * Dựng đồ thị compact từ roads/v2 packed ways + custom + plan centrelines.
 * Packed: [id, bridge, osmNodeIds[], flat lat/lng, group] — khớp wardRoads.packNetworkParts.
 */
import { haversineM, FLAG_WALK, FLAG_VEHICLE } from '../../../public/js/workers/router.js';
import {
  CLASS_NAMES,
  classifyWay,
  classifyCustom,
  classifyGroup,
  classifyPlanCentreline
} from './osm-classify.mjs';

const NODE_SNAP_M = 1.2;

function keyOf(lat, lng, prec = 1e5) {
  return `${Math.round(lat * prec)}_${Math.round(lng * prec)}`;
}

export function createBuilder() {
  const nodeKey = new Map(); // geo key → index
  const osmNode = new Map(); // OSM / custom node id → index
  const nodes = [];
  const from = [], to = [], len = [], width = [], cls = [], flags = [];
  const wayIds = new Set();

  function addNode(lat, lng) {
    const k = keyOf(lat, lng);
    let i = nodeKey.get(k);
    if (i != null) return i;
    i = nodes.length >> 1;
    nodeKey.set(k, i);
    nodes.push(lat, lng);
    return i;
  }

  function addNodeWithId(id, lat, lng) {
    if (id != null && osmNode.has(id)) return osmNode.get(id);
    const i = addNode(lat, lng);
    if (id != null) osmNode.set(id, i);
    return i;
  }

  function snapOrAdd(lat, lng, snapM = NODE_SNAP_M) {
    const k = keyOf(lat, lng);
    if (nodeKey.has(k)) return nodeKey.get(k);
    const prec = 1e5;
    const la = Math.round(lat * prec), lo = Math.round(lng * prec);
    const step = Math.ceil(snapM / 111320 * prec) + 1;
    let best = -1, bestD = snapM;
    for (let dLat = -step; dLat <= step; dLat++) {
      for (let dLng = -step; dLng <= step; dLng++) {
        const j = nodeKey.get(`${la + dLat}_${lo + dLng}`);
        if (j == null) continue;
        const d = haversineM(lat, lng, nodes[j * 2], nodes[j * 2 + 1]);
        if (d < bestD) { bestD = d; best = j; }
      }
    }
    if (best >= 0) return best;
    return addNode(lat, lng);
  }

  function addEdge(a, b, lengthM, w, clsId, walk, vehicle) {
    if (a === b || !(lengthM > 0)) return;
    let f = 0;
    if (walk) f |= FLAG_WALK;
    if (vehicle) f |= FLAG_VEHICLE;
    if (!f) return;
    from.push(a); to.push(b); len.push(lengthM); width.push(w); cls.push(clsId); flags.push(f);
  }

  function addSegment(a, b, meta) {
    const la = nodes[a * 2], loa = nodes[a * 2 + 1];
    const lb = nodes[b * 2], lob = nodes[b * 2 + 1];
    const d = haversineM(la, loa, lb, lob);
    addEdge(a, b, d, meta.width, meta.clsId, meta.walk, meta.vehicle);
    // roads/v2 không lưu oneway → 2 chiều (khớp serviceArea.js link 2 chiều)
    const backVehicle = meta.vehicle && !meta.oneway;
    if (meta.walk || backVehicle) {
      addEdge(b, a, d, meta.width, meta.clsId, meta.walk, backVehicle);
    }
  }

  /** roads/v2: [wayId, bridge, nodeIds, flat, group] */
  function addPackedWay(packed) {
    if (!Array.isArray(packed) || packed.length < 5) return 0;
    const [wayId, , nodeIds, flat, group] = packed;
    if (wayId != null) {
      if (wayIds.has(wayId)) return 0;
      wayIds.add(wayId);
    }
    if (!Array.isArray(flat) || flat.length < 4) return 0;
    const meta = classifyGroup(group);
    const nPts = flat.length >> 1;
    const ids = Array.isArray(nodeIds) && nodeIds.length === nPts ? nodeIds : null;
    let prev = -1, segs = 0;
    for (let i = 0; i < nPts; i++) {
      const lat = flat[i * 2], lng = flat[i * 2 + 1];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) { prev = -1; continue; }
      const idx = ids ? addNodeWithId(ids[i], lat, lng) : addNode(lat, lng);
      if (prev >= 0) { addSegment(prev, idx, meta); segs++; }
      prev = idx;
    }
    return segs;
  }

  /** Overpass fixture (test): { geometry, tags } */
  function addOsmWay(el) {
    const meta = classifyWay(el.tags || {});
    if (!meta) return 0;
    const geom = el.geometry || [];
    if (geom.length < 2) return 0;
    const ids = Array.isArray(el.nodes) && el.nodes.length === geom.length ? el.nodes : null;
    let prev = -1, segs = 0;
    for (let i = 0; i < geom.length; i++) {
      const p = geom[i];
      if (p == null || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) { prev = -1; continue; }
      const idx = ids ? addNodeWithId(ids[i], p.lat, p.lon) : addNode(p.lat, p.lon);
      if (prev >= 0) { addSegment(prev, idx, meta); segs++; }
      prev = idx;
    }
    return segs;
  }

  /** custom.json: { flat, nodes?, g|type } */
  function addCustomRoad(road) {
    const meta = classifyCustom(road.g ?? road.type ?? 0);
    const flat = road.flat || [];
    if (flat.length < 4) return 0;
    const nPts = flat.length >> 1;
    const ids = Array.isArray(road.nodes) && road.nodes.length === nPts ? road.nodes : null;
    let prev = -1, segs = 0;
    for (let i = 0; i < nPts; i++) {
      const lat = flat[i * 2], lng = flat[i * 2 + 1];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) { prev = -1; continue; }
      const idx = ids
        ? addNodeWithId(ids[i], lat, lng)
        : snapOrAdd(lat, lng);
      if (prev >= 0) { addSegment(prev, idx, meta); segs++; }
      prev = idx;
    }
    return segs;
  }

  function addPlanFeature(feature) {
    const meta = classifyPlanCentreline(feature.properties || {});
    const g = feature.geometry;
    if (!g) return 0;
    const lines = g.type === 'LineString' ? [g.coordinates]
      : g.type === 'MultiLineString' ? g.coordinates : [];
    let segs = 0;
    for (const line of lines) {
      let prev = -1;
      for (const c of line) {
        if (!c || c.length < 2) { prev = -1; continue; }
        const lng = c[0], lat = c[1];
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) { prev = -1; continue; }
        const idx = snapOrAdd(lat, lng);
        if (prev >= 0) { addSegment(prev, idx, meta); segs++; }
        prev = idx;
      }
    }
    return segs;
  }

  function build(meta = {}) {
    return {
      v: 1,
      mode: 'walk',
      classNames: CLASS_NAMES,
      nodes: nodes.slice(),
      edges: {
        from: from.slice(),
        to: to.slice(),
        len: len.slice(),
        width: width.slice(),
        cls: cls.slice(),
        flags: flags.slice()
      },
      meta: {
        ...meta,
        nodeCount: nodes.length >> 1,
        edgeCount: from.length,
        uniqueWays: wayIds.size,
        builtAt: new Date().toISOString()
      }
    };
  }

  function sizeReport(graph) {
    const json = JSON.stringify(graph);
    const n = graph.meta.nodeCount;
    const m = graph.meta.edgeCount;
    const binBytes = 14 + n * 16 + m * 18;
    return {
      nodes: n,
      edges: m,
      jsonBytes: Buffer.byteLength(json, 'utf8'),
      jsonKB: Math.round(Buffer.byteLength(json, 'utf8') / 1024),
      binaryEstimateBytes: binBytes,
      binaryEstimateKB: Math.round(binBytes / 1024)
    };
  }

  return {
    addPackedWay, addOsmWay, addCustomRoad, addPlanFeature,
    build, sizeReport, addNode, snapOrAdd
  };
}

export function encodeBinary(graph) {
  const n = graph.nodes.length >> 1;
  const m = graph.edges.from.length;
  const header = 14;
  const buf = Buffer.alloc(header + n * 16 + m * 18);
  buf.writeUInt32LE(0x51484752, 0);
  buf.writeUInt16LE(1, 4);
  buf.writeUInt32LE(n, 6);
  buf.writeUInt32LE(m, 10);
  let o = header;
  for (let i = 0; i < graph.nodes.length; i++, o += 8) buf.writeDoubleLE(graph.nodes[i], o);
  for (let i = 0; i < m; i++) {
    buf.writeUInt32LE(graph.edges.from[i], o); o += 4;
    buf.writeUInt32LE(graph.edges.to[i], o); o += 4;
    buf.writeFloatLE(graph.edges.len[i], o); o += 4;
    buf.writeFloatLE(graph.edges.width[i], o); o += 4;
    buf.writeUInt8(graph.edges.cls[i], o); o += 1;
    buf.writeUInt8(graph.edges.flags[i], o); o += 1;
  }
  return buf;
}
