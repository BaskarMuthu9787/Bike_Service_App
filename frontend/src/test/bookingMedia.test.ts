import { describe, expect, it } from "vitest";
import {
  classifyBookingMediaFile,
  formatMegabytes,
  BOOKING_MEDIA_MAX_FILES,
} from "../lib/bookingMediaLimits";

function fakeFile(name: string, type: string): File {
  return new File([new Uint8Array(8)], name, { type });
}

describe("booking media helpers", () => {
  it("accepts image video and pdf only", () => {
    expect(classifyBookingMediaFile(fakeFile("a.jpg", "image/jpeg"))).toBe("image");
    expect(classifyBookingMediaFile(fakeFile("a.mp4", "video/mp4"))).toBe("video");
    expect(classifyBookingMediaFile(fakeFile("a.pdf", "application/pdf"))).toBe("pdf");
    expect(classifyBookingMediaFile(fakeFile("a.txt", "text/plain"))).toBeNull();
  });

  it("caps booking uploads at 8 files", () => {
    expect(BOOKING_MEDIA_MAX_FILES).toBe(8);
    expect(formatMegabytes(10 * 1024 * 1024)).toBe("10 MB");
  });
});
