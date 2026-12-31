import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import NumberPlate from "../components/brand/NumberPlate";
import { BookingListCard, Stepper } from "../components/ui";
import { formatPlate, jobsText, ratingText } from "../lib/numberPlate";

afterEach(cleanup);

describe("number plate", () => {
  it("spaces a registration the way it is on the vehicle", () => {
    expect(formatPlate("tn09ab1234")).toBe("TN 09 AB 1234");
    expect(formatPlate("TN-09 AB 1234")).toBe("TN 09 AB 1234");
    expect(formatPlate("TN 9 A 12")).toBe("TN 9 A 12");
  });

  it("shows anything else as it was typed", () => {
    expect(formatPlate("22BH1234AA")).toBe("22BH1234AA");
    expect(formatPlate(null)).toBe("");
  });

  it("draws nothing when there is no registration", () => {
    const { container } = render(<NumberPlate registration="" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("mechanic rating", () => {
  it("calls an unrated mechanic new instead of zero stars", () => {
    expect(ratingText("0.00", 0)).toBe("New, no ratings yet");
    expect(ratingText("4.50", 1)).toBe("★ 4.5 from 1 rating");
    expect(ratingText("4.25", 8)).toBe("★ 4.3 from 8 ratings");
    expect(jobsText(0)).toBe("");
    expect(jobsText(2)).toBe("2 jobs done");
  });
});

describe("progress", () => {
  it("names the current and next step and keeps the full list folded", () => {
    render(<Stepper steps={["Booked", "Collected", "Repair"]} current={1} expandable />);
    expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
    expect(screen.getByText("Next: Repair")).toBeInTheDocument();
    expect(screen.getByText("See all 3 steps").closest("details")).not.toHaveAttribute("open");
    expect(screen.getAllByRole("listitem", { hidden: true })[1]).toHaveAttribute("aria-current", "step");
  });
});

describe("booking card", () => {
  it("shows the vehicle's plate and links to the booking", () => {
    render(
      <MemoryRouter>
        <BookingListCard
          to="/bookings/7"
          bookingNumber="BK7"
          title="puncture"
          status="requested"
          service="puncture"
          plate="TN09AB1234"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/bookings/7");
    expect(screen.getByText("TN 09 AB 1234")).toBeInTheDocument();
  });
});
