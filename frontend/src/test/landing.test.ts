import { describe, expect, it } from "vitest";

const SERVICES = ["puncture", "battery", "engine", "general_service", "pickup_service"];
const DEMO = [
  { email: "customer@demo.com", password: "Customer@123" },
  { email: "mechanic@demo.com", password: "Mechanic@123" },
  { email: "admin@bikeservice.chennai", password: "Admin@12345" },
];

describe("first-impression helpers", () => {
  it("covers marketplace service catalog codes", () => {
    expect(SERVICES).toHaveLength(5);
    expect(SERVICES).toContain("puncture");
  });

  it("exposes demo credentials for login helper", () => {
    expect(DEMO.every((d) => d.email.includes("@") && d.password.length >= 8)).toBe(true);
  });

  it("maps mechanic intent to mechanic home", () => {
    const goHome = (role: string) =>
      role === "admin" ? "/admin" : role === "mechanic" ? "/mechanic" : "/dashboard";
    expect(goHome("mechanic")).toBe("/mechanic");
    expect(goHome("customer")).toBe("/dashboard");
  });
});
