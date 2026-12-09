import fs from 'node:fs';
import {
  tt16PatternAuditMarkdown,
  buildTt16PatternAudit,
  PATTERN_PIXEL_RATIO,
  WHITE_LAYER_COLOR
} from '../public/js/maplibre/tt16PatternsGl.js';

const rows = buildTt16PatternAudit();
const table = tt16PatternAuditMarkdown(rows);
const md = `# MapLibre — hoa văn TT16 trục B

Đối chiếu từng loại đất có hoa văn với mẫu Thông tư 16/QHPK và pipeline Leaflet (\`hatchTileCanvas\` / \`TILES\` trong \`tt16Symbols.js\`). Không đoán màu hay hướng ngoài nguồn đó.

## Quy ước hiển thị (MapLibre)

| Mục | Giá trị |
|-----|---------|
| Engine | \`?engine=maplibre\` (Leaflet vẫn mặc định) |
| Module | \`public/js/maplibre/tt16PatternsGl.js\` (hook mỏng \`tt16Images.js\` → \`planning.js\`) |
| Zoom hoa văn | ≥ \`TT16_PATTERN_ZOOM\` (16) — dưới đó tô đặc màu ký hiệu |
| Nền lô có pattern | Trắng (\`tt16FillColor\` → \`#ffffff\`); lớp GL \`*-white\` dùng \`${WHITE_LAYER_COLOR}\` (pure \`#ffffff\` fill-color không hiện trên sat WebGL) |
| Nét | Đúng màu TT16 (\`tt16HatchColor\` / ACI); opacity nét = 1; không halo, không làm đậm/nhạt |
| Opacity 100% | Slider → nền trắng opacity 1 (không giới hạn \`LOT_FILL_FULL\` trên lớp white); nét hòa vào nền trắng |
| Sprite | \`fill-pattern\` + \`addImage\` **pixelRatio ${PATTERN_PIXEL_RATIO}**; ô lặp liền mạch từ cùng \`hatchTileCanvas\` |
| Hướng | Giữ nguyên ô TILES — **không xoay thêm**. Đất hỗn hợp \`C_HH\` / \`O-HH\` = nét **dọc** (transpose trong TILES vì bản trích PDF Mục 02 từng bị ngang) |
| Giao thông | Không gắn pattern (\`GT\` / \`C-GTDT\` / …) — giống Leaflet |

## Bảng đối chiếu

Nguồn hướng: đo nét trong ô \`TILES\` (\`patternDominantAxis\`). Cột «kỳ vọng» chỉ khi có trong \`TT16_PATTERN_AXIS\` (đã đối chiếu Phụ lục).

${table}

**Tổng:** ${rows.length} loại · đạt ${rows.filter((r) => r.ok).length} · lệch ${rows.filter((r) => !r.ok).length}.

## Ảnh kiểm chứng

Cùng khung Leaflet ↔ MapLibre, đóng Giới thiệu, opacity 100%, tắt GBA/3D:

- \`docs/screenshots/maplibre-tt16/\` — \`pair-*-z17.png\` / crop; \`proof-white-ono-gap.png\`
- Script: \`node artifacts/shot-maplibre-tt16-pattern.mjs http://127.0.0.1:8792\`
- Soak: \`node artifacts/soak-maplibre-tt16.mjs\` — heap phút 2→5 ≤ ~20%
- Unit: \`node scripts/test-maplibre-tt16-patterns.mjs\`

## Kiểm thử

- Parity: \`node scripts/parity/run-parity.mjs --base=http://127.0.0.1:8792 --engines=maplibre --require-engine\`
- Outlines: \`npm run test:qhc-outlines\`
`;

fs.writeFileSync(new URL('../docs/maplibre-tt16-patterns.md', import.meta.url), md);
console.log('wrote docs/maplibre-tt16-patterns.md', rows.length);
