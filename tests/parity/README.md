# tests/parity

Harness parity Leaflet ↔ MapLibre (checklist `docs/maplibre-migration.md` §3).

- `checklist.json` — danh sách ID ổn định
- `runner.mjs` — chạy mọi check theo `?engine=`
- `checks.mjs` — triển khai từng ID
- `lib/` — Playwright loader, đóng Giới thiệu, detect engine

Entry CLI: `node scripts/parity/run-parity.mjs`.
