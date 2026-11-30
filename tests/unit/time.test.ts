import { describe, expect, it } from "vitest";
import { addDays, dayLabel, formatClock, torontoParts } from "@/lib/time";

describe("Toronto time", () => {
  it("uses the Toronto calendar, not the server's UTC date", () => {
    // 04:30 UTC on 2 Dec is 11:30 PM on 1 Dec in Toronto
    expect(torontoParts(Date.parse("2026-12-02T04:30:00Z"))).toEqual({ date: "2026-12-01", hour: 23, minute: 30 });
  });

  it("follows the March clock change: 15:00 UTC is 10 AM before 14 Mar 2027 and 11 AM after", () => {
    expect(torontoParts(Date.parse("2027-03-12T15:00:00Z")).hour).toBe(10);
    expect(torontoParts(Date.parse("2027-03-15T15:00:00Z")).hour).toBe(11);
  });

  it("follows the November clock change too", () => {
    expect(torontoParts(Date.parse("2026-10-30T14:00:00Z")).hour).toBe(10); // EDT, UTC-4
    expect(torontoParts(Date.parse("2026-11-02T15:00:00Z")).hour).toBe(10); // EST, UTC-5
  });

  it("formats clock times and day labels for people", () => {
    expect(formatClock(Date.parse("2026-12-01T21:42:00Z"))).toBe("4:42 PM");
    expect(formatClock(Date.parse("2026-12-01T17:00:00Z"))).toBe("12:00 PM");
    expect(dayLabel("2026-12-01")).toBe("Tue Dec 1");
  });

  it("adds calendar days across month and year ends", () => {
    expect(addDays("2026-11-28", 6)).toBe("2026-12-04");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
