import type { ShopInventoryPreviewRow } from "../types";

/** What is wrong in a row of the uploaded file, or "" when it can be saved. The server checks the same. */
export function rowProblem(row: ShopInventoryPreviewRow): string {
  const problems: string[] = [];
  if (!row.sku.trim()) problems.push("SKU is missing");
  if (!row.name.trim()) problems.push("name is missing");
  if (!row.unit.trim()) problems.push("unit is missing");
  const price = String(row.price ?? "").replace(/,/g, "").trim();
  if (!price) problems.push("price is missing");
  else if (!(Number(price) >= 0)) problems.push("price must be a number");
  const quantity = String(row.quantity ?? "").replace(/,/g, "").trim();
  if (!quantity) problems.push("quantity is missing");
  else if (!Number.isInteger(Number(quantity)) || Number(quantity) < 0) {
    problems.push("quantity must be a whole number");
  }
  const text = problems.join(", ");
  return text && text[0].toUpperCase() + text.slice(1);
}

/** SKUs written more than once in the file. */
export function repeatedSkus(rows: ShopInventoryPreviewRow[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { sku } of rows) {
    const code = sku.trim();
    if (code && seen.has(code)) repeated.add(code);
    seen.add(code);
  }
  return [...repeated];
}

/** "+91 98765 01234" and "098765 01234" are the same mobile number. "" when it is not a full number yet. */
export function mobileNumber(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}
