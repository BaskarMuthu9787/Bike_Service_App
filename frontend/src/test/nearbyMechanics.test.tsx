import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NearbyMechanics from "../components/dashboard/NearbyMechanics";
import { kmBetween, pinShifts, shopPlace } from "../lib/mapPins";
import type { MechanicProfile } from "../types";
import { renderPage } from "./renderPage";

vi.mock("../components/MechanicsMap", () => ({
  default: ({ pins, onSelect }: { pins: { id: number; name: string }[]; onSelect: (id: number) => void }) => (
    <div>
      {pins.map((p) => (
        <button key={p.id} onClick={() => onSelect(p.id)}>{`pin ${p.name}`}</button>
      ))}
    </div>
  ),
}));

const mechanic = (id: number, name: string, extra: object) => ({
  id,
  user: { id, full_name: name },
  experience_years: 5,
  rating_avg: "0",
  rating_count: 0,
  jobs_completed: 0,
  base_latitude: "13.04",
  base_longitude: "80.233",
  ...extra,
});

function stub(nearby: object[], reviews: object[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request | string) => {
      const url = typeof input === "string" ? input : input.url;
      const body = url.includes("/reviews/mechanic/") ? reviews : url.includes("/mechanics/nearby/") ? nearby : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

const show = () =>
  renderPage(<NearbyMechanics lat={13.0827} lng={80.2707} hasSavedLocation vertical="bike" />, { role: "customer" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("mechanics near the customer", () => {
  it("opens reviews and the number of jobs done from a pin", async () => {
    stub(
      [
        mechanic(1, "Suresh M", { rating_avg: "5.00", rating_count: 4, jobs_completed: 10 }),
        mechanic(2, "Ravi K", { base_latitude: "13.08", base_longitude: "80.27" }),
      ],
      [{ id: 9, rating: 5, comment: "Fixed it the same day", customer_name: "Arun" }],
    );
    show();
    fireEvent.click(await screen.findByRole("button", { name: "pin Suresh M" }));
    expect(await screen.findByText("Fixed it the same day")).toBeInTheDocument();
    expect(screen.getByText("Jobs done").nextSibling).toHaveTextContent("10");
    expect(screen.getByRole("link", { name: "Request this mechanic" })).toHaveAttribute(
      "href",
      expect.stringContaining("mechanic=1"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    // Nearest shop first.
    const names = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(names[0]).toContain("Ravi K");
  });

  it("says so when nobody is online", async () => {
    stub([], []);
    show();
    expect(await screen.findByText(/No mechanic is online nearby/)).toBeInTheDocument();
  });
});

describe("map pins", () => {
  it("uses the shop, or the mechanic's own place when no shop is saved", () => {
    const m = { base_latitude: "13.04", base_longitude: "80.23", current_latitude: "12.9", current_longitude: "80.1" };
    expect(shopPlace(m as unknown as MechanicProfile)).toEqual({ lat: 13.04, lng: 80.23 });
    expect(shopPlace({ ...m, base_latitude: null } as unknown as MechanicProfile)).toEqual({ lat: 12.9, lng: 80.1 });
    expect(shopPlace({} as MechanicProfile)).toBeNull();
  });

  it("puts shops at the same place side by side", () => {
    const shifts = pinShifts(
      [
        { id: 1, lat: 13.04, lng: 80.233 },
        { id: 2, lat: 13.04, lng: 80.233 },
        { id: 3, lat: 13.09, lng: 80.2 },
      ],
      34,
    );
    expect([shifts.get(1), shifts.get(2), shifts.get(3)]).toEqual([-17, 17, 0]);
  });

  it("measures distance", () => {
    expect(kmBetween({ lat: 13.0827, lng: 80.2707 }, { lat: 13.04, lng: 80.233 })).toBeCloseTo(6.27, 1);
  });
});
