# Trích mục «4. Giải thích từ ngữ» từ PDF Quy định quản lý QHC (read-only).
# Dùng: python scripts/extract-qhc25-glossary.py <path-to.pdf>
import json
import re
import sys
import unicodedata
from pathlib import Path

try:
    from pypdf import PdfReader
except ImportError:
    sys.stderr.write("Cần pypdf: python -m pip install pypdf\n")
    sys.exit(1)


def nfc(s: str) -> str:
    return unicodedata.normalize("NFC", re.sub(r"\s+", " ", s or "").strip())


def fold_key(s: str) -> str:
    s = nfc(s).lower()
    s = re.sub(r"^khu vực\s+", "", s)
    s = re.sub(r"^đất\s+", "", s)
    s = s.replace(" - ", " ").replace("-", " ")
    s = re.sub(r"[^\w\s]", "", s, flags=re.UNICODE)
    return re.sub(r"\s+", " ", s).strip()


def parse_block(block: str) -> dict[str, str]:
    out: dict[str, str] = {}
    pat = re.compile(
        r"-\s*((?:Khu vực|Khu hỗn hợp|Đất|Giao thông)[^:]{0,240}?)\s*:\s*",
        re.IGNORECASE,
    )
    matches = list(pat.finditer(block))
    for i, m in enumerate(matches):
        title = nfc(m.group(1))
        body_start = m.end()
        body_end = matches[i + 1].start() if i + 1 < len(matches) else len(block)
        body = nfc(block[body_start:body_end])
        body = re.sub(r";\s*\d{1,3}\s*$", "", body).strip()
        body = re.sub(r"\s+\d{1,2}\s*$", "", body).strip()
        key = fold_key(title)
        if key and body:
            out[key] = body
    return out


def parse_glossary(text: str) -> dict[str, str]:
    text = nfc(text)
    start = text.find("các từ ngữ sau đây được hiểu như sau")
    if start < 0:
        start = text.find("Giải thích từ ngữ")
    if start < 0:
        start = 0
    mid = text.find("Đối với khu vực đô thị trung tâm", start)
    end = text.find("PHẦN I:", start)
    if end < 0:
        end = len(text)
    out: dict[str, str] = {}
    if mid > start:
        out.update(parse_block(text[start:mid]))
        out.update(parse_block(text[mid:end]))
    else:
        out.update(parse_block(text[start:end]))
    return out


def main() -> None:
    pdf = Path(sys.argv[1] if len(sys.argv) > 1 else "")
    if not pdf.is_file():
        sys.stderr.write("Thiếu đường dẫn PDF hợp lệ\n")
        sys.exit(1)
    reader = PdfReader(str(pdf))
    text = "\n".join((p.extract_text() or "") for p in reader.pages)
    glossary = parse_glossary(text)
    zones = [
        "Khu vực nghĩa trang và đầu mối hạ tầng kỹ thuật",
        "Khu vực quốc phòng - an ninh",
        "Khu vực phát triển công nghiệp và công nghệ cao",
        "Khu vực công cộng - dịch vụ cấp vùng, cấp tỉnh",
        "Khu vực rừng phòng hộ",
        "Khu vực phát triển đô thị có kiểm soát",
        "Đất hỗn hợp",
        "Khu vực khai thác khoáng sản",
        "Khu vực dân cư nông thôn",
        "Khu vực hoàng thành, di tích, tôn giáo",
        "Khu vực nghiên cứu, đào tạo cấp vùng, cấp tỉnh",
        "Khu vực rừng đặc dụng",
        "Khu vực rừng sản xuất",
        "Khu vực phát triển đô thị",
        "Khu vực bãi bồi, bãi cát",
        "Khu vực dự trữ phát triển",
        "Khu vực phát triển du lịch tập trung",
        "Khu vực nông nghiệp và phát triển nông thôn",
        "Giao thông",
    ]
    aliases = {
        fold_key("Khu vực nghĩa trang và đầu mối hạ tầng kỹ thuật"): [
            fold_key("Khu vực đầu mối hạ tầng kỹ thuật"),
        ],
        fold_key("Khu vực quốc phòng - an ninh"): [fold_key("Khu vực an ninh, quốc phòng")],
        fold_key("Khu vực phát triển công nghiệp và công nghệ cao"): [
            fold_key("Khu vực phát triển khu công nghiệp và công nghệ cao"),
        ],
        fold_key("Khu vực công cộng - dịch vụ cấp vùng, cấp tỉnh"): [
            fold_key("Khu vực công cộng dịch vụ cấp vùng, cấp tỉnh"),
        ],
        fold_key("Khu vực hoàng thành, di tích, tôn giáo"): [
            fold_key("Khu vực Kinh thành, Hoàng thành, di tích"),
        ],
        fold_key("Khu vực rừng sản xuất"): [fold_key("Khu vực rừng sản xuất, nuôi trồng thủy sản")],
        fold_key("Đất hỗn hợp"): [fold_key("Khu hỗn hợp, đất hỗn hợp (đơn vị ở và dịch vụ công cộng đô thị)")],
        fold_key("Khu vực dự trữ phát triển"): [fold_key("Đất dự trữ phát triển")],
    }
    mapped = []
    missing = []
    descs = []
    for z in zones:
        zk = fold_key(z)
        text_desc = glossary.get(zk, "")
        if not text_desc:
            for alt in aliases.get(zk, []):
                text_desc = glossary.get(alt, "")
                if text_desc:
                    break
        descs.append(text_desc)
        if text_desc:
            mapped.append({"zone": z, "pdfTitle": zk, "chars": len(text_desc)})
        else:
            missing.append(z)
    print(
        json.dumps(
            {"glossaryKeys": sorted(glossary.keys()), "mapped": mapped, "missing": missing, "descs": descs},
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()