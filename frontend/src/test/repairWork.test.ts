import { describe, expect, it } from "vitest";
import { REPAIR_WORK_TYPES, repairWorkLabel } from "../lib/repairWorkTypes";

describe("repair work type helpers", () => {
  it("includes oil change and custom options", () => {
    expect(REPAIR_WORK_TYPES.some((w) => w.value === "oil_change")).toBe(true);
    expect(REPAIR_WORK_TYPES.some((w) => w.value === "custom")).toBe(true);
  });

  it("returns a label for known and unknown work types", () => {
    expect(repairWorkLabel("battery")).toBe("Battery");
    expect(repairWorkLabel("unknown_job")).toBe("unknown_job");
  });
});
