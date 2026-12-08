# MapLibre data pipeline (bước 2–3)

Chỉ script + tài liệu. Không đổi `public/js/**`, `SHELL_V`, `whats-new`, `index.html`, `AGENTS.md`, `modules.mdc`.

Chi tiết: [`docs/maplibre-data-pipeline.md`](../../docs/maplibre-data-pipeline.md).

## Windows (dry-run)

```bat
node scripts/maplibre-data/dry-run.mjs
```

## Linux (full build)

```bash
node scripts/maplibre-data/fetch-gcs-sources.mjs --chuyen-nganh   # nguồn gốc từ GCS (chỉ đọc)
node scripts/maplibre-data/normalize.mjs --out .cache/maplibre-data/normalized --write-geojson --geom --write-merged-ndjson
bash scripts/maplibre-data/build-merged.sh
node scripts/maplibre-data/convert-big.mjs --out .cache/maplibre-data/step3 --exec
node scripts/maplibre-data/build-glyphs.mjs --font /usr/share/fonts/truetype/roboto/Roboto-Regular.ttf   # cần: npm i fontnik --no-save
node scripts/maplibre-data/generate-manifest.mjs --dir .cache/maplibre-data/out
node scripts/maplibre-data/audit-unmapped.mjs --in .cache/maplibre-data/normalized --out .cache/maplibre-data/unmapped-after-app-resolver.csv
```
