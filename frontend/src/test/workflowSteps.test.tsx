import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BillChangeCard from "../components/BillChangeCard";
import HandoverPanel from "../components/HandoverPanel";
import HandoverSummary from "../components/HandoverSummary";
import RefundCard from "../components/RefundCard";
import AdminDisputesPage from "../features/admin/AdminDisputesPage";
import BookingWorkApprovalPage from "../features/bookings/BookingWorkApprovalPage";
import { activeBillingJourneyStep } from "../lib/billingJourney";
import { canPayFinal, payBlockReason } from "../lib/finalBill";
import { handoverFormError, handoverLegDue, handoverPending } from "../lib/handover";
import { notificationPath } from "../lib/notificationLink";
import type { Booking, HandoverRecord, RefundRequest } from "../types";
import { renderPage } from "./renderPage";

function booking(partial: Partial<Booking> = {}): Booking {
  return {
    id: 7,
    booking_number: "BS-STEPS",
    customer: 1,
    service_type: "oil_change",
    issue_description: "Oil",
    status: "waiting_approval",
    address_line: "Adyar",
    city: "Chennai",
    latitude: 13.006,
    longitude: 80.257,
    is_immediate: true,
    requires_pickup: true,
    service_mode: "pickup",
    labour_amount: "0",
    parts_amount: "0",
    gst_amount: "0",
    platform_fee: "0",
    discount_amount: "0",
    advance_paid: "60.00",
    total_amount: "1845.00",
    amount_due: "1785.00",
    created_at: "2026-12-01T10:00:00+05:30",
    ...partial,
  };
}

const refund = (partial: Partial<RefundRequest> = {}): RefundRequest => ({
  id: 3,
  booking: 7,
  booking_number: "BS-STEPS",
  payer: "workshop",
  amount: "60.00",
  status: "due",
  created_at: "2026-12-01T10:00:00+05:30",
  ...partial,
});

const record = (partial: Partial<HandoverRecord> = {}): HandoverRecord => ({
  id: 1,
  leg: "pickup",
  leg_label: "Pickup from customer",
  odometer_km: 12500,
  fuel_level: "half",
  fuel_level_label: "1/2",
  photo_ids: [1, 2],
  verified_at: null,
  ...partial,
});

type Call = { url: string; method: string; body: string };
let calls: Call[];
let replies: Record<string, unknown>;

beforeEach(() => {
  calls = [];
  replies = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const isForm = (input.headers.get("content-type") || "").includes("multipart");
      calls.push({
        url: input.url,
        method: input.method,
        body: isForm ? "form" : await input.clone().text(),
      });
      const key = Object.keys(replies).find((path) => input.url.includes(path));
      return new Response(JSON.stringify(key ? replies[key] : {}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const posted = (path: string) => calls.find((c) => c.method === "POST" && c.url.endsWith(path));

describe("step 4: all repairs deferred", () => {
  const options = [1, 2].map((id) => ({
    id,
    work_type: "oil_change",
    description: "",
    display_label: `Job ${id}`,
    labour_amount: "100",
    parts_amount: "0",
    line_total: "100",
    customer_decision: "pending",
  }));

  beforeEach(() => {
    replies["/bookings/7/"] = booking({
      status: "awaiting_repair_approval",
      inspection_fee: "99.00",
      repair_options: options as Booking["repair_options"],
    });
  });

  const open = () =>
    renderPage(<BookingWorkApprovalPage />, {
      role: "customer",
      path: "/bookings/7/work-approval",
      route: "/bookings/:id/work-approval",
    });

  it("sends the deferral once every job is answered", async () => {
    open();
    for (const button of await screen.findAllByRole("button", { name: "Do later" })) {
      await userEvent.click(button);
    }
    await userEvent.click(
      screen.getByRole("button", { name: "Do all later and get inspection bill" }),
    );
    await waitFor(() => expect(posted("/decide-repairs/")).toBeTruthy());
    expect(posted("/decide-repairs/")?.body).not.toContain("approve");
  });

  it("does not bill an inspection when a job was left unanswered", async () => {
    open();
    await userEvent.click((await screen.findAllByRole("button", { name: "Do later" }))[0]);
    await userEvent.click(screen.getByRole("button", { name: "Confirm my repairs" }));
    expect(await screen.findByText("Choose Do now or Do later for every job")).toBeInTheDocument();
    expect(posted("/decide-repairs/")).toBeUndefined();
  });
});

describe("step 5: changed bill", () => {
  it("locks payment until the customer accepts", () => {
    const changed = booking({ bill_change_pending: true, drop_mode: "workshop_pickup" });
    expect(canPayFinal(changed)).toBe(false);
    expect(payBlockReason(changed)).toMatch(/Accept the new bill/);
    expect(activeBillingJourneyStep(changed)).toBe("final_bill");
    expect(canPayFinal({ ...changed, bill_change_pending: false })).toBe(true);
    expect(payBlockReason(booking())).toMatch(/return delivery choice/);
  });

  it("lets only the customer accept", async () => {
    const changed = booking({ bill_change_pending: true });
    const owner = renderPage(<BillChangeCard booking={changed} role="mechanic" />, { role: "mechanic" });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    owner.unmount();
    renderPage(<BillChangeCard booking={changed} role="customer" />, { role: "customer" });
    await userEvent.click(screen.getByRole("button", { name: "Accept new bill (₹1845.00)" }));
    await waitFor(() => expect(posted("/bookings/7/approve-bill/")).toBeTruthy());
  });
});

describe("step 6: advance refund", () => {
  it("asks the mechanic to send it, with a reference", async () => {
    renderPage(<RefundCard booking={booking({ refund_requests: [refund()] })} role="mechanic" />, {
      role: "mechanic",
    });
    await userEvent.type(screen.getByLabelText("UPI reference (optional)"), "UTR9");
    await userEvent.click(screen.getByRole("button", { name: "I have sent ₹60.00" }));
    await waitFor(() => expect(posted("/payments/refunds/3/sent/")?.body).toContain("UTR9"));
  });

  it("asks the customer to confirm only after it was sent", async () => {
    const due = renderPage(
      <RefundCard booking={booking({ refund_requests: [refund()] })} role="customer" />,
      { role: "customer" },
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    due.unmount();
    renderPage(
      <RefundCard
        booking={booking({ refund_requests: [refund({ status: "sent" })] })}
        role="customer"
      />,
      { role: "customer" },
    );
    await userEvent.click(screen.getByRole("button", { name: "I received ₹60.00" }));
    await waitFor(() => expect(posted("/payments/refunds/3/received/")).toBeTruthy());
  });

  it("lets the customer say the refund never came", async () => {
    renderPage(
      <RefundCard booking={booking({ refund_requests: [refund({ status: "sent" })] })} role="customer" />,
      { role: "customer" },
    );
    await userEvent.click(screen.getByRole("button", { name: "I did not receive it" }));
    await waitFor(() => expect(posted("/payments/refunds/3/not-received/")).toBeTruthy());
  });

  it("asks the admin for a reference when the workshop holds the money", async () => {
    replies["/payments/disputes/"] = [];
    replies["/payments/refunds/"] = [refund({ escalated_at: "2026-12-02T10:00:00+05:30" })];
    renderPage(<AdminDisputesPage />, { role: "admin" });
    expect(await screen.findByText(/needs action/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Refund the customer" }));
    const save = screen.getByRole("button", { name: "I have sent ₹60.00" });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText("UPI reference of your transfer"), "UTR7");
    await userEvent.click(save);
    await waitFor(() => expect(posted("/payments/refunds/3/admin/")?.body).toContain("UTR7"));
  });

  it("refunds Razorpay money without a reference", async () => {
    replies["/payments/disputes/"] = [];
    replies["/payments/refunds/"] = [refund({ payer: "platform" })];
    renderPage(<AdminDisputesPage />, { role: "admin" });
    await userEvent.click(await screen.findByRole("button", { name: "Refund the customer" }));
    await userEvent.click(screen.getByRole("button", { name: "Refund ₹60.00 now" }));
    await waitFor(() => expect(posted("/payments/refunds/3/admin/")).toBeTruthy());
  });
});

describe("step 7: payment dispute", () => {
  it("needs a reason before the admin can reject", async () => {
    replies["/payments/disputes/"] = [
      {
        id: 5,
        status: "open",
        payment: { id: 2, amount: "1230.00", purpose: "final", status: "pending" },
        booking_id: 7,
        booking_number: "BS-STEPS",
        booking_status: "waiting_approval",
        customer_name: "Arun Kumar",
        mechanic_name: "Suresh M",
        created_at: "2026-12-01T10:00:00+05:30",
      },
    ];
    replies["/payments/refunds/"] = [];
    renderPage(<AdminDisputesPage />, { role: "admin" });
    await userEvent.click(await screen.findByRole("button", { name: "Not received" }));
    const reject = screen.getByRole("button", { name: "Reject payment" });
    expect(reject).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Reason (both sides see this)"), "No credit");
    await userEvent.click(reject);
    await waitFor(() => expect(posted("/payments/disputes/5/decide/")).toBeTruthy());
    expect(posted("/payments/disputes/5/decide/")?.body).toContain('"decision":"reject"');
  });
});

describe("step 8: handover", () => {
  it("knows when proof is due", () => {
    expect(handoverLegDue(booking({ status: "on_the_way" }))).toBe("pickup");
    expect(handoverLegDue(booking({ status: "return_on_the_way" }))).toBe("return");
    expect(handoverLegDue(booking({ status: "in_service" }))).toBeNull();
    expect(
      handoverLegDue(booking({ status: "on_the_way", service_mode: "workshop_visit" })),
    ).toBeNull();
    const onTheWay = booking({ status: "on_the_way", handovers: [record()] });
    expect(handoverPending(onTheWay)).toBe(true);
    onTheWay.handovers = [record({ verified_at: "2026-12-01T10:00:00+05:30" })];
    expect(handoverPending(onTheWay)).toBe(false);
    expect(handoverPending({ ...onTheWay, status: "return_on_the_way" })).toBe(true);
  });

  it("checks the form before uploading", () => {
    expect(handoverFormError({ photos: 1, odometer: "100", fuel: "half" })).toMatch(/2 photos/);
    expect(handoverFormError({ photos: 2, odometer: "12.5", fuel: "half" })).toMatch(/odometer/);
    expect(handoverFormError({ photos: 2, odometer: "100", fuel: "" })).toMatch(/fuel/);
    expect(handoverFormError({ photos: 2, odometer: "100", fuel: "half" })).toBeNull();
  });

  it("uploads proof, then verifies the customer's OTP", async () => {
    const first = renderPage(<HandoverPanel booking={booking({ status: "on_the_way" })} />, {
      role: "mechanic",
    });
    await userEvent.upload(screen.getByLabelText(/Vehicle photos/), [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.jpg", { type: "image/jpeg" }),
    ]);
    await userEvent.type(screen.getByLabelText("Odometer (km)"), "12500");
    await userEvent.selectOptions(screen.getByLabelText("Fuel level"), "half");
    await userEvent.click(screen.getByRole("button", { name: "Save proof and send OTP" }));
    await waitFor(() => expect(posted("/bookings/7/handover/")).toBeTruthy());
    first.unmount();

    renderPage(
      <HandoverPanel booking={booking({ status: "on_the_way", handovers: [record()] })} />,
      { role: "mechanic" },
    );
    await userEvent.type(screen.getByLabelText("Customer OTP"), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Verify OTP" }));
    await waitFor(() => expect(posted("/handover/verify/")?.body).toContain("123456"));
  });

  it("points the customer to the OTP", () => {
    const waiting = booking({ status: "on_the_way", handovers: [record()] });
    renderPage(<HandoverSummary booking={waiting} isCustomer />, { role: "customer" });
    expect(screen.getByText(/handover OTP is in Notifications/)).toBeInTheDocument();
  });
});

describe("step 9: alerts open the right screen", () => {
  it.each([
    [{ booking_id: 7, screen: "billing" }, "/bookings/7/billing"],
    [{ booking_id: 7, screen: "work-approval" }, "/bookings/7/work-approval"],
    [{ booking_id: 7, screen: "booking" }, "/bookings/7"],
    [{ booking_id: 7 }, "/bookings/7"],
    [{ booking_id: 7, screen: "disputes" }, "/admin/disputes"],
    [{}, null],
  ])("%o -> %s", (data, path) => {
    expect(notificationPath({ data })).toBe(path);
  });
});
