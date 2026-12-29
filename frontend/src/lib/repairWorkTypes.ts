export const REPAIR_WORK_TYPES = [
  { value: "oil_change", label: "Engine oil change" },
  { value: "chain_sprocket", label: "Chain & sprocket kit" },
  { value: "brake_shoes", label: "Brake shoes / pads" },
  { value: "clutch_plates", label: "Clutch plate set" },
  { value: "oil_filter", label: "Oil filter / drum service" },
  { value: "air_filter", label: "Air filter" },
  { value: "spark_plug", label: "Spark plug" },
  { value: "battery", label: "Battery" },
  { value: "custom", label: "Other (describe)" },
] as const;

export type RepairWorkType = (typeof REPAIR_WORK_TYPES)[number]["value"];

export function repairWorkLabel(workType: string): string {
  return REPAIR_WORK_TYPES.find((w) => w.value === workType)?.label ?? workType;
}