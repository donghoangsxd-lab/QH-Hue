/** Đo thời gian đến frame đủ màu (idle) sau load / sau zoom. */

export function waitIdle(map, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    const t = setTimeout(() => finish(false), timeoutMs);
    map.once('idle', () => {
      clearTimeout(t);
      finish(true);
    });
  });
}

export async function measurePaint(map, label, opts = {}) {
  const t0 = performance.now();
  const sourceIds = opts.sourceIds || null;
  let ok = true;
  if (sourceIds?.length) {
    // Đo đến khi nguồn quy hoạch load (màu loai_dat) — không chờ hết tile vệ tinh idle.
    ok = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        map.off('sourcedata', onSrc);
        resolve(v);
      };
      const ready = () => sourceIds.every((id) => {
        try { return !!map.getSource(id) && map.isSourceLoaded(id); } catch { return false; }
      });
      const onSrc = (e) => {
        if (!e.isSourceLoaded) return;
        if (ready()) {
          requestAnimationFrame(() => finish(true));
        }
      };
      map.on('sourcedata', onSrc);
      if (ready()) requestAnimationFrame(() => finish(true));
      setTimeout(() => finish(ready()), opts.timeoutMs || 12000);
    });
  } else {
    ok = await waitIdle(map);
  }
  const ms = performance.now() - t0;
  const row = { label, ms: Math.round(ms), ok, ts: new Date().toISOString() };
  console.info('[maplibre-metrics]', row);
  return row;
}

/**
 * Soak pan/zoom ~durationMs, ghi heap mỗi intervalMs.
 * Trả về samples; caller kiểm tra không tăng (phút 2→5 ≤ ~20%).
 */
export async function runSoak(map, {
  durationMs = 5 * 60 * 1000,
  intervalMs = 30 * 1000,
  center = null
} = {}) {
  const samples = [];
  const start = performance.now();
  const base = center || map.getCenter();
  let i = 0;

  const snap = () => {
    const mem = performance.memory
      ? {
        usedJSHeapMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
        totalJSHeapMB: Math.round(performance.memory.totalJSHeapSize / 1048576)
      }
      : { usedJSHeapMB: null, totalJSHeapMB: null };
    samples.push({
      tSec: Math.round((performance.now() - start) / 1000),
      zoom: Number(map.getZoom().toFixed(2)),
      ...mem
    });
  };

  snap();
  while (performance.now() - start < durationMs) {
    i += 1;
    const zoom = 14 + (i % 4);
    const lng = base.lng + Math.sin(i / 3) * 0.008;
    const lat = base.lat + Math.cos(i / 4) * 0.006;
    map.easeTo({ center: [lng, lat], zoom, duration: 1200 });
    await new Promise((r) => setTimeout(r, Math.min(intervalMs, 4000)));
    if (samples.length === 0 || performance.now() - start >= samples.length * intervalMs) {
      snap();
    }
  }
  snap();
  console.info('[maplibre-soak]', samples);
  return samples;
}

export function soakGrowth(samples) {
  if (!samples?.length) return null;
  const at = (sec) => samples.reduce((best, s) => (
    Math.abs(s.tSec - sec) < Math.abs((best?.tSec ?? 1e9) - sec) ? s : best
  ), null);
  const a = at(120);
  const b = at(300);
  if (!a || !b || a.usedJSHeapMB == null || b.usedJSHeapMB == null) {
    return { a, b, growthPct: null };
  }
  const growthPct = a.usedJSHeapMB === 0
    ? 0
    : ((b.usedJSHeapMB - a.usedJSHeapMB) / a.usedJSHeapMB) * 100;
  return { a, b, growthPct: Math.round(growthPct * 10) / 10 };
}
