"""Extract SKU rows from PDF and image uploads (tables + OCR text heuristics)."""

import io
import os
import re
import shutil
from typing import Any

from .inventory_import import (
    MANDATORY_ALIASES,
    _extract_row,
    _map_headers,
    _parse_decimal,
    _parse_int,
    _wrong_row,
)

MAX_EXTRACT_ROWS = 5000


def detect_source_type(filename: str) -> str:
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        return "csv"
    if lower.endswith(".xlsx") or lower.endswith(".xlsm"):
        return "xlsx"
    if lower.endswith(".pdf"):
        return "pdf"
    if lower.endswith((".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp")):
        return "image"
    raise ValueError("Unsupported file type. Use CSV, Excel, PDF, or image (JPG/PNG).")


def is_document_source(source_type: str) -> bool:
    return source_type in ("pdf", "image")


def extract_inventory_rows(filename: str, data: bytes) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    source_type = detect_source_type(filename)
    if source_type == "pdf":
        return _extract_pdf(data)
    if source_type == "image":
        return _extract_image(data)
    raise ValueError(f"Not a document source: {source_type}")


def _extract_pdf(data: bytes) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    import pdfplumber

    meta: dict[str, Any] = {"engine": "pdfplumber", "pages": 0, "tables_found": 0}
    all_rows: list[dict[str, Any]] = []
    text_fallback = []

    with pdfplumber.open(io.BytesIO(data)) as pdf:
        meta["pages"] = len(pdf.pages)
        for page in pdf.pages:
            tables = page.extract_tables() or []
            for table in tables:
                if not table or len(table) < 2:
                    continue
                meta["tables_found"] += 1
                parsed = _parse_table_matrix(table, confidence=0.92)
                all_rows.extend(parsed)
            page_text = page.extract_text() or ""
            if page_text.strip():
                text_fallback.append(page_text)

    if not all_rows and text_fallback:
        meta["fallback"] = "ocr_text"
        combined = "\n".join(text_fallback)
        all_rows = _parse_text_lines(combined, confidence=0.78)

    if not all_rows:
        raise ValueError(
            "Could not read SKU table from PDF. Use a clearer scan or export as CSV/Excel."
        )

    return _finalize_rows(all_rows), meta


def _find_tesseract(pytesseract) -> None:
    """The Windows installer does not add Tesseract to PATH, so look where it puts the program."""
    if shutil.which(pytesseract.pytesseract.tesseract_cmd):
        return
    for folder in (os.environ.get("PROGRAMFILES"), os.environ.get("LOCALAPPDATA")):
        for inner in ("Tesseract-OCR", os.path.join("Programs", "Tesseract-OCR")):
            program = os.path.join(folder or "", inner, "tesseract.exe")
            if folder and os.path.isfile(program):
                pytesseract.pytesseract.tesseract_cmd = program
                return


def _extract_image(data: bytes) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    import pytesseract
    from PIL import Image, ImageOps, UnidentifiedImageError

    _find_tesseract(pytesseract)
    try:
        # Phones save the turn of the photo as a note beside the picture.
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("L")
        # Mode 6 reads a price list line by line. The normal mode reads it column by column.
        text = pytesseract.image_to_string(image, config="--psm 6")
    except pytesseract.TesseractNotFoundError as exc:
        raise ValueError(
            "Photo reading is not set up on this server yet (Tesseract is not installed). "
            "Use Excel, CSV or PDF for now."
        ) from exc
    except UnidentifiedImageError as exc:
        raise ValueError("This photo could not be opened. Use a JPG or PNG photo.") from exc
    except Exception as exc:
        raise ValueError(f"The photo could not be read: {exc}") from exc

    rows = _parse_text_lines(text or "", confidence=0.72)
    if not rows:
        raise ValueError(
            "No SKU rows detected in the image. Use a flat, well-lit photo of a price list."
        )
    meta = {"engine": "tesseract", "char_count": len(text or "")}
    return _finalize_rows(rows), meta


def _parse_table_matrix(table: list[list], confidence: float) -> list[dict[str, Any]]:
    if not table:
        return []
    header_idx = 0
    headers = [_cell_str(c) for c in table[0]]
    header_map = _map_headers(headers)
    if len(header_map) < len(MANDATORY_ALIASES):
        for i, row in enumerate(table[:5]):
            trial = _map_headers([_cell_str(c) for c in row])
            if len(trial) >= 3:
                header_idx = i
                header_map = trial
                headers = [_cell_str(c) for c in row]
                break
    missing = [k for k in MANDATORY_ALIASES if k not in header_map]
    if missing:
        return []

    out = []
    for i, row in enumerate(table[header_idx + 1 :], start=header_idx + 2):
        raw = {}
        for col_i, h in enumerate(headers):
            if not h:
                continue
            val = row[col_i] if col_i < len(row) else None
            raw[h] = val
        if not any(_cell_str(v) for v in raw.values()):
            continue
        try:
            item = _extract_row(raw, header_map, row_number=i)
        except ValueError as exc:
            # Shown in red on the review screen, unless it is only a line of text in the table.
            item = _wrong_row(raw, header_map, i, str(exc))
            if not item["sku"] or not item["name"]:
                continue
        item["confidence"] = confidence
        out.append(item)
    return out


def _parse_text_lines(text: str, confidence: float) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return rows

    header_line_idx = None
    header_map: dict[str, str] = {}
    for i, line in enumerate(lines[:15]):
        parts = _split_line(line)
        if len(parts) < 4:
            continue
        trial_map = _map_headers(parts)
        if len(trial_map) >= 3:
            header_line_idx = i
            header_map = trial_map
            break

    if header_line_idx is not None:
        headers = _split_line(lines[header_line_idx])
        norm_headers = {_normalize_token(h): h for h in headers}
        for line in lines[header_line_idx + 1 :]:
            parts = _split_line(line)
            if len(parts) < 4:
                continue
            raw = {}
            for j, h in enumerate(headers):
                if j < len(parts):
                    raw[h] = parts[j]
            try:
                item = _extract_row(raw, header_map, row_number=len(rows) + 1)
                item["confidence"] = confidence
                rows.append(item)
            except ValueError:
                continue
        if rows:
            return rows

    quantity_first = _quantity_before_price(lines)
    for line in lines:
        parsed = _parse_loose_product_line(line, confidence, quantity_first)
        if parsed:
            rows.append(parsed)
    return rows


def _quantity_before_price(lines: list[str]) -> bool:
    """Does the heading line say Qty before Price?"""
    for line in lines[:15]:
        words = [_normalize_token(word) for word in line.split()]
        price = next((i for i, w in enumerate(words) if w in ("price", "rate", "mrp", "amount")), None)
        # A photo often turns "Qty" into "Oty".
        quantity = next((i for i, w in enumerate(words) if w in ("qty", "oty", "quantity", "stock")), None)
        if price is not None and quantity is not None:
            return quantity < price
    return False


_NUMBER = r"(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?:/-)?"
# Read from the end of the line: a product code and a name can hold numbers too (TEST-01, Battery 12V).
_LOOSE_LINE = re.compile(rf"^(\S+)\s+(.*[^\W\d_].*?)\s+{_NUMBER}\s+{_NUMBER}(?:\s+([^\W\d_]\w*|\d+\s?[a-z]+))?$", re.I)


def _parse_loose_product_line(line: str, confidence: float, quantity_first: bool = False) -> dict[str, Any] | None:
    """SKU, name, price, quantity and unit from a line of plain text, such as a photo of a price list."""
    line = re.sub(r"\s+", " ", line).strip(" .|")
    match = _LOOSE_LINE.match(line)
    if not match:
        return None
    sku, name, price, quantity, unit = match.groups()
    if quantity_first:
        price, quantity = quantity, price
    try:
        price, quantity = _parse_decimal(price), _parse_int(quantity)
    except ValueError:
        return None
    return {
        "sku": sku[:80],
        "name": name[:200],
        "price": price,
        "quantity": quantity,
        "unit": (unit or "piece")[:40],
        "extra_attributes": {"source_line": line[:255]},
        "confidence": max(0.55, confidence - 0.1),
    }


def _split_line(line: str) -> list[str]:
    if "|" in line:
        return [p.strip() for p in line.split("|") if p.strip()]
    if "\t" in line:
        return [p.strip() for p in line.split("\t") if p.strip()]
    if "," in line and line.count(",") >= 3:
        return [p.strip() for p in line.split(",") if p.strip()]
    return [p for p in re.split(r"\s{2,}", line) if p.strip()]


def _cell_str(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _normalize_token(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (value or "").strip().lower()).strip("_")


def _finalize_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep every row with a SKU. The review screen warns about a SKU that comes twice."""
    out = [row for row in rows if row.get("sku")]
    if len(out) > MAX_EXTRACT_ROWS:
        raise ValueError(f"This file has more than {MAX_EXTRACT_ROWS} rows. Use Excel or CSV, or split it.")
    return out
