import { describe, expect, it } from "vitest";
import { ago, ordinal } from "@/lib/format";

describe("display helpers", () => {
  const now = Date.parse("2026-12-01T15:00:00Z");
  it.each([
    ["2026-12-01T15:00:20Z", "just now"],
    ["2026-12-01T14:48:00Z", "12 min ago"],
    ["2026-12-01T12:00:00Z", "3 h ago"],
    ["2026-11-28T15:00:00Z", "3 days ago"],
  ])("%s is %s", (iso, text) => expect(ago(iso, now)).toBe(text));

  it.each([[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [11, "11th"], [12, "12th"], [13, "13th"], [21, "21st"], [22, "22nd"], [23, "23rd"], [111, "111th"]])(
    "%i is %s", (n, text) => expect(ordinal(n)).toBe(text),
  );
});
