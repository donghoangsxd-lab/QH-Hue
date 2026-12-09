# Ước lượng raster QHC 1/25.000 → PMTiles (MapLibre)

Chỉ **ước lượng** (mẫu ≤300 GET). Không tải hết, không ghi GCS. Chạy lại: `node scripts/qhc25-raster/probe.mjs`. Kết quả mẫu mới nhất: `scripts/qhc25-raster/last-probe-summary.json`.

## Nguồn (Leaflet hiện tại)

| Mục | Giá trị |
|---|---|
| Host | `https://gissonganh.hue.gov.vn` |
| mapid | 21817 |
| URL ô | `/gservices/rest/maps/<id>/tile/{z}/{x}/{y}.png` |
| Định dạng | PNG, CRS tile EPSG:3857 (XYZ) |
| Zoom catalog / Leaflet | `zMin` 9 · `zMax` / `maxNativeZoom` 17 |
| Đề xuất MapLibre | z10–z17 (bỏ z9 gần như không đổi dung lượng) |
| Bbox Huế | `CITY_BOUNDS` `mapEngine.js`: W 107.034 · S 15.995 · E 108.195 · N 16.743 |
| Số lớp `level=qhc25` | **13** (HT + QH không gian / ngành) |
| CORS | ACAO gisHue lỗi → MapLibre không gọi trực tiếp |

Tham chiếu code: `public/js/qhcRasterLayer.js`, `public/data/qhc-raster/catalog.json`.

## Số ô theo zoom (1 lớp, bbox trên)

| z | Số ô |
|---|---:|
| 9 | 4 |
| 10 | 12 |
| 11 | 40 |
| 12 | 150 |
| 13 | 532 |
| 14 | 1 998 |
| 15 | 7 704 |
| 16 | 30 459 |
| 17 | 120 840 |
| **Σ z9–17** | **161 739** |
| Σ z10–17 | 161 735 |

z17 chiếm ~75% số ô. Cắt trần z16 giảm mạnh dung lượng (xem dưới).

## Mẫu đo (2026-12-09, IP VN, Edge CDP)

Node `fetch` tới `/tile` thường `ECONNRESET`; script mặc định `--via edge` (cùng hướng `gishue-raster-tiles.mjs`).

| Chỉ số | Kết quả |
|---|---|
| Số GET | 160 (seed 42, lớp `bando_dh_ptkh_kvtdt_1_25n`) |
| Ô có nội dung / trống / lỗi | 114 / 46 / 0 → trống **28,8%**, lỗi **0%** |
| TB / trung vị ô có nội dung | **~95 KB** / ~89 KB |
| TB thời gian phản hồi | **~360 ms** (+ giãn 250 ms) |

## Ước lượng đóng gói

Giả định: chỉ giữ ô ≥800 B; PMTiles ≈ tổng byte ô hữu ích × 1,02. Nhân 13 lớp nếu đóng hết catalog QHC25.

| Phạm vi | 1 lớp PMTiles | 13 lớp | Tải lịch sự 3–5 req/s (1 lớp) | Tải 13 lớp |
|---|---:|---:|---|---|
| z9–17 (Leaflet) | **~8,7 GiB** | **~112 GiB** | ~9–15 giờ | ~5–8 ngày |
| z10–17 (MapLibre) | ~8,7 GiB | ~112 GiB | gần như trên | gần như trên |
| z10–16 (đề xuất cắt) | ~**3,2 GiB*** | ~**42 GiB*** | ~3–5 giờ | ~1,5–2,5 ngày |

\*z10–16: lấy từ bảng `perZ` trong summary (bỏ `estBytes` z17 ≈ 5,5 GiB/lớp).

## Chi phí GCS (cần chủ dự án duyệt trước khi tải/đóng)

Bucket kiểu `hue-infra-data-us` (Singapore). Giả định Standard ~**$0,02/GB-tháng**; Cloudflare cache phía trước → Class B / egress GCS chủ yếu **cold miss**.

| Gói | Dung lượng | Lưu trữ / tháng (ước) | Ghi Class A lúc upload |
|---|---:|---:|---|
| 1 lớp z10–17 | ~8,7 GB | **~$0,17** | không đáng kể (vài object) |
| 13 lớp z10–17 | ~112 GB | **~$2,25** | không đáng kể |
| 1 lớp z10–16 | ~3,2 GB | ~$0,06 | không đáng kể |

**Băng thông đọc:** với `Cache-Control` dài + CF phía trước, hầu hết Range PMTiles ăn cache; GCS egress chỉ miss. Không ước định lượng tháng (phụ thuộc MAU) — vẫn cần owner duyệt trước khi đặt object công khai.

**Lưu ý Worker:** gói Cloudflare free giới hạn **25 MiB/file** → file PMTiles nhiều GiB **không** đưa vào asset Worker; chỉ GCS (hoặc CDN tương đương).

## Rủi ro

1. gisHue cập nhật mapid 21817 → ô đổi; cần version/`?v=` hoặc tên object theo ngày.
2. Giấy phép / quyền dữ liệu Sở — xác nhận trước khi public trên GCS.
3. Tải full (10⁵–10⁶ GET) nặng server gisHue: chỉ IP VN, 3–5 req/s, ngoài giờ cao điểm; tái dùng Edge CDP nếu Node fetch hỏng.
4. CORS vẫn chặn trình duyệt → bắt buộc host lại (PMTiles), không proxy từng ô qua Worker (CPU/request).
5. Bbox `CITY_BOUNDS` rộng hơn ranh đồ án → nhiều ô trống; có thể thu bbox theo `vungBaoLonNhat` lớp để giảm ~20–40%.

## Khuyến nghị bước sau (chưa làm trong PR này)

1. Owner duyệt chi phí + phạm vi: **một lớp thí điểm** (vd. ĐH không gian) z10–16 hoặc z10–17.
2. Pipeline tải (máy VN) → `pmtiles` raster → GCS immutable; app MapLibre trỏ URL GCS (agent bước 11/12 lo wiring).
3. Không sửa `qhcRasterLayer.js` / Worker trong PR ước lượng này.

## Chạy lại probe

```bash
node scripts/qhc25-raster/probe.mjs --sample 160 --delay-ms 250 --seed 42 --via edge
# tuỳ chọn: --layer all | --z-max 16 | --via fetch
```
