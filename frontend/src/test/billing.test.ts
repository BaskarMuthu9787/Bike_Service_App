import { describe, expect, it } from "vitest";
import {
  activeBillingJourneyStep,
  billEditPhase,
  billingJourneySteps,
  ownerCanEditBillStatus,
} from "../lib/billingJourney";
import { buildFinalBillSections, canPayFinal } from "../lib/finalBill";
import type { Booking } from "../types";

function booking(partial: Partial<Booking>): Booking {
  return {
    id: 1,
    booking_number: "BS-BILL",
    customer: 1,
    service_type: "oil_change",
    issue_description: "Oil",
    status: "waiting_approval",
    address_line: "Adyar",
    city: "Chennai",
    latitude: 13.006,
    longitude: 80.257,
    is_immediate: true,
    requires_pickup: false,
    service_mode: "workshop_visit",
    labour_amount: "250",
    parts_amount: "400",
    gst_amount: "117",
    platform_fee: "32.50",
    discount_amount: "50",
    advance_paid: "100",
    total_amount: "749.50",
    amount_due: "649.50",
    created_at: "2026-12-01T10:00:00+05:30",
    estimate_items: [
      {
        id: 1,
        item_type: "labour",
        description: "Oil change labour",
        quantity: 1,
        unit_price: "250",
        total_price: "250",
      },
      {
        id: 2,
        item_type: "part",
        description: "Engine oil 1L",
        quantity: 1,
        unit_price: "400",
        total_price: "400",
      },
    ],
    ...partial,
  };
}

describe("billing journey and final bill", () => {
  it("locks bill edits after payment", () => {
    expect(billEditPhase("repair_finished")).toBe("before_send");
    expect(billEditPhase("waiting_approval")).toBe("after_send");
    expect(ownerCanEditBillStatus("paid")).toBe(false);
    expect(ownerCanEditBillStatus("closed")).toBe(false);
  });

  it("adds delivery and return steps for pickup jobs", () => {
    const pickup = booking({ service_mode: "pickup", requires_pickup: true, drop_mode: "" });
    const ids = billingJourneySteps(pickup).map((s) => s.id);
    expect(ids).toEqual(["final_bill", "delivery_method", "payment", "return_execution"]);
    expect(activeBillingJourneyStep(pickup)).toBe("delivery_method");
  });

  it("blocks final pay on pickup until drop mode is chosen", () => {
    expect(
      canPayFinal(booking({ service_mode: "pickup", requires_pickup: true, drop_mode: "" })),
    ).toBe(false);
    expect(
      canPayFinal(
        booking({ service_mode: "pickup", requires_pickup: true, drop_mode: "workshop_pickup" }),
      ),
    ).toBe(true);
  });

  it("uses booking totals for due and paid amounts", () => {
    const sections = buildFinalBillSections(booking({}));
    expect(sections.labour).toHaveLength(1);
    expect(sections.parts).toHaveLength(1);
    expect(sections.subtotal).toBe(650);
    expect(sections.discount).toBe(50);
    expect(sections.advance).toBe(100);
    expect(sections.total).toBe(749.5);
    expect(sections.due).toBe(649.5);
  });
});
