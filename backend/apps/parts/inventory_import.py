"""Parse CSV / Excel shop inventory uploads and upsert ShopInventoryItem rows."""

import csv
import io
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from django.db import transaction

from .inventory_stock_sync import push_item_to_stock
from .models import PartShop, ShopInventoryImport, ShopInventoryItem

MANDATORY_ALIASES = {
    "sku": ("sku", "item_sku", "product_sku", "code", "part_code", "item_code"),
    "name": ("name", "product_name", "item_name", "description", "part_name", "title"),
    "price": ("price", "unit_price", "selling_price", "mrp", "rate"),
    "quantity": ("quantity", "stock", "qty", "stock_qty", "stock_quantity", "on_hand"),
    "unit": (
        "unit",
        "uom",
        "stock_keeping_unit",
        "sku_unit",
        "measure",
        "pack_size",
    ),
}


def _normalize_header(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (value or "").strip().lower()).strip("_")


def _map_headers(fieldnames: list[str]) -> dict[str, str]:
    normalized = {_normalize_header(h): h for h in fieldnames if h}
    mapping: dict[str, str] = {}
    for canonical, aliases in MANDATORY_ALIASES.items():
        for alias in aliases:
            if alias in normalized:
                mapping[canonical] = normalized[alias]
                break
    return mapping


def _parse_decimal(value: Any) -> Decimal:
    if value is None or str(value).strip() == "":
        raise ValueError("price is missing")
    text = re.sub(r"(?i)rs\.?|inr|₹|/-|,|\s", "", str(value))
    try:
        price = Decimal(text)
    except InvalidOperation:
        raise ValueError(f'price "{value}" is not a number') from None
    if not price.is_finite() or price < 0 or price >= Decimal("100000000"):
        raise ValueError(f'price "{value}" is not correct')
    return price.quantize(Decimal("0.01"))


def _parse_int(value: Any) -> int:
    if value is None or str(value).strip() == "":
        raise ValueError("quantity is missing")
    try:
        number = Decimal(str(value).strip().replace(",", ""))
    except InvalidOperation:
        raise ValueError(f'quantity "{value}" is not a number') from None
    if not number.is_finite() or number != number.to_integral_value() or not 0 <= number <= 2_000_000_000:
        raise ValueError(f'quantity "{value}" must be a whole number, 0 or more')
    return int(number)


def _text(value: Any) -> str:
    """Excel gives the code 1001 as 1001.0, and a PDF table breaks long names over two lines."""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return "" if value is None else " ".join(str(value).split())


def _wrong_row(raw: dict, header_map: dict[str, str], row_number: int, error: str) -> dict[str, Any]:
    """Kept with its own values, so the owner can correct it on the review screen."""
    row = {key: _text(raw.get(header_map[key])) for key in MANDATORY_ALIASES}
    return {**row, "extra_attributes": {}, "row_number": row_number, "error": error}


def rows_from_csv_bytes(data: bytes) -> list[dict[str, Any]]:
    text = data.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV has no header row")
    header_map = _map_headers(list(reader.fieldnames))
    missing = [k for k in MANDATORY_ALIASES if k not in header_map]
    if missing:
        raise ValueError(f"Missing required columns: {', '.join(missing)}")

    rows: list[dict[str, Any]] = []
    for i, raw in enumerate(reader, start=2):
        if not any(str(v).strip() for v in raw.values() if v is not None):
            continue
        try:
            rows.append({**_extract_row(raw, header_map, row_number=i), "row_number": i})
        except ValueError as exc:
            rows.append(_wrong_row(raw, header_map, i, str(exc)))
    return rows


def rows_from_excel_bytes(data: bytes) -> list[dict[str, Any]]:
    from openpyxl import load_workbook

    wb = load_workbook(filename=io.BytesIO(data), read_only=True, data_only=True)
    ws = wb.active
    iterator = ws.iter_rows(values_only=True)
    try:
        header_row = next(iterator)
    except StopIteration:
        raise ValueError("Excel sheet is empty")
    fieldnames = [str(c or "").strip() for c in header_row]
    header_map = _map_headers(fieldnames)
    missing = [k for k in MANDATORY_ALIASES if k not in header_map]
    if missing:
        raise ValueError(f"Missing required columns: {', '.join(missing)}")

    rows: list[dict[str, Any]] = []
    for i, cells in enumerate(iterator, start=2):
        raw = {fieldnames[idx]: cells[idx] if idx < len(cells) else None for idx in range(len(fieldnames))}
        if not any(v is not None and str(v).strip() for v in raw.values()):
            continue
        try:
            rows.append({**_extract_row(raw, header_map, row_number=i), "row_number": i})
        except ValueError as exc:
            rows.append(_wrong_row(raw, header_map, i, str(exc)))
    return rows


def _check_values(sku: str, name: str, price: Any, quantity: Any, unit: str) -> tuple[Decimal, int]:
    """One message with everything that is wrong in the row."""
    problems = [f"{label} is missing" for label, value in (("SKU", sku), ("name", name), ("unit", unit)) if not value]
    values: list[Any] = []
    for parse, value in ((_parse_decimal, price), (_parse_int, quantity)):
        try:
            values.append(parse(value))
        except ValueError as exc:
            problems.append(str(exc))
    if problems:
        text = ", ".join(problems)
        raise ValueError(text[0].upper() + text[1:])
    return values[0], values[1]


def _extract_row(raw: dict, header_map: dict[str, str], row_number: int) -> dict[str, Any]:
    def cell(key: str):
        return raw.get(header_map[key])

    sku, name, unit = _text(cell("sku")), _text(cell("name")), _text(cell("unit"))
    price, quantity = _check_values(sku, name, cell("price"), cell("quantity"), unit)

    extra: dict[str, Any] = {}
    mapped_cols = set(header_map.values())
    for col, val in raw.items():
        if col in mapped_cols or val is None or str(val).strip() == "":
            continue
        extra[col] = val if not hasattr(val, "isoformat") else val.isoformat()

    return {
        "sku": sku[:80],
        "name": name[:200],
        "price": price,
        "quantity": quantity,
        "unit": unit[:40],
        "extra_attributes": extra,
    }


def rows_to_json_storage(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    stored = []
    for row in rows:
        item = {
            "sku": row["sku"],
            "name": row["name"],
            "price": str(row["price"]),
            "quantity": row["quantity"],
            "unit": row["unit"],
            "extra_attributes": row.get("extra_attributes") or {},
        }
        for key in ("error", "row_number"):
            if row.get(key):
                item[key] = row[key]
        if row.get("confidence") is not None:
            item["confidence"] = float(row["confidence"])
        stored.append(item)
    return stored


def check_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Check the rows sent from the review screen. A wrong row gets an "error" and stops nothing."""
    out = []
    for idx, raw in enumerate(rows, start=1):
        sku, name, unit = _text(raw.get("sku")), _text(raw.get("name")), _text(raw.get("unit"))
        extra = raw.get("extra_attributes")
        row = {
            "sku": sku[:80],
            "name": name[:200],
            "price": raw.get("price"),
            "quantity": raw.get("quantity"),
            "unit": unit[:40],
            "extra_attributes": extra if isinstance(extra, dict) else {},
            "row_number": raw.get("row_number") or idx,
        }
        try:
            row["price"], row["quantity"] = _check_values(sku, name, raw.get("price"), raw.get("quantity"), unit)
        except ValueError as exc:
            row["error"] = str(exc)
        out.append(row)
    return out


def parse_upload_file(filename: str, data: bytes) -> list[dict[str, Any]]:
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        return rows_from_csv_bytes(data)
    if lower.endswith(".xlsx") or lower.endswith(".xlsm"):
        return rows_from_excel_bytes(data)
    raise ValueError("Supported formats: .csv, .xlsx")


def upsert_shop_inventory_item(
    shop: PartShop,
    row: dict[str, Any],
    user,
    add_to_stock: bool = False,
) -> tuple[ShopInventoryItem, bool]:
    """Create or update one SKU line and its stock. The quantity replaces the old one, or adds to it."""
    extra = row.get("extra_attributes") or {}
    item, created = ShopInventoryItem.objects.get_or_create(
        shop=shop,
        sku=row["sku"],
        defaults={
            "name": row["name"],
            "price": row["price"],
            "quantity": row["quantity"],
            "unit": row["unit"],
            "extra_attributes": extra,
            "created_by": user,
            "updated_by": user,
        },
    )
    if not created:
        item.name = row["name"]
        item.price = row["price"]
        in_hand = 0 if item.is_deleted else item.quantity
        item.quantity = row["quantity"] + (in_hand if add_to_stock else 0)
        item.unit = row["unit"]
        item.extra_attributes = extra
        item.is_deleted = False
        item.deleted_at = None
        item.updated_by = user
        item.save()
    push_item_to_stock(item, user)
    return item, created


@transaction.atomic
def apply_inventory_import(
    shop: PartShop,
    import_job: ShopInventoryImport,
    parsed_rows: list[dict[str, Any]],
    user,
    add_to_stock: bool = False,
) -> ShopInventoryImport:
    import_job.status = ShopInventoryImport.Status.PROCESSING
    import_job.rows_total = len(parsed_rows)
    import_job.save(update_fields=["status", "rows_total", "updated_at"])

    errors: list[dict[str, Any]] = []
    imported = 0

    for idx, row in enumerate(parsed_rows, start=1):
        number = row.get("row_number") or idx
        if row.get("error"):
            errors.append({"row": number, "sku": row.get("sku"), "error": row["error"]})
            continue
        try:
            with transaction.atomic():  # one bad row must not undo the others
                upsert_shop_inventory_item(shop, row, user, add_to_stock)
            imported += 1
        except Exception as exc:  # noqa: BLE001 — collect per-row errors for shop owner
            errors.append({"row": number, "sku": row.get("sku"), "error": str(exc)})

    import_job.rows_imported = imported
    import_job.rows_failed = len(errors)
    import_job.error_details = errors
    import_job.status = (
        ShopInventoryImport.Status.COMPLETED if imported else ShopInventoryImport.Status.FAILED
    )
    import_job.save()
    return import_job
