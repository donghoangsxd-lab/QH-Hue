/**
 * Nút toàn màn hình trong menu Khung nhìn (#btnFullscreen).
 * Tách khỏi mobileShell.js (không tự xin fullscreen lúc khóa chiều / cài PWA).
 */

const $ = (id) => document.getElementById(id);

function fsEnabled() {
  const doc = document;
  return !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

function fsElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function resizeMaps() {
  try {
    window.__maplibreProto?.map?.resize?.();
  } catch { /* */ }
  try {
    const leaflet = window.__qhMapEngine !== 'maplibre';
    if (leaflet) {
      import('./mapEngine.js').then(({ map, planMap }) => {
        try { map?.invalidateSize?.({ pan: false }); } catch { /* */ }
        try { planMap?.invalidateSize?.({ pan: false }); } catch { /* */ }
      }).catch(() => {});
    }
  } catch { /* */ }
  window.dispatchEvent(new Event('resize'));
}

function setLabelText(btn, text) {
  // Giữ icon SVG; cập nhật nhãn chữ sau icon (menu Khung nhìn).
  const nodes = [...btn.childNodes];
  let textNode = nodes.find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
  if (textNode) {
    textNode.textContent = text;
    return;
  }
  btn.appendChild(document.createTextNode(text));
}

function syncBtn() {
  const btn = $('btnFullscreen');
  if (!btn) return;
  if (!fsEnabled()) {
    btn.hidden = true;
    return;
  }
  btn.hidden = false;
  const on = !!fsElement();
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  const label = on ? 'Thoát toàn màn hình' : 'Toàn màn hình';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  setLabelText(btn, label);
  const use = btn.querySelector('use');
  if (use) use.setAttribute('href', on ? '#i-minimize' : '#i-maximize');
}

async function toggleFullscreen() {
  if (!fsEnabled()) return;
  try {
    if (fsElement()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
    } else {
      const el = document.documentElement;
      // navigationUI:'hide' — Android Chrome ẩn cả thanh trạng thái và thanh điều hướng.
      if (el.requestFullscreen) {
        try {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await el.requestFullscreen();
        }
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
  } catch { /* người dùng từ chối / API lỗi */ }
  // Đợi layout ổn rồi resize MapLibre / Leaflet (tránh viền đen / letterbox).
  requestAnimationFrame(() => {
    resizeMaps();
    setTimeout(resizeMaps, 120);
    setTimeout(resizeMaps, 360);
  });
}

export function initFullscreenToggle() {
  const btn = $('btnFullscreen');
  if (!btn) return;
  syncBtn();
  btn.addEventListener('click', () => { void toggleFullscreen(); });
  document.addEventListener('fullscreenchange', () => {
    syncBtn();
    resizeMaps();
  });
  document.addEventListener('webkitfullscreenchange', () => {
    syncBtn();
    resizeMaps();
  });
}
