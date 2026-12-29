import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StatusBadge from "../components/StatusBadge";

describe("StatusBadge", () => {
  it("renders the paid label", () => {
    render(<StatusBadge status="paid" />);
    expect(screen.getByText("Paid")).toBeInTheDocument();
  });

  it("renders repair approval label", () => {
    render(<StatusBadge status="awaiting_repair_approval" />);
    expect(screen.getByText("Repair approval")).toBeInTheDocument();
  });
});
