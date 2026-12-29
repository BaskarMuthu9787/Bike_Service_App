import { describe, expect, it } from "vitest";
import { formatRupees, pickupFeeNote } from "../lib/pricePreview";
import type { BookingPricePreview } from "../types";

const pickupPreview: BookingPricePreview = {
  service_mode: "pickup",
  rate_per_km: "4",
  pickup_distance_km: "5.00",
  pickup_fee: "20.00",
  distance_source: "road",
  fee_estimated: false,
  gst_amount: "3.60",
  platform_fee: "1.00",
  estimated_total: "24.60",
  advance_amount: "50.00",
  gst_percent: "18",
  platform_fee_percent: "5",
};

describe("price preview", () => {
  it("formats rupee amounts for the confirm step", () => {
    expect(formatRupees("20")).toBe("₹20.00");
    expect(formatRupees(50)).toBe("₹50.00");
  });

  it("explains pickup fee and workshop visit advance", () => {
    expect(pickupFeeNote(pickupPreview)).toContain("₹4 per road km");
    expect(
      pickupFeeNote({ ...pickupPreview, fee_estimated: true, distance_source: "straight" }),
    ).toContain("estimated");
    expect(
      pickupFeeNote({
        ...pickupPreview,
        service_mode: "workshop_visit",
        pickup_fee: "0.00",
        pickup_distance_km: "0.00",
      }),
    ).toContain("no pickup fee");
  });
});
