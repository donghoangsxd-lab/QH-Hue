# Trục A MapLibre — báo cáo khác biệt LF/ML (đợt 2)

Ngày: 2026-12-11 · SHA nhánh: `cursor/axis-a-urban-b2-9a05` · SHELL_V `20261211f`

## Đã sửa trong PR này

| Mục | Leaflet | MapLibre trước | MapLibre sau |
|-----|---------|----------------|--------------|
| Độ đậm tô đô thị theo zoom | `zoomFill(z)×userFillMul`; xã = nửa (`SealCanvas`) | Cố định 0.42 / 0.55 | Cùng công thức LF; `syncUrbanFillOpacity` trên zoom + thanh Độ trong suốt |
| Nút «Xem file» QĐ 614 / 756 | `initLayerDecisions` → icon + nhãn | Ô trống (app.js return sớm, không gọi paint) | `axesUi` gọi `initLayerDecisions` (idempotent) |
| Badge đô thị khi zoom lớn | Ẩn khi z > 15 | Luôn hiện nếu lớp bật | Ẩn khi z > 15 (parity `BADGE_MAX_ZOOM`) |

Công thức opacity (copy `urbanAreaLayer.js`):

```
z ≤ 10 → 0.55
z ≤ 11 → 0.42
z ≤ 12 → 0.30
z ≤ 14 → 0.14
else   → 0.06
× userFillMul (thanh #lotOpacity trên trục A)
xã / chưa xếp loại = op × 0.5
```

## Khác biệt còn lại (chưa sửa / ngoài phạm vi nhỏ)

| Mục | Ghi chú | Ưu tiên |
|-----|---------|---------|
| Tooltip hover phường / đô thị | LF: tip sticky trên nét ranh + ward hover ≤ z12. ML: chưa có tip tương đương (chỉ click → thẻ info). | Trung bình — cần layer hit + popup GL |
| Nhãn badge nhỏ khi z ≤ 10 | LF: class `ua-zoom-low` thu badge. ML: icon-size cố định 1. | Thấp |
| Highlight chọn | Cyan scope đã có (`paintUrbanScope`); LF pane `gpScopePane`. Parity đủ cho đợt 1–2. | OK |
| Switch Hiện trạng / Quy hoạch | ML: `setAdminUrbanSide` HT⇄QH (614/756). Đã có từ đợt trước. | OK |
| Bản đồ nông thôn / tab ĐVHC | Tab ĐVHC dùng `dvhcClassLayer` (LF) / cùng fill admin (ML). Không thấy lệch lớn khi browse ĐVHC. | Theo dõi |
| Zoom số Leaflet vs MapLibre | ML bay tới thường Leaflet−1 (`flyToVisibleGl`). Ảnh đợt 2: LF = z_ML+1 để cùng khung. | Tài liệu |
| Ward hover tắt khi over urban line | LF DOM mousemove. ML chưa. | Thấp (gắn tooltip) |

## Ảnh chứng minh

Thư mục `docs/screenshots/axisA-fix2/`:

- `urban-z9-{maplibre,leaflet}.png`
- `urban-z11-{maplibre,leaflet}.png`
- `urban-z13-{maplibre,leaflet}.png`
- `urban-z15-maplibre.png` (LF z15: Chrome host crash khi chụp; tham chiếu LF z13/z14 đã đủ nhạt)

Probe ML: z9 op=0.55 · z11=0.42 · z13=0.14 · z15=0.06; `xemFile=true` trên chú giải.

## Tác động chi phí

Không đáng kể — chỉ client (setPaintProperty theo zoom/slider), không GCS / Cloud Run / API mới.
