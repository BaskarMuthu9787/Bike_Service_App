import { useState } from "react";
import { Button, Card, Field, SelectField } from "../../components/ui";
import type { ShopInventoryImportResult } from "../../types";

const PARTS = [
  { key: "name", label: "Name of the item" },
  { key: "price", label: "Price" },
  { key: "quantity", label: "Quantity in stock" },
  { key: "sku", label: "SKU or part number", instead: { value: "__from_name__", label: "Not in my file, make it from the name" } },
  { key: "unit", label: "Unit (piece, box, litre)", instead: { value: "__same_unit__", label: "Not in my file, use one unit for all" } },
] as const;

/** The file has column names the app does not know, so the owner says once which column is which. */
export default function ColumnChooser({
  file,
  saving,
  onSave,
  onCancel,
}: {
  file: ShopInventoryImportResult;
  saving: boolean;
  onSave: (columns: Record<string, string>, unit: string) => void;
  onCancel: () => void;
}) {
  const samples = (file.extraction_metadata?.samples ?? {}) as Record<string, string>;
  const guess = (file.extraction_metadata?.guess ?? {}) as Record<string, string>;
  const [columns, setColumns] = useState<Record<string, string>>(guess);
  const [unit, setUnit] = useState("piece");
  const chosen = PARTS.map(({ key }) => columns[key]).filter(Boolean);
  const twice = chosen.find((name, i) => chosen.indexOf(name) !== i);
  const ready = chosen.length === PARTS.length && !twice && (columns.unit !== "__same_unit__" || unit.trim());

  return (
    <Card className="p-4 space-y-4 border-2 border-[var(--color-amber)]">
      <div>
        <p className="m-0 font-semibold text-base">Which column is which?</p>
        <p className="m-0 mt-1 text-sm">
          Some column names in <strong>{file.original_filename}</strong> are new to us. Choose them once. We will
          remember them for your next file.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {PARTS.map((part) => (
          <SelectField
            key={part.key}
            id={`column-${part.key}`}
            label={part.label}
            value={columns[part.key] ?? ""}
            onChange={(e) => setColumns({ ...columns, [part.key]: e.target.value })}
          >
            <option value="">Choose a column</option>
            {Object.entries(samples).map(([name, example]) => (
              <option key={name} value={name}>
                {example ? `${name} (example: ${example})` : name}
              </option>
            ))}
            {"instead" in part && <option value={part.instead.value}>{part.instead.label}</option>}
          </SelectField>
        ))}
        {columns.unit === "__same_unit__" && (
          <Field
            id="column-one-unit"
            label="Unit for all items"
            list="stock-units"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          />
        )}
      </div>
      {twice && (
        <p role="alert" className="m-0 text-sm font-semibold text-red-700 dark:text-red-300">
          {twice} is chosen twice. Choose a different column.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!ready || saving} onClick={() => onSave(columns, unit)}>
          {saving ? "Reading the file…" : "Use these columns"}
        </Button>
        <Button type="button" variant="secondary" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
