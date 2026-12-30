import { describe, expect, it } from "vitest";
import { homePathForRole } from "../lib/roleHome";

describe("auth role home paths", () => {
  it("sends each role to its console", () => {
    expect(homePathForRole("customer")).toBe("/dashboard");
    expect(homePathForRole("mechanic")).toBe("/mechanic");
    expect(homePathForRole("shop_owner")).toBe("/shop");
    expect(homePathForRole("admin")).toBe("/admin");
    expect(homePathForRole("super_admin")).toBe("/super-admin");
  });
});
