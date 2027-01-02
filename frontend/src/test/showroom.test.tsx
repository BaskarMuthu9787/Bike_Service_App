import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CancelBookingPanel from "../components/CancelBookingPanel";
import CarPartsPanel, { CarPartsStatus } from "../components/CarPartsPanel";
import AdminShowroomsPage from "../features/admin/AdminShowroomsPage";
import BookingDetailPage from "../features/bookings/BookingDetailPage";
import BookingWorkApprovalPage from "../features/bookings/BookingWorkApprovalPage";
import ShowroomPortal from "../features/showroom/ShowroomPortal";
import { owesCancellationCharge } from "../lib/cancelBooking";
import { partStatusText } from "../lib/carParts";
import { notificationPath } from "../lib/notificationLink";
import { homePathForRole } from "../lib/roleHome";
import type { Booking } from "../types";
import { renderPage } from "./renderPage";

const sent: { url: string; method: string; body: unknown }[] = [];
/** Replies by the end of the address; the longest match wins. */
function server(replies: Record<string, unknown>) {
  sent.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: Request | string, init?: RequestInit) => {
    const r = input instanceof Request ? input : new Request(new URL(input, "http://x"), init);
    sent.push({ url: r.url, method: r.method, body: r.method === "GET" ? null : await r.clone().json().catch(() => null) });
    const key = Object.keys(replies).filter((k) => r.url.includes(k)).sort((a, b) => b.length - a.length)[0];
    return new Response(JSON.stringify(key ? replies[key] : []), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const place = {
  id: 1, name: "Skoda Guindy", brand: "Skoda", phone: "044 1", address: "Guindy", hours: "", latitude: "13.01",
  longitude: "80.2", photo: null, approximate: true,
};
const facts = {
  part: 5, name: "Front strut", part_number: "", quantity: 2, has_photo: false, reference: "BS1", car: "Skoda Slavia", year: 2023,
  fuel: "Petrol", vin: "TMBZZZPA1PG000123", garage: { name: "Karthik Auto Works", phone: "98", lat: 13, lng: 80 },
};
const request = { ...facts, id: 7, status: "waiting", asked_at: "2027-01-02T10:00:00Z", can_change: true, answer: null };
const order = {
  ...facts, status: "ordered", ready: false, price: "100.00", total: "200.00", collect_by: "customer", collector: "",
  ordered_at: "", expected_on: "2027-01-09", bill_number: "", has_bill_photo: false,
};
const approved = { "/me/": { approval_status: "approved", showroom: place }, "/requests/": [request], "/orders/": [order] };
const portal = (tab = "requests") =>
  renderPage(<ShowroomPortal />, { role: "car_showroom", path: `/showroom?tab=${tab}`, route: "/showroom" });

describe("showroom page", () => {
  it("answers a garage with a price and a date", async () => {
    server(approved);
    portal();
    fireEvent.change(await screen.findByLabelText("Price of one, with GST ₹"), { target: { value: "11800" } });
    fireEvent.change(screen.getByLabelText("Comes on (empty = in stock)"), { target: { value: "2099-01-09" } });
    fireEvent.click(screen.getByRole("button", { name: "Send price" }));
    await waitFor(() =>
      expect(sent.find((s) => s.url.endsWith("/requests/7/answer/"))?.body).toEqual({
        price: "11800", kind: "genuine", ready_on: "2099-01-09", note: "",
      }),
    );
  });
  it("can say that the part is not there", async () => {
    server(approved);
    portal();
    fireEvent.click(await screen.findByRole("button", { name: "We do not have it" }));
    await waitFor(() => expect(sent.at(-3) && sent.some((s) => JSON.stringify(s.body) === '{"no_stock":true}')).toBe(true));
  });
  it("sees who collects, the money to take, and says the part is ready", async () => {
    server(approved);
    portal("orders");
    await screen.findByText("The car owner collects it and pays you ₹200.00.");
    fireEvent.click(screen.getByRole("button", { name: "Part is ready" }));
    await waitFor(() => expect(sent.some((s) => s.url.endsWith("/orders/5/ready/"))).toBe(true));
  });
  it("waits for the admin and shows why it was refused", async () => {
    server({ "/me/": { approval_status: "pending", showroom: place } });
    portal();
    await screen.findByText("Waiting for approval");
    expect(sent.some((s) => s.url.includes("/requests/"))).toBe(false);
    cleanup();
    server({ "/me/": { approval_status: "rejected", rejection_reason: "Wrong person", showroom: place } });
    portal();
    await screen.findByText("Reason: Wrong person");
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    expect(await screen.findByLabelText("Car brand")).toBeTruthy();
  });
  it("lets new staff choose their showroom from our map", async () => {
    server({ "/me/": { approval_status: null, showroom: null }, "/choices/": [{ id: 4, name: "Skoda Guindy", address: "Guindy" }] });
    portal();
    fireEvent.change(await screen.findByLabelText("Car brand"), { target: { value: "Skoda" } });
    fireEvent.change(await screen.findByLabelText("Showroom"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Send for approval" }));
    await waitFor(() => expect(sent.find((s) => s.method === "POST")?.body).toEqual({ showroom: 4 }));
  });
  it("opens from login and from an alert", () => {
    expect(homePathForRole("car_showroom")).toBe("/showroom");
    expect(notificationPath({ data: { screen: "showroom" } })).toBe("/showroom");
    expect(notificationPath({ data: { screen: "showrooms" } })).toBe("/admin/showrooms");
  });
});

describe("admin", () => {
  it("must give a reason to refuse a showroom", async () => {
    server({ "/admin/": [{ id: 3, person: "Divya", email: "d@x.com", phone: null, on_our_map: true, approval_status: "pending", rejection_reason: "", showroom: place }] });
    renderPage(<AdminShowroomsPage />, { role: "admin" });
    fireEvent.click(await screen.findByRole("button", { name: "Do not approve" }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({ approve: true }));
  });
});

const car = {
  id: 9, vertical: "car", status: "in_service", customer: 1, car_detail: { brand: "Skoda", model: "Slavia", year: 2023 },
  repair_options: [{ id: 1, work_type: "suspension", display_label: "Suspension", description: "", labour_amount: "1500.00", parts_amount: "0.00", line_total: "1500.00", customer_decision: "pending" }],
  car_parts: [],
} as unknown as Booking;

describe("garage and customer", () => {
  it("asks only showrooms that reply in the app", async () => {
    const row = {
      id: 5, name: "Front strut", part_number: "", quantity: 1, status: "asking", chosen_quote: null, listed_quote: null, repair_option: null,
      decision: null, expected_on: null, bill_number: "", collect_by: "garage", listed_collect_by: "", collect_fee: "0", run_status: null, run_name: "",
      ready: false, has_photo: false, has_bill_photo: false, quotes: [],
      asks: [{ showroom: 2, name: "Skoda Ambattur", status: "no_stock", status_label: "Showroom does not have it" }],
    };
    const near = (id: number, name: string, has_login: boolean) => ({ id, name, has_login, lat: 13, lng: 80, km: 1, collect_fee: "50", phone: "", address: "", hours: "", photo: null, approximate: false });
    server({
      "/car-parts/": { vin: "TMBZZZPA1PG000123", parts: [row] },
      "/showrooms/": { brand: "Skoda", garage: { lat: 13, lng: 80 }, showrooms: [near(1, "Skoda Guindy", true), near(2, "Skoda Ambattur", true), near(3, "Skoda OMR", false)] },
    });
    renderPage(<CarPartsPanel booking={car} />, { role: "mechanic" });
    fireEvent.click(await screen.findByRole("button", { name: "Ask Skoda Guindy in the app" }));
    await waitFor(() => expect(sent.find((s) => s.url.endsWith("/car-parts/5/ask/"))?.body).toEqual({ showrooms: [1] }));
    expect(screen.getByText("Showroom does not have it")).toBeTruthy();
    expect(screen.getByText("Add photo of the old part")).toBeTruthy();
  });
  const approval = (booking: object) => {
    server({ "/bookings/9/": booking });
    renderPage(<BookingWorkApprovalPage />, { role: "customer", path: "/bookings/9/work-approval", route: "/bookings/:id/work-approval" });
  };
  it.each(["car", "bike"] as const)("shows %s repairs as cards on a phone", async (vertical) => {
    approval({ ...car, vertical, status: "awaiting_repair_approval" });
    expect((await screen.findByRole("table")).className).toContain("hidden");
    const card = screen.getAllByText("Suspension")[0].closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Do now" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm my repairs" }));
    await waitFor(() => expect(sent.find((s) => s.url.endsWith("/decide-repairs/"))?.body).toMatchObject({ decisions: [{ id: 1, decision: "approve" }] }));
  });
  it.each([["car", "garage"], ["bike", "mechanic"]] as const)("tells the %s customer that the %s is working after approval", async (vertical, who) => {
    const options = car.repair_options!.map((o) => ({ ...o, customer_decision: "approved" }));
    server({ "/bookings/9/": { ...car, vertical, repair_options: options, service_type: "periodic_service", reference: "BS9", latitude: "12.98", longitude: "80.22", created_at: "2027-01-02T10:00:00Z", service_mode: "workshop_visit", estimate_items: [], status_history: [], leg_assignments: [], total_amount: "0.00" } });
    renderPage(<BookingDetailPage />, { role: "customer", path: "/bookings/9", route: "/bookings/:id" });
    await screen.findByText("Repairs approved");
    expect(screen.getByText(`You approved the repairs. The ${who} is working on them.`)).toBeTruthy();
    expect(screen.queryByText(/The mechanic is checking your vehicle/)).toBeNull();
  });
  it("warns the mechanic when the same job is on the list twice", async () => {
    server({ "/bookings/9/": { ...car, vertical: "bike", repair_options: [], mechanic_detail: { user: { id: 1 } } } });
    renderPage(<BookingWorkApprovalPage />, { role: "mechanic", path: "/bookings/9/work-approval", route: "/bookings/:id/work-approval" });
    const money = await screen.findAllByRole("spinbutton");
    fireEvent.change(money[0], { target: { value: "300" } });
    // The second row is still empty, so it is not sent and not a repeat.
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(money[2], { target: { value: "200" } });
    expect(screen.getByRole("alert").textContent).toContain("Engine oil change is on the list more than once");
    fireEvent.change(screen.getAllByPlaceholderText("Optional")[1], { target: { value: "Gear oil" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getAllByPlaceholderText("Optional")[1], { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Send list to customer" }));
    await waitFor(() => expect(sent.some((s) => s.method === "POST")).toBe(true));
  });
  it("says when a part is ready or sent", () => {
    const ordered = { status: "ordered", expected_on: "2027-01-09", ready: true } as const;
    expect(partStatusText(ordered)).toBe("Ready at the showroom");
    expect(partStatusText({ ...ordered, collect_by: "delivery" })).toBe("Sent by the showroom");
  });
});

describe("cancelling a car job", () => {
  const costs = {
    cancellation_fee: "0.00", other_charges: "1180.00", total: "1180.00", advance_paid: "0.00", amount_due: "1180.00", refund: "0.00",
    lines: [{ label: "Front strut (genuine)", amount: "1000.00" }, { label: "GST", amount: "180.00" }],
  };
  it("shows each cost and sends the total the customer saw", async () => {
    server({ "/cancel-quote/": costs, "/cancel/": car });
    renderPage(<CancelBookingPanel booking={car} isCustomer onCancelled={() => {}} />, { role: "customer" });
    await screen.findByText("Cancelling now costs ₹1180.00");
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(screen.getByText("Front strut (genuine)")).toBeTruthy();
    expect(screen.queryByText(/Cancellation fee/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Cancel reason"), { target: { value: "Too slow" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm cancel · ₹1180.00" }));
    await waitFor(() => expect(sent.find((s) => s.url.endsWith("/cancel/"))?.body).toEqual({ reason: "Too slow", agreed_total: "1180.00" }));
  });
  it("lets the customer pay a car charge that has no cancellation fee", () => {
    const off = { ...car, status: "cancelled", cancellation_fee: "0.00", amount_due: "1180.00" } as Booking;
    expect(owesCancellationCharge(off)).toBe(true);
    expect(owesCancellationCharge({ ...off, amount_due: "0.00" })).toBe(false);
  });
  it("tells the customer that the paid part is theirs", () => {
    const part = { id: 5, repair_option: 1, name: "Front strut", quantity: 1, status: "ordered", collect_by: "garage", expected_on: null };
    const off = {
      ...car, status: "cancelled", total_amount: "1180.00", car_parts: [part],
      repair_options: car.repair_options!.map((o) => ({ ...o, customer_decision: "approved" })),
    } as unknown as Booking;
    renderPage(<CarPartsStatus booking={off} isCustomer />, { role: "customer" });
    expect(screen.getByText("Parts you pay for")).toBeTruthy();
    expect(screen.getByText(/These parts are yours/)).toBeTruthy();
  });
});
