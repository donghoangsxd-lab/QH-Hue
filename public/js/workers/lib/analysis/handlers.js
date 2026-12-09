/**
 * Bộ xử lý tin nhắn analysis Worker / inline — dùng chung Node + browser.
 */
import { ArtifactStore } from './loader.js';
import { ARTIFACT_KEYS, STATUS } from './keys.js';
import { queryServiceArea, queryIsochrone, queryRoute } from './serviceAreaQuery.js';
import { queryCoverage } from './coverageQuery.js';
import { queryFloodBins } from './floodQuery.js';
import { queryWardStats } from './wardQuery.js';
import {
  lineGradientFeature,
  lineGradientCollection,
  routeToLineMetrics
} from './lineMetrics.js';

export const ANALYSIS_TYPES = Object.freeze([
  'ping',
  'meta',
  'ensureManifest',
  'serviceArea',
  'isochrone',
  'coverage',
  'floodBins',
  'wardStats',
  'route',
  'lineMetrics'
]);

/**
 * @param {ArtifactStore} store
 * @param {object} msg — { type, ... }
 */
export async function handleAnalysisMessage(store, msg = {}) {
  const type = msg.type;
  if (type === 'ping') return { pong: true, t: Date.now() };
  if (type === 'meta') {
    return {
      types: ANALYSIS_TYPES.slice(),
      artifactKeys: { ...ARTIFACT_KEYS },
      statuses: { ...STATUS },
      byteBudget: store.byteBudget,
      bytesUsed: store.bytesUsed,
      hasManifest: !!store.manifest
    };
  }
  if (type === 'ensureManifest') {
    const man = await store.ensureManifest(msg.signal);
    return {
      ok: true,
      keys: Object.keys(man.files || man).filter(k =>
        /analysis|precompute/i.test(String(k))
      ),
      serviceAreasIndexKey: store.resolveServiceAreasIndexKey?.() || null,
      roadGraphBinKey: store.resolveRoadGraphBinKey?.() || null,
      generatedAt: man.generatedAt || null
    };
  }
  if (type === 'serviceArea') return queryServiceArea(store, msg);
  if (type === 'isochrone') return queryIsochrone(store, msg);
  if (type === 'coverage') return queryCoverage(store, msg);
  if (type === 'floodBins') return queryFloodBins(store, msg);
  if (type === 'wardStats') return queryWardStats(store, msg);
  if (type === 'route') return queryRoute(store, msg);
  if (type === 'lineMetrics') {
    if (msg.paths) return { ok: true, status: STATUS.OK, collection: lineGradientCollection(msg.paths, msg.opts) };
    if (msg.path) return { ok: true, status: STATUS.OK, feature: lineGradientFeature(msg.path, msg.opts) };
    if (msg.route) return { ok: true, status: STATUS.OK, feature: routeToLineMetrics(msg.route, msg.opts) };
    return { ok: false, status: STATUS.ERROR, reason: 'need_path_or_paths' };
  }
  return { ok: false, status: STATUS.ERROR, reason: `unknown_type:${type}` };
}

export function createStore(opts) {
  return new ArtifactStore(opts);
}

export {
  ArtifactStore,
  ARTIFACT_KEYS,
  STATUS,
  lineGradientFeature,
  lineGradientCollection
};
