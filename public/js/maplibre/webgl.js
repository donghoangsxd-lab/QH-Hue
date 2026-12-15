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

/** Trang đang bị ẩn (tab nền / thu nhỏ) — trình duyệt tạm dừng requestAnimationFrame. */
export function isPageHidden() {
  return typeof document !== 'undefined' && document.hidden === true;
}

/** Chờ tới khi trang hiện lại (resolve ngay nếu đang hiện). */
export function waitUntilVisible() {
  if (!isPageHidden()) return Promise.resolve();
  return new Promise((resolve) => {
    const onVis = () => {
      if (isPageHidden()) return;
      document.removeEventListener('visibilitychange', onVis);
      resolve();
    };
    document.addEventListener('visibilitychange', onVis);
  });
}

/**
 * Đồng hồ chỉ đếm thời gian trang đang hiện: tab ẩn thì tạm dừng, hiện lại thì chạy tiếp.
 * Tránh fallback Leaflet oan khi mở nhiều tab (tab nền không vẽ được khung hình).
 * @returns {{ cancel: () => void }}
 */
export function startVisibleTimer(ms, onTimeout) {
  let remaining = ms;
  let startedAt = 0;
  let timer = null;
  let done = false;
  const clear = () => {
    if (timer != null) { clearTimeout(timer); timer = null; }
  };
  const finish = () => {
    if (done) return;
    done = true;
    clear();
    document.removeEventListener('visibilitychange', onVis);
  };
  const arm = () => {
    clear();
    if (done || isPageHidden()) return;
    startedAt = Date.now();
    timer = setTimeout(() => {
      timer = null;
      if (done) return;
      finish();
      onTimeout();
    }, Math.max(0, remaining));
  };
  function onVis() {
    if (done) return;
    if (isPageHidden()) {
      if (timer != null) {
        remaining -= Date.now() - startedAt;
        clear();
      }
    } else {
      arm();
    }
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  arm();
  return { cancel: finish };
}

/**
 * Kiểm tra WebGL; nếu thất bại (hay gặp khi mở nhiều tab, trình duyệt tạm hết ngữ cảnh WebGL)
 * thì chờ ~1s (và chờ trang hiện nếu tab đang ẩn) rồi thử lại một lần.
 */
export async function hasWebGLWithRetry(delayMs = 1000) {
  if (hasWebGL()) return true;
  await waitUntilVisible();
  await new Promise((r) => setTimeout(r, delayMs));
  await waitUntilVisible();
  return hasWebGL();
}

/** Thông báo mất WebGL giữa phiên (không chuyển sang Leaflet). */
export const CONTEXT_LOST_NOTICE = 'Trình duyệt đã tạm tắt bản đồ do mở nhiều tab. Bấm để tải lại bản đồ.';

export function showContextLostNotice(onReload) {
  const el = showEngineNotice('');
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = CONTEXT_LOST_NOTICE;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'maplibreContextLostReload';
  btn.textContent = 'Tải lại bản đồ';
  btn.style.cssText = 'margin-left:10px;cursor:pointer;padding:3px 10px;border-radius:6px;border:1px solid #94a3b8;background:#1e293b;color:#f8fafc';
  btn.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    onReload?.();
  });
  el.style.cursor = 'pointer';
  el.onclick = () => onReload?.();
  el.appendChild(span);
  el.appendChild(btn);
  el.hidden = false;
  return el;
}

export function hideEngineNotice() {
  document.getElementById('maplibreEngineNotice')?.remove();
}
