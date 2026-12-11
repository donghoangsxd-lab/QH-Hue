# QHPK tab stay

Bug: mo truc B o QHPK 1/2000 (link / khoi phuc form) roi ~5–15s tu nhay ve QHC 1/25.000.

## Before (prod)
- `before-t0s.png`: droplist dang QHPK (form restore / chon som)
- `before-t15s.png`: sau catalog ep `setLevel('qhc25')` → QHC 1/25.000
- `before-qhpk-lv-only-*`: `?lv=qhpk` bi bo qua (thieu `ly`) → o QHC25

## After (fix, SHELL_V 20261211q)
- `after-t0s.png` / `after-t15s.png`: deep link QHPK giu nguyen sau 15s
- `after-qhpk-lv-only-*`, `after-qhc10-*`, `after-qhc25-*`, `after-qhct-*`: cac cap mo thang deu o nguyen

## Nguyen nhan
1. `public/js/chuyenNganh.js` ~3264: ep `setLevel('qhc25')` trong `Promise.all` sau catalog
2. `public/js/viewLink.js` `applyLayers`: return som khi thieu `ly` → `?lv=qhpk` vo hieu
3. `public/js/maplibre/boot.js`: `qhpk_2000` visible truoc khi axes ap dung cap mac dinh
