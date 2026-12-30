import { describe, expect, it } from "vitest";
import {
  colleagueNextAction,
  colleaguePayoutHint,
  colleagueRunTitle,
  colleagueStepIndex,
  colleagueStepLabels,
} from "../lib/colleagueLegSteps";

describe("workshop colleague run helpers", () => {
  it("labels pickup and return runs", () => {
    expect(colleagueRunTitle("pickup_inbound")).toContain("Pickup");
    expect(colleagueRunTitle("return_outbound")).toContain("Return");
    expect(colleagueStepLabels("pickup_inbound")).toHaveLength(4);
    expect(colleagueStepLabels("return_outbound")).toHaveLength(3);
  });

  it("advances inbound steps from accepted to workshop handoff", () => {
    expect(colleagueStepIndex("pickup_inbound", "accepted")).toBe(0);
    expect(colleagueNextAction("pickup_inbound", "accepted")?.next).toBe("on_the_way");
    expect(colleagueNextAction("pickup_inbound", "on_the_way_to_workshop")?.next).toBe("in_service");
  });

  it("shows unpaid payout hint after a completed run", () => {
    expect(
      colleaguePayoutHint({
        id: 1,
        leg: "pickup_inbound",
        leg_label: "Pickup",
        status: "completed",
        assigned_user: 2,
        assigned_user_name: "Ravi",
        payout_amount: "50.00",
        created_at: "2026-01-01T00:00:00Z",
      }),
    ).toContain("owner will pay");
  });
});
