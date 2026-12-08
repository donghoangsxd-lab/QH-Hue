# MapLibre STEP 7 — Hạ tầng & phân tích

Module độc lập: `public/js/maplibre/infra/`. **Không** sửa `boot.js` / `style.js` / `planning.js` / `SHELL_V` / `index.html` / `whats-new` / `lots/` / `tools/` / `print/` / `workers/**` trong PR này (song song bước 5/8).

Tham chiếu: `docs/maplibre-migration.md` §1, §2, §5, §11, §12 bước 7, §13; `docs/maplibre-analysis-client.md`; `docs/maplibre-precompute.md`; checklist `infra-radius-iso`, `line-gradient-metrics`.

## API

```js
import { initInfra } from './infra/index.js';

const infra = initInfra(map, {
  manifest,            // data-manifest.maplibre.json (layers + files)
  beforeId: 'slot-tools',
  dataBase: '/data/',  // hoặc fileBase local smoke
  htPoints: [/* {lat,lng,type,approved} */],
  // analysisOpts: { artifactUrls, forceInline: true }
});

infra.setLayerVisible('htktMarkers', true);
infra.setLayerVisible('cn_cap_nuoc', true);   // thiếu manifest → false, không lỗi console
await infra.showRadius([107.5865, 16.4625], 500);           // mét (geo.circle)
await infra.showIsochrone([107.5865, 16.4625], { radiusM: 800 });
infra.showLineGradient([[107.58, 16.46], [107.59, 16.47]]); // lineMetrics: true
infra.clear();
infra.destroy();
```

## Hành vi

| Hạng mục | Cách làm |
|----------|----------|
| Điểm HTXH | GeoJSON `circle` — màu `BUFFER_COLORS` / TT16; FALSE → `#f87171` nét đứt ý nghĩa |
| Chung cư / đầu tư | `apartment` circle (PIN apartmentLayer); invest fill `#fbbf24` |
| Vòng bán kính | `geo.circle` / `bufferCircle` **mét** — âm bản Leaflet `addNegativeRing` (ngoài `SEL_NAVY@0.5`, trong `@0.84`, viền `#7dd3fc` nét đứt); không `circle-radius` pixel |
| Đẳng thời | `createAnalysisClient().isochrone` (artifact hoặc Dijkstra+edge); thiếu → vòng chim bay `#38bdf8` (parity Leaflet fallback), **không** OSRM/GEE |
| line-gradient | Source `infra-flow` với `lineMetrics: true` + paint `line-gradient` |
| Lưới phủ / ngập | `coverage` / `floodBins` từ artifact STEP 4 |
| Thứ tự lớp | `beforeId: 'slot-tools'` — trên lớp quy hoạch (`slot-admin`), dưới tools |
| Tô thửa | GeoJSON fill/line (hook densify STEP 6 `onBuildup`) |
| Chuyên ngành | PMTiles `cn_*` từ manifest; thiếu khóa/`probe` fail → `disabled`, tắt êm |
| WebGL | Chỉ dùng map đã có — không `new maplibregl.Map` |

## Wire vào boot (sau khi bước 5 merge)

Thêm khoảng 3–5 dòng trong `public/js/maplibre/boot.js` (sau `map` `load` + lớp quy hoạch):

```js
const { initInfra } = await import('./infra/index.js');
const infraApi = initInfra(map, {
  manifest: window.__maplibreManifest || null,
  beforeId: 'slot-tools'
});
protoState.infraApi = infraApi;
window.__maplibreInfra = infraApi;
```

Smoke gắn bằng **import động** trên `?engine=maplibre` (không đụng boot).

## Kiểm thử

```bash
node scripts/maplibre-infra/unit.mjs
node scripts/maplibre-infra/smoke.mjs
# Soak 5 phút (heap đầu/cuối): SOAK_MS=300000 node scripts/maplibre-infra/soak.mjs
```

Ảnh: `docs/screenshots/maplibre-step7/` — đóng Giới thiệu; tắt lớp quy hoạch khi chụp; **ba ảnh phân biệt**:
`ht-points-radius.png`, `isochrone-line-gradient.png`, `coverage-flow.png` (smoke kiểm hash khác nhau + `queryRenderedFeatures > 0`).

## File

```
public/js/maplibre/infra/
  index.js       # initInfra
  constants.js   # màu TT16 / Leaflet
  manifest.js    # resolve URL, soft-fail
  layers.js      # sources + layers
scripts/maplibre-infra/
  unit.mjs
  smoke.mjs
  soak.mjs
docs/maplibre-infra.md
```

## Việc cố ý chưa làm / Backlog

- Nối panel trục C/D/F đầy đủ (bước 11).
- Icon SVG giọt nước HTKT / TT16 pictogram như `htktMarkers` (hiện dùng circle + màu ngành).
- Heatmap GEE runtime / Overpass roads / OSRM 16-ray — **không** port; chỉ artifact.
- Sửa `boot.js` / `modules.mdc` / `whats-new` (file chung — một agent).
- Analysis Worker thiếu API nào → ghi backlog, không sửa `public/js/workers/**` trong PR này.

## Tác động chi phí

Không đáng kể: JS tĩnh + Worker trình duyệt + artifact/fixture local + smoke. Không GCS Class A, không Cloud Run, không GEE/Overpass/OSRM lúc chạy, không Playwright production.
