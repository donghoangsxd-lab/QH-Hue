/**
 * Menu nhóm cột nút phải (Công cụ nghiệp vụ / Khung nhìn / Xuất / Đo).
 * Nút con giữ nguyên id; menu đóng khi click ngoài, Esc hoặc chọn mục.
 * Chỉ một menu mở cùng lúc (kèm compareChooser / inspectChooser).
 */
const GROUP_MENUS = [
  { btn: 'btnBizMenu', menu: 'bizChooser', pick: '#tbBizPick' },
  { btn: 'btnViewMenu', menu: 'viewChooser', pick: '#tbViewPick' },
  { btn: 'btnExportMenu', menu: 'exportChooser', pick: '#tbExportPick' },
  { btn: 'btnMeasurePick', menu: 'measureChooser', pick: '#tbMeasurePick' }
];

const EXTRA_MENUS = ['compareChooser', 'inspectChooser'];

function $(id) {
  return document.getElementById(id);
}

function placeMenu(btn, menu) {
  const r = btn.getBoundingClientRect();
  const pad = 4;
  menu.hidden = false;
  const left = Math.max(pad, Math.min(r.left - menu.offsetWidth - 6, window.innerWidth - menu.offsetWidth - pad));
  const top = Math.max(pad, Math.min(r.top, window.innerHeight - menu.offsetHeight - pad));
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  btn.setAttribute('aria-expanded', 'true');
}

export function closeToolbarMenus(exceptId = null) {
  for (const g of GROUP_MENUS) {
    if (g.menu === exceptId) continue;
    const menu = $(g.menu);
    const btn = $(g.btn);
    if (menu) menu.hidden = true;
    btn?.setAttribute('aria-expanded', 'false');
  }
  for (const id of EXTRA_MENUS) {
    if (id === exceptId) continue;
    const menu = $(id);
    if (menu) menu.hidden = true;
    if (id === 'compareChooser') $('btnToggleCompare')?.setAttribute('aria-expanded', 'false');
    if (id === 'inspectChooser') $('btnInspectPick')?.setAttribute('aria-expanded', 'false');
  }
}

export function wireToolbarGroupMenus() {
  if (window.__qhToolbarGroups) return;
  window.__qhToolbarGroups = true;

  const measureTargets = { distance: 'btnMeasureDist', area: 'btnMeasureArea' };

  for (const g of GROUP_MENUS) {
    const btn = $(g.btn);
    const menu = $(g.menu);
    if (!btn || !menu) continue;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      // Đang đo: bấm lại nút Đo để tắt/xóa nét (ui-spec), không mở menu.
      if (g.menu === 'measureChooser') {
        const dist = $('btnMeasureDist');
        const area = $('btnMeasureArea');
        const profile = $('btnMeasureProfile');
        const cur = window.__maplibreTools?.getTool?.() || null;
        const onDist = cur === 'measure-distance' || dist?.classList.contains('active');
        const onArea = cur === 'measure-area' || area?.classList.contains('active');
        const onProfile = cur === 'measure-profile' || profile?.classList.contains('active');
        if (onDist || onArea || onProfile) {
          closeToolbarMenus();
          (onArea ? area : onProfile ? profile : dist)?.click();
          return;
        }
      }
      const willOpen = menu.hidden;
      closeToolbarMenus();
      if (!willOpen) return;
      if (g.menu === 'measureChooser') {
        const cur = window.__maplibreTools?.getTool?.() || null;
        const profileOn = cur === 'measure-profile' || $('btnMeasureProfile')?.classList.contains('active');
        const active = cur === 'measure-distance' ? 'distance'
          : cur === 'measure-area' ? 'area'
          : null;
        menu.querySelectorAll('[data-tb-value]').forEach((el) => {
          el.setAttribute('aria-checked', String(el.dataset.tbValue === active));
        });
        $('btnMeasureProfile')?.setAttribute('aria-pressed', String(!!profileOn));
      }
      placeMenu(btn, menu);
    });
    menu.addEventListener('click', (e) => {
      const item = e.target.closest('[data-tb-value], [role="menuitem"], [role="menuitemradio"], button');
      if (!item || !menu.contains(item)) return;
      // Mục đo: kích hoạt nút ẩn Dist/Area; Profile giữ id riêng (toast).
      if (item.dataset?.tbValue && measureTargets[item.dataset.tbValue]) {
        e.stopPropagation();
        closeToolbarMenus();
        $(measureTargets[item.dataset.tbValue])?.click();
        return;
      }
      // Chia đôi mở compareChooser — đóng nhóm nhưng giữ menu Đồng tâm/Lệch tâm.
      if (item.id === 'btnToggleCompare') {
        queueMicrotask(() => closeToolbarMenus('compareChooser'));
        return;
      }
      // Nút công cụ trong menu: để listener của chính nút chạy, rồi đóng menu.
      queueMicrotask(() => closeToolbarMenus());
    });
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('.tb-group-pick, .tb-phone-pick, .tb-chooser, #btnToggleCompare')) return;
    closeToolbarMenus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeToolbarMenus();
  });
}
