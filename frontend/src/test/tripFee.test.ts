import { describe, expect, it } from "vitest";
import { tripFee, tripFeeDetail } from "../lib/tripFee";

describe("trip fee", () => {
  it("never goes below the minimum", () => {
    expect(tripFee(1.7)).toBe(50);
    expect(tripFee(20)).toBe(80);
  });
  it("explains the charge", () => {
    expect(tripFeeDetail(1.7, 50)).toBe("1.7 km · minimum trip fee");
    expect(tripFeeDetail(20, 80)).toBe("20 km × ₹4/km");
    expect(tripFeeDetail(1.7, 6.8)).toBe("1.7 km × ₹4/km");
  });
});
