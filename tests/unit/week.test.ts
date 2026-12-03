import { describe, expect, it } from "vitest";
import { buildWeek, rateSlot, whyNoBestTime } from "@/lib/week";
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

  // A missing number is not good weather: a slot nobody can rate is left out, never shown as "Dry".
  it.each([
    ["rain chance", { chance: null }],
    ["rain amount", { mm: null }],
    ["snowfall", { snow: null }],
    ["gusts", { gust: null }],
    ["feels-like", { feels: null }],
    ["weather code", { code: null }],
  ])("leaves a slot out when one of its hours has no %s", (_, missing) => {
    const week = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T11`]: missing } }), at(DAY, 8));
    expect(slotOf(week, DAY, "10-12")).toBeUndefined();
    expect(week.days[0].slots.map((s) => s.slot)).toEqual(["12-14", "14-16", "16-18"]);
    expect(week.ranked.some((s) => s.date === DAY && s.slot === "10-12")).toBe(false);
    expect(week.days[0].unrated).toBe(1);
    expect(rateSlot(makePayload({ start: DAY, hours: { [`${DAY}T11`]: missing } }), DAY, "10-12")).toBeNull();
  });

  it("a missing sunset is missing too: without it nobody knows how dark 4-6 PM is", () => {
    const payload = makePayload({ start: DAY });
    (payload.daily.sunset as (number | null)[])[1] = null; // Wednesday
    const week = buildWeek(payload, at(DAY, 8));
    expect(week.days[1].slots).toEqual([]);
    expect(week.days[1]).toMatchObject({ unrated: 4, rank: null, sunset: null });
    expect(week.days[0].slots).toHaveLength(4);
  });

  it("slots that have started don't count as unrated", () => {
    const week = buildWeek(makePayload({ start: DAY }), at(DAY, 16, 30));
    expect(week.days[0]).toMatchObject({ slots: [], unrated: 0 });
  });

  it("a day with no values at all has no slots and no rank, and nothing crashes", () => {
    const week = buildWeek(makePayload({ start: DAY, base: { chance: null } }), at(DAY, 8));
    expect(week.days.every((d) => d.slots.length === 0 && d.rank === null)).toBe(true);
    expect(week.best).toEqual([]);
  });

  it("the day summary still shows what it has when one hour is missing", () => {
    const week = buildWeek(makePayload({ start: DAY, hours: { [`${DAY}T15`]: { chance: 60, gust: null } } }), at(DAY, 8));
    expect(week.days[0]).toMatchObject({ precip_chance: 60, gust_max: 10 });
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

  it("today's summary covers only the slots still open: at 3 PM, rain at 10 AM doesn't appear", () => {
    const rain = { chance: 80, mm: 3, gust: 45 };
    const payload = makePayload({ start: DAY, hours: { [`${DAY}T11`]: rain, "2026-12-02T11": rain } });
    const week = buildWeek(payload, at(DAY, 15));
    expect(week.days[0]).toMatchObject({ summary_hours: "4 PM to 6 PM", precip_chance: 0, precip_mm: 0, gust_max: 10 });
    expect(week.days[1]).toMatchObject({ summary_hours: "10 AM to 6 PM", precip_chance: 80, precip_mm: 3, gust_max: 45 });
  });

  it("today with no open slots has no summary", () => {
    const week = buildWeek(makePayload({ start: DAY }), at(DAY, 16, 30));
    expect(week.days[0]).toMatchObject({ summary_hours: null, precip_chance: null, precip_mm: null, gust_max: null });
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

describe("why there's no best time to show", () => {
  it("a saved copy that ends before today is too old, not 'missing values'", () => {
    // a 13-day-old copy covers 20-27 Nov; on 3 Dec none of its days are left
    const week = buildWeek(makePayload({ start: "2026-11-20" }), at("2026-12-03", 9));
    expect(week.days).toEqual([]);
    expect(whyNoBestTime(week)).toBe("too_old");
  });

  it("days that are there but can't be rated are 'missing values'", () => {
    expect(whyNoBestTime(buildWeek(makePayload({ start: DAY, base: { chance: null } }), at(DAY, 8)))).toBe("missing_values");
  });

  it("rated slots that are all Avoid are 'all avoid'", () => {
    expect(whyNoBestTime(buildWeek(makePayload({ start: DAY, base: { code: 95 } }), at(DAY, 8)))).toBe("all_avoid");
  });

  it("is null when there is a best time", () => {
    expect(whyNoBestTime(buildWeek(makePayload({ start: DAY }), at(DAY, 8)))).toBeNull();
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

  it("ranks days by the average of their slots, with Avoid counting as 0", () => {
    // Tue (75, Avoid, 100, 100) averages 68.75; Wed (60, 100, 100, 100) 90; the rest 100, tied, so sooner first
    expect(week.days.map((d) => d.rank)).toEqual([7, 6, 1, 2, 3, 4, 5]);
  });

  // Gusts of 50 km/h everywhere make every slot 90 (Great), unless a test changes it.
  const gusty = (hours: Record<string, object>) => makePayload({ start: DAY, sunset: "18:30", base: { gust: 50 }, hours });

  it("one 100 and three Avoid slots rank below four 90s", () => {
    const w = buildWeek(
      gusty({
        [`${DAY}T11`]: { gust: 10 }, [`${DAY}T12`]: { gust: 10 }, // Tue 10-12: 100
        [`${DAY}T13`]: { code: 95 }, [`${DAY}T15`]: { code: 95 }, [`${DAY}T17`]: { code: 95 }, // the rest: Avoid
      }),
      at(DAY, 8),
    );
    expect(w.days[0].slots.map((s) => s.band)).toEqual(["Great", "Avoid", "Avoid", "Avoid"]);
    expect(w.days[0].rank).toBe(7); // averages 25
    expect(w.days[1].rank).toBe(1); // four 90s
  });

  it("today averages only the slots that haven't started", () => {
    const w = buildWeek(
      gusty({
        [`${DAY}T11`]: { chance: 80 }, [`${DAY}T12`]: { chance: 80 }, // Tue 10-12: rainy, but already over at 3 PM
        [`${DAY}T17`]: { gust: 10 }, [`${DAY}T18`]: { gust: 10 }, // Tue 4-6: 100, the one slot left
      }),
      at(DAY, 15),
    );
    expect(w.days[0].slots.map((s) => s.slot)).toEqual(["16-18"]);
    expect(w.days[0].rank).toBe(1); // 100 beats every other day's 90
  });

  it("a tie goes to the sooner day", () => {
    const w = buildWeek(
      gusty({
        ...Object.fromEntries([11, 12, 13, 14, 15, 16, 17, 18].map((h) => [`${DAY}T${h}`, { chance: 80 }])), // Tue: rain all day
        "2026-12-03T11": { gust: 10 }, "2026-12-03T12": { gust: 10 }, // Thu 10-12: 100
        "2026-12-03T17": { feels: -1 }, // Thu 4-6: 80, so Thu averages 90 too
      }),
      at(DAY, 8),
    );
    expect(w.days.find((d) => d.date === "2026-12-03")!.slots.map((s) => s.score)).toEqual([100, 90, 90, 80]);
    // Wed (four 90s) and Thu (100, 90, 90, 80) both average 90: Wed is sooner, even though Thu has the 100
    expect(w.days.map((d) => d.rank)).toEqual([7, 1, 2, 3, 4, 5, 6]);
  });

  it("a day with no slots left has no rank, and the other days still rank 1 to 6", () => {
    const w = buildWeek(gusty({}), at(DAY, 16, 30));
    expect(w.days[0].slots).toEqual([]);
    expect(w.days[0].rank).toBeNull();
    expect(w.days.slice(1).map((d) => d.rank)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("a day whose slots are worse ranks lower", () => {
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
