// Panel phác thảo dùng chung cho Leaflet (sketchLayer.js) và MapLibre (maplibre/toolbarWire.js):
// chiều cao theo dãy nút, khung phụ bên trái, trạng thái nút. Không giữ kiểu vẽ, không đụng bản đồ.

const $ = (id) => document.getElementById(id);
const PHONE_MQ = '(max-width: 840px), ((pointer: coarse) and (max-height: 560px) and (max-width: 1400px))';
const FLYOUTS = ['sketchColorPop', 'sketchSaveRow'];
const WEIGHT_LABEL = { 2: 'Mỏng', 3: 'Vừa', 5: 'Đậm', 8: 'Rất đậm' };

/** Desktop: mép trên = #btnOverview, mép dưới = #btnSketch. Điện thoại: để CSS lo. */
export function placeSketchPalette() {
  const pal = $('sketchPalette');
  const bottomBtn = $('btnSketch');
  const topBtn = $('btnOverview');
  const bar = pal?.closest('.map-toolbar');
  if (!pal || pal.hidden || !bar || !bottomBtn || !topBtn) return;
  if (window.matchMedia(PHONE_MQ).matches) {
    pal.style.removeProperty('top');
    pal.style.removeProperty('--sk-h');
    return;
  }
  const topRect = topBtn.getBoundingClientRect();
  const sketchRect = bottomBtn.getBoundingClientRect();
  const height = sketchRect.bottom - topRect.top;
  if (!(height > 0)) return;
  pal.style.top = `${topRect.top - bar.getBoundingClientRect().top - bar.clientTop}px`;
  pal.style.setProperty('--sk-h', `${height}px`);
}

function syncFlyoutButtons() {
  document.querySelectorAll('#sketchPalette [data-flyout]').forEach((btn) => {
    const pop = $(btn.dataset.flyout);
    const on = !!pop && !pop.hidden && (!btn.dataset.target || pop.dataset.target === btn.dataset.target);
    btn.setAttribute('aria-expanded', String(on));
  });
}

export function closeSketchFlyouts() {
  FLYOUTS.forEach((id) => {
    const pop = $(id);
    if (pop) pop.hidden = true;
  });
  const invest = $('sketchInvestRow');
  if (invest) invest.hidden = true;
  syncFlyoutButtons();
}

/** Mở/đóng khung phụ của nút; bảng màu dùng chung nên đổi đích thì giữ mở. */
export function toggleSketchFlyout(btn) {
  const pop = $(btn?.dataset.flyout);
  const pal = $('sketchPalette');
  if (!pop || !pal) return;
  const target = btn.dataset.target || '';
  const willOpen = pop.hidden || (pop.dataset.target || '') !== target;
  closeSketchFlyouts();
  if (willOpen) {
    pop.dataset.target = target;
    pop.hidden = false;
    const palRect = pal.getBoundingClientRect();
    const wanted = btn.getBoundingClientRect().top - palRect.top;
    const top = Math.max(0, Math.min(wanted, palRect.height - pop.offsetHeight));
    pop.style.setProperty('--fly-top', `${Math.round(top)}px`);
    paintColorChecks();
  }
  syncFlyoutButtons();
}

/** Đích của bảng màu đang mở: 'shape' hoặc 'text'. */
export const sketchColorTarget = () => ($('sketchColorPop')?.dataset.target === 'text' ? 'text' : 'shape');

const colors = { shape: '', text: '' };

function paintColorChecks() {
  const current = colors[sketchColorTarget()];
  document.querySelectorAll('#sketchColorPop [data-color]').forEach((b) => {
    const on = b.dataset.color === current;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
}

function setPressed(btn, on) {
  if (!btn) return;
  btn.classList.toggle('active', !!on);
  btn.setAttribute('aria-pressed', String(!!on));
}

/** Nút xoay vòng và nút bật/tắt đọc giá trị từ select, checkbox ẩn mà hai engine đang dùng. */
export function syncSketchProxies() {
  document.querySelectorAll('#sketchPalette [data-cycle]').forEach((btn) => {
    const opt = $(btn.dataset.cycle)?.selectedOptions?.[0];
    if (!opt) return;
    const tip = `${btn.dataset.label}: ${opt.textContent.trim()}`;
    if (!btn.disabled) btn.title = tip;
    btn.setAttribute('aria-label', tip);
    const val = btn.querySelector('.sketch-btn-val');
    if (val) val.textContent = opt.dataset.short || opt.value;
    if (opt.dataset.icon) btn.querySelector('use')?.setAttribute('href', opt.dataset.icon);
  });
  document.querySelectorAll('#sketchPalette [data-check]').forEach((btn) => {
    setPressed(btn, $(btn.dataset.check)?.checked);
  });
}

/** Chỉ gán khi có mục khớp, tránh select rỗng khi cỡ chữ lấy từ file nhập. */
export function setSketchSelect(id, value) {
  const sel = $(id);
  if (sel && [...sel.options].some((o) => o.value === String(value))) sel.value = String(value);
}

/**
 * Tô trạng thái nút theo kiểu hiện hành.
 * @param {{color:string,textColor:string,weight:number,dash:boolean,opacity?:number,
 *   bold:boolean,italic:boolean,underline:boolean,textActive:boolean}} s
 */
export function paintSketchPalette(s) {
  colors.shape = s.color;
  colors.text = s.textColor;
  $('sketchColorSwatch')?.style.setProperty('--c', s.color);
  $('sketchTextColorSwatch')?.style.setProperty('--c', s.textColor);
  paintColorChecks();

  document.querySelectorAll('#sketchPalette [data-weight]').forEach((b) => {
    setPressed(b, Number(b.dataset.weight) === Number(s.weight));
  });
  setSketchSelect('sketchStrokeWeight', s.weight);
  $('sketchWeightGroup')?.setAttribute('aria-label', `Độ dày nét: ${WEIGHT_LABEL[s.weight] || 'Vừa'}`);

  const dash = $('btnSketchDash');
  setPressed(dash, s.dash);
  if (dash) dash.title = s.dash ? 'Nét đứt (bật)' : 'Nét đứt (tắt = nét liền)';
  $('sketchDashUse')?.setAttribute('href', s.dash ? '#i-sk-dash' : '#i-sk-solid');

  const opacity = s.opacity == null ? 1 : Number(s.opacity);
  document.querySelectorAll('#sketchPalette [data-opacity]').forEach((b) => {
    setPressed(b, Math.abs(Number(b.dataset.opacity) - opacity) < 0.05);
  });
  document.querySelectorAll('#sketchPalette [data-text-style]').forEach((b) => {
    setPressed(b, s[b.dataset.textStyle]);
  });
  $('sketchTextRow')?.classList.toggle('is-idle', !s.textActive);
  syncSketchProxies();
}

/** Nút mà engine đang chạy chưa hỗ trợ: khóa và nói rõ, không để bấm mà không có gì xảy ra. */
export function lockSketchButtons(selector, reason) {
  document.querySelectorAll(selector).forEach((btn) => {
    btn.disabled = true;
    btn.title = `${btn.dataset.label || btn.getAttribute('aria-label')}: ${reason}`;
  });
}

/** Gắn một lần cho engine đang chạy. */
export function wireSketchPaletteUi() {
  const pal = $('sketchPalette');
  if (!pal || pal.dataset.uiWired === '1') return;
  pal.dataset.uiWired = '1';
  pal.querySelectorAll('[data-color]').forEach((b) => b.style.setProperty('--c', b.dataset.color));

  pal.addEventListener('click', (e) => {
    const cycle = e.target.closest('[data-cycle]');
    if (cycle) {
      const sel = $(cycle.dataset.cycle);
      if (!sel) return;
      sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      syncSketchProxies();
      return;
    }
    const check = e.target.closest('[data-check]');
    if (check) {
      const box = $(check.dataset.check);
      if (!box) return;
      box.checked = !box.checked;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      syncSketchProxies();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('#sketchPalette .sketch-fly, #sketchPalette [data-flyout]')) return;
    closeSketchFlyouts();
  });
  window.addEventListener('resize', placeSketchPalette);
  syncSketchProxies();
}
