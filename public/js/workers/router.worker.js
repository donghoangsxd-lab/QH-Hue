/**
 * Web Worker: định tuyến giả định trên đồ thị precompute.
 * Tin nhắn vào: { id, type: 'load'|'route'|'reach', ... }
 * Tin nhắn ra: { id, ok, ... } hoặc { id, ok:false, error }
 *
 * Chưa nối UI (STEP 4); Worker sẵn cho bước 7.
 */
import {
  loadGraph,
  route,
  serviceReach,
  reachPolygon
} from './router.js';

let graph = null;

function reply(id, payload) {
  self.postMessage({ id, ...payload });
}

self.onmessage = (ev) => {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    if (msg.type === 'load') {
      graph = loadGraph(msg.graph);
      reply(id, {
        ok: true,
        n: graph.n,
        edges: graph.edges.m,
        mode: graph.mode
      });
      return;
    }
    if (!graph) {
      reply(id, { ok: false, error: 'graph_not_loaded' });
      return;
    }
    if (msg.type === 'route') {
      const r = route(graph, msg.from, msg.to, msg.opts || {});
      reply(id, { ok: r.ok, result: r });
      return;
    }
    if (msg.type === 'reach') {
      const reach = serviceReach(graph, msg.lat, msg.lng, msg.radiusM, msg.opts || {});
      const poly = msg.polygon ? reachPolygon(graph, reach, msg.padM) : null;
      reply(id, {
        ok: true,
        nodeCount: reach.nodes.length,
        edgeCount: reach.edges.length,
        snap: reach.snap,
        polygon: poly
      });
      return;
    }
    reply(id, { ok: false, error: `unknown_type:${msg.type}` });
  } catch (err) {
    reply(id, { ok: false, error: String(err && err.message || err) });
  }
};
