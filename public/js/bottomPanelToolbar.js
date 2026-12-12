// Thanh công cụ overview panel dưới (PDF / phóng / thu) — HTML dùng chung trục A–F.
export function bottomPanelOverviewToolbarHtml() {
  return `<div class="bp-actions bp-overview-toolbar" data-html2canvas-ignore="true">
    <button type="button" class="bp-btn bp-icon bp-chrome-export-pdf" title="Xuất báo cáo PDF" aria-label="Xuất báo cáo PDF"><svg class="ico"><use href="#i-printer"/></svg></button>
    <button type="button" class="bp-btn bp-icon bp-chrome-toggle-max" title="Phóng to toàn màn hình" aria-label="Phóng to toàn màn hình"><svg class="ico"><use href="#i-maximize"/></svg></button>
    <button type="button" class="bp-btn bp-icon bp-chrome-collapse" title="Thu gọn bảng phía dưới" aria-label="Thu gọn bảng phía dưới"><svg class="ico"><use href="#i-chevs-down"/></svg></button>
  </div>`;
}