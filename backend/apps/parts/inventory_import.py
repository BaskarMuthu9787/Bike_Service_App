"""Parse CSV / Excel shop inventory uploads and upsert ShopInventoryItem rows."""

import csv
import io
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from django.db import transaction

from .inventory_stock_sync import push_item_to_stock
from .models import PartShop, ShopInventoryImport, ShopInventoryItem

# The first name that is in the file wins.
MANDATORY_ALIASES = {
    "sku": (
        "sku", "item_sku", "product_sku", "sku_code", "code", "part_code", "item_code", "product_code",
        "part_no", "part_number", "item_no", "item_number", "article_no",
    ),
    "name": (
        "name", "product_name", "item_name", "part_name", "particulars", "name_of_item",
        "description", "item_description", "product", "item", "title",
    ),
    "price": (
        "price", "unit_price", "selling_price", "sale_price", "sales_price", "price_rs", "price_inr",
        "mrp", "rate", "rate_rs",
    ),
    "quantity": (
        "quantity", "stock", "qty", "stock_qty", "stock_quantity", "on_hand", "closing_stock", "closing_qty",
        "closing_quantity", "current_stock", "available_stock", "available_qty", "in_stock", "qty_in_hand",
    ),
    "unit": ("unit", "units", "uom", "stock_keeping_unit", "sku_unit", "measure", "pack_size"),
}

# In place of a column: make the code from the name, or use one unit for every row.
MAKE_SKU = "__from_name__"
SAME_UNIT = "__same_unit__"
HEADING_SEARCH_ROWS = 15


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


class ColumnsNeeded(Exception):
    """The file opened, but the owner must say which column is which."""

    def __init__(self, sheet: "Sheet", columns: dict[str, str]):
        super().__init__("Choose the columns")
        self.sheet = sheet
        self.columns = columns


class Sheet:
    """A CSV or Excel file as rows of cells, with the row of column names found."""

    def __init__(self, grid: list[list[Any]], heading: int):
        self.grid = grid
        self.heading = heading
        self.headers: list[str] = []
        for cell in grid[heading]:
            name = _text(cell)
            base, number = name, 2
            while name and name in self.headers:  # two columns with one name
                name = f"{base} ({number})"
                number += 1
            self.headers.append(name)

    @classmethod
    def find_heading(cls, grid: list[list[Any]]) -> "Sheet":
        """Shops often write the shop name or a date above the column names, so look a few rows down."""
        best, best_score = None, (0, 0)
        for i, row in enumerate(grid[:HEADING_SEARCH_ROWS]):
            words = [_text(cell) for cell in row]
            filled = sum(1 for word in words if word)
            # With unknown names, take the first row that has the most words and no numbers.
            plain = filled if not any(re.fullmatch(r"[\d.,]+", word) for word in words) else 0
            score = (len(_map_headers(words)), plain)
            if filled >= 2 and score > best_score:
                best, best_score = i, score
        if best is None:
            raise ValueError("No column names found. The file needs a row with names like SKU, Name and Price.")
        return cls(grid, best)

    def samples(self) -> dict[str, str]:
        """The first value under each name, to help the owner recognise the column."""
        out = {}
        for i, header in enumerate(self.headers):
            values = (_text(row[i]) for row in self.grid[self.heading + 1 :] if i < len(row))
            if header:
                out[header] = next((v for v in values if v), "")[:60]
        return out

    def known_columns(self, remembered: dict[str, str] | None = None) -> dict[str, str]:
        """What the owner chose last time comes first, then the usual names."""
        columns = _map_headers(self.headers)
        here = {_normalize_header(h): h for h in self.headers if h}
        for key, name in (remembered or {}).items():
            if key not in MANDATORY_ALIASES:
                continue
            if _normalize_header(name) in here and name not in (MAKE_SKU, SAME_UNIT):
                columns[key] = here[_normalize_header(name)]
            elif name in (MAKE_SKU, SAME_UNIT) and key not in columns:
                columns[key] = name
        return columns

    def rows(self, columns: dict[str, str], unit: str = "piece") -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for number, cells in enumerate(self.grid[self.heading + 1 :], start=self.heading + 2):
            raw = {h: cells[i] if i < len(cells) else None for i, h in enumerate(self.headers) if h}
            if not any(_text(value) for value in raw.values()):
                continue
            if columns["sku"] == MAKE_SKU:
                raw[MAKE_SKU] = _sku_from_name(_text(raw.get(columns["name"])))
            if columns["unit"] == SAME_UNIT:
                raw[SAME_UNIT] = unit
            try:
                out.append({**_extract_row(raw, columns, row_number=number), "row_number": number})
            except ValueError as exc:
                out.append(_wrong_row(raw, columns, number, str(exc)))
        return out


def _sku_from_name(name: str) -> str:
    """The same name always gives the same code, so the next upload finds the same item."""
    return re.sub(r"[\W_]+", "-", name.upper()).strip("-")[:80]


def _decode(data: bytes) -> str:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")  # CSV saved by Excel on Windows


def _csv_grid(data: bytes) -> list[list[Any]]:
    text = _decode(data)
    top = text.splitlines()[:HEADING_SEARCH_ROWS]
    separator = max(",;\t|", key=lambda mark: max((line.count(mark) for line in top), default=0))
    return list(csv.reader(io.StringIO(text), delimiter=separator))


def _excel_grids(data: bytes) -> list[list[list[Any]]]:
    from openpyxl import load_workbook

    try:
        book = load_workbook(filename=io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ValueError("This Excel file could not be opened. Save it again as .xlsx and try once more.") from exc
    # The sheet that was open when the file was saved comes first.
    sheets = sorted(book.worksheets, key=lambda sheet: sheet is not book.active)
    return [[list(row) for row in sheet.iter_rows(values_only=True)] for sheet in sheets]


def open_sheet(filename: str, data: bytes) -> Sheet:
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        grids = [_csv_grid(data)]
    elif lower.endswith((".xlsx", ".xlsm")):
        grids = _excel_grids(data)
    else:
        raise ValueError("Supported formats: .csv, .xlsx")
    found, problem = [], ValueError("This file is empty")
    for grid in grids:
        try:
            found.append(Sheet.find_heading(grid))
        except ValueError as exc:
            problem = exc if grid else problem
    if not found:
        raise problem
    return max(found, key=lambda sheet: len(_map_headers(sheet.headers)))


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


def parse_upload_file(
    filename: str, data: bytes, remembered: dict[str, str] | None = None, unit: str = "piece"
) -> list[dict[str, Any]]:
    """Read the rows, or raise ColumnsNeeded when a column is not known yet."""
    sheet = open_sheet(filename, data)
    columns = sheet.known_columns(remembered)
    if len(columns) < len(MANDATORY_ALIASES):
        raise ColumnsNeeded(sheet, columns)
    return sheet.rows(columns, unit)


def check_columns(sheet: Sheet, chosen: Any) -> dict[str, str]:
    """The owner's choices, checked against the file."""
    chosen = chosen if isinstance(chosen, dict) else {}
    special = {"sku": MAKE_SKU, "unit": SAME_UNIT}
    columns = {}
    for key in MANDATORY_ALIASES:
        name = chosen.get(key)
        if not isinstance(name, str) or not (name in sheet.headers and name or name == special.get(key)):
            raise ValueError(f"Choose the column for {'SKU' if key == 'sku' else key}")
        columns[key] = name
    real = [name for name in columns.values() if name not in special.values()]
    if len(set(real)) < len(real):
        raise ValueError("The same column is chosen twice")
    return columns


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
