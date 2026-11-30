import { describe, expect, it } from "vitest";
import { hourLabel, SHOWING_DAY } from "@/lib/slots";

describe("slot hours as words", () => {
  it.each([
    [0, "12 AM"], [8, "8 AM"], [10, "10 AM"], [12, "12 PM"], [16, "4 PM"], [18, "6 PM"],
  ])("hour %i reads %s", (hour, label) => {
    expect(hourLabel(hour)).toBe(label);
  });

  it("the showing day runs from the first slot's start to the last slot's end", () => {
    expect(SHOWING_DAY).toBe("10 AM to 6 PM");
  });
});
