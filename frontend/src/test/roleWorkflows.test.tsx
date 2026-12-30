import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BookingUnavailable from "../components/BookingUnavailable";
import ColleagueBookingRunView from "../components/ColleagueBookingRunView";
import FinalBillForm from "../components/FinalBillForm";
import { bookingGone } from "../lib/apiError";
import { classifyBookingMediaFile } from "../lib/bookingMediaLimits";
import { classifyChatFile } from "../lib/chatMediaLimits";
import { mergeMessages } from "../lib/chatHistory";
import { colleagueLeg } from "../lib/colleagueLegSteps";
import { paidLabel } from "../lib/finalBill";
import { notificationPath } from "../lib/notificationLink";
import { playableBlob } from "../lib/mediaUrl";
import type { Booking, BookingLegAssignment, BookingRepairOption, ChatMessage } from "../types";
import { renderPage } from "./renderPage";

const leg = (partial: Partial<BookingLegAssignment>) =>
  ({
    id: 1,
    leg: "pickup_inbound",
    leg_label: "Pickup from customer",
    status: "active",
    assigned_user: 5,
    ...partial,
  }) as BookingLegAssignment;

const booking = (partial: Partial<Booking> = {}) =>
  ({
    id: 7,
    booking_number: "BS-ROLE",
    status: "accepted",
    service_mode: "pickup",
    service_type: "oil_change",
    issue_description: "Engine noise",
    address_line: "Adyar",
    city: "Chennai",
    latitude: 13,
    longitude: 80,
    total_amount: "100.00",
    amount_due: "100.00",
    advance_paid: "0.00",
    ...partial,
  }) as Booking;

const option = (partial: Partial<BookingRepairOption>) =>
  ({
    id: 1,
    work_type: "oil_change",
    display_label: "Engine oil change",
    labour_amount: "250.00",
    parts_amount: "400.00",
    customer_decision: "approved",
    ...partial,
  }) as BookingRepairOption;

let bodies: string[];
beforeEach(() => {
  bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      if (input.method === "POST") bodies.push(await input.clone().text());
      return new Response(JSON.stringify(booking()), {
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderRun(status: Booking["status"], assignment: BookingLegAssignment, phone = "") {
  renderPage(
    <ColleagueBookingRunView
      booking={booking({ status, customer_contact: { name: "Arun Kumar", phone } })}
      assignment={assignment}
      onRefetch={() => {}}
      onRespondLeg={async () => {}}
      onUpdateStatus={async () => {}}
      respondingLeg={false}
      updating={false}
    />,
    { role: "mechanic" },
  );
}

describe("colleague", () => {
  it("shows a new return before the finished pickup", () => {
    const pickup = leg({ id: 1, status: "completed" });
    const back = leg({ id: 2, leg: "return_outbound", status: "pending" });
    expect(colleagueLeg([pickup, back], 5)).toBe(back);
    expect(colleagueLeg([pickup], 5)).toBe(pickup);
    expect(colleagueLeg([leg({ status: "cancelled" })], 5)).toBeUndefined();
    expect(colleagueLeg([pickup, back], 6)).toBeUndefined();
  });

  it("offers to call the customer only when the phone is shared", () => {
    renderRun("accepted", leg({ status: "pending" }));
    expect(screen.getByText(/phone shows after you accept/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Call/ })).toBeNull();
  });

  it("links the phone during the run", () => {
    renderRun("accepted", leg({}), "9876543210");
    expect(screen.getByRole("link", { name: "Call 9876543210" })).toHaveAttribute(
      "href",
      "tel:9876543210",
    );
  });

  it("explains the wait after accepting a return", () => {
    renderRun("paid", leg({ leg: "return_outbound" }));
    expect(screen.getByText(/when the workshop owner taps/)).toBeInTheDocument();
  });

  it("tells a finished runner that the booking is closed to them", () => {
    expect(bookingGone({ status: 404 })).toBe(true);
    expect(bookingGone({ status: "FETCH_ERROR" })).toBe(false);
    renderPage(<BookingUnavailable />, { role: "mechanic" });
    expect(screen.getByText("Back to dashboard")).toBeInTheDocument();
  });
});

describe("alerts", () => {
  it("opens My runs for a finished run", () => {
    expect(notificationPath({ data: { booking_id: 7, screen: "runs" } })).toBe("/mechanic");
  });
});

describe("first bill", () => {
  const repaired = booking({
    status: "repair_finished",
    repair_options: [option({}), option({ id: 2, customer_decision: "deferred" })],
  });

  it("starts from the approved work only", async () => {
    renderPage(<FinalBillForm booking={repaired} onSent={() => {}} />, { role: "mechanic" });
    await userEvent.click(screen.getByRole("button", { name: "Send bill (₹650.00 + taxes)" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const { items } = JSON.parse(bodies[0]);
    expect(items.map((i: { unit_price: number }) => i.unit_price)).toEqual([250, 400]);
  });

  it("warns when extra work is added", async () => {
    renderPage(<FinalBillForm booking={repaired} onSent={() => {}} />, { role: "mechanic" });
    await userEvent.type(screen.getByLabelText("Extra labour ₹"), "199");
    expect(screen.getByText(/₹199.00 more than the customer approved/)).toBeInTheDocument();
  });

  it("calls the money an advance only until the final payment", () => {
    expect(paidLabel(booking({ advance_paid: "50" }))).toBe("Advance paid");
    expect(paidLabel(booking({ paid_at: "2026-12-30", amount_due: "0.00" }))).toBe("Total paid");
  });
});

describe("files and chat", () => {
  it("accepts iPhone files that arrive without a type", () => {
    const file = (name: string) => new File(["x"], name, { type: "" });
    for (const classify of [classifyBookingMediaFile, classifyChatFile]) {
      expect(classify(file("IMG_1.MOV"))).toBe("video");
      expect(classify(file("IMG_2.HEIC"))).toBe("image");
      expect(classify(file("virus.exe"))).toBeNull();
    }
    expect(playableBlob(new Blob(["x"], { type: "video/quicktime" })).type).toBe("video/mp4");
  });

  it("joins chat pages in order without repeats", () => {
    const msg = (id: number) => ({ id }) as ChatMessage;
    const merged = mergeMessages([msg(3), msg(4)], [msg(1), msg(3)]);
    expect(merged.map((m) => m.id)).toEqual([1, 3, 4]);
  });
});
