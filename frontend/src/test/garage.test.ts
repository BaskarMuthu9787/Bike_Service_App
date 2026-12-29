import { describe, expect, it } from "vitest";
import { customerHome, verticalPaths } from "../lib/verticalPaths";

describe("garage vertical routes", () => {
  it("keeps bike and car garage paths separate", () => {
    expect(verticalPaths.vehicles("bike")).toBe("/bike/bikes");
    expect(verticalPaths.vehicles("car")).toBe("/car/cars");
    expect(verticalPaths.dashboard("bike")).toBe("/bike/dashboard");
    expect(verticalPaths.dashboard("car")).toBe("/car/dashboard");
  });

  it("sends customers to choose a vertical until one is selected", () => {
    expect(customerHome(null)).toBe("/choose-vertical");
    expect(customerHome("bike")).toBe("/bike/dashboard");
    expect(customerHome("car")).toBe("/car/dashboard");
  });
});
