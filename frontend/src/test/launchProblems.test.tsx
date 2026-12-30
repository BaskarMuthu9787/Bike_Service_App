import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureStore } from "@reduxjs/toolkit";
import { api } from "../app/api";
import { clearOnSignOut } from "../app/clearOnSignOut";
import authReducer, { logout, setCredentials } from "../features/auth/authSlice";
import BookingReturnPreference from "../components/BookingReturnPreference";
import PostPaymentReturnPlan from "../components/PostPaymentReturnPlan";
import NewBookingPage from "../features/bookings/NewBookingPage";
import CancelBookingPanel from "../components/CancelBookingPanel";
import ColleagueBookingRunView from "../components/ColleagueBookingRunView";
import NewRequestsCard from "../features/mechanics/NewRequestsCard";
import { canPayAdvance, cancelCostLines, owesCancellationCharge } from "../lib/cancelBooking";
import type { Booking, BookingLegAssignment, CancelQuote } from "../types";
import { makeUser, renderPage } from "./renderPage";

const booking = (partial: Partial<Booking> = {}) =>
  ({
    id: 7,
    booking_number: "BS-LAUNCH",
    status: "accepted",
    service_mode: "pickup",
    service_type: "brake",
    issue_description: "Brake noise",
    advance_paid: "0.00",
    mechanic_detail: { id: 1 },
    ...partial,
  }) as Booking;

const quote = (partial: Partial<CancelQuote> = {}): CancelQuote => ({
  cancellation_fee: "99.00",
  other_charges: "0.00",
  total: "99.00",
  advance_paid: "0.00",
  amount_due: "99.00",
  refund: "0.00",
  ...partial,
});

let posts: string[];
let quoteStatus: number;
beforeEach(() => {
  posts = [];
  quoteStatus = 200;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      if (input.method === "POST") posts.push(input.url);
      const isQuote = input.url.includes("cancel-quote");
      const body = isQuote
        ? quote()
        : input.url.includes("nearby-requests")
          ? [booking({ status: "requested", distance_km: 7.06 } as Partial<Booking>)]
          : booking();
      return new Response(JSON.stringify(body), {
        status: isQuote ? quoteStatus : 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("cancelling", () => {
  it("shows the cost before and on the confirm button", async () => {
    renderPage(<CancelBookingPanel booking={booking()} isCustomer onCancelled={() => {}} />);
    expect(await screen.findByText("Cancelling now costs ₹99.00")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(posts).toEqual([]);
    await userEvent.type(screen.getByLabelText("Cancel reason"), "Plans changed");
    await userEvent.click(screen.getByRole("button", { name: "Confirm cancel · ₹99.00" }));
    await waitFor(() => expect(posts[0]).toContain("/bookings/7/cancel/"));
  });

  it("does not let the customer confirm while the cost is unknown", async () => {
    quoteStatus = 500;
    renderPage(<CancelBookingPanel booking={booking()} isCustomer onCancelled={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText(/Could not load the cancellation cost/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Confirm cancel" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });

  it("explains what happens to an advance", () => {
    expect(cancelCostLines(quote({ advance_paid: "50.00", amount_due: "49.00" }))[0]).toContain(
      "You still pay ₹49.00",
    );
    expect(
      cancelCostLines(quote({ advance_paid: "150.00", amount_due: "0.00", refund: "51.00" }))[0],
    ).toContain("₹51.00 of your ₹150.00 advance will be refunded");
  });

  it("asks for the fee only while it is unpaid", () => {
    const cancelled = { status: "cancelled", cancellation_fee: "99.00" } as Partial<Booking>;
    expect(owesCancellationCharge(booking({ ...cancelled, amount_due: "99.00" }))).toBe(true);
    expect(owesCancellationCharge(booking({ ...cancelled, amount_due: "0.00" }))).toBe(false);
  });
});

it("offers the advance after accept, once, until the bill", () => {
  expect(canPayAdvance(booking(), "accepted")).toBe(true);
  expect(canPayAdvance(booking({ advance_paid: "50.00" }), "accepted")).toBe(false);
  expect(canPayAdvance(booking(), "waiting_approval")).toBe(false);
});

it("puts a new request on the mechanic dashboard with accept", async () => {
  renderPage(<NewRequestsCard />, { role: "mechanic" });
  expect(await screen.findByText("1 new request waiting")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Accept job" }));
  expect(posts).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Confirm accept" }));
  await waitFor(() => expect(posts[0]).toContain("/bookings/7/accept/"));
});

it("tells the colleague the pay before they accept", () => {
  renderPage(
    <ColleagueBookingRunView
      booking={booking()}
      assignment={
        {
          id: 1,
          leg: "pickup_inbound",
          leg_label: "Pickup from customer",
          status: "pending",
          expected_payout: "50.00",
        } as BookingLegAssignment
      }
      onRefetch={() => {}}
      onRespondLeg={async () => {}}
      onUpdateStatus={async () => {}}
      respondingLeg={false}
      updating={false}
    />,
    { role: "mechanic" },
  );
  expect(screen.getByText("You earn at least ₹50.00")).toBeTruthy();
});

it("forgets everything the last person loaded when they sign out", async () => {
  const store = configureStore({
    reducer: { auth: authReducer, [api.reducerPath]: api.reducer },
    middleware: (getDefault) => getDefault().concat(clearOnSignOut, api.middleware),
  });
  store.dispatch(setCredentials({ user: makeUser("mechanic"), access: "a", refresh: "r" }));
  store.dispatch(api.util.upsertQueryData("getMechanicMe", undefined, { id: 1 } as never));
  await waitFor(() => expect(Object.keys(store.getState().api.queries)).toHaveLength(1));
  store.dispatch(logout());
  expect(store.getState().api.queries).toEqual({});
});

it("prices no return trip until the customer chooses one", () => {
  renderPage(
    <BookingReturnPreference
      booking={booking({ pickup_fee: "50.00", pickup_distance_km: "9.10", drop_fee: "0.00" } as never)}
      onSaved={() => {}}
    />,
  );
  expect(screen.getByText(/choose an option above/)).toBeTruthy();
  expect(screen.getByText("Logistics subtotal: ₹50.00")).toBeTruthy();
});

it("asks only to close the job once the vehicle is back", () => {
  renderPage(
    <PostPaymentReturnPlan
      role="mechanic"
      booking={booking({ status: "return_delivered", drop_mode: "return_to_pickup" } as never)}
    />,
    { role: "mechanic" },
  );
  expect(screen.getByText(/Tap Mark Closed/)).toBeTruthy();
});

describe("when the connection drops", () => {
  it("reads again by itself", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new TypeError("offline");
        return new Response(JSON.stringify([]), {
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    renderPage(<NewRequestsCard />, { role: "mechanic" });
    await waitFor(() => expect(calls).toBe(2), { timeout: 3000 });
  });

  it("never tells the customer their garage is empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    renderPage(<NewBookingPage />, { path: "/bike/bookings/new", route: "/bike/bookings/new" });
    expect(await screen.findByText("Could not load this page")).toBeTruthy();
    expect(screen.queryByText("No bikes in your garage")).toBeNull();
  });
});
