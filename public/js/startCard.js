// Thẻ lần mở trang: ba việc đầu cho cán bộ. Không phủ màn hình, không chặn bản đồ.
// Hiện khi chưa có qhhue_start_done; đóng thì ghi khóa. Mở lại từ Giới thiệu.

const KEY = 'qhhue_start_done';

const done = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
};

function markDone() {
  try { localStorage.setItem(KEY, '1'); } catch { /* chế độ riêng tư */ }
}

function card() {
  return document.getElementById('startCard');
}

export function openStartCard() {
  const el = card();
  if (el) el.hidden = false;
}

export function closeStartCard() {
  const el = card();
  if (el) el.hidden = true;
  markDone();
}

export function initStartCard() {
  if (window.__qhStartCardWired) return;
  const el = card();
  if (!el) return;
  window.__qhStartCardWired = true;

  document.getElementById('btnStartDone')?.addEventListener('click', () => closeStartCard());
  document.getElementById('btnStartSearch')?.addEventListener('click', () => {
    document.getElementById('quickLaunchInput')?.focus();
  });
  document.addEventListener('qh:quick-open', () => {
    if (!el.hidden) closeStartCard();
  });
  // Thẻ lô hoặc thửa mở trong panel: người dùng đã bắt đầu tra cứu.
  new MutationObserver(() => {
    if (!el.hidden && document.body.classList.contains('plan-info-open')) closeStartCard();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  el.hidden = done();
}
