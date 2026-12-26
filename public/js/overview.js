// Giới thiệu tổng quan (nút góc trên phải): thẻ gọn theo tính năng chung + 6 trục A–F.
// Thẻ «Đang vận hành» → spotlight tour (introTour.startFeatureTour); thẻ «Dự kiến» → toast định hướng.
// Không liệt kê tính năng Admin. Giữ Dashboard, Hỏi đáp số liệu, số liệu live, checkbox không tự mở.
// Mỗi lần mở trang tự hiện hộp, trừ ?intro=0 hoặc ô «Không tự hiện khi mở trang».
import { ico, showToast, fmtNum } from './utils.js';
import { openIntroTour, startFeatureTour } from './introTour.js';
import { openLayerTab, flash } from './overviewDemo.js';
import { loadIntroStats } from './introStats.js';
import { openDataContribute } from './dataContribute.js';
import { openFaqPanel } from './faqPanel.js';

const STORAGE_KEY = 'qhhue_intro_off';
// MapLibre từng ghi intro_off mỗi lần boot; một lần xóa để mặc định luôn mở lại (bỏ qua khi navigator.webdriver để CI giữ cờ test).
const INTRO_DEFAULT_KEY = 'qhhue_intro_default';

const $ = (id) => document.getElementById(id);

function openMenu(btnId, chooserId) {
  const btn = $(btnId);
  const chooser = $(chooserId);
  if (!btn) return;
  if (chooser && chooser.hidden) btn.click();
  else if (!chooser) btn.click();
}

function ensureSketchOpen() {
  const pal = $('sketchPalette');
  const btn = $('btnSketch');
  if (pal && pal.hidden && btn) btn.click();
}

function ensureSketchClosed() {
  const pal = $('sketchPalette');
  const btn = $('btnSketch');
  if (pal && !pal.hidden && btn) btn.click();
}

function ensureCoordOpen() {
  ensureSketchOpen();
  const dlg = $('sketchCoordDialog');
  if (dlg?.hidden) $('btnSketchCoords')?.click();
}

function ensureCoordClosed() {
  const dlg = $('sketchCoordDialog');
  if (dlg && !dlg.hidden) $('btnSketchCoordClose')?.click();
}

function openAxis(id) {
  openLayerTab({ main: id });
}

function openEnv() {
  openLayerTab({ pane: 'env' });
}

function openBase() {
  openLayerTab({ pane: 'base' });
}

function waitFrame() {
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

// ---------- Tour helpers (selector thật trong index.html) ----------
const tourCompare = () => [
  {
    target: '#btnViewMenu',
    title: 'Mở Khung nhìn',
    text: 'Bấm nút Khung nhìn trên cột công cụ phải để mở menu: Chia đôi màn hình và Zoom theo khung.',
    beforeStep: async () => { openMenu('btnViewMenu', 'viewChooser'); await waitFrame(); }
  },
  {
    target: ['#btnToggleCompare', '#viewChooser'],
    title: 'Chia đôi màn hình',
    text: 'Chọn Chia đôi màn hình › Đồng tâm hoặc Lệch tâm để so sánh Hiện trạng (trái) với Quy hoạch (phải). Kéo thanh giữa để đối chiếu.',
    beforeStep: async () => { openMenu('btnViewMenu', 'viewChooser'); await waitFrame(); }
  },
  {
    target: ['#btnZoomWindow', '#viewChooser'],
    title: 'Zoom theo khung',
    text: 'Zoom theo khung: kéo một hình chữ nhật trên bản đồ; bản đồ phóng vừa khung đó.',
    beforeStep: async () => { openMenu('btnViewMenu', 'viewChooser'); await waitFrame(); }
  },
  {
    target: ['#btnFullscreen', '#btnFlipView', '#mapTitle'],
    title: 'Toàn màn hình & lật bản đồ',
    text: 'Nút Toàn màn hình trên cột công cụ phải (trước Xoay màn hình). Nút lật trang trên tiêu đề chuyển giữa bản đồ Hiện trạng và Quy hoạch.'
  }
];

const tourSketchMeasure = () => [
  {
    target: '#btnSketch',
    title: 'Phác thảo',
    text: 'Bấm Phác thảo để mở bảng công cụ: vẽ ranh, ghi chú, nhập/xuất DXF·KML·KMZ và nhân bản ranh.'
  },
  {
    target: ['#btnSketchImport', '#btnSketchCoords', '#sketchPalette'],
    title: 'Nhập CAD / tọa độ',
    text: 'Trong cụm Hệ thống: Nhập file KML/KMZ/DXF, Nhập tọa độ, Lưu file và Nhân bản ranh đang chọn.',
    beforeStep: async () => { ensureSketchOpen(); await waitFrame(); }
  },
  {
    target: '#btnMeasurePick',
    title: 'Đo trên bản đồ',
    text: 'Nút Đo mở menu chiều dài, diện tích hoặc lát cắt địa hình.',
    beforeStep: async () => { openMenu('btnMeasurePick', 'measureChooser'); await waitFrame(); }
  },
  {
    target: ['#btnMeasureDist', '#btnMeasureArea', '#measureChooser'],
    title: 'Đo dài & diện tích',
    text: 'Chọn Đo khoảng cách hoặc Đo diện tích, chấm đỉnh trên bản đồ. Backspace xóa đỉnh vừa chấm; Delete xóa phép đo đang chọn.',
    beforeStep: async () => { openMenu('btnMeasurePick', 'measureChooser'); await waitFrame(); }
  }
];

const tour3dProfile = () => [
  {
    target: '#btnToggle2d3d',
    title: 'Chế độ 3D',
    text: 'Bấm 3D để bật chế độ xem địa hình / công trình trên nền MapLibre (bấm lại để về 2D).'
  },
  {
    target: '#btnMeasurePick',
    title: 'Mở menu Đo',
    text: 'Mở menu Đo để chọn Lát cắt địa hình.',
    beforeStep: async () => { openMenu('btnMeasurePick', 'measureChooser'); await waitFrame(); }
  },
  {
    target: ['#btnMeasureProfile', '#measureChooser'],
    title: 'Lát cắt địa hình',
    text: 'Chọn Lát cắt địa hình, chấm các điểm dọc tuyến; biểu đồ cao độ hiện ở panel dưới.',
    beforeStep: async () => { openMenu('btnMeasurePick', 'measureChooser'); await waitFrame(); }
  }
];

const tourDashShare = () => [
  {
    target: ['#btnOverviewPlanDashboard', '#btnOverview'],
    title: 'Dashboard thống kê',
    text: 'Trong hộp Giới thiệu, bấm Mở Dashboard thống kê hạ tầng và quy hoạch để xem KPI sáu trục toàn TP. Huế.'
  },
  {
    target: '#btnExportMenu',
    title: 'Xuất / Chia sẻ',
    text: 'Mở menu Xuất / Chia sẻ trên cột công cụ phải.',
    beforeStep: async () => { openMenu('btnExportMenu', 'exportChooser'); await waitFrame(); }
  },
  {
    target: ['#btnPrintA3', '#exportChooser'],
    title: 'Xuất PDF',
    text: 'Xuất bản đồ PDF khổ A3–A0: mở khung xem trước, kéo bản đồ vào vùng in rồi Xuất PDF.',
    beforeStep: async () => { openMenu('btnExportMenu', 'exportChooser'); await waitFrame(); }
  },
  {
    target: ['#btnShareView', '#exportChooser'],
    title: 'Chép link khung nhìn',
    text: 'Chép link mang vị trí, mức phóng, lớp đang bật và đồ án đang mở — không lưu trên máy chủ.',
    beforeStep: async () => { openMenu('btnExportMenu', 'exportChooser'); await waitFrame(); }
  }
];

const tourAdminUnits = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục A',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn A. Hệ thống đô thị, nông thôn.',
    beforeStep: async () => { openAxis('hanhchinh'); await waitFrame(); }
  },
  {
    target: ['#adminTabSelect', '#layerTools'],
    title: 'Đơn vị hành chính / đô thị',
    text: 'Droplist chọn Đơn vị hành chính (40 phường/xã) hoặc Hệ thống đô thị (ranh đô thị, chỉ tiêu tổng hợp).',
    beforeStep: async () => { openAxis('hanhchinh'); await waitFrame(); }
  },
  {
    target: ['#chk_bound', '#axisBaseFold', '#btnDockBase'],
    title: 'Ranh giới',
    text: 'Ở Lớp nền có thể bật Ranh giới 40 Phường Xã và tên địa bàn để đối chiếu trên bản đồ.',
    beforeStep: async () => { openBase(); await waitFrame(); }
  }
];

const tourChamDiem = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Mở trục A',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn A. Hệ thống đô thị, nông thôn — Chấm điểm nằm trong trục này.',
    beforeStep: async () => { openAxis('hanhchinh'); await waitFrame(); }
  },
  {
    target: ['#btnAdminChamDiem', '#layerTools'],
    title: 'Nút Chấm điểm',
    text: 'Bấm Chấm điểm trong tab đang mở: Đơn vị hành chính → Bảng 2B; Hệ thống đô thị → Bảng 2A / Phụ lục I.',
    beforeStep: async () => {
      openAxis('hanhchinh');
      const sel = $('adminTabSelect');
      if (sel && sel.value !== 'dothi') {
        sel.value = 'dothi';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await waitFrame();
    }
  },
  {
    target: ['#bottomPanel', '#btnExpandBottomPanel'],
    title: 'Bảng kết quả',
    text: 'Kết quả chấm điểm và chỉ tiêu trưởng thành hiện ở bảng tổng hợp phía dưới (mở bằng mỏ góc dưới phải nếu đang thu).'
  }
];

const tourTerrainFlood = () => [
  {
    target: ['#btnDockEnv', '#axisEnvFold'],
    title: 'Lớp môi trường',
    text: 'Mở tab Lớp môi trường ở đáy panel để bật địa hình, dân cư (Lớp nền), rừng và mô phỏng ngập.',
    beforeStep: async () => { openEnv(); await waitFrame(); }
  },
  {
    target: ['#chk_terrain', '#chk_forest', '#chk_flood'],
    title: 'Địa hình · rừng · ngập',
    text: 'Bật Địa hình (cao độ nền), Rừng/phủ thực vật và Mô phỏng ngập; kéo thanh mực nước để giả định kịch bản.',
    beforeStep: async () => { openEnv(); await waitFrame(); }
  },
  {
    target: ['#chk_pop', '#btnDockBase'],
    title: 'Phân bổ dân cư',
    text: 'Sang Lớp nền để bật Phân bổ dân cư — chồng với địa hình/ngập để đọc rủi ro theo mật độ dân.',
    beforeStep: async () => { openBase(); await waitFrame(); }
  }
];

const tourParcel = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục B — Quy hoạch',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn B. Hệ thống quy hoạch.',
    beforeStep: async () => { openAxis('quyhoach'); await waitFrame(); }
  },
  {
    target: ['#qhLevelSelect', '#layerTools'],
    title: 'Chọn cấp quy hoạch',
    text: 'Droplist cấp: QH756, QHC108, QHC 1/10.000, QHPK, QHCT — mỗi lúc một cấp.',
    beforeStep: async () => { openAxis('quyhoach'); await waitFrame(); }
  },
  {
    target: ['#chk_cadastre', '#btnDockBase'],
    title: 'Thửa đất địa chính',
    text: 'Ở Lớp nền bật Thửa đất địa chính 2016. Chuột phải trên bản đồ › Xem thông tin thửa; chuột trái chọn lô quy hoạch.',
    beforeStep: async () => { openBase(); await waitFrame(); }
  },
  {
    target: '#map',
    title: 'Bấm lô / thửa',
    text: 'Bấm lô quy hoạch để xem chỉ tiêu SĐĐ, lộ giới đường tiếp cận và sao chép thông tin trên thẻ.'
  }
];

const tourCoords = () => [
  {
    target: '#btnSketch',
    title: 'Bước 1 — Phác thảo',
    text: 'Bấm nút Phác thảo trên cột công cụ phải để mở thanh công cụ phác thảo.'
  },
  {
    target: ['#btnSketchCoords', '#sketchPalette'],
    title: 'Bước 2 — Nhập tọa độ',
    text: 'Trong cụm Hệ thống, bấm Nhập tọa độ (Word, Excel, PDF).',
    beforeStep: async () => { ensureSketchOpen(); await waitFrame(); }
  },
  {
    target: ['#sketchCoordText', '#btnSketchCoordCreate', '#sketchCoordDialog'],
    title: 'Bước 3 — Tạo ranh giới',
    text: 'Chọn hệ VN-2000 (Huế) hoặc WGS84, dán danh sách tọa độ từ Word/Excel/PDF, rồi bấm Tạo ranh giới.',
    beforeStep: async () => { ensureCoordOpen(); await waitFrame(); }
  },
  {
    target: ['#map', '#sketchPalette'],
    title: 'Bước 4 — Xem phân tích quy hoạch',
    text: 'Bấm vào vùng ranh vừa tạo trên bản đồ, mở menu và chọn «Xem phân tích quy hoạch». Nếu chưa có ranh, tạo ranh ở bước trước rồi quay lại đây.',
    beforeStep: async () => {
      ensureSketchOpen();
      ensureCoordClosed();
      await waitFrame();
    }
  },
  {
    target: ['#cadParcelCard', '.cad-card', '#map'],
    title: 'Bước 5 — Bảng cơ cấu đất',
    text: 'Panel «Xem quy hoạch vùng phác thảo» hiện cơ cấu sử dụng đất theo QHC/QHPK/QHCT: diện tích, tỷ lệ % — có thể xuất hoặc sao chép thông tin.',
    beforeStep: async () => {
      // Neo hợp lý: nếu chưa có panel thật thì spotlight #map giữa khung.
      await waitFrame();
    }
  }
];

const tourProjects = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục B',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn B. Hệ thống quy hoạch.',
    beforeStep: async () => { openAxis('quyhoach'); await waitFrame(); }
  },
  {
    target: ['#qhLevelSelect', '#planListPane', '#layerTools'],
    title: 'Danh sách đồ án',
    text: 'Chọn cấp trên droplist rồi bấm tên đồ án (hoặc ranh trên bản đồ): mở brief, QĐ/Quy định/Thuyết minh và ảnh scan ĐCCB khi có.',
    beforeStep: async () => { openAxis('quyhoach'); await waitFrame(); }
  },
  {
    target: ['#btnOpenCatalogPlan', '#btnExpandBottomPanel', '#catalogTableHost'],
    title: 'Danh mục & tỷ lệ phủ',
    text: 'Nút danh mục mở bảng phân loại / thống kê quy hoạch ở panel dưới — xem tỷ lệ phủ kín theo đô thị.'
  }
];

const tourQcvnGis = () => [
  {
    target: '#btnBizMenu',
    title: 'Công cụ nghiệp vụ',
    text: 'Mở menu Công cụ nghiệp vụ trên cột phải.',
    beforeStep: async () => { openMenu('btnBizMenu', 'bizChooser'); await waitFrame(); }
  },
  {
    target: ['#btnReviewOpen', '#bizChooser'],
    title: 'Thẩm định đồ án',
    text: 'Bấm Thẩm định để mở khung cân đối đất QCVN 01:2026/BXD, điều chỉnh cục bộ (ĐCCB) và kiểm tra hồ sơ GIS Thông tư 16.',
    beforeStep: async () => { openMenu('btnBizMenu', 'bizChooser'); await waitFrame(); }
  },
  {
    target: ['#reviewPanel', '#btnReviewOpen'],
    title: 'Ba luồng thẩm định',
    text: 'Trong khung: Cân đối đất (DXF HT/QH), Điều chỉnh cục bộ, và Hồ sơ GIS (Phụ lục II Thông tư 16/2025).',
    beforeStep: async () => {
      const btn = $('btnReviewOpen');
      if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click();
      await waitFrame();
    }
  }
];

const tourHtkt = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục C — HTKT',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn C. Hạ tầng kỹ thuật.',
    beforeStep: async () => { openAxis('hatang'); await waitFrame(); }
  },
  {
    target: ['#htktToolPicks', '#layerTools', '#layerPaneHaTang'],
    title: 'Lọc loại · cấp',
    text: 'Dùng droplist Loại / Cấp QH / Phạm vi rồi bật lớp tuyến hoặc công trình cần xem.',
    beforeStep: async () => { openAxis('hatang'); await waitFrame(); }
  },
  {
    target: '#map',
    title: 'Bấm tuyến / công trình',
    text: 'Bấm tuyến hoặc công trình trên bản đồ để xem thông số và chỉ giới đường đỏ / lộ giới khi có dữ liệu.'
  }
];

const tourAccess = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục D — HTXH',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn D. Hạ tầng xã hội.',
    beforeStep: async () => { openAxis('xahoi'); await waitFrame(); }
  },
  {
    target: ['#btnInspectPick', '#btnInspectMode'],
    title: 'Chế độ tra cứu',
    text: 'Bật Tra cứu hạ tầng, rồi bấm một điểm trên bản đồ (hoặc dùng tọa độ) để xem nhóm đã tiếp cận / còn thiếu trong bán kính QCVN.'
  },
  {
    target: '#map',
    title: 'Bấm vị trí trên bản đồ',
    text: 'Kết quả liệt kê công trình trong bán kính phục vụ và tuyến đường tới điểm gần nhất.'
  }
];

const tourCoverage = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục D',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn D. Hạ tầng xã hội — đánh giá độ phủ nằm ở đây.',
    beforeStep: async () => { openAxis('xahoi'); await waitFrame(); }
  },
  {
    target: ['#chk_heat', '#layerPaneXaHoi'],
    title: 'Bản đồ độ phủ',
    text: 'Bật Bản đồ nhiệt mức độ đáp ứng hạ tầng: màu càng nhạt càng thiếu nhóm hạ tầng trong bán kính QCVN.',
    beforeStep: async () => { openAxis('xahoi'); await waitFrame(); }
  },
  {
    target: ['#chk_pop', '#btnDockBase'],
    title: 'Chồng dân cư',
    text: 'Bật Phân bổ dân cư ở Lớp nền: khu đông dân trên vùng độ phủ thấp là vùng ưu tiên đầu tư.',
    beforeStep: async () => { openBase(); await waitFrame(); }
  }
];

const tourCsd = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục D / Quỹ đất',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn D. Hạ tầng xã hội — quỹ đất và cơ sở dôi dư nằm ở đây.',
    beforeStep: async () => { openAxis('xahoi'); await waitFrame(); }
  },
  {
    target: ['#chk_c9', '#layerPaneXaHoi', '#layerPaneQuyHoach'],
    title: 'Cơ sở chưa sử dụng',
    text: 'Bật lớp 12. Cơ sở chưa sử dụng, bấm biểu tượng trên bản đồ để xem phương án chuyển đổi công năng theo khoảng trống hạ tầng.',
    beforeStep: async () => {
      openAxis('xahoi');
      await waitFrame();
      const chk = $('chk_c9');
      if (chk) {
        openLayerTab({ main: chk.closest('#layerPaneQuyHoach') ? 'quyhoach' : 'xahoi' });
        flash(chk.closest('.layer-row') || chk);
      }
    }
  },
  {
    target: '#map',
    title: 'Xem đề xuất công năng',
    text: 'Bảng thông tin xếp hạng phương án (ưu tiên hàng đầu) theo mức bù thiếu chỉ tiêu m²/người của phường/xã.'
  }
];

const tourArch = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục E — Kiến trúc',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn E. Quản lý kiến trúc.',
    beforeStep: async () => { openAxis('kientruc'); await waitFrame(); }
  },
  {
    target: ['#archTabSelect', '#layerTools'],
    title: 'Quy chế / công trình',
    text: 'Droplist chọn Công trình giá trị hoặc Quy chế quản lý kiến trúc.',
    beforeStep: async () => { openAxis('kientruc'); await waitFrame(); }
  },
  {
    target: ['#layerPaneKienTruc', '#map'],
    title: 'Vùng & điểm kiến trúc',
    text: 'Bật lớp vùng/điểm, bấm trên bản đồ để xem quy định không gian và tỷ lệ lập quy chế.'
  }
];

const tourInvest = () => [
  {
    target: ['#layerMagTrack .mag-item.is-current', '#layerMagTrack'],
    title: 'Trục F — Đầu tư',
    text: 'Mở danh sách chọn trục ở góc trên bên trái, chọn F. Dự án đầu tư.',
    beforeStep: async () => { openAxis('dautu'); await waitFrame(); }
  },
  {
    target: ['#dtGroupPick', '#layerTools'],
    title: 'Nhóm dự án',
    text: 'Droplist chọn nhóm (Sân gôn, Khu đô thị, Đang nghiên cứu…) rồi bật lớp dự án.',
    beforeStep: async () => { openAxis('dautu'); await waitFrame(); }
  },
  {
    target: ['#chk_invest', '#map'],
    title: 'Ranh & kiểm tra QH',
    text: 'Bấm ranh dự án: bảng góc trái có Tổng quan / Chi tiết và nút Kiểm tra quy hoạch theo ranh giới dự án.',
    beforeStep: async () => {
      openAxis('dautu');
      const chk = $('chk_invest');
      if (chk && !chk.checked) {
        // checkbox ẩn — kích hoạt qua đổi nhóm / lớp UI nếu có
        flash($('dtGroupPick') || chk);
      }
      await waitFrame();
    }
  }
];

const tourInvestCreate = () => [
  {
    target: '#btnSketch',
    title: 'Vẽ hoặc nhập ranh',
    text: 'Mở Phác thảo: vẽ đa giác hoặc nhập tọa độ khu đất cần ghi thành dự án.'
  },
  {
    target: ['#btnSketchCoords', '#sketchPalette'],
    title: 'Nhập tọa độ (tuỳ chọn)',
    text: 'Có thể dán tọa độ VN-2000/WGS84 để tạo ranh nhanh.',
    beforeStep: async () => { ensureSketchOpen(); await waitFrame(); }
  },
  {
    target: ['#btnSketchToInvest', '#sketchInvestRow', '#btnSketchInvestSave'],
    title: 'Ghi dự án Đang nghiên cứu',
    text: 'Khi đã có đa giác, nút Dự án hiện trên hàng Lưu — nhập tên và Ghi vào F → Đang nghiên cứu.',
    beforeStep: async () => {
      ensureSketchOpen();
      // Hiện hàng ghi dự án nếu đang ẩn (cần có hình); vẫn highlight cụm Lưu.
      flash($('btnSketchSave') || $('sketchPalette'));
      await waitFrame();
    }
  }
];

// ---------- Nội dung thẻ ----------
const COMMON = [
  {
    id: 'common-compare',
    status: 'trial',
    title: 'So sánh Hiện trạng – Quy hoạch & Khung nhìn',
    blurb: 'Chuyển bản đồ nền, chia đôi màn hình kéo thanh so sánh, Zoom theo khung và Toàn màn hình.',
    tour: tourCompare
  },
  {
    id: 'common-sketch',
    status: 'trial',
    title: 'Phác thảo, đo đạc & nhập/xuất CAD, GIS',
    blurb: 'Vẽ ranh/ghi chú, đo dài/diện tích, nhập & xuất DXF/KML/KMZ và nhân bản ranh.',
    tour: tourSketchMeasure
  },
  {
    id: 'common-3d',
    status: 'trial',
    title: 'Bản đồ 3D & Lát cắt địa hình',
    blurb: 'Bật chế độ xem 3D và chấm tuyến vẽ biểu đồ Lát cắt địa hình.',
    tour: tour3dProfile
  },
  {
    id: 'common-dash',
    status: 'trial',
    title: 'Dashboard thống kê, Xuất PDF & Chia sẻ',
    blurb: 'Mở Dashboard toàn TP. Huế, xuất bản đồ in khổ A3–A0 và chép link khung nhìn chia sẻ.',
    tour: tourDashShare
  }
];

const AXES = [
  {
    key: 'A',
    title: 'Hệ thống đô thị, nông thôn',
    cards: [
      {
        id: 'a-admin',
        status: 'trial',
        title: 'Đơn vị hành chính & Hệ thống đô thị',
        blurb: 'Xem 40 phường/xã, ranh đô thị và chỉ tiêu tổng hợp từng địa bàn.',
        tour: tourAdminUnits
      },
      {
        id: 'a-score',
        status: 'trial',
        title: 'Chấm điểm phân loại & trưởng thành đô thị',
        blurb: 'Xem Bảng 2A/2B phân loại đô thị và mức độ trưởng thành đô thị.',
        tour: tourChamDiem
      },
      {
        id: 'a-terrain',
        status: 'trial',
        title: 'Địa hình, dân cư, rừng & mô phỏng ngập lụt',
        blurb: 'Chồng lớp cao độ, dân cư, rừng và giả định mực nước ngập.',
        tour: tourTerrainFlood
      },
      {
        id: 'a-urban-change',
        status: 'plan',
        title: 'Theo dõi biến động đô thị hóa theo giai đoạn',
        blurb: 'So sánh tốc độ mở rộng đô thị và thay đổi mật độ dân cư theo thời kỳ.',
        planNote: 'Định hướng: chuỗi lớp đô thị hóa theo năm để so sánh tốc độ mở rộng và mật độ dân — sẽ bổ sung khi đủ dữ liệu đa thời kỳ.'
      }
    ]
  },
  {
    key: 'B',
    title: 'Hệ thống quy hoạch',
    cards: [
      {
        id: 'b-parcel',
        status: 'trial',
        title: 'Tra cứu lô đất, thửa đất & lộ giới',
        blurb: 'Bật lớp quy hoạch/địa chính, bấm lô/thửa xem chỉ tiêu SĐĐ, lộ giới và sao chép thông tin.',
        tour: tourParcel
      },
      {
        id: 'b-coords',
        status: 'trial',
        title: 'Tra cứu quy hoạch theo tọa độ (VN-2000 / WGS84)',
        blurb: '5 bước: Phác thảo → Nhập tọa độ → Tạo ranh → Xem phân tích quy hoạch → Bảng cơ cấu đất.',
        tour: tourCoords
      },
      {
        id: 'b-projects',
        status: 'trial',
        title: 'Đồ án quy hoạch, hồ sơ PDF, ĐCCB & Danh mục',
        blurb: 'Mở đồ án QHC/QHPK/QHCT, xem QĐ/Quy định/Thuyết minh, ảnh scan ĐCCB và tỷ lệ phủ kín.',
        tour: tourProjects
      },
      {
        id: 'b-qcvn',
        status: 'trial',
        title: 'Thẩm định QCVN 01:2026 & Kiểm tra GIS Thông tư 16',
        blurb: 'Cân đối đất theo QCVN, thẩm định ĐCCB và rà soát hồ sơ GIS Phụ lục II Thông tư 16/2025.',
        tour: tourQcvnGis
      }
    ]
  },
  {
    key: 'C',
    title: 'Hạ tầng kỹ thuật',
    cards: [
      {
        id: 'c-net',
        status: 'trial',
        title: 'Tra cứu mạng lưới HTKT & chỉ giới đường đỏ',
        blurb: 'Bật lớp giao thông, cấp điện, cấp/thoát nước; bấm tuyến/công trình xem thông số và lộ giới.',
        tour: tourHtkt
      },
      {
        id: 'c-connect',
        status: 'plan',
        title: 'Kiểm tra khả năng đấu nối HTKT',
        blurb: 'Chọn khu đất để kiểm tra khoảng cách tới cấp/thoát nước, trạm điện, đường gần nhất.',
        planNote: 'Định hướng: chọn khu đất → đo khoảng cách tới hạ tầng kỹ thuật gần nhất và cảnh báo ngưỡng đấu nối.'
      },
      {
        id: 'c-bottleneck',
        status: 'plan',
        title: 'Cảnh báo điểm nghẽn & quá tải hạ tầng',
        blurb: 'Đối chiếu dân cư/dự án với năng lực HTKT để khoanh vùng nguy cơ ùn tắc, úng ngập.',
        planNote: 'Định hướng: chồng dân cư và dự án lên năng lực mạng HTKT để khoanh vùng quá tải.'
      }
    ]
  },
  {
    key: 'D',
    title: 'Hạ tầng xã hội',
    cards: [
      {
        id: 'd-access',
        status: 'trial',
        title: 'Tra cứu tiếp cận hạ tầng xã hội tại 1 vị trí',
        blurb: 'Bấm điểm trên bản đồ xem trường học, y tế, công viên, chợ trong bán kính tiếp cận.',
        tour: tourAccess
      },
      {
        id: 'd-cover',
        status: 'trial',
        title: 'Đánh giá độ phủ & vùng ưu tiên đầu tư',
        blurb: 'Bật bản đồ độ phủ hạ tầng kết hợp dân cư để khoanh vùng thiếu hụt.',
        tour: tourCoverage
      },
      {
        id: 'd-csd',
        status: 'trial',
        title: 'Đề xuất công năng cơ sở nhà đất dôi dư',
        blurb: 'Xem danh sách cơ sở chưa sử dụng và đề xuất công năng theo khoảng trống hạ tầng.',
        tour: tourCsd
      },
      {
        id: 'd-simulate',
        status: 'plan',
        title: 'Mô phỏng điểm hạ tầng mới & chỉ tiêu m²/người',
        blurb: 'Chấm thử công trình mới trên bản đồ để xem mức tăng độ phủ và chỉ tiêu phường/xã.',
        planNote: 'Định hướng: chấm điểm thử trên bản đồ, ước lượng độ phủ và chỉ tiêu m²/người trước khi đề xuất chính thức.'
      }
    ]
  },
  {
    key: 'E',
    title: 'Quản lý kiến trúc',
    cards: [
      {
        id: 'e-code',
        status: 'trial',
        title: 'Tra cứu Quy chế quản lý kiến trúc & vùng cảnh quan',
        blurb: 'Bật lớp vùng/điểm kiến trúc, xem quy định không gian và tỷ lệ lập quy chế.',
        tour: tourArch
      },
      {
        id: 'e-by-type',
        status: 'plan',
        title: 'Tra cứu quy định theo vị trí & loại công trình',
        blurb: 'Bấm lô đất và chọn loại công trình để lọc đúng điều khoản Quy chế kiến trúc áp dụng.',
        planNote: 'Định hướng: lọc điều khoản Quy chế theo vị trí lô và loại công trình đang thiết kế.'
      },
      {
        id: 'e-heritage',
        status: 'plan',
        title: 'Danh mục công trình kiến trúc có giá trị & di sản',
        blurb: 'Bản đồ công trình bảo tồn, tuyến phố đặc trưng và hành lang bảo vệ di tích.',
        planNote: 'Định hướng: lớp di sản / công trình giá trị kèm hành lang bảo vệ trên bản đồ.'
      },
      {
        id: 'e-3d-view',
        status: 'plan',
        title: 'Kiểm tra chiều cao, khoảng lùi & tầm nhìn 3D',
        blurb: 'Kiểm tra khống chế tầng cao, khoảng lùi và góc nhìn di sản trên nền 3D.',
        planNote: 'Định hướng: đối chiếu tầng cao / khoảng lùi với quy chế trên nền xem 3D.'
      }
    ]
  },
  {
    key: 'F',
    title: 'Dự án đầu tư',
    cards: [
      {
        id: 'f-list',
        status: 'trial',
        title: 'Danh mục dự án & kiểm tra quy hoạch theo ranh',
        blurb: 'Chọn nhóm dự án kêu gọi đầu tư, bấm ranh xem thông tin và cắt ranh kiểm tra quy hoạch.',
        tour: tourInvest
      },
      {
        id: 'f-create',
        status: 'trial',
        title: 'Tạo dự án đang nghiên cứu từ vùng phác thảo',
        blurb: 'Vẽ ranh hoặc nhập tọa độ khu đất rồi ghi thành dự án vào nhóm Đang nghiên cứu.',
        tour: tourInvestCreate
      },
      {
        id: 'f-feasibility',
        status: 'plan',
        title: 'Đánh giá tính khả thi địa điểm dự án',
        blurb: 'Tổng hợp sự phù hợp quy hoạch, kết nối HTKT/HTXH và rủi ro ngập lụt.',
        planNote: 'Định hướng: phiếu khả thi địa điểm gộp quy hoạch + HTKT/HTXH + rủi ro ngập.'
      },
      {
        id: 'f-progress',
        status: 'plan',
        title: 'Theo dõi tiến độ thủ tục & xuất phiếu địa điểm',
        blurb: 'Quản lý vòng đời dự án và xuất phiếu giới thiệu địa điểm PDF.',
        planNote: 'Định hướng: theo dõi vòng đời thủ tục và xuất phiếu giới thiệu địa điểm PDF.'
      }
    ]
  }
];

const CARDS = new Map();
COMMON.forEach((c) => CARDS.set(c.id, { ...c, section: 'common' }));
AXES.forEach((ax) => ax.cards.forEach((c) => CARDS.set(c.id, { ...c, section: ax.key })));

// ---------- Giao diện ----------
let root = null;
let els = null;

function cardHtml(it) {
  const isPlan = it.status === 'plan';
  const cls = ['ov-fcard', isPlan ? 'is-plan' : 'is-trial'].join(' ');
  const statusDot = isPlan
    ? '<span class="ov-fcard-dot is-plan" title="Dự kiến" aria-hidden="true"></span>'
    : '<span class="ov-fcard-dot" title="Đang vận hành" aria-hidden="true"></span>';
  const ariaStatus = isPlan ? 'Dự kiến' : 'Đang vận hành';
  return `<button type="button" class="${cls}" data-ov-card="${it.id}" aria-label="${it.title} — ${ariaStatus}">
    <span class="ov-fcard-title">${statusDot}<span class="ov-fcard-name">${it.title}</span></span>
    <span class="ov-fcard-blurb">${it.blurb}</span>
  </button>`;
}

function listHtml() {
  return `
    <section class="ov-sec" aria-labelledby="ovSecCommon">
      <header class="ov-sec-head">
        <h3 id="ovSecCommon" class="ov-sec-title">I. Tính năng chung</h3>
      </header>
      <div class="ov-fgrid ov-fgrid-common">${COMMON.map(cardHtml).join('')}</div>
    </section>
    <section class="ov-sec ov-sec-axes" aria-labelledby="ovSecAxes">
      <header class="ov-sec-head">
        <h3 id="ovSecAxes" class="ov-sec-title">II. Tính năng theo 6 trục</h3>
      </header>
      <div class="ov-axis-grid">
        ${AXES.map((ax) => `<section class="ov-axis-block" data-axis-key="${ax.key}">
          <header class="ov-axis-head"><span class="ov-axis-key">${ax.key}</span><h4 class="ov-axis-title">${ax.title}</h4></header>
          <div class="ov-fgrid ov-fgrid-axis">${ax.cards.map(cardHtml).join('')}</div>
        </section>`).join('')}
      </div>
    </section>`;
}

function paintIntroStats(box, stats) {
  if (!box || !stats) return;
  const text = (n) => (n == null || !Number.isFinite(Number(n)) ? '—' : fmtNum(n));
  box.querySelectorAll('[data-ov-stat]').forEach((el) => {
    el.textContent = text(stats[el.dataset.ovStat]);
  });
  const docTitle = stats.qd == null ? 'Chưa tải được hồ sơ quyết định' : '';
  ['qd', 'ql', 'tm'].forEach((k) => {
    const el = box.querySelector(`[data-ov-stat="${k}"]`);
    if (el) el.title = docTitle;
  });
  const asof = box.querySelector('[data-ov-asof]');
  if (asof) {
    const extra = stats.estimate ? ` · ước tính, ${stats.estimate}` : '';
    asof.textContent = `cập nhật đến ${stats.asOf || '—'}${extra}`;
  }
}

function bindIntroStats(box) {
  const statsBox = box.querySelector('#ovStats');
  const paint = (stats) => paintIntroStats(statsBox, stats);
  document.addEventListener('qh:intro-stats', (e) => paint(e.detail));
  loadIntroStats().then(paint).catch(() => paint({ asOf: '', estimate: 'chưa tải được số liệu' }));
}

function loadVersion(el) {
  fetch('./version.json', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (!el || !v?.label) return;
      el.textContent = v.label;
      el.title = 'Thời điểm cập nhật bản đang sử dụng';
      el.hidden = false;
    })
    .catch(() => { /* chưa có version.json */ });
}

function showList() {
  els.body.innerHTML = listHtml();
  els.body.scrollTop = 0;
}

function runCard(id) {
  const it = CARDS.get(id);
  if (!it) return;
  if (it.status === 'plan') {
    showToast(it.planNote || 'Tính năng đang trong định hướng bổ sung.', 'info');
    return;
  }
  const steps = typeof it.tour === 'function' ? it.tour() : it.tour;
  if (!steps?.length) {
    showToast('Chưa có chuỗi hướng dẫn cho thẻ này.', 'info');
    return;
  }
  close();
  startFeatureTour(steps, {
    title: it.title,
    onCleanup: () => {
      ensureCoordClosed();
      // Không ép đóng phác thảo — người dùng có thể tiếp tục thao tác.
    }
  });
}

function build() {
  root = document.createElement('div');
  root.className = 'ov-root';
  root.hidden = true;
  root.innerHTML = `
    <div class="ov-dialog ov-dialog-cards" role="dialog" aria-modal="true" aria-labelledby="ovTitle">
      <header class="ov-head">
        <span class="ov-mark">${ico('overview')}</span>
        <div class="ov-head-text">
          <div class="ov-kicker">Sở Xây dựng thành phố Huế</div>
          <h2 class="ov-title" id="ovTitle">GIỚI THIỆU QH-HUE</h2>
        </div>
        <p class="ov-head-intro">Trang thông tin phục vụ công tác quản lý quy hoạch và hạ tầng đô thị, không nhằm mục đích thương mại. Thông tin quy hoạch trên trang này có giá trị tham khảo, không thay thế các hồ sơ pháp lý. Đơn vị sử dụng: Phòng Quy hoạch – Kiến trúc và Phát triển đô thị, Sở Xây dựng thành phố Huế.</p>
        <div class="ov-stage">
          <span class="ov-ver" hidden></span>
        </div>
        <button type="button" class="ov-x" title="Đóng" aria-label="Đóng">${ico('close')}</button>
        <div class="ov-head-strip" id="ovStats" aria-live="polite" aria-label="Số liệu đã tích hợp">
          <div class="ov-stats-grid">
            <div class="ov-stat"><b class="ov-stat-n" data-ov-stat="doAn">…</b><span class="ov-stat-l">Đồ án quy hoạch</span></div>
            <div class="ov-stat"><b class="ov-stat-n" data-ov-stat="qd">…</b><span class="ov-stat-l">QĐ phê duyệt</span></div>
            <div class="ov-stat"><b class="ov-stat-n" data-ov-stat="ql">…</b><span class="ov-stat-l">Quy định quản lý</span></div>
            <div class="ov-stat"><b class="ov-stat-n" data-ov-stat="tm">…</b><span class="ov-stat-l">Thuyết minh</span></div>
            <div class="ov-stat"><b class="ov-stat-n" data-ov-stat="layers">…</b><span class="ov-stat-l">Lớp dữ liệu</span></div>
            <div class="ov-stat"><b class="ov-stat-n" data-ov-stat="basemaps">…</b><span class="ov-stat-l">Lớp bản đồ nền</span></div>
          </div>
          <p class="ov-stats-asof" data-ov-asof>cập nhật đến …</p>
          <button type="button" class="ov-dash-btn" id="btnOverviewPlanDashboard" data-ov-dash title="Mở Dashboard thống kê hạ tầng và quy hoạch">${ico('chart')}Dashboard</button>
        </div>
        <div class="ov-contribute" id="ovContribute" role="region" aria-label="Đóng góp và tích hợp dữ liệu">
          <div class="ov-contribute-text">
            <strong>Đóng góp &amp; Tích hợp dữ liệu QH-Hue</strong>
            <span>Dữ liệu 6 trục đang tiếp tục được bổ sung. Mời các phòng, ban, UBND phường/xã và đơn vị tư vấn gửi hồ sơ PDF, bản vẽ CAD/GIS hoặc bảng Excel để tích hợp nhanh.</span>
          </div>
          <div class="ov-contribute-btns">
            <button type="button" class="ov-contribute-primary" data-ov-contribute="send">+ Gửi dữ liệu ngay</button>
            <button type="button" class="ov-contribute-ghost" data-ov-contribute="guide">Hướng dẫn chuẩn file</button>
          </div>
        </div>
      </header>
      <div class="ov-body"></div>
      <footer class="ov-foot">
        <label class="ov-off"><input type="checkbox"> Không tự hiện khi mở trang</label>
        <div class="ov-legend" aria-label="Chú thích trạng thái">
          <span class="ov-leg"><span class="ov-fcard-dot" aria-hidden="true"></span>Đang vận hành</span>
          <span class="ov-leg"><span class="ov-fcard-dot is-plan" aria-hidden="true"></span>Dự kiến</span>
        </div>
        <p class="ov-foot-hint">Bấm vào thẻ từng tính năng để xem hướng dẫn thao tác.</p>
        <div class="ov-foot-btns">
          <button type="button" class="ov-ghost" id="btnFaq" data-ov-faq title="Hỏi đáp số liệu đã tính sẵn: bấm câu trả lời để tô phường, xã trên bản đồ" aria-label="Hỏi đáp số liệu" aria-pressed="false" aria-controls="faqPanel">${ico('faq')}Hỏi đáp số liệu</button>
          <button type="button" class="ov-ghost" data-ov-tour>${ico('help')}Hướng dẫn thao tác cơ bản</button>
          <button type="button" class="ov-primary" data-ov-close>${ico('map')}Vào bản đồ</button>
        </div>
      </footer>
    </div>`;
  document.body.appendChild(root);
  els = { body: root.querySelector('.ov-body'), off: root.querySelector('.ov-off input') };
  loadVersion(root.querySelector('.ov-ver'));
  bindIntroStats(root);

  root.addEventListener('click', (e) => {
    if (e.target === root) { close(); return; }
    const contribute = e.target.closest('[data-ov-contribute]');
    if (contribute) {
      e.stopPropagation();
      close();
      openDataContribute(contribute.dataset.ovContribute === 'guide' ? 'guide' : 'send');
      return;
    }
    const t = e.target.closest('[data-ov-card], [data-ov-dash], [data-ov-faq], [data-ov-tour], [data-ov-close], .ov-x');
    if (!t) return;
    if (t.dataset.ovCard) runCard(t.dataset.ovCard);
    else if (t.hasAttribute('data-ov-dash')) {
      close();
      document.dispatchEvent(new CustomEvent('qh:open-plan-dashboard'));
    } else if (t.hasAttribute('data-ov-faq')) {
      e.stopPropagation();
      close();
      void openFaqPanel();
    } else if (t.hasAttribute('data-ov-tour')) {
      close();
      openIntroTour();
    } else close();
  });
  els.off.addEventListener('change', () => {
    try { localStorage.setItem(STORAGE_KEY, els.off.checked ? '1' : '0'); } catch { /* chế độ riêng tư */ }
  });
  document.addEventListener('keydown', (e) => {
    if (!isOpen() || e.key !== 'Escape') return;
    close();
  });
}

const isOpen = () => !!root && !root.hidden;

export function openOverview(itemId) {
  if (!root) build();
  let off = false;
  try { off = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* chế độ riêng tư */ }
  els.off.checked = off;
  root.hidden = false;
  $('btnOverview')?.setAttribute('aria-expanded', 'true');
  showList();
  if (itemId && CARDS.has(itemId)) {
    // Mở hộp rồi chạy thẻ (tour đóng hộp).
    queueMicrotask(() => runCard(itemId));
  } else {
    root.querySelector('.ov-x')?.focus({ preventScroll: true });
  }
}

function close() {
  if (!root) return;
  root.hidden = true;
  const btn = $('btnOverview');
  btn?.setAttribute('aria-expanded', 'false');
  btn?.focus({ preventScroll: true });
}

function introOffByQuery() {
  try { return new URLSearchParams(location.search).get('intro') === '0'; } catch { return false; }
}

function resetForcedIntroOffOnce() {
  if (navigator.webdriver) return;
  try {
    if (localStorage.getItem(INTRO_DEFAULT_KEY) === '1') return;
    localStorage.removeItem(STORAGE_KEY);
    localStorage.setItem(INTRO_DEFAULT_KEY, '1');
  } catch { /* chế độ riêng tư */ }
}

function shouldAutoOpenOverview() {
  if (introOffByQuery()) return false;
  resetForcedIntroOffOnce();
  try { return localStorage.getItem(STORAGE_KEY) !== '1'; } catch { return true; }
}

export function initOverview() {
  if (window.__qhOverviewWired) return;
  window.__qhOverviewWired = true;
  $('btnOverview')?.addEventListener('click', () => {
    if (document.documentElement.classList.contains('title-dismissed')) {
      document.dispatchEvent(new CustomEvent('qh-title-restore'));
    }
    if (isOpen()) close();
    else openOverview();
  });
  if (shouldAutoOpenOverview()) openOverview();
}
