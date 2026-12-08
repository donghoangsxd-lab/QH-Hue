/**
 * Web Worker hình học (STEP 9 core) — VN-2000, đo, CAD thuần.
 * Tin nhắn vào: { id, type, ... }
 * Tin nhắn ra: { id, ok:true, ... } | { id, ok:false, error }
 * Không mạng / không GCS.
 */
import { handleGeoMessage } from './lib/handlers.js';

function reply(id, payload, transfer) {
  if (transfer && transfer.length) self.postMessage({ id, ...payload }, transfer);
  else self.postMessage({ id, ...payload });
}

self.onmessage = (ev) => {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    const result = handleGeoMessage(msg);
    const transfer = [];
    if (msg.transferRing && result.ring && Array.isArray(result.ring)) {
      const buf = new Float64Array(result.ring.length * 2);
      for (let i = 0; i < result.ring.length; i++) {
        buf[i * 2] = result.ring[i][0];
        buf[i * 2 + 1] = result.ring[i][1];
      }
      result.coords = buf;
      delete result.ring;
      transfer.push(buf.buffer);
    }
    reply(id, { ok: true, ...result }, transfer);
  } catch (err) {
    reply(id, { ok: false, error: String(err && err.message || err) });
  }
};
