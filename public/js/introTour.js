// Hướng dẫn tương tác: spotlight + tooltip neo sát phần tử.
// openIntroTour(): tour chào mừng lúc mở trang / nút «Hướng dẫn thao tác cơ bản».
// startFeatureTour(steps, opts): tour theo thẻ Giới thiệu (beforeStep / cleanup từng bước).
import { ico } from './utils.js';

const STORAGE_KEY = 'qhhue_intro_off';
const TYPE_MS = 18;
const HOLD_MS = 4500;

const WELCOME_STEPS = [
  {
    title: 'Chào mừng đến Bản đồ hạ tầng xã hội TP. Huế',
    text: 'Trang web cho biết các công trình phục vụ đời sống hằng ngày (công viên, trường học, trạm y tế, nhà văn hóa, chợ, bãi đỗ xe…) đang nằm ở đâu và đã phục vụ đủ cho người dân trong khu vực hay chưa.\nPhần giới thiệu tự chạy khoảng 1 phút. Bấm "Tiếp" để đi nhanh hoặc "Bỏ qua" để vào thẳng bản đồ.'
  },
  {
    title: 'Quy chuẩn QCVN 01:2026/BXD',
    text: 'Đây là Quy chuẩn kỹ thuật quốc gia về Quy hoạch xây dựng. Với mỗi loại công trình, quy chuẩn đặt ra 2 yêu cầu chính:\n• Đủ diện tích: tính bằng m² đất trên mỗi người dân, ví dụ cây xanh đô thị 5 m²/người.\n• Đủ gần: người dân đi bộ trong một bán kính hợp lý là tới, ví dụ mầm non, tiểu học, THCS ≤ 1 km; vườn hoa ≤ 400 m; THPT ≤ 2 km.'
  },
  {
    title: 'Hai cấp công trình',
    text: '• Cấp đơn vị ở: phục vụ quanh khu dân cư, như mầm non, tiểu học, THCS, vườn hoa, nhà văn hóa, chợ nhỏ.\n• Cấp đô thị: phục vụ khu vực rộng hơn, như THPT, bệnh viện, công viên khu vực (≥ 1 ha, bán kính 800 m), công viên đô thị (≥ 5 ha, bán kính 2 km).\nTrang web tự xếp cấp và bán kính phục vụ theo loại và quy mô của từng công trình.'
  },
  {
    title: 'Biểu tượng công trình',
    text: 'Mỗi biểu tượng trên bản đồ là 1 công trình. Bấm vào biểu tượng để xem bảng thông tin và vùng phục vụ của công trình đó.\nNút con mắt trên bảng thu gọn bảng về tên công trình để nhìn trọn vùng phục vụ; bấm lại vào công trình để mở lại bảng.'
  },
  {
    target: ['#chk_heat', '#btnDockBase', '#axisDock'],
    title: 'Bản đồ độ phủ hạ tầng',
    text: 'Lớp màu nhiệt thể hiện mức độ được phục vụ: nơi nằm trong tầm đi bộ của càng nhiều loại hạ tầng thì màu càng đậm; nơi màu nhạt là nơi còn thiếu. Khoảng cách được tính bám theo đường giao thông, không chỉ theo đường chim bay. Mở panel Hạ tầng xã hội để bật lớp này; thanh màu hiện ngay dưới ô bật.'
  },
  {
    target: ['#rightPanel', '#axisDock'],
    title: 'Bật / tắt lớp dữ liệu',
    text: 'Panel trục được ẩn sẵn cho rộng bản đồ; bấm một nút trên dải sáu trục bên trái để mở, nút thu trên hàng tiêu đề để đóng. Hàng trên là droplist sáu panel: Hành chính, Quy hoạch, Hạ tầng kỹ thuật, Hạ tầng xã hội, Kiến trúc, Dự án đầu tư. Ngay dưới là ô tìm kiếm, nút HT/QH, nút bật tắt cả nhóm và nút ẩn panel. Chú giải, Lớp nền và Lớp môi trường là ba tab ở đáy panel.'
  },
  {
    target: ['#btnInspectPick', '#btnInspectMode', '#btnOverview'],
    title: 'Tra cứu tại một vị trí',
    text: 'Bật nút Tra cứu rồi bấm vào một điểm bất kỳ trên bản đồ: trang web cho biết vị trí đó đã nằm trong bán kính phục vụ của những công trình nào, còn thiếu loại nào, kèm tuyến đường đi tới công trình gần nhất. Có thể mở lại từ hộp Giới thiệu › Hạ tầng xã hội.'
  },
  {
    target: '#mapTitle',
    title: 'Bản đồ Quy hoạch / Hiện trạng và lớp quy hoạch',
    text: 'Thanh tiêu đề cho biết bản đồ đang xem và một dòng giới thiệu. Mở trang là bản đồ quy hoạch; bấm biểu tượng lật trang để sang bản đồ hiện trạng và ngược lại. Nút Giới thiệu ở góc trên phải, đầu cột công cụ, mở bảng tính năng. Nút đóng ẩn thanh này; bấm lại nút đó để hiện thanh tiêu đề. Phân loại đô thị nằm trong panel trục A, tab Hệ thống đô thị. Bốn cấp QHC 1/25.000, QHC 1/10.000, QHPK 1/2.000, QHCT 1/500 nằm trong panel Quy hoạch — bấm để bật thêm cấp, danh sách của mỗi cấp hiện nối tiếp.'
  },
  {
    target: ['#btnViewMenu', '#btnToggleCompare'],
    title: 'So sánh Hiện trạng – Quy hoạch',
    text: 'Mở menu Khung nhìn › Chia đôi màn hình. Mặc định bên trái là hiện trạng hệ thống đô thị (QĐ 614), bên phải là quy hoạch hệ thống đô thị (QĐ 756). Droplist trên nhãn mỗi nửa chọn lớp. Cùng tâm: hai bản đồ chồng khít, kéo thanh ở giữa. Lệch tâm: mỗi bản đồ lấy tâm ở giữa nửa màn hình của nó.'
  },
  {
    target: ['#bottomPanel', '#btnExpandBottomPanel'],
    title: 'Bảng chỉ tiêu 40 phường xã',
    text: 'Bảng phía dưới so sánh diện tích từng loại hạ tầng với chỉ tiêu m²/người của quy chuẩn, kèm biểu đồ cột. Chọn phường/xã trong danh sách để xem riêng từng địa bàn. Nút mũi tên kép cuối thanh tiêu đề thu gọn bảng; khi bảng đang ẩn, mỏ ở góc dưới phải mở lại.'
  },
  {
    target: '.map-toolbar',
    title: 'Công cụ khác',
    text: 'Thanh công cụ bên phải còn có: Khung nhìn, Xuất/Chia sẻ, Đo (chiều dài, diện tích, lát cắt địa hình), phác thảo và xuất bản đồ.\nNút Giới thiệu mở bảng tính năng theo sáu trục chuyên ngành.'
  },
  {
    target: '#btnOverview',
    title: 'Giới thiệu',
    text: 'Nút Giới thiệu ở góc trên phải mở bảng các nhóm tính năng chính, kèm hướng dẫn spotlight từng thẻ. Chúc bạn khám phá bản đồ hiệu quả!'
  }
];

let root = null;
let els = null;
let step = 0;
let steps = WELCOME_STEPS;
let mode = 'welcome'; // welcome | feature
let autoplay = true;
let typeTimer = null;
let holdTimer = null;
let typing = false;
let tourTitle = '';
let onCleanup = null;
let stepCleanups = [];
let going = false;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isOpen = () => !!root && !root.hidden;

function clearTimers() {
  clearInterval(typeTimer);
  clearTimeout(holdTimer);
  typeTimer = holdTimer = null;
}

function runCleanups() {
  while (stepCleanups.length) {
    const fn = stepCleanups.pop();
    try { fn?.(); } catch { /* bỏ qua lỗi dọn */ }
  }
  try { onCleanup?.(); } catch { /* bỏ qua */ }
  onCleanup = null;
}

function build() {
  root = document.createElement('div');
  root.className = 'tour-root';
  root.hidden = true;
  root.innerHTML = `
    <div class="tour-backdrop"></div>
    <div class="tour-spot" hidden>
      <span class="tour-spot-num" hidden></span>
    </div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tourTitle">
      <div class="tour-head">
        <span class="tour-step"></span>
        <button type="button" class="tour-x" title="Đóng hướng dẫn" aria-label="Đóng hướng dẫn">${ico('close')}</button>
      </div>
      <div class="tour-title" id="tourTitle"></div>
      <div class="tour-text" aria-live="polite"></div>
      <div class="tour-bar"><i></i></div>
      <div class="tour-foot">
        <label class="tour-off"><input type="checkbox"> Không tự hiện khi mở trang</label>
        <div class="tour-btns">
          <button type="button" class="tour-prev">‹ Trước</button>
          <button type="button" class="tour-play"></button>
          <button type="button" class="tour-next"></button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(root);
  const q = (s) => root.querySelector(s);
  els = {
    spot: q('.tour-spot'), spotNum: q('.tour-spot-num'), card: q('.tour-card'),
    stepLbl: q('.tour-step'), title: q('.tour-title'),
    text: q('.tour-text'), bar: q('.tour-bar > i'), off: q('.tour-off input'),
    offLabel: q('.tour-off'), prev: q('.tour-prev'), play: q('.tour-play'), next: q('.tour-next')
  };
  q('.tour-x').addEventListener('click', close);
  els.prev.addEventListener('click', () => go(step - 1));
  els.next.addEventListener('click', next);
  els.play.addEventListener('click', () => {
    autoplay = !autoplay;
    renderPlay();
    if (autoplay && !typing) scheduleNext();
    else if (!autoplay) clearTimeout(holdTimer);
  });
  els.off.addEventListener('change', () => {
    try { localStorage.setItem(STORAGE_KEY, els.off.checked ? '1' : '0'); } catch { /* chế độ riêng tư */ }
  });
  q('.tour-backdrop').addEventListener('click', (e) => e.stopPropagation());
  window.addEventListener('resize', () => { if (isOpen()) place(); });
  document.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') go(step - 1);
  });
}

function renderPlay() {
  if (mode === 'feature') {
    els.play.hidden = true;
    return;
  }
  els.play.hidden = false;
  els.play.textContent = autoplay ? '❚❚ Tạm dừng' : '▶ Tự chạy';
  els.play.title = autoplay ? 'Dừng tự chuyển bước' : 'Tự chuyển sang bước sau';
}

function targetRect(target) {
  for (const sel of [].concat(target || [])) {
    if (!sel) continue;
    let el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (el?.matches?.('input')) el = el.closest('div') || el;
    if (!el || el.closest('[hidden]')) continue;
    const cs = getComputedStyle(el);
    if (cs.pointerEvents === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('.right-panel') && document.body.classList.contains('right-collapsed')) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight) {
      return { rect: r, el };
    }
  }
  return null;
}

function placeSpotNum(spotLeft, spotTop, spotW, spotH) {
  // Badge mặc định góc trên-trái ngoài khung; kẹp trong viewport (không bao giờ cắt mép).
  const num = els.spotNum;
  const size = 28;
  let top = -12;
  let left = -12;
  if (spotTop < 24) top = 6;
  if (spotLeft < 24) left = 6;
  if (spotLeft + spotW > innerWidth - 24 && left < 0) left = 6;
  if (spotTop + spotH > innerHeight - 24 && top < 0) top = 6;
  if (spotTop + top < 2) top = 6;
  if (spotLeft + left < 2) left = 6;
  if (spotTop + top + size > innerHeight - 2) top = Math.max(6, spotH - size - 4);
  if (spotLeft + left + size > innerWidth - 2) left = Math.max(6, spotW - size - 4);
  num.style.top = `${top}px`;
  num.style.left = `${left}px`;
}

function place() {
  const hit = targetRect(steps[step]?.target);
  const card = els.card;
  const r = hit?.rect || null;
  root.classList.toggle('tour-dim', true);
  els.spot.hidden = !r;
  if (!(mode === 'feature' && r)) els.spotNum.hidden = true;
  if (!r) {
    // Neo giữa bản đồ khi chưa có phần tử (tránh tooltip null / tràn).
    const map = document.getElementById('map');
    const mr = map?.getBoundingClientRect();
    const cx = mr ? mr.left + mr.width / 2 : innerWidth / 2;
    const cy = mr ? mr.top + mr.height / 2 : innerHeight / 2;
    card.style.left = `${Math.max(12, cx - card.offsetWidth / 2)}px`;
    card.style.top = `${Math.max(12, cy - card.offsetHeight / 2)}px`;
    return;
  }
  const pad = 6;
  const spotLeft = r.left - pad;
  const spotTop = r.top - pad;
  const spotW = r.width + pad * 2;
  const spotH = r.height + pad * 2;
  Object.assign(els.spot.style, {
    left: `${spotLeft}px`, top: `${spotTop}px`,
    width: `${spotW}px`, height: `${spotH}px`
  });
  if (mode === 'feature') {
    els.spotNum.hidden = false;
    els.spotNum.textContent = String(step + 1);
    placeSpotNum(spotLeft, spotTop, spotW, spotH);
  }
  // Neo sát vùng khoanh: ưu tiên phải → dưới → trái → trên; kẹp trong viewport.
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14, m = 12;
  const room = { right: innerWidth - r.right, left: r.left, bottom: innerHeight - r.bottom, top: r.top };
  const side = ['right', 'bottom', 'left', 'top'].find((k) => room[k] >= ((k === 'right' || k === 'left') ? cw : ch) + gap + m)
    || ['right', 'bottom', 'left', 'top'].sort((a, b) => room[b] - room[a])[0];
  let x, y;
  if (side === 'right' || side === 'left') {
    x = side === 'right' ? r.right + gap : r.left - gap - cw;
    y = r.top;
  } else {
    x = r.left;
    y = side === 'bottom' ? r.bottom + gap : r.top - gap - ch;
  }
  card.style.left = `${Math.min(Math.max(m, x), innerWidth - cw - m)}px`;
  card.style.top = `${Math.min(Math.max(m, y), innerHeight - ch - m)}px`;
}

function typeText(text) {
  clearTimers();
  if (mode === 'feature' || reducedMotion()) {
    els.text.textContent = text;
    finishTyping();
    return;
  }
  typing = true;
  let i = 0;
  els.text.textContent = '';
  els.text.classList.add('typing');
  typeTimer = setInterval(() => {
    i += 1;
    els.text.textContent = text.slice(0, i);
    if (i >= text.length) finishTyping();
  }, TYPE_MS);
}

function finishTyping() {
  clearInterval(typeTimer);
  typeTimer = null;
  typing = false;
  els.text.textContent = steps[step]?.text || '';
  els.text.classList.remove('typing');
  if (autoplay && mode === 'welcome') scheduleNext();
}

function scheduleNext() {
  clearTimeout(holdTimer);
  if (step >= steps.length - 1) return;
  els.bar.style.transition = 'none';
  els.bar.style.width = '0';
  void els.bar.offsetWidth;
  els.bar.style.transition = `width ${HOLD_MS}ms linear`;
  els.bar.style.width = '100%';
  holdTimer = setTimeout(() => go(step + 1), HOLD_MS);
}

function next() {
  if (typing) { finishTyping(); return; }
  if (step >= steps.length - 1) close();
  else go(step + 1);
}

async function go(i) {
  if (i < 0 || i >= steps.length || going) return;
  going = true;
  clearTimers();
  typing = false;
  // Dọn hook bước trước (không gọi onCleanup toàn tour).
  while (stepCleanups.length) {
    const fn = stepCleanups.pop();
    try { fn?.(); } catch { /* bỏ qua */ }
  }
  step = i;
  const s = steps[step] || {};
  try {
    if (typeof s.beforeStep === 'function') {
      const clean = await s.beforeStep({ step, total: steps.length });
      if (typeof clean === 'function') stepCleanups.push(clean);
    }
  } catch (err) {
    console.warn('[introTour] beforeStep', err);
  }
  const label = mode === 'feature'
    ? `${tourTitle ? `${tourTitle} · ` : ''}Bước ${step + 1}/${steps.length}`
    : `Hướng dẫn ${step + 1}/${steps.length}`;
  els.stepLbl.textContent = label;
  els.title.textContent = s.title || '';
  els.prev.disabled = step === 0;
  const last = step === steps.length - 1;
  els.next.textContent = last
    ? (mode === 'feature' ? 'Hoàn tất' : 'Bắt đầu sử dụng')
    : 'Tiếp theo ›';
  els.bar.style.transition = 'none';
  els.bar.style.width = mode === 'feature' ? `${((step + 1) / steps.length) * 100}%` : '0';
  els.text.style.minHeight = '';
  els.text.textContent = s.text || '';
  els.text.style.minHeight = `${els.text.offsetHeight}px`;
  // Đợi layout panel mở xong rồi đặt spotlight.
  requestAnimationFrame(() => {
    place();
    typeText(s.text || '');
    going = false;
  });
}

function prepareRoot({ showOff, auto }) {
  if (!root) build();
  if (isOpen()) {
    clearTimers();
    runCleanups();
  }
  let off = false;
  try { off = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* chế độ riêng tư */ }
  els.off.checked = off;
  els.offLabel.hidden = !showOff;
  autoplay = !!auto;
  renderPlay();
  root.hidden = false;
  root.classList.toggle('tour-feature', mode === 'feature');
}

/** Tour chào mừng / hướng dẫn cơ bản (giữ export cũ). */
export function openIntroTour() {
  mode = 'welcome';
  steps = WELCOME_STEPS;
  tourTitle = '';
  onCleanup = null;
  prepareRoot({ showOff: true, auto: true });
  go(0);
  els.next.focus({ preventScroll: true });
}

/**
 * Tour theo thẻ tính năng.
 * @param {Array<{target?: string|string[], title: string, text: string, beforeStep?: Function}>} featureSteps
 * @param {{ title?: string, onCleanup?: Function }} [opts]
 */
export function startFeatureTour(featureSteps, opts = {}) {
  const list = Array.isArray(featureSteps) ? featureSteps.filter(Boolean) : [];
  if (!list.length) return;
  mode = 'feature';
  steps = list;
  tourTitle = opts.title || '';
  onCleanup = typeof opts.onCleanup === 'function' ? opts.onCleanup : null;
  prepareRoot({ showOff: false, auto: false });
  go(0);
  els.next.focus({ preventScroll: true });
}

export function closeIntroTour() {
  close();
}

function close() {
  clearTimers();
  typing = false;
  going = false;
  runCleanups();
  if (root) root.hidden = true;
  document.getElementById('btnOverview')?.focus({ preventScroll: true });
}
