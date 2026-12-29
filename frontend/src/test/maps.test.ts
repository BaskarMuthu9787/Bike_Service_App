import { describe, expect, it } from "vitest";
import {
  googleMapsDirectionsUrl,
  mechanicMapPoint,
  roundGpsCoord,
} from "../lib/maps";
import { resolveMediaUrl } from "../lib/mediaUrl";

describe("maps and media helpers", () => {
  it("rounds GPS coordinates to 6 decimals", () => {
    expect(roundGpsCoord(13.0060004)).toBe(13.006);
  });

  it("builds a Google Maps directions URL", () => {
    const url = googleMapsDirectionsUrl(13.0, 80.2, 13.1, 80.3);
    expect(url).toContain("google.com/maps/dir");
    expect(url).toContain("origin=13,80.2");
  });

  it("uses workshop base coords for visit mode", () => {
    const point = mechanicMapPoint(
      {
        base_latitude: 13.006,
        base_longitude: 80.257,
        current_latitude: 13.1,
        current_longitude: 80.3,
      },
      "workshop_visit",
    );
    expect(point).toEqual({ lat: 13.006, lng: 80.257 });
  });

  it("returns null for empty media", () => {
    expect(resolveMediaUrl(null)).toBeNull();
  });
});
