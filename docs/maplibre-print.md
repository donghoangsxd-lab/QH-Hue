# MapLibre print / export pipeline (STEP 10)

Engine-side module — **chưa nối UI**. Leaflet `printLayout.js` vẫn là đường production đến hết bước 12.

Tham chiếu thiết kế: `docs/maplibre-migration.md` §9 (in ấn), §12 bước 10, §8 (WebGL). Prototype A3 một frame: `public/js/maplibre/printA3.js` trên nhánh STEP 1 (PR #274) — **không sửa** file đó; pipeline đầy đủ nằm trong `public/js/maplibre/print/`.

## Mục tiêu

1. Toán bố cục khớp Leaflet: khổ giấy, lề, cột ghi chú, `chromeScale`, khung map → bbox theo tỷ lệ cố định + tâm.
2. Render MapLibre offscreen (`preserveDrawingBuffer`, `pixelRatio ≈ 300/96`), một frame đến A3; **tile-and-stitch chỉ A1/A0** (và A2 nếu vượt GL limit).
3. Xuất PNG + PDF (jsPDF — cùng lib app đã dùng).
4. Ngân sách bộ nhớ: ước lượng trước, refuse / downscale có thông báo rõ.
5. Luôn `map.remove()` + trần **1** context WebGL in đồng thời.

## API (UI sau này gọi)

```js
import {
  preparePrintJob,
  runPrintPipeline,
  PAPER_DEFS,
  MAP_SCALES,
  PIXEL_RATIO
} from './maplibre/print/index.js';

// 1) Lập job thuần (có thể gọi cả Node — không cần WebGL)
const job = preparePrintJob({
  paperId: 'a0',           // a4|a3|a2|a1|a0|2a0|4a0
  orientation: 'landscape', // hoặc 'portrait'
  kind: 'side',            // 'side' = cột ghi chú phải (Leaflet mặc định); 'plain'
  scale: 2000,             // 1:N — gợi ý MAP_SCALES: 500, 1000, 2000, 5000, 10000…
  center: [107.59, 16.46], // [lng, lat]
  // pixelRatio: 3.125,   // mặc định PRINT_DPI/LAYOUT_DPI = 300/96
  // glLimits: { maxTextureSize, maxRenderbufferSize, maxCanvasSize }
});

if (!job.budget.check.ok) {
  // job.budget.check.message — hiện toast; action: 'refuse' | 'downscale'
  // preparePrintJob đã thử hạ pixelRatio một lần nếu action=downscale
}

// 2) Render + xuất (chỉ trình duyệt)
import { loadJsPdf } from './utils.js'; // CDN jspdf đã có trong app

await loadJsPdf();
const result = await runPrintPipeline(
  {
    maplibregl,
    style,                          // style MapLibre đầy đủ (hoặc prototype)
    onMapReady: async (map, { labelMode }) => {
      // gắn lớp quy hoạch / PMTiles — labelMode 'seamGuard' trên ô stitch
    }
  },
  job,
  {
    format: 'pdf',                  // 'map-png' | 'page-png' | 'pdf' | 'all'
    jsPdf: window.jspdf,            // bắt buộc khi format có pdf
    // fonts: await loadPrintFonts(), // tùy chọn Be Vietnam Pro (printVector)
    meta: {
      title: 'QHPK …',
      place: 'Phường …',
      note: '',
      legendItems: [{ label: 'Đất ở' }],
      basemapLabel: 'Nền vệ tinh'
    },
    onTile: ({ index, total }) => { /* tiến độ A0 */ }
  }
);

if (result.ok) {
  // result.mapCanvas — ảnh map (device px)
  // result.pagePng?.blob / result.pdf?.pdf / result.pdf.blobPromise
}
```

Chỉ cần toán + kế hoạch ô (không render):

```js
import { computeLayoutJob } from './maplibre/print/layout.js';
import { planTiles } from './maplibre/print/tiling.js';
import { attachBudget } from './maplibre/print/budget.js';
```

## Module

| File | Vai trò |
|------|---------|
| `constants.js` | DPI 96/300, papers A4–4A0, scales, overlap, budget |
| `layout.js` | `sheetOf`, `bboxFromCenterScale`, `targetPixelSize`, `computeLayoutJob` |
| `tiling.js` | `planTiles`, `buildTileGrid`, seam/overlap, force A1/A0 |
| `budget.js` | `estimatePrintBytes`, `checkMemoryBudget` |
| `glLimits.js` | `MAX_TEXTURE_SIZE` / renderbuffer, slot 1 GL in |
| `render.js` | Offscreen MapLibre, idle, label guard, `remove()` |
| `stitch.js` | Ghép ô → canvas 2D |
| `compose.js` | Title block / north / scale / legend regions + vẽ PDF/PNG |
| `output.js` | PNG blob, PDF qua jsPDF |
| `index.js` | `preparePrintJob`, `runPrintPipeline` |

## Bố cục (khớp Leaflet)

- Tham chiếu A3 ngang @ 96 dpi: `pageW=1587`, `pageH=1122`, lề `m=24`, cột `side=372`, gut `44/36` — cùng `printLayout.js`.
- `chromeScale(s) = s^0.4`; `SIDE_W = min(372·cs, 22% pageW)`.
- Pipeline thêm **A4** và **portrait** (ui-spec Leaflet hiện không A4 / chỉ ngang — UI wiring bước sau quyết định bề mặt).
- Tỷ lệ cố định `1:scale`: `ground_m = frame_mm · scale / 1000` → bbox WGS84 quanh `center`.
- `pixelRatio = 300/96 ≈ 3.125`.

Vùng cột phải (`kind:'side'`): org, title, place, north+scale bar, legend, notes, meta — cùng thông tin `sideHtml` Leaflet.

## Chiến lược render

| Khổ | Chiến lược |
|-----|------------|
| A4, A3 | Một frame nếu vừa `min(MAX_TEXTURE_SIZE, MAX_RENDERBUFFER_SIZE, maxCanvasSize)·0.95` |
| A2 | Single nếu vừa; stitch nếu vượt limit |
| A1, A0, 2A0, 4A0 | **Luôn** tile-and-stitch |

- Overlap mặc định **64 CSS px** @ 96 dpi; blit chỉ phần **core** (bỏ overlap) → tránh seam.
- Label guard: ô `(0,0)` `labelMode:'full'`; ô khác ẩn `symbol` / `symbol-overlap:false` để không nhân nhãn tại mép.
- `preserveDrawingBuffer: true`; clone canvas 2D trước `map.remove()`.
- `acquirePrintGlSlot()` — tối đa 1 map in đồng thời.

## Bộ nhớ

- Trần điểm ảnh: `40e6` (khớp Leaflet `BASE_MAX_PIXELS`).
- Ngân sách: `40e6 · 4 · 1.25` byte (~200 MB) gồm canvas map + ô tạm + bitmap trang + hệ số PDF.
- `checkMemoryBudget`: `proceed` | `downscale` (gợi ý `pixelRatio`) | `refuse` (vượt >2× budget).

## Kiểm thử (Node, không mạng)

```bash
node scripts/print-gl/run.mjs
# hoặc từng file:
node scripts/print-gl/test-layout.mjs
node scripts/print-gl/test-tiling.mjs
node scripts/print-gl/test-budget.mjs
```

Không gắn vào `npm test` / CI trong PR này (theo scope STEP 10).

## Việc cố ý chưa làm

- Nối `#btnPrintA3` / `.print-dock` / `print-preview-on`.
- Hatch TT16 / underlay raster / dual HT|QH (bước UI sau).
- Sửa `printA3.js` prototype hoặc bất kỳ file Leaflet / `modules.mdc` / `whats-new` / `SHELL_V`.

## Tác động chi phí

Không đáng kể: chỉ file tĩnh JS + test Node thuần. Không gọi GCS, GEE, Cloud Run, hay Playwright production. Render in chạy trên máy người dùng (WebGL local) khi UI được nối sau này.
