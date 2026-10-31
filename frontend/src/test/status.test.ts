import { describe, expect, it } from "vitest";
import { STATUS_LABELS } from "../types";

describe("STATUS_LABELS", () => {
  it("covers paid status", () => {
    expect(STATUS_LABELS.paid).toBe("Paid");
  });
});
