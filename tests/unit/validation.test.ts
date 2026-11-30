import { describe, expect, it } from "vitest";
import { parseShowing } from "@/lib/validation";
import { torontoToUtc } from "../helpers/payload";

const NOW = torontoToUtc("2026-12-01", 11, 30); // Tue 11:30 AM in Toronto
const good = { city: "toronto", address: "12 Maple Ave", date: "2026-12-03", slot: "12-14", agent_name: "Priya Sharma" };
const fields = (r: ReturnType<typeof parseShowing>) => (r.ok ? [] : r.details.map((d) => d.field));

describe("parseShowing", () => {
  it("accepts a good showing and trims the text", () => {
    const r = parseShowing({ ...good, address: "  12 Maple Ave ", agent_name: " Priya Sharma  ", extra: "ignored" }, NOW);
    expect(r).toEqual({ ok: true, value: good });
  });

  it("lists every bad field at once, in words a realtor understands", () => {
    const r = parseShowing({ city: "atlantis", address: "x", date: "2026-12-09", slot: "9-11", agent_name: "" }, NOW);
    expect(fields(r).sort()).toEqual(["address", "agent_name", "city", "date", "slot"]);
    if (!r.ok) expect(r.details.find((d) => d.field === "city")!.message).toBe("Pick one of the six cities.");
  });

  it("missing fields are reported too", () => {
    expect(fields(parseShowing({}, NOW)).sort()).toEqual(["address", "agent_name", "city", "date", "slot"]);
  });

  it.each([
    ["2026-11-30", false, "yesterday"],
    ["2026-12-01", true, "today"],
    ["2026-12-07", true, "today + 6"],
    ["2026-12-08", false, "today + 7: no forecast yet"],
    ["2026-02-30", false, "not a real date"],
    ["Dec 3", false, "wrong format"],
  ])("date %s is ok=%s (%s)", (date, ok) => {
    expect(parseShowing({ ...good, date, slot: "16-18" }, NOW).ok).toBe(ok);
  });

  it("a slot today that has already started is refused", () => {
    const r = parseShowing({ ...good, date: "2026-12-01", slot: "10-12" }, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.details).toEqual([{ field: "slot", message: "That time has already started today. Pick a later one." }]);
    expect(parseShowing({ ...good, date: "2026-12-01", slot: "12-14" }, NOW).ok).toBe(true);
  });

  it("uses the Toronto date, not the server's UTC date, late in the evening", () => {
    const lateTuesday = torontoToUtc("2026-12-01", 23, 0); // already Wednesday in UTC
    expect(parseShowing({ ...good, date: "2026-12-07" }, lateTuesday).ok).toBe(true);
    expect(parseShowing({ ...good, date: "2026-12-08" }, lateTuesday).ok).toBe(false);
  });

  it("enforces the length limits", () => {
    expect(fields(parseShowing({ ...good, address: "1 Rd" }, NOW))).toEqual(["address"]);
    expect(fields(parseShowing({ ...good, address: "a".repeat(201) }, NOW))).toEqual(["address"]);
    expect(fields(parseShowing({ ...good, agent_name: "a".repeat(101) }, NOW))).toEqual(["agent_name"]);
    expect(fields(parseShowing({ ...good, agent_name: "   " }, NOW))).toEqual(["agent_name"]);
  });

  it("characters the database can't store are field problems, not a 500 later", () => {
    expect(fields(parseShowing({ ...good, address: "12 Main St\u0000" }, NOW))).toEqual(["address"]);
    expect(fields(parseShowing({ ...good, agent_name: "Pri\ud800ya" }, NOW))).toEqual(["agent_name"]); // half an emoji
    expect(parseShowing({ ...good, address: "12 Rue Émile \u{1F3E0}" }, NOW).ok).toBe(true); // accents and whole emoji are fine
  });

  it("counts characters the way the database does (an emoji is one)", () => {
    expect(fields(parseShowing({ ...good, address: "\u{1F3E0}\u{1F3E0}\u{1F3E0}" }, NOW))).toEqual(["address"]); // 3 < 5
  });

  it("wrong types are field problems, not crashes", () => {
    expect(fields(parseShowing({ ...good, address: 42, slot: null }, NOW)).sort()).toEqual(["address", "slot"]);
  });
});
