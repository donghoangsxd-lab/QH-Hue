/**
 * Đối chiếu QC_PRINTED_TO_PDF_PAGE_OFFSET với file quy-che.pdf trên GCS (GET công khai).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { QC_PRINTED_TO_PDF_PAGE_OFFSET, quyChePdfPageFromPrinted } from '../public/js/quyChePdfPages.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const py = `
from pypdf import PdfReader
import urllib.request, tempfile, os, re, json, sys

offset = int(sys.argv[1])
cases = json.loads(sys.argv[2])
url = 'https://storage.googleapis.com/hue-infra-data-us/kien-truc/tp-tp/quy-che.pdf'
path = tempfile.mktemp(suffix='.pdf')
urllib.request.urlretrieve(url, path)
r = PdfReader(path)
fail = 0

def first_line(pp):
    return (r.pages[pp - 1].extract_text() or '').split('\\n')[0].strip()

for item in cases:
    printed, pattern = item[0], item[1]
    pdf = printed + offset
    if pdf > len(r.pages):
        print(f'FAIL printed {printed}: PDF {pdf} vượt số trang')
        fail += 1
        continue
    text = r.pages[pdf - 1].extract_text() or ''
    fl = first_line(pdf)
    has_printed = fl == str(printed) or bool(re.search(rf'(?<!\\\\d){printed}(?!\\\\d)', text))
    has_content = bool(re.search(pattern, text, re.I))
    if not has_content:
        print(f'FAIL printed {printed} -> PDF {pdf}: thiếu nội dung /{pattern}/, first={fl!r}')
        fail += 1
    else:
        num_note = 'có số in' if has_printed else 'số in không trích được (footer)'
        print(f'OK printed {printed} -> PDF {pdf}: first={fl!r}, {num_note}')

os.remove(path)
sys.exit(1 if fail else 0)
`;

const cases = [
  [5, 'Điều 3|Giải thích từ ngữ|Hình 3'],
  [50, 'Nghị định|Luật Kiến trúc|Quy chuẩn'],
  [172, 'PHỤ LỤC 4|Bảng 2|lộ giới']
];

const res = spawnSync(
  process.platform === 'win32' ? 'python' : 'python3',
  ['-c', py, String(QC_PRINTED_TO_PDF_PAGE_OFFSET), JSON.stringify(cases)],
  { cwd: root, encoding: 'utf-8' }
);

if (res.stdout) process.stdout.write(res.stdout);
if (res.stderr) process.stderr.write(res.stderr);

if (res.status !== 0) {
  console.error('test-quy-che-pdf-offset: kiểm tra PDF thất bại');
  process.exit(res.status || 1);
}

if (quyChePdfPageFromPrinted(172) !== 174) {
  console.error('quyChePdfPageFromPrinted(172) phải là 174');
  process.exit(1);
}

console.log('test-quy-che-pdf-offset: OK offset', QC_PRINTED_TO_PDF_PAGE_OFFSET);