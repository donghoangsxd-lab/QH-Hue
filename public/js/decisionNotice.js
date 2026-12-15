// Thông báo nhỏ khi khởi động: nhắc bổ sung file PDF quyết định cho các đồ án trong danh mục quy hoạch.
// Hiện một lần mỗi phiên trình duyệt (sessionStorage). Không chặn bản đồ (chỉ thẻ nhỏ, không có lớp phủ).

const SESSION_KEY = 'qh_decision_notice_shown';
// Số liệu ghi theo yêu cầu (30/580). Không gọi thêm máy chủ để đếm.
export const DECISION_NOTICE_WITH_QD = 30;
export const DECISION_NOTICE_TOTAL = 580;

export function decisionNoticeText(withQd = DECISION_NOTICE_WITH_QD, total = DECISION_NOTICE_TOTAL) {
  return `Hiện nay dữ liệu còn thiếu nhiều: ${withQd}/${total} đồ án có gắn quyết định, đề nghị các anh chị bổ sung vào!`;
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

export function showDecisionNotice() {
  if (typeof document === 'undefined') return null;
  if (alreadyShown()) return null;
  if (document.getElementById('decisionNotice')) return document.getElementById('decisionNotice');
  markShown();

  const card = document.createElement('div');
  card.id = 'decisionNotice';
  card.className = 'decision-notice';
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');

  const text = document.createElement('p');
  text.className = 'decision-notice-text';
  text.textContent = decisionNoticeText();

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

/** Hiện sau khi trang tải xong một chút, không làm chậm khởi động bản đồ. */
export function initDecisionNotice(delayMs = 1500) {
  if (alreadyShown()) return;
  setTimeout(() => { try { showDecisionNotice(); } catch (err) { console.warn('[decisionNotice]', err); } }, delayMs);
}
