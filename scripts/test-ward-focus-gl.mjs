/**
 * MapLibre tô ranh phường (ô tìm nhanh): GeoJSON đầy đủ, cùng WARD_FOCUS_STYLE, không glow.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const focusGl = read('../public/js/maplibre/wardFocusGl.js');
const engine = read('../public/js/mapEngine.js');
const quick = read('../public/js/quickSearch.js');
const ui = read('../docs/ui-spec.md');

assert.match(focusGl, /WARD_FOCUS_SRC\s*=\s*'ward-focus'/);
assert.match(focusGl, /WARD_FOCUS_FILL\s*=\s*'ward-focus-fill'/);
assert.match(focusGl, /WARD_FOCUS_LINE\s*=\s*'ward-focus-line'/);
assert.match(focusGl, /WARD_FOCUS_STYLE/);
assert.match(focusGl, /#ff1f1f|fillColor/);
assert.match(focusGl, /slot-labels|ANCHOR\.labels/);
assert.match(focusGl, /export function setWardFocusGl/);
assert.match(focusGl, /export function clearWardFocusGl/);
assert.match(focusGl, /wireWardFocusMapClear/);
assert.doesNotMatch(focusGl, /halo|blur|glow/i);

assert.match(engine, /maplibre\/wardFocusGl\.js/);
assert.match(engine, /setWardFocusGl/);
assert.match(engine, /clearWardFocusGl/);

// Ô tìm: không nhảy trục A / ĐVHC khi chọn phường.
assert.match(quick, /openWardResult|kind === 'ward'/);
assert.doesNotMatch(quick, /goAxis\('hanhchinh'\)/);
assert.doesNotMatch(quick, /ensureAdminTab\('dvhc'\)/);
assert.doesNotMatch(quick, /selectAdminWard/);
assert.doesNotMatch(quick, /openAdminInfoCard/);
assert.match(quick, /highlightWardBoundary/);
assert.match(quick, /clearSearchWardHighlight|clearWardHighlight/);

assert.match(ui, /giữ nguyên trục/);
assert.match(ui, /không nhảy sang A/);

console.log('test-ward-focus-gl ok');
