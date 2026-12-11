# QHC 1/10.000 trung tâm — mất ranh QH (MapLibre)

## Nguyên nhân

1. **Thiếu nguồn geometry cho `qhc-trung-tam`:** file `qhc10-ranh.json` chỉ có ~7 đồ án xã/đô thị vệ tinh, không có khu vực trung tâm. Leaflet vẽ ranh trung tâm bằng `unionTv()` từ `data/qhc2045/khung.json` (4 tiểu vùng `k=tv`) trong `qhc2045Layer.drawWash` / `OUTLINE_CENTER` (đỏ đứt `#ef4444`). MapLibre `ensureQhc10CatalogRanh` trước đây chỉ lấy `projectCatalog.boundary` + một mảnh `ranh_do_an` → trung tâm không có polygon → mất nét đỏ.
2. **Hồi quy #340 / tile-edge:** với đồ án lấy từ PMTiles `ranh_do_an`, outline dùng mode `clipped` (`tileEdgeLine` / `realRuns`). Cạnh thẳng trùng lưới tile bị lọc hết (cùng class lỗi QHPK đã sửa bằng `qhpkRanhGl` mode `full`). Không phải #340 cố ý gỡ ranh trung tâm, nhưng cùng cơ chế outline clip làm các ranh còn lại mỏng/mất đoạn.
3. **Thứ tự lớp:** catalog ranh được `addLayer(..., 'overlay-admin-fill')` → nằm **dưới** tô/viền 40 phường xã. Dong yêu cầu ranh QH nằm trên ranh hành chính.

## Sửa

- Nạp `khung.json`, hợp 4 tiểu vùng → boundary `qhc-trung-tam` (source `khung`), outline **luôn `full`** (LineString vòng khép, không seam tile).
- Ghép mọi mảnh `ranh_do_an` (không lấy 1 ô) rồi `full`; QHCT/QHPK cùng neo **trên** `overlay-admin-line`, dưới `slot-labels`.
- Chống race: `qhc10RanhWant` + `lastSyncedLevel` — boot/sync cấp khác không tắt ranh khi đang xem QHC10.
- `SHELL_V = 20261211n`.

## Ảnh

Thư mục này: `qhc10-trungtam-{ml|lf}-z{11,13,15,17}.png` + `*-over-ward-crop.png`.
Điểm chụp cạnh đông ranh trung tâm (A3 Hương Thủy) `107.73469, 16.40162` — giao ranh phường/xã.
Probe ML: `trung=true`, `lineAboveAdmin=true`, `lotsOn=true` (`fillN` z11=6423 … z17=15), nét `#ef4444` dash width 4.
Chụp qua serve-local có `/gcs` (PMTiles lô). Static thuần không proxy → chỉ thấy ranh, không phải regression code.
Big-lot `qhc-trung-tam_TT-5686` z10–16: `bigLot-zoom-matrix.md` (PASS, edgeHits=0).
MD5 không trùng. Xem `shot-report.json`.
