import { describe, expect, it } from "vitest";
import { heroVariantForRole, roleShellClass } from "../lib/roleTheme";
import { verticalPaths } from "../lib/verticalPaths";

describe("vertical booking and parts paths", () => {
  it("keeps bike and car booking, payment, and parts routes separate", () => {
    expect(verticalPaths.bookings("bike")).toBe("/bike/bookings");
    expect(verticalPaths.bookings("car")).toBe("/car/bookings");
    expect(verticalPaths.newBooking("bike")).toBe("/bike/bookings/new");
    expect(verticalPaths.newBooking("car")).toBe("/car/bookings/new");
    expect(verticalPaths.payments("car")).toBe("/car/payments");
    expect(verticalPaths.parts("bike")).toBe("/bike/parts");
    expect(verticalPaths.choose()).toBe("/choose-vertical");
  });
});

describe("role shell theme", () => {
  it("maps each console role to its shell and hero", () => {
    expect(roleShellClass("customer")).toBe("role-customer");
    expect(roleShellClass("mechanic")).toBe("role-mechanic");
    expect(roleShellClass("shop_owner")).toBe("role-shop");
    expect(roleShellClass("admin")).toBe("role-admin");
    expect(roleShellClass("super_admin")).toBe("role-platform");
    expect(heroVariantForRole("shop_owner")).toBe("shop");
    expect(heroVariantForRole("super_admin")).toBe("platform");
  });
});
