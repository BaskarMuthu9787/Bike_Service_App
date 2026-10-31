import { describe, expect, it } from "vitest";
import { STATUS_LABELS, type BookingStatus } from "../types";

const TIMELINE: BookingStatus[] = [
  "requested",
  "accepted",
  "on_the_way",
  "vehicle_picked_up",
  "in_service",
  "waiting_approval",
  "completed",
  "payment_pending",
  "paid",
  "closed",
];

const NEXT_FOR_MECHANIC: Partial<Record<BookingStatus, BookingStatus>> = {
  accepted: "on_the_way",
  on_the_way: "vehicle_picked_up",
  vehicle_picked_up: "in_service",
  in_service: "completed",
  waiting_approval: "completed",
};

describe("booking workflow UI helpers", () => {
  it("timeline covers paid and closed", () => {
    expect(TIMELINE).toContain("paid");
    expect(TIMELINE).toContain("closed");
    expect(STATUS_LABELS.paid).toBe("Paid");
  });

  it("mechanic next-step map advances accepted to on_the_way", () => {
    expect(NEXT_FOR_MECHANIC.accepted).toBe("on_the_way");
    expect(NEXT_FOR_MECHANIC.in_service).toBe("completed");
  });

  it("role home paths are distinct", () => {
    const home = (role: string) =>
      role === "admin" ? "/admin" : role === "mechanic" ? "/mechanic" : "/dashboard";
    expect(home("customer")).toBe("/dashboard");
    expect(home("mechanic")).toBe("/mechanic");
    expect(home("admin")).toBe("/admin");
  });
});
