import { describe, expect, it } from "vitest";
import { pipelineStepIndex } from "../lib/bookingPipeline";
import { canRebookBooking, rebookPath } from "../lib/rebook";
import { STATUS_LABELS } from "../types";

describe("reject timeout rebook helpers", () => {
  it("labels timed out bookings and keeps them off the pipeline", () => {
    expect(STATUS_LABELS.timed_out).toBe("Timed out");
    expect(pipelineStepIndex("timed_out")).toBe(-1);
    expect(pipelineStepIndex("rejected")).toBe(-1);
  });

  it("builds a rebook path for rejected and timed out jobs", () => {
    expect(canRebookBooking("rejected")).toBe(true);
    expect(canRebookBooking("timed_out")).toBe(true);
    expect(canRebookBooking("requested")).toBe(false);
    expect(rebookPath({ id: 42, vertical: "bike" })).toBe("/bike/bookings/new?from_booking=42");
    expect(rebookPath({ id: 7, vertical: "car" })).toBe("/car/bookings/new?from_booking=7");
  });
});
