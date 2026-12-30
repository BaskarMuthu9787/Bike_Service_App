import { describe, expect, it } from "vitest";
import { pipelineStepIndex } from "../lib/bookingPipeline";
import {
  buildJobDisplayTimeline,
  isDoorstepReturnBooking,
  jobTimelineIndex,
} from "../lib/jobTimeline";
import {
  hasApprovedRepairs,
  hasPendingRepairReview,
  mechanicNeedsRepairProposal,
} from "../lib/repairApproval";
import type { Booking } from "../types";

function booking(partial: Partial<Booking>): Booking {
  return {
    id: 1,
    booking_number: "BS-TEST",
    customer: 1,
    service_type: "oil_change",
    issue_description: "Oil",
    status: "requested",
    address_line: "Adyar",
    city: "Chennai",
    latitude: 13.006,
    longitude: 80.257,
    is_immediate: true,
    requires_pickup: false,
    labour_amount: "0",
    parts_amount: "0",
    gst_amount: "0",
    platform_fee: "0",
    discount_amount: "0",
    advance_paid: "0",
    total_amount: "0",
    amount_due: "0",
    created_at: "2026-12-01T10:00:00+05:30",
    ...partial,
  };
}

describe("booking pipeline and repair approval", () => {
  it("maps pickup travel statuses onto the en-route step", () => {
    expect(pipelineStepIndex("accepted")).toBe(0);
    expect(pipelineStepIndex("on_the_way")).toBe(1);
    expect(pipelineStepIndex("on_the_way_to_workshop")).toBe(1);
    expect(pipelineStepIndex("in_service")).toBe(2);
    expect(pipelineStepIndex("waiting_approval")).toBe(3);
  });

  it("inserts delivery method on pickup timelines", () => {
    const steps = buildJobDisplayTimeline("pickup", false);
    expect(steps).toContain("delivery_method");
    expect(steps.indexOf("delivery_method")).toBe(steps.indexOf("waiting_approval") + 1);
    expect(buildJobDisplayTimeline("workshop_visit", false)).not.toContain("vehicle_picked_up");
  });

  it("holds pickup jobs on delivery method until drop mode is saved", () => {
    const steps = buildJobDisplayTimeline("pickup", false);
    const waiting = booking({
      status: "waiting_approval",
      service_mode: "pickup",
      requires_pickup: true,
      drop_mode: "",
    });
    expect(jobTimelineIndex("waiting_approval", waiting, steps)).toBe(steps.indexOf("delivery_method"));
  });

  it("detects doorstep return and repair approval states", () => {
    expect(
      isDoorstepReturnBooking({
        service_mode: "pickup",
        requires_pickup: true,
        drop_mode: "return_to_pickup",
      }),
    ).toBe(true);

    const pending = booking({
      status: "awaiting_repair_approval",
      repair_options: [
        {
          id: 1,
          work_type: "oil_change",
          description: "Oil",
          labour_amount: "250",
          parts_amount: "400",
          line_total: "650",
          customer_decision: "pending",
        },
      ],
    });
    expect(hasPendingRepairReview(pending)).toBe(true);
    expect(hasApprovedRepairs(pending)).toBe(false);

    const inService = booking({ status: "in_service", repair_options: [] });
    expect(mechanicNeedsRepairProposal(inService)).toBe(true);
  });
});
