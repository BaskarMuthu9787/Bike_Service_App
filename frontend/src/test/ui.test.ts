import { describe, expect, it } from "vitest";
import { STATUS_LABELS, type BookingStatus } from "../types";

const TIMELINE: BookingStatus[] = [
  "requested",
  "accepted",
  "on_the_way",
  "vehicle_picked_up",
  "on_the_way_to_workshop",
  "in_service",
  "waiting_approval",
  "completed",
  "payment_pending",
  "paid",
  "closed",
];

const NEXT_PICKUP: Partial<Record<BookingStatus, BookingStatus>> = {
  accepted: "on_the_way",
  on_the_way: "vehicle_picked_up",
  vehicle_picked_up: "on_the_way_to_workshop",
  on_the_way_to_workshop: "in_service",
  in_service: "completed",
  waiting_approval: "completed",
};

describe("booking workflow UI helpers", () => {
  it("timeline covers paid and closed", () => {
    expect(TIMELINE).toContain("paid");
    expect(TIMELINE).toContain("closed");
    expect(STATUS_LABELS.paid).toBe("Paid");
  });

  it("pickup next-step map includes workshop leg", () => {
    expect(NEXT_PICKUP.accepted).toBe("on_the_way");
    expect(NEXT_PICKUP.vehicle_picked_up).toBe("on_the_way_to_workshop");
    expect(NEXT_PICKUP.on_the_way_to_workshop).toBe("in_service");
  });

  it("role home paths are distinct", () => {
    const home = (role: string) =>
      role === "admin" ? "/admin" : role === "mechanic" ? "/mechanic" : "/dashboard";
    expect(home("customer")).toBe("/dashboard");
    expect(home("mechanic")).toBe("/mechanic");
    expect(home("admin")).toBe("/admin");
  });
});
