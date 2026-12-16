
// Hồi quy: câu «Theo …» của trích xuất quy hoạch QHPK/QHCT dùng tên chính thức đủ chữ (sổ tay SoTayQH),
// không dùng tên rút gọn catalog («QHPK TT phía Nam»). Dong 15/12/2026.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveLotCiteMeta, buildLotCiteText } from '../public/js/lotCiteCore.js';

const sc = JSON.parse(fs.readFileSync(new URL('../public/data/chuyen-nganh/schemes.json', import.meta.url), 'utf8'));
const schemes = Array.isArray(sc) ? sc : sc.schemes;
const st = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const soTay = Array.isArray(st) ? st : st.items;

function citeFor(slug, lotCode, extra = {}) {
  const s = schemes.find((x) => x.slug === slug);
  assert.ok(s, 'scheme ' + slug);
  const meta = resolveLotCiteMeta({
    tenQH: s.name, slug: s.slug, catalogScheme: s.slug, pickLevel: s.level.toLowerCase()
  }, { schemes, soTay });
  return { meta, text: buildLotCiteText({
    pickLevel: s.level.toLowerCase(),
    projectFullName: meta.planFullName,
    agency: meta.agency, coQuan: meta.coQuan, authority: meta.authority,
    decision: meta.decision, decisionDate: meta.decisionDate, dvhc: meta.dvhc,
    lotCode, landUse: 'Đất đào tạo, nghiên cứu', coverage: 50, floors: 9, far: 4.5,
    ...extra
  }) };
}

// NC.B-03 — QHPK TT phía Nam (QĐ 2882/QĐ-UBND ngày 08/11/2024)
const nam = citeFor('qhpk-tt-phia-nam-0f29aa49', 'NC.B-03');
assert.ok(
  nam.text.startsWith('Theo Điều chỉnh quy hoạch phân khu Khu trung tâm phía Nam thành phố Huế đã được'),
  nam.text
);
assert.match(nam.text, /Quyết định số 2882\/QĐ-UBND ngày 08\/11\/2024, khu đất ký hiệu NC\.B-03 có thông tin quy hoạch như sau:/);
assert.match(nam.text, /- Mật độ xây dựng: ≤ 50 %;/);
assert.match(nam.text, /- Tầng cao xây dựng: ≤ 9 tầng;/);
assert.match(nam.text, /- Hệ số sử dụng đất: ≤ 4,5 lần\./);
assert.doesNotMatch(nam.text, /TT phía Nam|Quy hoạch phân khu Điều chỉnh/);

// Các đồ án QHPK/QHCT khác từng bị rút gọn
const expect = {
  'qhpk-tt-phia-dong-26123071': 'Quy hoạch phân khu Khu trung tâm phía Đông',
  'qhpk-tt-phia-tay-8e910b7b': 'Điều chỉnh quy hoạch phân khu Khu trung tâm phía Tây thành phố Huế',
  'qhpk-a-6cfacf24': 'Điều chỉnh quy hoạch phân khu Khu A – Đô thị mới An Vân Dương',
  'qhpk-khu-e-dtm-an-van-duong-2026-bd285cb0': 'Điều chỉnh quy hoạch phân khu Khu E – Đô thị mới An Vân Dương',
  'qhpk-dieu-chinh-kcn-phu-bai-giai-doan-iv-dot-2-07d68e17': 'Điều chỉnh quy hoạch phân khu xây dựng Khu công nghiệp Phú Bài giai đoạn IV – đợt 2'
};
for (const [slug, name] of Object.entries(expect)) {
  const { meta } = citeFor(slug, 'A-01');
  assert.equal(meta.planFullName, name, slug);
}

// Không còn tên rút gọn / tiền tố lặp trong câu chép QHPK/QHCT
const ABBR = /(^|[^\p{L}\p{N}])(TT|KĐT|ĐTM|TĐC|KCN|KDL|CCN|GĐ\s*\d|AVD|XNK)(?=$|[^\p{L}\p{N}])/u;
for (const s of schemes) {
  if (!/^(QHPK|QHCT)$/i.test(s.level || '')) continue;
  const meta = resolveLotCiteMeta({
    tenQH: s.name, slug: s.slug, catalogScheme: s.slug, pickLevel: s.level.toLowerCase()
  }, { schemes, soTay });
  assert.doesNotMatch(meta.planFullName, ABBR, s.slug + ': ' + meta.planFullName);
  assert.doesNotMatch(meta.planFullName, /^Quy hoạch (phân khu|chi tiết)\s+(Quy hoạch|Điều chỉnh cục bộ)/i, s.slug);
  assert.doesNotMatch(meta.planFullName, /phân khu Xây dựng|chi tiết Xây dựng/, s.slug);
}

// Điều chỉnh cục bộ: không lấy tên đồ án gốc, chỉ đảo thứ tự cho tự nhiên
const cucBo = schemes.find((s) => /Điều chỉnh cục bộ khu nhà ở xã hội xã Phong Hiền/i.test(s.name));
if (cucBo) {
  const meta = resolveLotCiteMeta({
    tenQH: cucBo.name, slug: cucBo.slug, catalogScheme: cucBo.slug, pickLevel: 'qhct'
  }, { schemes, soTay });
  assert.match(meta.planFullName, /^Điều chỉnh cục bộ Quy hoạch chi tiết /);
}

// QHC 1/10.000 và 1/25.000 giữ nguyên
const c25 = resolveLotCiteMeta({ tenQH: 'QHC đô thị TT-Huế', slug: 'qhc-hue-2045', pickLevel: 'qhc25' }, { schemes, soTay });
assert.equal(c25.planFullName, 'Quy hoạch chung đô thị Thừa Thiên Huế đến năm 2045, tầm nhìn đến năm 2065');

console.log('test-extract-full-plan-name: ok');
