# MapLibre — ký hiệu cầu theo tim đường

Ngày khảo sát / build: 2026-12-09 (sửa đối xứng + màu trắng + chỉ HTKT/GT). Engine mặc định vẫn Leaflet; chỉ bật với `?engine=maplibre`.

## 1. Kết quả kiểm dữ liệu

### Cầu trong chuyên ngành (`cn_giao_thong` / catalog `chuyen-nganh`)

| Dạng | Có? | Ghi chú |
|------|-----|--------|
| **Đoạn LineString / MultiLineString** lớp «Cầu…» | **Có** | Nguồn chính. Ví dụ QHC trung tâm 1/10.000: **449** MultiLineString; QHC Huế 2045: **14**; Chân Mây: **31**. |
| Điểm (Point) icon giọt nước | Có lớp đầu mối GT | Leaflet dùng giọt nước; **không** có «] [». Script có nhánh `cat_tim_duong_mat_nuoc` khi thiếu đoạn. |
| Mặt nước polygon | Có trên một số đồ án | Dùng khi cắt điểm → đoạn |

**24 lớp** tên cầu trong index: **8 local**, **16 URL GCS** (build offline không tải).

## 2. File tính sẵn

`node scripts/bridges/build-bridges.mjs` (`--root` nếu sparse thiếu `data/`).

| File | Vai trò | Đếm cầu? |
|------|---------|----------|
| `bridges.geojson` | **1 LineString tim / cầu** + thuộc tính | **Có** |
| `bridges-sides.geojson` | Hai nét ±`nua_be_rong_m` đối xứng qua tim | **Không** |
| `bridges-flare.geojson` | Loe 45° **ra ngoài** từ đầu mỗi nét biên | **Không** |
| `bridges-summary.json` | Thống kê | — |

Thuộc tính tối thiểu: `bridge_id`, `loai='cau'`, `ten`, `nguon`, `cach_dung`, `dai_m`, `xa_phuong`, `lat`, `lng`.

### Đối xứng hình học «] l [»

- Tim `l` ở giữa; hai nét biên ±`d` (`d = nua_be_rong_m`) đối xứng qua tim. Offset offline: ưu tiên `@turf/turf` `lineOffset` (mét), fallback dịch theo pháp tuyến trục start→end (densify 5 m); nếu lineOffset đảo trái/phải thì `orientSides` đổi lại theo khoảng cách có dấu. **Không** dùng `line-offset` MapLibre.
- Kiểm tự động: nét `left` phải có s≈`+d`, `right` s≈`−d` (tol ≤ 1 m). Cầu nổi tiếng (SAT_MID_REF) fail → build đỏ; vài đoạn dị dạng (Cảng/Bến) bỏ nét biên, vẫn giữ tim. Loe lấy pháp tuyến từ vị trí nét so với tim (không tin nhãn).
- `d` = nửa `chieurong` nếu > 1 m; không thì mặc định bề rộng **12 m**.
- Loe «] l [»: mỗi nét biên là dấu ngoặc hai đầu **bẻ ra ngoài, xa tim**. Mỗi đầu một đoạn ~(0.6–1)·`d`, góc ~45° hướng ra bờ (ra khỏi nhịp). Cầu nằm ngang: nét trên `\____/` (hai đầu bẻ lên); nét dưới `/‾‾‾‾\` (hai đầu bẻ xuống). Hai nét đối xứng qua tim. Pháp tuyến lấy từ **tim**, gắn vào đầu nét biên. Minh họa cũ (bẻ ngược) đã bỏ.
- Lệch GIS / vệ tinh (chỉ báo, **không dịch**): Trường Tiền ~54 m (bearing sat→GIS ≈ −14°); Phú Xuân ~4,5 m; Dã Viên ~14 m. Chi tiết `gis_vs_sat_notes` trong `bridges-summary.json`.

## 3. Cách đếm

1. Gom đoạn cầu local → ứng viên.
2. Gộp tâm ≤ **55 m** → một cầu; `bridge_id = cau_` + sha1(lat5,lng5) tâm cụm.
3. Tổng TP = `bridges.geojson` `features.length`.
4. Không đếm sides/flare; không tải lớp GCS remote.

## 4. Vẽ MapLibre

`public/js/maplibre/bridgeLayer.js` (nối `wireBoot.js`, `axisLayers.js`, `axesUi.js`).

| Thuộc tính | Giá trị |
|------------|---------|
| Màu | **`#ffffff`** (trắng, dễ đọc trên vệ tinh) |
| Độ dày | `interpolate` zoom: **z14→3**, **z17→5**, **z19→7** (cùng cho sides + flare) |
| minzoom | 14 |
| Hit | tim `bridges.geojson` (opacity 0) → popup |

### Khi nào hiện

Ký hiệu cầu **chỉ** hiện khi:

1. Đang ở trục **C. Hạ tầng kỹ thuật** (`hatang`), **và**
2. Lớp giao thông `cn_giao_thong` đang bật (cùng `setLayerVisible` / checkbox ngành GT).

Ở mọi trục khác (A/B/D/E/F) và khi tắt lớp GT: `visibility: none`. Đồng bộ qua `syncBridgesToTraffic()` sau `setAllCn` / `applySectorCn('giao-thong')`.

Leaflet không đổi.

## 5. Ảnh / soak

Chụp ở trục HTKT (lớp GT bật): Trường Tiền, Phú Xuân, Dã Viên, trung tâm + crop phóng to Trường Tiền. Thêm 1 ảnh trục khác (vd quy hoạch) chứng minh cầu ẩn. Soak ngắn sau đổi layer.
