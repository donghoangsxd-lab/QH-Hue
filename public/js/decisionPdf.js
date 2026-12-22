// Đọc lớp chữ PDF quyết định trên trình duyệt. Không gửi file lên máy chủ để nhận dạng.
import { parseDecisionText } from './decisionPdfCore.js';

const PDFJS_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

let pdfjsPromise = null;

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS_SRC;
    s.onload = () => {
      if (!window.pdfjsLib) {
        reject(new Error('Không nạp được bộ đọc PDF'));
        return;
      }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      resolve(window.pdfjsLib);
    };
    s.onerror = () => reject(new Error('Không nạp được bộ đọc PDF'));
    document.head.appendChild(s);
  });
  return pdfjsPromise;
}

/** Đọc tối đa 2 trang đầu. Trả gợi ý số, ngày, cơ quan, tóm tắt. */
export async function readDecisionPdf(file) {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, disableFontFace: true }).promise;
  const pages = Math.min(doc.numPages || 1, 2);
  let text = '';
  for (let i = 1; i <= pages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += `${(content.items || []).map((it) => it.str || '').join(' ')}\n`;
  }
  try { await doc.destroy(); } catch { /* đã đọc xong */ }
  return parseDecisionText(text);
}
