import { describe, expect, it } from "vitest";

function lowestPrice(offers: { price: string }[]) {
  if (!offers.length) return null;
  return offers.reduce((min, o) => (Number(o.price) < Number(min.price) ? o : min)).price;
}

describe("parts UI helpers", () => {
  it("picks lowest shop price", () => {
    expect(
      lowestPrice([{ price: "500" }, { price: "320" }, { price: "299" }]),
    ).toBe("299");
  });

  it("returns null when no offers", () => {
    expect(lowestPrice([])).toBeNull();
  });
});
