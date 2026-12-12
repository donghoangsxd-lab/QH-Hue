"""Script tạo bảng alias tileSlug -> schemeSlug bằng khớp mờ + thủ công.
Chạy: python scripts/build-lot-alias-map.py
Ghi: public/js/lotSchemeAliasMap.js
"""
import json
import re
import unicodedata
import sys
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def fold(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    s = re.sub('[\u0300-\u036f]', '', s)
    return re.sub(r'\s+', ' ', s.lower().replace('\u0111', 'd').replace('\u0110', 'd')).strip()

def normalize_name(n):
    n = fold(n)
    n = re.sub(r'\(20\d\d\)', '', n)
    n = re.sub(r'\(dinh huong thanh lap phuong\)', '', n)
    n = re.sub(r'\bkhu vuc\b', '', n)
    n = re.sub(r'\bquy hoach phan khu\b', '', n)
    n = re.sub(r'\btt\b', 'trung tam', n)
    n = re.sub(r'\bkdl\b', 'khu du lich', n)
    n = re.sub(r'\bkcn\b', 'khu cong nghiep', n)
    n = re.sub(r'[-_]+', ' ', n)
    n = re.sub(r'\s+', ' ', n)
    return n.strip()

def parse_tile_index(path):
    with open(path, 'r', encoding='utf-8') as f:
        content = f.read()
    m = re.search(r'\[.*\]', content, re.DOTALL)
    if m:
        return json.loads(m.group(0))
    return []

with open(os.path.join(ROOT, 'public/data/chuyen-nganh/schemes.json'), 'r', encoding='utf-8') as f:
    d = json.load(f)
scheme_rows = d['schemes']

qhpk_tiles = parse_tile_index(os.path.join(ROOT, 'public/js/qhpkTileIndex.js'))
qhct_tiles = parse_tile_index(os.path.join(ROOT, 'public/js/qhctTileIndex.js'))
all_tiles = qhpk_tiles + qhct_tiles
print(f'{len(qhpk_tiles)} QHPK + {len(qhct_tiles)} QHCT = {len(all_tiles)} total tiles', file=sys.stderr)

# --- Alias thủ công (tileSlug -> schemeSlug) đã xác minh ---
MANUAL_ALIAS = {
    # Nhóm "xây dựng + khu phi thue quan"
    'qhpk-xay-dung-khu-phi-thue-quan-chan-may-25bb6d8d': 'qhpk-khu-phi-thue-quan-chan-may-86cf54e6',
    # Tile pilot SG-CM = cùng đồ án Sài Gòn - Chân Mây (xác nhận nội bộ)
    'qhpk-khu-phi-thue-quan-sg-cm-489d181a': 'qhpk-khu-phi-thue-quan-chan-may-86cf54e6',
    # Nhóm "xây dựng + phía Nam Lăng Cô"
    'qhpk-xay-dung-khu-phia-nam-truc-trung-tam-khu-di-lich-lang-c-41f07169':
        'qhpk-khu-phia-nam-truc-trung-tam-khu-di-lich-lang-co-bdd788e3',
    # Nhóm "xây dựng + trung tâm tiếp vận"
    'qhpk-xay-dung-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-ad90e300':
        'qhpk-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-dich-vu-d-1813547b',
    # Nhóm "xây dựng + KCN số 02-03"
    'qhpk-xay-dung-khu-cong-nghiep-so-02-03-tai-khu-kinh-te-chan-819fb047':
        'qhpk-khu-cong-nghiep-so-02-03-tai-khu-kinh-te-chan-may-lang-ad384d67',
    # Nhóm "xây dựng + La Vân"
    'qhpk-xay-dung-khu-du-lich-nghi-duong-va-san-gon-la-van-6cc0463a':
        'qhpk-khu-du-lich-nghi-duong-va-san-gon-la-van-055fac54',
    # Nhóm "xây dựng + Lộc Bình" (cùng tên nhưng hash khác)
    'qhpk-xay-dung-khu-du-lich-nghi-duong-thuong-mai-dich-vu-vui-df29592a':
        'qhpk-xay-dung-khu-du-lich-nghi-duong-thuong-mai-dich-vu-vui-08dff2d3',
    # Nhóm "xây dựng + KCN Hương Lâm"
    'qhpk-xay-dung-khu-cong-nghiep-huong-lam-khu-kinh-te-cua-khau-cdbfaf10':
        'qhpk-khu-cong-nghiep-huong-lam-khu-kinh-te-cua-khau-a-dot-xa-197be5c8',
    # Nhóm "xây dựng + KDL Phú Diên"
    'qhpk-xay-dung-khu-dich-vu-du-lich-phu-dien-4d7f0d27':
        'qhpk-khu-dich-vu-du-lich-phu-dien-c0f059c7',
    # Nhóm "xây dựng + Cảnh Dương"
    'qhpk-xay-dung-khu-do-thi-du-lich-sinh-thai-bien-canh-duong-d44ba039':
        'qhpk-khu-do-thi-du-lich-sinh-thai-bien-canh-duong-19ffb613',
    # Nhóm "xây dựng + Sân gôn Kim Long"
    'qhpk-xay-dung-khu-du-lich-san-gon-phuong-kim-long-va-xa-binh-99fa8e90':
        'qhpk-khu-du-lich-san-gon-phuong-kim-long-va-xa-binh-dien-31db0c10',
    # Nhóm "xây dựng + các điểm du lịch phân tán"
    'qhpk-xay-dung-cac-diem-du-lich-phan-tan-thuoc-khu-kinh-te-ch-cdf3cf9c':
        'qhpk-cac-diem-du-lich-phan-tan-thuoc-khu-kinh-te-chan-may-la-02646094',
    # QHCT Bãi Chuối (tile dùng level QHPK nhưng scheme là QHCT)
    'qhct-xay-dung-khu-du-lich-sinh-thai-bai-chuoi-9595d752':
        'qhct-khu-du-lich-sinh-thai-bai-chuoi-8eac5e9e',
    # Nhóm "xây dựng + sân golf Phong Phú"
    'qhpk-xay-dung-khu-du-lich-nghi-duong-ket-hop-san-gon-va-cac-2832f3fc':
        'qhpk-khu-du-lich-nghi-duong-ket-hop-san-gon-va-cac-dich-vu-p-2f595373',
    # QHP-1 (phía Bắc Lăng Cô)
    'qhp-1-557fea01':
        'qhpk-khu-vuc-phia-bac-truc-trung-tam-lang-co-den-khu-vuc-nui-0eb3a44c',
    # Điều chỉnh Cảng Chân Mây
    'qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f':
        'qhpk-cang-chan-may-xa-chan-may-lang-co-c8ee30a0',
}

alias_map = dict(MANUAL_ALIAS)
no_match = []

for t in all_tiles:
    tslug = t['slug']
    tname = t['name']

    if tslug in alias_map:
        continue

    # 1. exact slug match — no alias needed
    hit = next((r for r in scheme_rows if r['slug'] == tslug), None)
    if hit:
        continue

    # 2. exact name match (folded)
    hit = next((r for r in scheme_rows if fold(r.get('name', '')) == fold(tname)), None)
    if hit:
        alias_map[tslug] = hit['slug']
        continue

    # 3. fuzzy match
    tn = normalize_name(tname)
    best = None
    for r in scheme_rows:
        rn = normalize_name(r.get('name', ''))
        if rn == tn:
            best = r
            break

    if best:
        alias_map[tslug] = best['slug']
        print(f'AUTO FUZZY  {tslug[:50]}', file=sys.stderr)
        print(f'    -> {best["slug"][:50]} | {best["name"][:50]}', file=sys.stderr)
    else:
        no_match.append({'tileSlug': tslug, 'tileName': tname})

print(f'\n{len(alias_map)} aliases total', file=sys.stderr)
print(f'{len(no_match)} truly unmatched (no decision available):', file=sys.stderr)
for u in no_match:
    print(f'  {u["tileSlug"][:60]} | {u["tileName"][:60]}', file=sys.stderr)

# Output JS
out_lines = [
    '// Sinh bởi scripts/build-lot-alias-map.py. Không sửa tay.',
    '// tileSlug -> schemeSlug trong schemes.json (khớp mờ: bỏ (20xx), Khu vực, TT->Trung tâm, định hướng...).',
    'export const LOT_SCHEME_ALIAS = /** @type {Record<string,string>} */ ({',
]
for k, v in sorted(alias_map.items()):
    out_lines.append(f"  '{k}': '{v}',")
out_lines.append('});')

out_path = os.path.join(ROOT, 'public/js/lotSchemeAliasMap.js')
with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
    f.write('\n'.join(out_lines) + '\n')
print(f'Wrote {out_path}', file=sys.stderr)

# Print summary for report
print('\nSummary for report:')
print(f'  Total tiles: {len(all_tiles)}')
print(f'  Aliases found: {len(alias_map)}')
print(f'  Exact matches (no alias needed): {len(all_tiles) - len(alias_map) - len(no_match)}')
print(f'  Truly unmatched: {len(no_match)}')
