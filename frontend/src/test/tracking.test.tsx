import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import RideTracker from "../components/tracking/RideTracker";
import { rideSteps } from "../lib/rideSteps";
import type { Booking } from "../types";

afterEach(cleanup);

const booking = {
  id: 11,
  vertical: "bike",
  status: "accepted",
  service_mode: "pickup",
  requires_pickup: true,
  drop_mode: "",
  status_history: [
    { from_status: "", to_status: "requested", created_at: "2026-12-04T17:21:00Z" },
    { from_status: "requested", to_status: "accepted", created_at: "2026-12-04T17:25:00Z" },
    // Sharing the trip link writes a row that changes nothing.
    { from_status: "accepted", to_status: "accepted", created_at: "2026-12-04T19:00:00Z" },
  ],
} as unknown as Booking;

const vehicle = (el: HTMLElement) => el.querySelector<HTMLElement>(".ride-tracker__vehicle")!.style.getPropertyValue("--spot");

describe("ride tracker", () => {
  it("shows all 13 steps with the running one in the pop-up", () => {
    render(<RideTracker booking={booking} />);
    const stops = screen.getAllByRole("button");
    expect(stops).toHaveLength(13);
    // Every step has its own picture, never a number.
    const pictures = stops.map((s) => s.querySelector(".ride-step__mark path")?.getAttribute("d"));
    expect(new Set(pictures).size).toBe(13);
    expect(stops.every((s) => !/\d/.test(s.querySelector(".ride-step__mark")!.textContent!))).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent(/Running now.*Accepted/);
  });

  it("keeps the rider at the running step when another step is pointed at", async () => {
    const { container } = render(<RideTracker booking={booking} />);
    await new Promise((r) => setTimeout(r, 260));
    const before = vehicle(container);
    expect(before).toContain("11.5");
    fireEvent.mouseEnter(screen.getByRole("button", { name: /^In service/ }));
    expect(screen.getByRole("status")).toHaveTextContent(/Not started yet.*In service/);
    expect(vehicle(container)).toBe(before);
    fireEvent.mouseLeave(container.querySelector(".ride-tracker")!);
    expect(screen.getByRole("status")).toHaveTextContent(/Running now.*Accepted/);
  });

  it("parks when finished, and shows nothing for a cancelled job", () => {
    const { container, rerender } = render(<RideTracker booking={booking} status="closed" />);
    expect(container.querySelector(".is-riding")).toBeNull();
    rerender(<RideTracker booking={booking} status="cancelled" />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each(["bike", "car"] as const)("goes on to Repair finished once the %s customer has approved", (vertical) => {
    const job = (decision: string) =>
      ({ ...booking, vertical, status: "in_service", repair_options: [{ id: 1, customer_decision: decision }] }) as unknown as Booking;
    const { rerender } = render(<RideTracker booking={{ ...job("x"), repair_options: [] }} />);
    expect(screen.getByText("Next: Repair approval")).toBeInTheDocument();
    rerender(<RideTracker booking={job("approved")} />);
    expect(screen.getByText("Next: Repair finished")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Repair approval\. Done/ })).toBeInTheDocument();
  });

  it("uses the real time of each change", () => {
    const { steps } = rideSteps(booking);
    expect(steps[1]).toMatchObject({ state: "now", at: "2026-12-04T17:25:00Z" });
    expect(steps[2]).toMatchObject({ state: "later", at: undefined });
  });
});
