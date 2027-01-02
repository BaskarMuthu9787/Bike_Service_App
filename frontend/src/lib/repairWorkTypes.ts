import type { ServiceVertical } from "../types";

const CAR_WORK_TYPES = [
  { value: "oil_change", label: "Engine oil change" },
  { value: "oil_filter", label: "Oil filter" },
  { value: "air_filter", label: "Air filter" },
  { value: "brake_shoes", label: "Brake shoes / pads" },
  { value: "clutch_plates", label: "Clutch plate set" },
  { value: "ac_repair", label: "AC repair / gas filling" },
  { value: "suspension", label: "Suspension / shock absorber" },
  { value: "wheel_alignment", label: "Wheel alignment & balancing" },
  { value: "tyre", label: "Tyre" },
  { value: "steering", label: "Steering" },
  { value: "cooling", label: "Radiator & coolant" },
  { value: "engine_repair", label: "Engine repair" },
  { value: "electrical", label: "Electrical & lights" },
  { value: "battery", label: "Battery" },
  { value: "spark_plug", label: "Spark plug" },
  { value: "dent_paint", label: "Denting & painting" },
  { value: "custom", label: "Other (describe)" },
] as const;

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

export type RepairWorkType = (typeof REPAIR_WORK_TYPES | typeof CAR_WORK_TYPES)[number]["value"];

export const workTypesFor = (vertical: ServiceVertical | undefined) =>
  vertical === "car" ? CAR_WORK_TYPES : REPAIR_WORK_TYPES;

export function repairWorkLabel(workType: string): string {
  return [...REPAIR_WORK_TYPES, ...CAR_WORK_TYPES].find((w) => w.value === workType)?.label ?? workType;
}