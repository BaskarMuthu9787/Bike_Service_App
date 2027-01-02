import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CarPartsPanel, { CarPartsStatus } from "../components/CarPartsPanel";
import RegisterWorkshop from "../features/mechanics/RegisterWorkshop";
import { approvedLines } from "../lib/approvedWork";
import { advanceLabel } from "../lib/cancelBooking";
import { advanceCoversBill } from "../lib/finalBill";
import { workTypesFor } from "../lib/repairWorkTypes";
import { rideSteps } from "../lib/rideSteps";
import { tripFee, tripFeeDetail } from "../lib/tripFee";
import PartsRun from "../components/PartsRun";
import ShowroomMap from "../components/ShowroomMap";
import BookingWorkApprovalPage from "../features/bookings/BookingWorkApprovalPage";
import type { Booking, BookingLegAssignment, GaragePart } from "../types";
import { renderPage } from "./renderPage";

const listed = {
  id: 5, repair_option: 1, name: "Front strut", part_number: "54651", quantity: 2, status: "ordered", showroom: "ABC",
  kind_label: "Genuine", price: "2360.00", bill_price: "2000.00", bill_description: "Front strut (genuine, no. 54651)",
  ready_on: null, expected_on: "2027-01-04", collect_by: "garage", collect_km: "5.00", collect_fee: "50.00",
  trip_description: "Collecting parts from ABC (5.00 km)", phone: "044 1", run: 3,
  place: { address: "Guindy", lat: 13.01, lng: 80.2 },
};
const job = {
  id: 9, vertical: "car", status: "in_service", service_mode: "workshop_visit",
  car_detail: { id: 1, brand: "Hyundai", model: "i20", year: 2020, registration_number: "TN01", is_primary: true },
  repair_options: [
    { id: 1, work_type: "suspension", display_label: "Suspension", description: "", labour_amount: "600.00", parts_amount: "4150.00", line_total: "4750.00", customer_decision: "approved" },
  ],
  car_parts: [listed],
} as unknown as Booking;

const sent: { url: string; method: string; body: unknown }[] = [];
function server(reply: unknown) {
  sent.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (r: Request) => {
    sent.push({ url: r.url, method: r.method, body: r.method === "GET" ? null : await r.clone().json().catch(() => null) });
    return new Response(JSON.stringify(reply), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const part = (extra: Partial<GaragePart>): GaragePart => ({
  id: 5, name: "Front strut", part_number: "", quantity: 1, status: "asking", chosen_quote: 1, listed_quote: null,
  repair_option: null, decision: null, expected_on: null, bill_number: "",
  collect_by: "garage", listed_collect_by: "garage", collect_fee: "50.00", run_status: null, run_name: "", ready: false, has_photo: false, has_bill_photo: false, asks: [],
  quotes: [{ id: 1, place: null, showroom: "ABC Hyundai", phone: "", price: "2360.00", kind: "genuine", kind_label: "Genuine", ready_on: null, note: "" }],
  ...extra,
});

describe("car prices", () => {
  it("charges cars 10 per km and bikes 4, both at least 50", () => {
    expect([tripFee(20, "car"), tripFee(20, "bike"), tripFee(2, "car")]).toEqual([200, 80, 50]);
    expect(tripFeeDetail(20, 200, "car")).toBe("20 km × ₹10/km");
  });
  it("says the car advance is optional and sees when it covers the bill", () => {
    expect(advanceLabel({ vertical: "car" })).toContain("1,000");
    expect(advanceLabel({ vertical: "bike" })).toBe("advance");
    const bill = (advance: string, due: string) =>
      advanceCoversBill({ ...job, total_amount: "116.82", advance_paid: advance, amount_due: due });
    expect([bill("1000", "0"), bill("0", "116.82")]).toEqual([true, false]);
  });
  it("offers car jobs for cars only", () => {
    expect(workTypesFor("car").some((w) => w.value === ("chain_sprocket" as string))).toBe(false);
    expect(workTypesFor("bike").some((w) => w.value === ("ac_repair" as string))).toBe(false);
  });
});

describe("showroom parts", () => {
  it("puts each showroom part on its own bill line, and the rest together", () => {
    expect(approvedLines(job).map((l) => [l.description, l.quantity, l.unit_price])).toEqual([
      ["Suspension", 1, 600],
      ["Front strut (genuine, no. 54651)", 2, 2000],
      ["Collecting parts from ABC (5.00 km)", 1, 50],
      ["Parts — Suspension", 1, 100],
    ]);
  });
  it("leaves the part off the bill when the car owner pays the showroom", () => {
    const own = {
      ...job,
      repair_options: [{ ...job.repair_options![0], parts_amount: "0.00" }],
      car_parts: [{ ...listed, collect_by: "customer", collect_fee: "0.00" }],
    } as unknown as Booking;
    expect(approvedLines(own).map((l) => l.description)).toEqual(["Suspension"]);
  });
  it("shows Waiting for parts in the tracking and to the customer", () => {
    const { steps, current } = rideSteps(job);
    expect(steps[current].label).toBe("Waiting for parts");
    expect(steps[current].text).toContain("4 Jan 2027");
    const arrived = { ...job, car_parts: [{ ...listed, status: "arrived" }] } as unknown as Booking;
    expect(rideSteps(arrived).steps[current].label).toBe("In service");
    renderPage(<CarPartsStatus booking={job} />);
    expect(screen.getByText("Waiting for parts")).toBeTruthy();
    expect(screen.getByText("Ordered, expected 4 Jan 2027")).toBeTruthy();
  });
  it("lets the garage order only what the customer approved", async () => {
    server({ vin: "MALBB51BLCM123456", parts: [part({ decision: "pending", listed_quote: 1 })] });
    renderPage(<CarPartsPanel booking={job} />, { role: "mechanic" });
    await screen.findByText("Waiting for the customer's answer");
    expect(screen.queryByRole("button", { name: "I ordered this part" })).toBeNull();
    cleanup();
    server({ vin: "", parts: [part({ decision: "approved", listed_quote: 1 })] });
    renderPage(<CarPartsPanel booking={job} />, { role: "mechanic" });
    fireEvent.change(await screen.findByLabelText("Will come on"), { target: { value: "2099-01-05" } });
    fireEvent.click(screen.getByRole("button", { name: "I ordered this part" }));
    await waitFor(() => expect(sent.find((s) => s.url.endsWith("/car-parts/5/order/"))?.body).toEqual({ expected_on: "2099-01-05" }));
  });
  it("is not shown for a bike", () => {
    server({});
    renderPage(<CarPartsPanel booking={{ ...job, vertical: "bike" }} />, { role: "mechanic" });
    expect(screen.queryByText("Parts from the showroom")).toBeNull();
    expect(sent).toHaveLength(0);
  });
});

describe("who brings the part", () => {
  it("tells the car owner where to go and what to pay", async () => {
    server({});
    const own = { ...job, car_parts: [{ ...listed, collect_by: "customer" }] } as unknown as Booking;
    renderPage(<CarPartsStatus booking={own} isCustomer />);
    expect(screen.getByText("₹4720.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "I have the part" }));
    await waitFor(() => expect(sent.some((s) => s.url.endsWith("/car-parts/5/collected/"))).toBe(true));
  });
  it("lets the customer choose to collect while answering the list", async () => {
    const asking = {
      ...job, status: "awaiting_repair_approval", customer: 1,
      repair_options: [{ ...job.repair_options![0], customer_decision: "pending" }],
      car_parts: [{ ...listed, status: "asking" }],
    };
    server(asking);
    renderPage(<BookingWorkApprovalPage />, { role: "customer", path: "/bookings/9/work-approval", route: "/bookings/:id/work-approval" });
    fireEvent.click(await screen.findByLabelText(/I collect it myself and pay ₹4720.00/));
    fireEvent.click(screen.getAllByRole("button", { name: "Do now" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm my repairs" }));
    await waitFor(() =>
      expect(sent.find((s) => s.url.endsWith("/decide-repairs/"))?.body).toEqual({
        decisions: [{ id: 1, decision: "approve" }], self_collect_part_ids: [5],
      }),
    );
  });
  it("guides a colleague: take the parts, then give them to the workshop", async () => {
    server({});
    const run = { id: 3, leg: "parts_collect", status: "active" } as BookingLegAssignment;
    renderPage(<PartsRun booking={job} assignment={run} onDone={() => {}} />, { role: "mechanic" });
    expect(screen.queryByRole("button", { name: "Given to the workshop" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "I have the parts" }));
    await waitFor(() => expect(sent.at(-1)?.url).toContain("/collected/"));
    cleanup();
    const inHand = { ...job, car_parts: [{ ...listed, status: "collected" }] } as unknown as Booking;
    renderPage(<PartsRun booking={inHand} assignment={run} onDone={() => {}} />, { role: "mechanic" });
    fireEvent.click(screen.getByRole("button", { name: "Given to the workshop" }));
    await waitFor(() => expect(sent.at(-1)?.url).toContain("/handed-over/"));
  });
});

describe("showroom map", () => {
  const near = {
    brand: "Skoda", garage: { lat: 13, lng: 80.2 },
    showrooms: [{ id: 1, name: "Skoda Guindy", phone: "044 1", address: "Guindy", lat: 13.01, lng: 80.2, approximate: true, km: 3.2, collect_fee: "50.00" }],
  };
  it("lists this brand's showrooms with distance, price and phone", async () => {
    server(near);
    renderPage(<ShowroomMap booking={job} />, { role: "customer" });
    fireEvent.click(await screen.findByRole("button", { name: /Skoda Guindy/ }));
    expect(screen.getByText("3.2 km")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Call 044 1" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a showroom" })).toBeNull();
  });
  it("still helps when no showroom is known", async () => {
    server({ ...near, showrooms: [] });
    renderPage(<ShowroomMap booking={job} canAdd />, { role: "mechanic" });
    await screen.findByText("We have no Skoda showroom within 50 km yet.");
    expect(screen.getByRole("link", { name: "Search more in Google Maps" }).getAttribute("href")).toContain("Skoda%20spare%20parts");
    expect(screen.getByRole("button", { name: "Add a showroom" })).toBeTruthy();
  });
});

describe("garage registration", () => {
  it("sends what the workshop repairs", async () => {
    server({});
    renderPage(<RegisterWorkshop onDone={() => {}} />, { role: "mechanic" });
    fireEvent.click(screen.getByLabelText("Bikes"));
    expect((screen.getByRole("button", { name: "Submit profile" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Cars"));
    fireEvent.click(screen.getByRole("button", { name: "Submit profile" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ serves_bike: false, serves_car: true, bio: "Car mechanic in Chennai" }));
  });
});
