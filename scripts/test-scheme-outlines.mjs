// Ranh tổng quan: vòng ngoài + gộp bản ghi trùng tên gần nhau chồng bbox.
import assert from 'assert';
import {
  outerOutline,
  outlineHasInteriorParts,
  outlinePartStats,
  nearDuplicateNames,
  dropOverlappingSchemeTwins,
  sanitizeProjectCatalog,
  findSchemeOutlineIssues,
  bboxIou
} from '../public/js/schemeOutlineSanitize.js';

const outer = {
  type: 'Polygon',
  coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]
};
const holeish = {
  type: 'MultiPolygon',
  coordinates: [
    [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
    [[[0.2, 0.2], [0.2, 0.4], [0.4, 0.4], [0.4, 0.2], [0.2, 0.2]]],
    [[[0.5, 0.5], [0.5, 0.7], [0.7, 0.7], [0.7, 0.5], [0.5, 0.5]]]
  ]
};
const island = {
  type: 'MultiPolygon',
  coordinates: [
    [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
    [[[3, 3], [3, 4], [4, 4], [4, 3], [3, 3]]]
  ]
};

assert.equal(outlineHasInteriorParts(outer), false);
assert.equal(outlineHasInteriorParts(holeish), true);
assert.equal(outlinePartStats(outerOutline(holeish)).parts, 1);
assert.equal(outlinePartStats(outerOutline(island)).parts, 2, 'mảnh tách thật giữ MultiPolygon');

assert.equal(nearDuplicateNames(
  'QHCT Khu đô thị sinh thái Thanh Thủy',
  'QHCT Khu đô thị sinh thái Thủy Thanh'
), true);
assert.equal(nearDuplicateNames(
  'QHCT Khu đô thị Phú Mỹ An',
  'QHCT Quy hoạch, chi tiết xây dựng - Khu đô thị Phú Mỹ An'
), true);

const twinCatalog = [
  {
    tenQH: 'QHCT Khu đô thị sinh thái Thanh Thủy',
    slug: 'qhct-khu-do-thi-sinh-thai-thanh-thuy-93bfd064',
    lands: 1210,
    infra: 5,
    boundary: holeish,
    bbox: [0, 0, 1, 1]
  },
  {
    tenQH: 'QHCT Khu đô thị sinh thái Thủy Thanh',
    slug: 'qhct-khu-do-thi-sinh-thai-thuy-thanh-00b303df',
    lands: 169,
    infra: 15,
    boundary: outer,
    bbox: [0, 0, 1, 1]
  },
  {
    tenQH: 'QHCT Khu nhà ở xã hội xã Phong Hiền',
    slug: 'a',
    lands: 200,
    boundary: outer,
    bbox: [10, 10, 11, 11]
  },
  {
    tenQH: 'QHCT Điều chỉnh cục bộ khu nhà ở xã hội xã Phong Hiền',
    slug: 'b',
    lands: 150,
    boundary: outer,
    bbox: [10.01, 10.01, 11.01, 11.01]
  }
];

assert.ok(bboxIou([0, 0, 1, 1], [0, 0, 1, 1]) > 0.99);
const cleaned = sanitizeProjectCatalog(twinCatalog);
assert.equal(cleaned.dropped.length, 1);
// Giữ bản đã là vòng ngoài (1 phần), bỏ MultiPolygon ô phố dù lands lớn hơn.
assert.equal(cleaned.dropped[0].keepSlug, 'qhct-khu-do-thi-sinh-thai-thuy-thanh-00b303df');
assert.equal(cleaned.projects.filter((p) => /Thanh Thủy|Thủy Thanh/.test(p.tenQH)).length, 1);
const keptTwin = cleaned.projects.find((p) => /Thủy Thanh/.test(p.tenQH));
assert.ok(keptTwin, 'giữ tên Thủy Thanh');
assert.equal(outlinePartStats(keptTwin.boundary).parts, 1);
assert.ok((keptTwin.mapAliases || []).some((a) => /Thanh Thủy/.test(String(a))));
assert.equal(cleaned.projects.filter((p) => /Phong Hiền/.test(p.tenQH)).length, 2, 'điều chỉnh cục bộ không gộp');

const issues = findSchemeOutlineIssues(twinCatalog);
assert.ok(issues.interior.some((row) => /Thanh Thủy/.test(row.tenQH)));
assert.ok(issues.uncertain.some((row) => row.adjust));

const onlyDrop = dropOverlappingSchemeTwins([
  { tenQH: 'QHCT A', slug: '1', lands: 10, boundary: outer, bbox: [0, 0, 1, 1] },
  { tenQH: 'QHPK A', slug: '2', lands: 10, boundary: outer, bbox: [0, 0, 1, 1] }
]);
assert.equal(onlyDrop.dropped.length, 0, 'khác cấp không gộp');

console.log('scheme outlines: ok');
