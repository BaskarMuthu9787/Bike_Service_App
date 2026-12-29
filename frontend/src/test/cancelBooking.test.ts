import { describe, expect, it } from "vitest";
import {
  canCustomerCancelBooking,
  canMechanicCancelBooking,
  cancelNeedsReturn,
} from "../lib/cancelBooking";

describe("cancel after acceptance", () => {
  it("lets the customer cancel while requested or after accept", () => {
    expect(canCustomerCancelBooking("requested")).toBe(true);
    expect(canCustomerCancelBooking("accepted")).toBe(true);
    expect(canCustomerCancelBooking("paid")).toBe(false);
    expect(canMechanicCancelBooking("requested")).toBe(false);
    expect(canMechanicCancelBooking("accepted")).toBe(true);
  });

  it("requires a vehicle return after pickup or workshop intake", () => {
    expect(cancelNeedsReturn("accepted", "pickup")).toBe(false);
    expect(cancelNeedsReturn("vehicle_picked_up", "pickup")).toBe(true);
    expect(cancelNeedsReturn("in_service", "workshop_visit")).toBe(true);
    expect(cancelNeedsReturn("on_the_way", "workshop_visit")).toBe(false);
  });
});
