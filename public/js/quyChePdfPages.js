/** Hai trang Quyết định kèm đầu file PDF — số trang in cộng thêm để ra chỉ số #page= của viewer. */
export const QC_PRINTED_TO_PDF_PAGE_OFFSET = 2;

export const QUYCHE_PDF_URL = '/gcs/kien-truc/tp-tp/quy-che.pdf';

export function quyChePdfPageFromPrinted(printed) {
  const n = typeof printed === 'number'
    ? printed
    : parseInt(String(printed).match(/\d+/)?.[0] || '0', 10);
  return n > 0 ? n + QC_PRINTED_TO_PDF_PAGE_OFFSET : 0;
}

export function quyChePdfHrefFromPrinted(printed) {
  const page = quyChePdfPageFromPrinted(printed);
  return page > 0 ? `${QUYCHE_PDF_URL}#page=${page}` : QUYCHE_PDF_URL;
}