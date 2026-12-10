/**
 * Unit (không trình duyệt): ưu tiên thu_tu_uu_tien, bỏ bi_thay_the, diện tích precompute, multi-pick sticky.
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const pickUrl = pathToFileURL(join(root, 'public/js/maplibre/lots/pick.js')).href;
const areaUrl = pathToFileURL(join(root, 'public/js/maplibre/lots/area.js')).href;
const fullLotUrl = pathToFileURL(join(root, 'public/js/maplibre/lots/fullLot.js')).href;

const {
  pickTopFeature,
  isSupersededHidden,
  featurePickScore,
  lotPickLevel
} = await import(pickUrl);
const { areaM2FromProps, planMetricsFromProps, geometryAreaM2, rawLotIdFromProps } = await import(areaUrl);
const {
  assembleLotGeometry,
  unionLotGeometry,
  enrichLotFeature,
  pickBestLotPieces
} = await import(fullLotUrl);

assert.equal(isSupersededHidden({ properties: { bi_thay_the: true } }), true);
assert.equal(isSupersededHidden({ properties: { bi_thay_the: true } }, { includeSuperseded: true }), false);
assert.equal(isSupersededHidden({ properties: { bi_thay_the: false } }), false);

const low = { id: 1, source: 'plan-a', properties: { thu_tu_uu_tien: 10, i: 1, l: 'O' } };
const high = { id: 2, source: 'plan-b', properties: { thu_tu_uu_tien: 99, i: 2, l: 'DGT' } };
const hidden = { id: 3, source: 'plan-c', properties: { thu_tu_uu_tien: 1000, bi_thay_the: true, i: 3 } };
assert.equal(pickTopFeature([low, high, hidden]).id, 2);
assert.equal(featurePickScore(high) > featurePickScore(low), true);

assert.equal(areaM2FromProps({ dien_tich_m2: 1200 }), 1200);
assert.equal(areaM2FromProps({ area: 500 }), 500);
assert.equal(areaM2FromProps({}), 0);
assert.deepEqual(planMetricsFromProps({ mat_do_xd: 40, tang_cao: 5, he_so_sd: 1.2 }), {
  coverage: 40,
  floors: 5,
  far: 1.2
});

/** Hình vuông ~111.32m cạnh quanh Huế → diện tích > 0. */
const square = {
  type: 'Polygon',
  coordinates: [[
    [107.58, 16.46],
    [107.581, 16.46],
    [107.581, 16.461],
    [107.58, 16.461],
    [107.58, 16.46]
  ]]
};
const squareArea = geometryAreaM2(square);
assert.ok(squareArea > 10000 && squareArea < 15000, `geometryAreaM2 got ${squareArea}`);

const pieceA = {
  type: 'Feature',
  properties: { id: 'qhc_a' },
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [107.58, 16.46],
      [107.5805, 16.46],
      [107.5805, 16.461],
      [107.58, 16.461],
      [107.58, 16.46]
    ]]
  }
};
const pieceB = {
  type: 'Feature',
  properties: { id: 'qhc_a' },
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [107.5805, 16.46],
      [107.581, 16.46],
      [107.581, 16.461],
      [107.5805, 16.461],
      [107.5805, 16.46]
    ]]
  }
};
const assembled = assembleLotGeometry([pieceA, pieceB]);
assert.equal(assembled.type, 'MultiPolygon');
assert.equal(assembled.coordinates.length, 2);

const mockMap = {
  querySourceFeatures(source) {
    assert.equal(source, 'plan-qhc_10000');
    return [pieceA, pieceB];
  }
};
const clipped = {
  id: 'qhc_a',
  source: 'plan-qhc_10000',
  properties: { id: 'qhc_a', loai_dat: 'DGT' },
  geometry: pieceA.geometry
};
const enriched = enrichLotFeature(mockMap, clipped, { sourceLayer: 'lots' });
assert.ok(enriched.properties.dien_tich_m2 > 0, 'enrich ghi dien_tich_m2 khi tile thiếu');
assert.ok(
  geomBigger(enriched.geometry, pieceA.geometry),
  'enrich ghép đủ hai mảnh tile'
);

function geomBigger(full, part) {
  const n = (g) => JSON.stringify(g?.coordinates || '').length;
  return n(full) > n(part);
}
assert.equal(unionLotGeometry(assembled)?.type === 'MultiPolygon'
  || unionLotGeometry(assembled)?.type === 'Polygon', true);

/** Zoom thấp (đủ lô, area lớn) thắng các mảnh cắt zoom cao. */
const fullLowZ = {
  type: 'Feature',
  properties: { id: 'x' },
  geometry: square
};
const clipHiZ = {
  type: 'Feature',
  properties: { id: 'x' },
  geometry: pieceA.geometry
};
const picked = pickBestLotPieces([clipHiZ, fullLowZ, pieceB]);
assert.equal(picked.length, 1);
assert.equal(picked[0].geometry.type, 'Polygon');
assert.deepEqual(picked[0].geometry.coordinates[0][0], square.coordinates[0][0]);

assert.equal(lotPickLevel({ source: 'plan-qhct-x', properties: {} }, []), 'qhct');
assert.equal(lotPickLevel({ properties: { cap: 'qhpk' } }, []), 'qhpk');

/** Multi-pick sticky ≥2 (cùng quy ước Leaflet isLandMultiPick). */
function makePicker() {
  let selected = [];
  let level = null;
  const keyOf = (p) => `${p.pickLevel}|${p.id}`;
  const toggle = (p) => {
    if (level && level !== p.pickLevel) selected = [];
    level = p.pickLevel;
    const key = keyOf(p);
    const i = selected.findIndex((x) => x.key === key);
    if (i >= 0) selected.splice(i, 1);
    else selected.push({ key, p });
    if (!selected.length) level = null;
    return selected.length;
  };
  const sticky = (p) => selected.length >= 2 && level === p.pickLevel;
  return { toggle, sticky, count: () => selected.length };
}

const picker = makePicker();
const lots = [1, 2, 3].map((id) => ({ id, pickLevel: 'qhpk' }));
assert.equal(picker.toggle(lots[0]), 1);
assert.equal(picker.sticky(lots[1]), false);
assert.equal(picker.toggle(lots[1]), 2);
assert.equal(picker.sticky(lots[2]), true);
assert.equal(picker.toggle(lots[2]), 3);
assert.equal(picker.toggle(lots[1]), 2);

/** QHC 1/25.000: thẻ chỉ Diện tích + Phường/xã (parity Leaflet qhcVisionCardHtml). */
{
  const lotPopupUrl = pathToFileURL(join(root, 'public/js/lotPopup.js')).href;
  const { metricCellsHtml } = await import(lotPopupUrl);
  const html = metricCellsHtml([
    { tone: 'area', icon: 'ruler', label: 'Diện tích', value: '12,3 ha' },
    { tone: 'floors', icon: 'map', label: 'Phường, xã', value: 'Phường Phú Xuân' }
  ]);
  assert.match(html, /Diện tích/);
  assert.match(html, /Phường, xã/);
  assert.match(html, /Phường Phú Xuân/);
  assert.equal(/Mật độ XD/.test(html), false);
  assert.equal(/Hệ số sử dụng/.test(html), false);
}


assert.deepEqual(planMetricsFromProps({ MatDoXD: '40', TangCao: '7', HeSoSDD: '2.8' }), {
  coverage: 40,
  floors: 7,
  far: 2.8
});
assert.equal(rawLotIdFromProps({ id: 'qhpk-tt-phia-nam-0f29aa49_YT-108', ma_do_an: 'qhpk-tt-phia-nam-0f29aa49' }), 'YT-108');
assert.equal(rawLotIdFromProps({ id: 'YT.A-01' }), 'YT.A-01');

/** CB-130: chọn lô MapLibre mở brief đồ án (PROJECT_INFO_EVENT) phía trên thẻ lô. */
{
  const { readFileSync } = await import('node:fs');
  const idx = readFileSync(join(root, 'public/js/maplibre/lots/index.js'), 'utf8');
  assert.match(idx, /function openBriefAboveLot/);
  assert.match(idx, /PROJECT_INFO_EVENT/);
  assert.match(idx, /openBriefAboveLot\(projectName\)/);
  const enrichSrc = readFileSync(join(root, 'public/js/maplibre/lots/enrich.js'), 'utf8');
  assert.match(enrichSrc, /level === 'qh756'\) return ''/);
  assert.match(enrichSrc, /level === 'qhc25'\) return QHC2045\.short/);
}

console.log('maplibre-lots unit: OK');
