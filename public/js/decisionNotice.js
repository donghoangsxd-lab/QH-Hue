// Thông báo nhỏ khi khởi động: số đồ án có quyết định / quy định quản lý / thuyết minh trên bảng
// danh mục quy hoạch, nhắc bổ sung hồ sơ. Số đếm cùng cờ cột Văn bản (QĐ/TM/QL) của bảng, trên đồ án còn hiệu lực.
// Dữ liệu: sổ tay + danh mục bản đồ đã nạp lúc khởi động (không gọi thêm máy chủ).
// Hiện một lần mỗi phiên (sessionStorage), sau khi bản đồ nạp danh mục. Không chặn bản đồ.
import { state } from './state.js';

const SESSION_KEY = 'qh_decision_notice_shown';
const WAIT_CATALOG_MS = 25000;

/** Dòng 2 — luôn hiện; khi không đếm được thì chỉ hiện dòng này. */
export const DECISION_NOTICE_ASK = 'Đề nghị các anh chị phụ trách địa bàn bổ sung file pdf đính kèm để thuận tiện tra cứu!';

/** counts = { total, qd, ql, tm } hoặc null → chỉ dòng đề nghị, không số. */
export function decisionNoticeText(counts) {
  const n = counts && Number(counts.total);
  if (!n || n <= 0) return DECISION_NOTICE_ASK;
  const { qd, ql, tm } = counts;
  if (![qd, ql, tm].every((x) => Number.isInteger(x) && x >= 0 && x <= n)) return DECISION_NOTICE_ASK;
  // Số file PDF chờ duyệt: chỉ thêm khi đếm được (số nguyên ≥ 0); không đếm được thì không hiện thêm.
  const pending = counts.pendingFiles;
  const pendingText = Number.isInteger(pending) && pending >= 0 ? '; ' + pending + ' file đang chờ duyệt' : '';
  return 'Hiện nay dữ liệu còn thiếu nhiều: ' + qd + '/' + n + ' đồ án có gắn quyết định, ' + ql + '/' + n + ' đồ án có gắn quy định quản lý, ' + tm + '/' + n + ' đồ án có gắn thuyết minh' + pendingText + '.\n' + DECISION_NOTICE_ASK;
}

function alreadyShown() {
  try { return sessionStorage.getItem(SESSION_KEY) === '1'; } catch { return false; }
}

function markShown() {
  try { sessionStorage.setItem(SESSION_KEY, '1'); } catch { /* chế độ riêng tư */ }
}

async function openPlanCatalog() {
  const mod = await import('./catalogTable.js');
  try { mod.initCatalogTable?.(); } catch { /* đã khởi tạo */ }
  await mod.openCatalogTable({ source: 'plan' });
}

/** Chờ danh mục bản đồ (đã nạp lúc khởi động); quá hạn thì thôi. */
function waitCatalog(ms = WAIT_CATALOG_MS) {
  if (state.projectCatalog?.length) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (ok) => { clearTimeout(t); document.removeEventListener('cadparcels:loaded', onLoad); resolve(ok); };
    const onLoad = () => setTimeout(() => done(!!state.projectCatalog?.length), 300);
    const t = setTimeout(() => done(!!state.projectCatalog?.length), ms);
    document.addEventListener('cadparcels:loaded', onLoad);
  });
}

async function loadCounts() {
  try {
    if (!(await waitCatalog())) return null;
    const mod = await import('./catalogTable.js');
    return await mod.getPlanDocCounts();
  } catch (err) {
    console.warn('[decisionNotice] đếm hồ sơ', err);
    return null;
  }
}

export function showDecisionNotice(counts) {
  if (typeof document === 'undefined') return null;
  const existing = document.getElementById('decisionNotice');
  if (existing) return existing;
  markShown();

  const card = document.createElement('div');
  card.id = 'decisionNotice';
  card.className = 'decision-notice';
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');

  const text = document.createElement('p');
  text.className = 'decision-notice-text';
  text.textContent = decisionNoticeText(counts);

  const actions = document.createElement('div');
  actions.className = 'decision-notice-actions';
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'decision-notice-open';
  openBtn.id = 'decisionNoticeOpen';
  openBtn.textContent = 'Mở danh sách quy hoạch';
  actions.appendChild(openBtn);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'decision-notice-close';
  closeBtn.id = 'decisionNoticeClose';
  closeBtn.title = 'Đóng';
  closeBtn.setAttribute('aria-label', 'Đóng thông báo');
  closeBtn.textContent = '×';

  const close = () => card.remove();
  closeBtn.addEventListener('click', close);
  openBtn.addEventListener('click', async () => {
    close();
    try { await openPlanCatalog(); } catch (err) { console.warn('[decisionNotice] mở danh mục', err); }
  });

  card.append(text, actions, closeBtn);
  document.body.appendChild(card);
  return card;
}

/** Sau khởi động: đợi danh mục nạp xong (không chặn bản đồ), đếm một lần rồi hiện. */
export function initDecisionNotice(delayMs = 1500) {
  if (alreadyShown()) return;
  setTimeout(() => {
    void loadCounts().then((counts) => {
      if (alreadyShown()) return;
      try { showDecisionNotice(counts); } catch (err) { console.warn('[decisionNotice]', err); }
    });
  }, delayMs);
}
