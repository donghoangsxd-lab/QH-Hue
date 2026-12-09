# Checklist chủ dự án — GATE bước 12 (MapLibre)

Dùng trước khi xác nhận đủ tính năng (GATE §12). **Chưa đổi engine mặc định** — Leaflet vẫn là đường chính.

Mở hai tab cạnh nhau:

| Tab | URL |
|-----|-----|
| Leaflet (đối chứng) | `https://qh-hue.donghoangsxd.workers.dev/` |
| MapLibre (thử) | `https://qh-hue.donghoangsxd.workers.dev/?engine=maplibre` |

Đóng panel Giới thiệu trên cả hai. Mỗi mục: làm trên MapLibre, so nhanh với Leaflet.

| # | Thao tác | Kết quả mong đợi (MapLibre) | So với Leaflet |
|---|----------|-----------------------------|----------------|
| 1 | Mở `?engine=maplibre` | Bản đồ WebGL (`canvas` MapLibre), không còn khung Leaflet trên `#map` | Leaflet: `#map.leaflet-container` |
| 2 | Đổi droplist trục A→F | Panel nội dung đổi đúng trục; bản đồ không kẹt một cấp | Cùng hành vi panel |
| 3 | Trục B: chọn QHPK rồi QHC (droplist cấp) | Lớp lô đổi theo cấp; danh sách đồ án khớp | Cùng cấp / cùng danh sách |
| 4 | Zoom z14 khu Huế trung tâm | Lô tô màu đặc (chưa hatch) trong &lt; ~1 s trên máy thường | Cùng vùng có màu |
| 5 | Zoom z16–z17 | Hoa văn TT16 (nền trắng + nét); không ô xám hàng loạt | Cùng mã đất / cùng kiểu hatch |
| 6 | Bấm một lô khi chưa chọn đồ án | Thẻ thông tin lô mở; mã đất / diện tích hiện | Cùng loại thông tin |
| 7 | Chọn một đồ án rồi bấm lô trong phạm vi | Thẻ vẫn mở (không «click chết») | Cùng |
| 8 | Shift/Ctrl chọn nhiều lô (nếu UI cho phép) | Nhiều lô được chọn / thống kê cập nhật | Cùng |
| 9 | Pan/zoom 30–60 s (Huế → Phú Lộc) | Mượt, không trắng bản đồ lâu, không đơ tab | Cảm giác không tệ hơn rõ |
| 10 | Nút đo khoảng cách / phác thảo | Vẽ được trên map; lớp công cụ hiện | Cùng ý |
| 11 | Mở khung in / xuất A3 (nếu có trên thanh công cụ) | Khung in mở; không treo tab | Cùng |
| 12 | Phân tích 3D / nhà đùn (nếu bật được) | Khối `fill-extrusion` trên cùng map GL; không mở canvas GL thứ hai lỗi | Leaflet: panel 3D deck như cũ |
| 13 | Trục D — bật một lớp hạ tầng xã hội | Điểm/lớp hiện; bán kính hoặc vùng phục vụ nếu bật | Cùng lớp |
| 14 | Tab Chú giải / Lớp nền / Lớp môi trường | Đổi tab một hàng đáy panel; Lớp nền đủ ảnh quen thuộc | Cùng khung ui-spec |
| 15 | Chuột phải trên bản đồ | Menu ngữ cảnh mở | Cùng mục chính |
| 16 | Thu/mở panel trái, droplist tiêu đề | Layout không vỡ; nút chuông / Giới thiệu vẫn góc phải | Cùng |
| 17 | Máy yếu / mạng chậm (nếu có): mở lại cold | Màu lô vẫn lên; ghi nhận nếu &gt; 1 s | So thời gian cảm nhận |
| 18 | Tắt tăng tốc phần cứng Chrome (hoặc máy không WebGL) | Thông báo fallback → Leaflet, hoặc SwiftShader vẫn xem được MapLibre | Leaflet luôn dùng được |
| 19 | Trục B: bật từng bản đồ raster pháp lý QHC 1/25.000 (**13** bản) và 1/10.000 (**14** bản) | Ảnh scan có dấu hiện đúng vị trí; thứ tự lớp: nền vệ tinh dưới → raster giữa → vector trên; zoom gần đọc được dấu | Cùng bản, cùng vị trí |

**Ghi chú GATE**

- PR bước 12 chỉ chuẩn bị báo cáo + công cụ (`docs/maplibre-parity.md`, `docs/maplibre-lowend-report.md`, `scripts/maplibre-lowend/`). Không đổi mặc định sang MapLibre (đó là bước 13).
- Trục A–F đầy đủ trên MapLibre phụ thuộc PR bước 11 (axes); nếu droplist chưa đổi panel trên production, ghi lại và chờ merge bước 11 trước khi duyệt GATE.
- **Mục 19 (raster pháp lý QHC) bắt buộc cho GATE** — MapLibre: DOM overlay `qhcRasterOverlay.js` (gisHue `<img>`, Google dưới → raster → vector). Ảnh/soak: `docs/screenshots/maplibre-qhc-raster/`. Owner vẫn xác nhận tay mục 19 trên máy thật.
- Khi đủ mục xanh trên máy thật của chủ dự án → xác nhận GATE bước 12.
