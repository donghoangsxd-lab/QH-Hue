// Lọc Bản đồ phân lô theo slug đồ án (không đọc PMTiles thô).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coreUrl = pathToFileURL(path.join(root, 'public/js/qhctPhanLoCore.js')).href;
const {
  filterPhanLoSchemes,
  qhctPhanLoBySlug,
  qhctPhanLoByName,
  qhctPhanLoForEntry,
  PHANLO_LAYER_KEY,
  PHANLO_LABEL
} = await import(coreUrl);
const { QHCT_PHANLO_TILE_INDEX } = await import(
  pathToFileURL(path.join(root, 'public/js/qhctPhanLoTileIndex.js')).href
);

assert.equal(PHANLO_LAYER_KEY, 'ban-do-phan-lo');
assert.equal(PHANLO_LABEL, 'Bản đồ phân lô');
assert.ok(QHCT_PHANLO_TILE_INDEX.length >= 1);

const sample = QHCT_PHANLO_TILE_INDEX[0];
assert.equal(qhctPhanLoBySlug(sample.slug)?.name, sample.name);
assert.equal(qhctPhanLoByName(sample.name)?.slug, sample.slug);
assert.equal(qhctPhanLoForEntry({ slug: sample.slug, tenQH: 'khác' })?.slug, sample.slug);
assert.equal(qhctPhanLoForEntry({ tenQH: sample.name })?.slug, sample.slug);
assert.equal(qhctPhanLoForEntry({ slug: 'khong-co' }), null);

assert.deepEqual(filterPhanLoSchemes(new Set(), sample.bbox), []);
assert.deepEqual(
  filterPhanLoSchemes(new Set([sample.slug]), sample.bbox).map((s) => s.slug),
  [sample.slug]
);

const other = QHCT_PHANLO_TILE_INDEX.find((s) => s.slug !== sample.slug);
if (other) {
  const far = [180, 80, 181, 81];
  assert.equal(filterPhanLoSchemes(new Set([sample.slug]), far).length, 0);
  assert.equal(filterPhanLoSchemes(new Set([sample.slug, other.slug]), sample.bbox).length, 1);
}

const html = readFileSync(path.join(root, 'public/index.html'), 'utf8');
const baseStart = html.indexOf('id="layerPaneBase"');
const baseEnd = html.indexOf('id="layerPaneEnv"', baseStart);
const base = html.slice(baseStart, baseEnd > 0 ? baseEnd : undefined);
assert.doesNotMatch(base, /chk_qh_phanlo|QH phân lô/);

const layerJs = readFileSync(path.join(root, 'public/js/qhctPhanLoLayer.js'), 'utf8');
assert.match(layerJs, /setQhctPhanLoSlugs/);
assert.match(layerJs, /filterPhanLoSchemes/);
assert.doesNotMatch(layerJs, /chk_qh_phanlo/);

console.log(JSON.stringify({
  ok: true,
  schemes: QHCT_PHANLO_TILE_INDEX.length,
  sample: sample.slug,
  names: QHCT_PHANLO_TILE_INDEX.map((s) => s.name)
}, null, 2));
