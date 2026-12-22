
// ĐCCB MapLibre: lô mới bên trong ranh điều chỉnh cục bộ phải được tô ở mọi mức zoom.
// Lỗi cũ: fillOpacity = 0,8 × slider; MapLibre mặc định slider 0 → lô mới trong suốt, z < 16 (chưa có hoa văn) chỉ còn viền.
import assert from 'node:assert/strict';
// setLotOpacity phát CustomEvent trên window
globalThis.window = globalThis.window || { dispatchEvent() {} };
globalThis.CustomEvent = globalThis.CustomEvent || class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
import fs from 'node:fs';
const { adjustLotFillOpacity } = await import('../public/js/maplibre/adjustGl.js');
const { setLotOpacity, LOT_FILL_FULL, LOT_SLIDER_DEFAULT } = await import('../public/js/tt16Symbols.js');
const { lotFillOpacity, lotWhitePatternOpacity } = await import('../public/js/maplibre/symbology.js');

// MapLibre mặc định slider 0 (nền hoa văn trong suốt)
setLotOpacity(0);
assert.equal(adjustLotFillOpacity('', 0), LOT_FILL_FULL * LOT_SLIDER_DEFAULT, 'z < 16: slider 0 vẫn tô đặc mức mặc định như lớp solid');
assert.ok(adjustLotFillOpacity('', 0) > 0, 'z < 16: nền lô mới không trong suốt');
assert.equal(adjustLotFillOpacity('', 0), lotFillOpacity(), 'z < 16: cùng độ mờ với lô quy hoạch');
assert.equal(adjustLotFillOpacity('O-NO', 0), 0, 'z ≥ 16 có hoa văn: nền trong suốt mặc định, chỉ nét hoa văn');
assert.equal(adjustLotFillOpacity('O-NO', 0), lotWhitePatternOpacity());

// Kéo slider lên: nền hoa văn trắng dần, tô đặc theo slider
setLotOpacity(0.5);
assert.equal(adjustLotFillOpacity('O-NO', 0.4), 0.5, 'slider 50%: nền trắng 50% dưới hoa văn');
assert.equal(adjustLotFillOpacity('', 0.4), 0.4, 'slider > 0: giữ độ mờ style (0,8 × slider)');
setLotOpacity(1);
assert.equal(adjustLotFillOpacity('O-NO', 0.8), 1, 'slider 100%: nền trắng đặc');
assert.equal(adjustLotFillOpacity('', 0.8), 0.8);

// Nối dây: có pattern → paint.fillOpacity (lotWhitePatternOpacity); không pattern → adjustLotFillOpacity.
// Không lấy thẳng style.fillOpacity (tránh nền trong suốt / đen khi thiếu sprite).
const gl = fs.readFileSync(new URL('../public/js/maplibre/adjustGl.js', import.meta.url), 'utf8');
assert.match(gl, /resolveAdjustLotPaint/);
assert.equal((gl.match(/adjustLotFillOpacity\(pattern, style\.fillOpacity \?\? paint\.fillOpacity\)/g) || []).length, 2);
assert.doesNotMatch(gl, /fillOpacity: style\.fillOpacity != null/);
assert.match(gl, /registerTt16Images/);
// Lớp hoa văn lô mới vẫn bật từ TT16_PATTERN_ZOOM, không bị ẩn
assert.match(gl, /id: ITEMS\.pat,[\s\S]*?minzoom: TT16_PATTERN_ZOOM/);
assert.doesNotMatch(gl, /visibility:\s*['"]none['"]/);
console.log('test-dccb-fill-opacity: ok');
