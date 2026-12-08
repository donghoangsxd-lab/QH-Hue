/** Kiểm tra WebGL lúc khởi động — thất bại → fallback Leaflet. */
export function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false })
      || canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false })
      || canvas.getContext('experimental-webgl');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function showEngineNotice(text) {
  let el = document.getElementById('maplibreEngineNotice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'maplibreEngineNotice';
    el.setAttribute('role', 'status');
    el.style.cssText = [
      'position:fixed', 'top:12px', 'left:50%', 'transform:translateX(-50%)',
      'z-index:10000', 'max-width:min(520px,92vw)', 'padding:10px 14px',
      'background:#0f172a', 'color:#f8fafc', 'border-radius:8px',
      'font:14px/1.4 system-ui,sans-serif', 'box-shadow:0 8px 24px rgba(0,0,0,.35)'
    ].join(';');
    document.body.appendChild(el);
  }
  el.textContent = text;
  return el;
}
