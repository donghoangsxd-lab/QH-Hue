/**
 * Giải mã road-graph.bin (magic QHGR = 0x51484752) → object cho normalizeGraph.
 * Khớp encodeBinary trong scripts/precompute/lib/graph-build.mjs.
 */
import { normalizeGraph, DEFAULT_CLASS_NAMES } from '../../router.js';

const MAGIC = 0x51484752;
const HEADER = 14;

/**
 * @param {ArrayBuffer|Uint8Array|Buffer} buf
 * @returns {ReturnType<typeof normalizeGraph>}
 */
export function decodeRoadGraphBin(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== MAGIC) throw new Error(`road-graph.bin magic sai: 0x${magic.toString(16)}`);
  const ver = view.getUint16(4, true);
  if (ver !== 1) throw new Error(`road-graph.bin version ${ver} không hỗ trợ`);
  const n = view.getUint32(6, true);
  const m = view.getUint32(10, true);
  let o = HEADER;
  const nodes = new Float64Array(n * 2);
  for (let i = 0; i < n * 2; i++, o += 8) nodes[i] = view.getFloat64(o, true);
  const from = new Uint32Array(m);
  const to = new Uint32Array(m);
  const len = new Float32Array(m);
  const width = new Float32Array(m);
  const cls = new Uint8Array(m);
  const flags = new Uint8Array(m);
  for (let i = 0; i < m; i++) {
    from[i] = view.getUint32(o, true); o += 4;
    to[i] = view.getUint32(o, true); o += 4;
    len[i] = view.getFloat32(o, true); o += 4;
    width[i] = view.getFloat32(o, true); o += 4;
    cls[i] = view.getUint8(o); o += 1;
    flags[i] = view.getUint8(o); o += 1;
  }
  return normalizeGraph({
    v: 1,
    mode: 'walk',
    nodes,
    edges: { from, to, len, width, cls, flags },
    classNames: DEFAULT_CLASS_NAMES,
    meta: { source: 'bin', nodeCount: n, edgeCount: m }
  });
}

/** JSON text/object → graph (dùng khi chưa có .bin). */
export function decodeRoadGraphJson(data) {
  const raw = typeof data === 'string' ? JSON.parse(data) : data;
  return normalizeGraph(raw);
}
