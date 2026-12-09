# MapLibre — ký hiệu cầu theo tim đường

Ngày khảo sát / build: 2026-12-09. Engine mặc định vẫn Leaflet; chỉ bật với `?engine=maplibre`.

## 1. Kết quả kiểm dữ liệu

### Cầu trong chuyên ngành (`cn_giao_thong` / catalog `chuyen-nganh`)

| Dạng | Có? | Ghi chú |
|------|-----|--------|
| **Đoạn LineString / MultiLineString** lớp «Cầu…» | **Có** | Nguồn chính. Ví dụ QHC trung tâm 1/10.000: **449** MultiLineString (`cau-giao-thong-dang-duong.geojson`); QHC Huế 2045: **14**; Chân Mây: **31**; vài QHPK/QHCT local. |
| Điểm (Point) icon giọt nước «công trình giao thông» | Có lớp đầu mối GT | Điểm Leaflet dùng giọt/`htktPointIcon`; **không** có ký hiệu «] [». Một số điểm có chữ «cầu» trong thuộc tính — script có nhánh `cat_tim_duong_mat_nuoc` nếu chưa có đoạn gần. |
| Thuộc tính cầu trên đoạn đường mạng | Một phần | Trường `ten`, `chieudai`, `chieurong`, `loaicaugiaothong`, `malienket`, … (xem `*-ten-truong.txt`). |

**24 lớp** tên cầu trong `index.json`: **8 local** trong repo, **16 chỉ URL GCS** (bản build offline **không tải** GCS).

### Mặt nước sông/suối (polygon)

| Lớp | Có? |
|-----|-----|
| «Không gian mặt nước» (Polygon / MultiPolygon) | Có trên một số đồ án QHC/QHCT (`khong-gian-mat-nuoc*.geojson`) |
| Hướng dòng chảy mặt nước | LineString — **không** dùng làm cắt thân cầu |

Với dữ liệu local hiện có, **toàn bộ cầu xuất ra dùng `cach_dung: doan_goc`** (đoạn lớp cầu sẵn). Nhánh cắt tim đường × mặt nước sẵn sàng khi có điểm cầu lẻ + đủ lớp đường/mặt nước cùng đồ án.

### Leaflet hiện tại

- Điểm HTKT giao thông: giọt nước / pictogram TT16 (`htktMarkers.js`), màu `#0284c7`.
- Lưới net đồ án: `netWeight` với `loai === 'Cầu'` → độ dày **3.2** (`mapEngine.js`) — **không** vẽ «] [».

## 2. File tính sẵn

Script: `node scripts/bridges/build-bridges.mjs` (`--root` nếu worktree sparse thiếu `data/`).

| File | Vai trò | Đếm cầu? |
|------|---------|----------|
| `public/data/bridges/bridges.geojson` | **Một feature LineString / cầu** + thuộc tính | **Có** — `features.length` |
| `public/data/bridges/bridges-flare.geojson` | Vạch xòe 45° (4 đoạn/cầu) — chỉ hình vẽ | **Không** |
| `public/data/bridges/bridges-summary.json` | Thống kê | — |

Thuộc tính tối thiểu mỗi cầu: `bridge_id`, `loai='cau'`, `ten`, `nguon`, `cach_dung` (`doan_goc` \| `cat_tim_duong_mat_nuoc`), `dai_m`, `xa_phuong`, `lat`, `lng` (+ `be_rong_m` / `nua_be_rong_m` phục vụ `line-offset`).

Kích thước thân cầu ~254 KB → **giữ GeoJSON** (ngưỡng PMTiles 300 KB). Không ghi GCS; client đọc file trong repo.

## 3. Cách đếm (không trùng đồ án)

1. Gom mọi đoạn cầu local → ứng viên.
2. **Gộp trùng:** tâm cách nhau ≤ **55 m** → một cầu (cùng cầu nhiều đồ án).
3. Giữ thuộc tính bản điểm cao hơn: có `ten` > chiều dài > hạng đồ án (`qhc-trung-tam` > `qhc-hue-2045` > QHC khác > QHCT > QHPK).
4. `bridge_id = cau_` + `sha1(lat5,lng5)` của **tâm cụm** — ổn định giữa các lần build nếu tâm không lệch quá lưới 1e-5°.
5. **Tổng cầu toàn TP** = số feature trong `bridges.geojson` (= số cụm sau gộp).
6. `by_xa_phuong` / `by_nguon` / `by_cach_dung` trong summary; `failed_*` = không dựng được; `remote_layers_skipped` = lớp GCS bỏ qua.

Không đếm feature trong `bridges-flare.geojson`.

## 4. Vẽ MapLibre

Module: `public/js/maplibre/bridgeLayer.js` (nối tối thiểu `wireBoot.js` + `axisLayers.js` trục C).

- Hai lớp `line-offset` ± `nua_be_rong_m` theo zoom; màu **`#0284c7`** (cùng `SECTOR_COLORS['giao-thong']` / Leaflet điểm GT). **Chưa có mẫu TT16 line «] [» riêng — chờ anh Dong duyệt màu/nét.** Hệ số px hơi phóng để hai nét tách ở z14–16 (không khít mét tuyệt đối).
- Vạch xòe từ file phụ; `minzoom` 14; click lớp hit → popup thuộc tính.
- Leaflet không đổi.

## 5. Ảnh / soak

Xem PR: ảnh MapLibre vs Leaflet cùng khung (Trường Tiền, Phú Xuân, Dã Viên, …) + soak 5 phút heap phút 2→5 ≤ ~20%.
