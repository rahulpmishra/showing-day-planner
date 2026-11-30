import { describe, expect, it } from "vitest";
import { buildWeek, rateSlot } from "@/lib/week";
import { makePayload, torontoToUtc } from "../helpers/payload";

const DAY = "2026-12-01"; // a Tuesday
const at = (date: string, hour: number, minute = 0) => torontoToUtc(date, hour, minute); // "now" in Toronto
const slotOf = (week: ReturnType<typeof buildWeek>, date: string, slot: string) =>
  week.days.find((d) => d.date === date)!.slots.find((s) => s.slot === slot);

describe("which forecast hours belong to a slot", () => {
  it("rain at 10:00 means rain from 9 to 10, so it doesn't touch the 10-12 slot", () => {
    const week = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T10`]: { chance: 90 } } }), at(DAY, 8));
    expect(slotOf(week, DAY, "10-12")!.reason).toMatch(/^Dry/);
  });

  it("rain at 12:00 means rain from 11 to 12, so it counts for 10-12 and not 12-2", () => {
    const week = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T12`]: { chance: 90 } } }), at(DAY, 8));
    expect(slotOf(week, DAY, "10-12")!.reason).toMatch(/^90% chance of rain/);
    expect(slotOf(week, DAY, "12-14")!.reason).toMatch(/^Dry/);
  });

  it("feels-like is a value at the hour, so 10:00 and 11:00 count for 10-12, and 12:00 does not", () => {
    const cold11 = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T11`]: { feels: -15 } } }), at(DAY, 8));
    expect(slotOf(cold11, DAY, "10-12")!.reason).toContain("feels like -15°C");
    const cold12 = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T12`]: { feels: -15 } } }), at(DAY, 8));
    expect(slotOf(cold12, DAY, "10-12")!.reason).toContain("feels like 5°C");
    expect(slotOf(cold12, DAY, "12-14")!.reason).toContain("feels like -15°C");
  });

  it("checks hazard codes at the start, middle and end of the slot", () => {
    const week = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T12`]: { code: 66 } } }), at(DAY, 8));
    expect(slotOf(week, DAY, "10-12")!.band).toBe("Avoid");
    expect(slotOf(week, DAY, "12-14")!.band).toBe("Avoid");
    expect(slotOf(week, DAY, "14-16")!.band).not.toBe("Avoid");
  });

  it("adds up rain over the slot and takes the strongest gust", () => {
    const week = buildWeek(
      makePayload({ start: DAY, hours: { [`${DAY}T11`]: { chance: 60, mm: 0.6, gust: 45 }, [`${DAY}T12`]: { chance: 40, mm: 0.6 } } }),
      at(DAY, 8),
    );
    expect(slotOf(week, DAY, "10-12")!.reason).toBe("60% chance of rain, 1.2 mm, feels like 5°C, gusts to 45 km/h");
  });

  it("treats a missing rain chance as no information, not as an error", () => {
    const week = buildWeek(makePayload({ start: DAY, base: { chance: null } }), at(DAY, 8));
    expect(slotOf(week, DAY, "10-12")!.reason).toMatch(/^Dry/);
  });
});

describe("darkness", () => {
  it("sunset at 4:42 PM leaves 78 minutes of the 4-6 slot in the dark", () => {
    const week = buildWeek(makePayload({ start: DAY, sunset: "16:42" }), at(DAY, 8));
    const late = slotOf(week, DAY, "16-18")!;
    expect(late.score).toBe(100 - 25);
    expect(late.reason).toContain("dark after 4:42 PM");
    expect(slotOf(week, DAY, "14-16")!.reason).not.toContain("dark");
  });

  it("sunset at 5:30 PM leaves 30 minutes dark: the smaller penalty", () => {
    const week = buildWeek(makePayload({ start: DAY, sunset: "17:30" }), at(DAY, 8));
    expect(slotOf(week, DAY, "16-18")!.score).toBe(100 - 10);
  });
});

describe("the week", () => {
  it("is today plus 6 days, by the Toronto calendar, with an early-look tag on days 5-7", () => {
    // 11:30 PM in Toronto is already the next day in UTC; the week must still start today
    const week = buildWeek(makePayload({ start: DAY }), at(DAY, 23, 30));
    expect(week.days.map((d) => d.date)).toEqual([
      "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07",
    ]);
    expect(week.days.map((d) => d.early_look)).toEqual([false, false, false, false, true, true, true]);
    expect(week.days[0]).toMatchObject({ label: "Tue Dec 1", sunset: "4:42 PM", high: 6, low: -1 });
  });

  it("the day's rain chance, rain, snow and gusts cover the showing hours only (10 AM-6 PM)", () => {
    const night = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T03`]: { chance: 97, mm: 8, gust: 70 } } }), at(DAY, 8));
    expect(night.days[0]).toMatchObject({ precip_chance: 0, precip_mm: 0, gust_max: 10 });
    const afternoon = buildWeek(
      makePayload({ start: DAY, hours: { [`${DAY}T15`]: { chance: 60, mm: 1.5, snow: 0.4, gust: 45 } } }),
      at(DAY, 8),
    );
    expect(afternoon.days[0]).toMatchObject({ precip_chance: 60, precip_mm: 1.5, snow_cm: 0.4, gust_max: 45 });
  });

  it("hides today's slots that have already started", () => {
    const week = buildWeek(makePayload({ start: DAY }), at(DAY, 12, 0));
    expect(week.days[0].slots.map((s) => s.slot)).toEqual(["14-16", "16-18"]);
    const evening = buildWeek(makePayload({ start: DAY }), at(DAY, 16, 0));
    expect(evening.days[0].slots).toEqual([]);
    expect(evening.days[0].rank).toBeNull();
  });

  it("drops days the forecast doesn't cover (an old cached copy)", () => {
    const week = buildWeek(makePayload({ start: DAY, days: 4 }), at("2026-12-02", 8));
    expect(week.days.map((d) => d.date)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04"]);
  });

  it("works across the March clock change", () => {
    const start = "2027-03-12";
    const week = buildWeek(makePayload({ start, days: 5, hours: { "2027-03-15T12": { chance: 80 } } }), at(start, 8));
    expect(slotOf(week, "2027-03-15", "10-12")!.reason).toMatch(/^80% chance of rain/);
    expect(slotOf(week, "2027-03-15", "12-14")!.reason).toMatch(/^Dry/);
  });
});

describe("ranking", () => {
  // Make every slot Great except the ones we spoil
  const payload = makePayload({
    start: DAY,
    sunset: "18:30",
    hours: {
      [`${DAY}T11`]: { chance: 40 }, // Tue 10-12: 75
      [`${DAY}T13`]: { code: 95 }, // Tue 12-2: Avoid (score would be 100)
      "2026-12-02T11": { chance: 55 }, // Wed 10-12: 60
    },
  });
  const week = buildWeek(payload, at(DAY, 8));

  it("sorts best to worst, ties go to the sooner slot, Avoid comes last", () => {
    const first = week.ranked.slice(0, 3).map((s) => `${s.date} ${s.slot}`);
    expect(first).toEqual(["2026-12-01 14-16", "2026-12-01 16-18", "2026-12-02 12-14"]);
    expect(week.ranked.at(-1)).toMatchObject({ date: DAY, slot: "12-14", band: "Avoid" });
    expect(week.ranked.map((s) => s.rank)).toEqual(week.ranked.map((_, i) => i + 1));
  });

  it("puts the rank on each slot in the day cards too", () => {
    expect(slotOf(week, DAY, "14-16")!.rank).toBe(1);
  });

  it("best times are the top 3 that are not Avoid", () => {
    expect(week.best).toHaveLength(3);
    expect(week.best.every((s) => s.band !== "Avoid")).toBe(true);
    expect(week.best[0]).toMatchObject({ date: DAY, slot: "14-16" });
  });

  it("ranks days by their best slot, ties to the sooner day", () => {
    expect(week.days.map((d) => d.rank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("a day whose best slot is worse ranks lower", () => {
    const rainyTue = makePayload({
      start: DAY,
      sunset: "18:30",
      base: {},
      hours: Object.fromEntries([11, 12, 13, 14, 15, 16, 17, 18].map((h) => [`${DAY}T${h}`, { chance: 80 }])),
    });
    const w = buildWeek(rainyTue, at(DAY, 8));
    expect(w.days[0].rank).toBe(7);
    expect(w.days[1].rank).toBe(1);
  });

  it("Avoid slots are ranked among themselves by score, so the least bad comes first", () => {
    const stormy = makePayload({ start: DAY, sunset: "18:30", base: { code: 95 }, hours: { [`${DAY}T11`]: { chance: 80 } } });
    const ranked = buildWeek(stormy, at(DAY, 8)).ranked;
    expect(ranked.every((s) => s.band === "Avoid")).toBe(true);
    expect(ranked.at(-1)).toMatchObject({ date: DAY, slot: "10-12" }); // Avoid and wet: last of all
  });

  it("best times skip Avoid slots even when they outscore everything", () => {
    const stormy = makePayload({ start: DAY, base: { code: 95 } });
    expect(buildWeek(stormy, at(DAY, 8)).best).toEqual([]);
  });
});

describe("rateSlot (used when booking and re-checking a showing)", () => {
  it("rates one slot from the same payload", () => {
    const payload = makePayload({ start: DAY, hours: { [`${DAY}T15`]: { chance: 75 } } });
    expect(rateSlot(payload, DAY, "14-16")).toMatchObject({ score: 40, band: "Fair" });
  });

  it("returns null for a slot the forecast doesn't cover", () => {
    expect(rateSlot(makePayload({ start: DAY, days: 2 }), "2026-12-09", "10-12")).toBeNull();
  });
});
