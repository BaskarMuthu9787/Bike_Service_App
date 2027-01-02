"""Extract SKU rows from PDF and image uploads (tables + OCR text heuristics)."""

import io
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from .inventory_import import (
    MANDATORY_ALIASES,
    _extract_row,
    _map_headers,
    _parse_decimal,
    _parse_int,
    _wrong_row,
)

MAX_EXTRACT_ROWS = 500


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


def _extract_image(data: bytes) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    try:
        import pytesseract
        from PIL import Image
    except ImportError as exc:
        raise ValueError(
            "Image OCR is not available on the server (install pytesseract and Tesseract OCR)."
        ) from exc

    try:
        image = Image.open(io.BytesIO(data))
        text = pytesseract.image_to_string(image)
    except Exception as exc:
        raise ValueError(f"OCR failed: {exc}") from exc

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

    for line in lines:
        parsed = _parse_loose_product_line(line, confidence)
        if parsed:
            rows.append(parsed)
    return rows


def _parse_loose_product_line(line: str, confidence: float) -> dict[str, Any] | None:
    """Best-effort: SKU name price qty unit from unstructured OCR lines."""
    line = re.sub(r"\s+", " ", line).strip()
    if len(line) < 8:
        return None
    price_match = re.search(r"(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)", line, re.I)
    if not price_match:
        return None
    try:
        price = _parse_decimal(price_match.group(1))
    except (ValueError, InvalidOperation):
        return None
    before = line[: price_match.start()].strip()
    after = line[price_match.end() :].strip()
    qty = 0
    unit = "piece"
    qty_match = re.search(r"\b(\d{1,6})\b", after)
    if qty_match:
        qty = _parse_int(qty_match.group(1))
        rest = after[qty_match.end() :].strip()
        if rest:
            unit = rest.split()[0][:40]
    parts = before.split()
    if len(parts) < 2:
        return None
    sku = parts[0][:80]
    name = " ".join(parts[1:])[:200]
    if not sku or not name:
        return None
    return {
        "sku": sku,
        "name": name,
        "price": price,
        "quantity": qty,
        "unit": unit,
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
    seen: dict[str, dict[str, Any]] = {}
    for row in rows:
        sku = row.get("sku")
        if not sku:
            continue
        seen[str(sku)] = row
    out = list(seen.values())
    if len(out) > MAX_EXTRACT_ROWS:
        out = out[:MAX_EXTRACT_ROWS]
    return out
