/**
 * Web Worker: phân tích từ artifact precompute (STEP 7 core).
 * Tin nhắn: { id, type, ... } → { id, ok, ... } / { id, ok:false, error|status }
 */
import { createStore, handleAnalysisMessage } from './lib/analysis/handlers.js';

let store = createStore();

function reply(id, payload) {
  self.postMessage({ id, ...payload });
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    if (msg.type === 'configure') {
      store.dispose();
      store = createStore(msg.opts || {});
      reply(id, { ok: true, configured: true });
      return;
    }
    const result = await handleAnalysisMessage(store, msg);
    if (result && result.ok === false) {
      reply(id, { ok: false, ...result });
      return;
    }
    reply(id, { ok: true, ...result });
  } catch (err) {
    reply(id, { ok: false, error: String(err && err.message || err) });
  }
};
