import { describe, expect, it, vi } from "vitest";
import type { ForecastResult } from "@/lib/forecast";
import { createShowing, discardStore, exampleShowing, listShowings, statusFor, type ShowingRow, type ShowingStore } from "@/lib/showings";
import { makePayload, torontoToUtc } from "../helpers/payload";

const NOW = torontoToUtc("2026-12-01", 11, 30); // Tue 11:30 AM in Toronto
const forecast = (payload: ReturnType<typeof makePayload>): ForecastResult => ({
  payload, fetched_at: "2026-12-01T16:00:00.000Z", stale: false, weather_service_down: false,
});
// Toronto: Thursday 12-2 is now rainy; everything else is Great
const rainyThursday = forecast(makePayload({ start: "2026-12-01", sunset: "18:30", hours: { "2026-12-03T13": { chance: 75 } } }));

const row = (over: Partial<ShowingRow>): ShowingRow => ({
  id: "id", city: "toronto", address: "12 Maple Ave", date: "2026-12-03", slot: "12-14", agent_name: "Priya",
  booked_score: 100, booked_band: "Great", booked_reason: "Dry, feels like 5°C, light wind", created_at: "2026-11-30T12:00:00Z",
  ...over,
});

function fakeStore(rows: ShowingRow[]) {
  const inserted: unknown[] = [];
  const store: ShowingStore = {
    upcoming: vi.fn(async () => rows),
    insert: vi.fn(async (r) => {
      inserted.push(r);
      return { ...r, id: "new-id", created_at: "2026-12-01T16:30:00Z" };
    }),
  };
  return { store, inserted };
}

describe("statusFor: has the forecast turned bad since booking?", () => {
  it.each([
    ["Great", "Great", "ok"],
    ["Good", "Great", "ok"], // got better
    ["Great", "Good", "slightly_worse"], // dropped but still Good: no red flag
    ["Great", "Fair", "turned_bad"],
    ["Good", "Poor", "turned_bad"],
    ["Fair", "Poor", "turned_bad"],
    ["Poor", "Avoid", "turned_bad"],
    ["Fair", "Fair", "ok"], // booked a Fair slot knowingly: not "turned" bad
    ["Great", null, "unknown"], // forecast not available right now
  ] as const)("booked %s, now %s: %s", (booked, now, status) => {
    expect(statusFor(booked, now)).toBe(status);
  });
});

describe("how old the 'now' rating is", () => {
  it("each re-rating says when its forecast was saved and whether that copy is stale", async () => {
    const { store } = fakeStore([row({})]);
    const old = { ...rainyThursday, fetched_at: "2026-12-01T13:00:00.000Z", stale: true };
    const [s] = await listShowings({ store, forecastFor: async () => old, now: NOW });
    expect(s.now).toMatchObject({ fetched_at: "2026-12-01T13:00:00.000Z", stale: true });
    const [fresh] = await listShowings({ store, forecastFor: async () => rainyThursday, now: NOW });
    expect(fresh.now).toMatchObject({ stale: false });
  });
});

describe("the booked band follows today's rules", () => {
  // Thursday 12-2 scores 80 (gusts to 50 km/h and feels like -1°C): Good under the current bands
  const eighty = forecast(makePayload({ start: "2026-12-01", sunset: "18:30", hours: { "2026-12-03T12": { feels: -1 }, "2026-12-03T13": { gust: 50 } } }));

  it("an 80 saved as Great under the old edge, with the same forecast now, is not 'slightly worse'", async () => {
    const { store } = fakeStore([row({ booked_score: 80, booked_band: "Great" })]);
    const [s] = await listShowings({ store, forecastFor: async () => eighty, now: NOW });
    expect(s.now).toMatchObject({ score: 80, band: "Good" });
    expect(s.booked).toMatchObject({ score: 80, band: "Good" });
    expect(s.status).toBe("ok");
  });

  it("a slot booked as Avoid stays Avoid, whatever its score", async () => {
    const { store } = fakeStore([row({ booked_score: 90, booked_band: "Avoid" })]);
    const [s] = await listShowings({ store, forecastFor: async () => eighty, now: NOW });
    expect(s.booked.band).toBe("Avoid");
    expect(s.status).toBe("ok");
  });
});

describe("listShowings", () => {
  it("re-rates each showing, puts turned-bad ones first and suggests a better slot for them", async () => {
    const { store } = fakeStore([
      row({ id: "fine", date: "2026-12-02", slot: "10-12" }),
      row({ id: "bad", date: "2026-12-03", slot: "12-14" }),
    ]);
    const list = await listShowings({ store, forecastFor: async () => rainyThursday, now: NOW });
    expect(list.map((s) => s.id)).toEqual(["bad", "fine"]);
    expect(list[0]).toMatchObject({
      status: "turned_bad",
      booked: { score: 100, band: "Great" },
      now: { score: 40, band: "Fair" },
      alternative: { date: "2026-12-01", slot: "12-14", band: "Great" },
    });
    expect(list[1]).toMatchObject({ status: "ok", alternative: null });
  });

  it("hides showings whose slot has ended (the database only filters by date)", async () => {
    const { store } = fakeStore([row({ id: "this-morning", date: "2026-12-01", slot: "10-12" }), row({ id: "now", date: "2026-12-01", slot: "12-14" })]);
    // 12:30 PM: the 10-12 showing is over, the 12-2 one is happening
    const list = await listShowings({ store, forecastFor: async () => rainyThursday, now: torontoToUtc("2026-12-01", 12, 30) });
    expect(list.map((s) => s.id)).toEqual(["now"]);
  });

  it("fetches each city's forecast once, however many showings it has", async () => {
    const { store } = fakeStore([row({ id: "a" }), row({ id: "b", slot: "14-16" }), row({ id: "c", city: "milton" })]);
    const forecastFor = vi.fn(async (_city: string) => rainyThursday);
    await listShowings({ store, forecastFor, now: NOW });
    expect(forecastFor.mock.calls.map((c) => c[0]).sort()).toEqual(["milton", "toronto"]);
  });

  it("still lists showings when the forecast can't be loaded", async () => {
    const { store } = fakeStore([row({})]);
    const list = await listShowings({ store, forecastFor: async () => null, now: NOW });
    expect(list[0]).toMatchObject({ status: "unknown", now: null, alternative: null, booked: { band: "Great" } });
  });
});

describe("listShowings: no better time", () => {
  it("suggests nothing when the city has no Good or Great slot left this week", async () => {
    const { store } = fakeStore([row({})]);
    const allBad = forecast(makePayload({ start: "2026-12-01", base: { chance: 80 } }));
    const [s] = await listShowings({ store, forecastFor: async () => allBad, now: NOW });
    expect(s).toMatchObject({ status: "turned_bad", alternative: null });
  });
});

describe("exampleShowing (the ?demo=turned-bad card)", () => {
  it("takes the week's worst real time, assumes it was booked as Great, and runs the real turned-bad comparison", async () => {
    const ex = await exampleShowing("toronto", { forecastFor: async () => rainyThursday, now: NOW });
    expect(ex).toMatchObject({
      example: true,
      city: "toronto",
      date: "2026-12-03",
      slot: "12-14",
      booked: { band: "Great" },
      now: { score: 40, band: "Fair" },
      status: "turned_bad",
      alternative: { band: "Great" },
    });
  });

  it("shows nothing when no time this week is Fair or worse (nothing honest to show)", async () => {
    const fine = forecast(makePayload({ start: "2026-12-01", sunset: "18:30" }));
    expect(await exampleShowing("toronto", { forecastFor: async () => fine, now: NOW })).toBeNull();
  });

  it("shows nothing without a forecast", async () => {
    expect(await exampleShowing("toronto", { forecastFor: async () => null, now: NOW })).toBeNull();
  });
});

describe("createShowing", () => {
  const input = { city: "toronto", address: "12 Maple Ave", date: "2026-12-03", slot: "12-14", agent_name: "Priya" } as const;

  it("stores the slot's rating at booking time", async () => {
    const { store, inserted } = fakeStore([]);
    const saved = await createShowing(input, { store, forecastFor: async () => rainyThursday, now: NOW });
    expect(inserted[0]).toMatchObject({ ...input, booked_score: 40, booked_band: "Fair" });
    expect(saved).toMatchObject({ id: "new-id", status: "ok", booked: { band: "Fair" }, now: { band: "Fair" } });
  });

  it("the honeypot's reply looks exactly like a real save: same key order, same time format", async () => {
    // Postgres returns the columns in table order (id first) and times as "+00:00" with microseconds
    const postgres: ShowingStore = {
      upcoming: async () => [],
      insert: async (r) => ({ id: "real-id", ...r, created_at: "2026-12-01T16:30:00.123456+00:00" }),
    };
    const deps = { forecastFor: async () => rainyThursday, now: NOW };
    const real = await createShowing(input, { ...deps, store: postgres });
    const fake = await createShowing(input, { ...deps, store: discardStore });
    expect(Object.keys(fake)).toEqual(Object.keys(real));
    expect(real.created_at).toBe("2026-12-01T16:30:00.123Z");
    expect(fake.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  it("refuses to save a slot the forecast can't rate because a value is missing", async () => {
    const { store, inserted } = fakeStore([]);
    const gap = forecast(makePayload({ start: "2026-12-01", sunset: "18:30", hours: { "2026-12-03T13": { chance: null } } }));
    await expect(createShowing(input, { store, forecastFor: async () => gap, now: NOW })).rejects.toThrow("weather_unavailable");
    expect(inserted).toHaveLength(0);
  });

  it("refuses to save when there is no forecast to rate the slot against", async () => {
    const { store, inserted } = fakeStore([]);
    await expect(createShowing(input, { store, forecastFor: async () => null, now: NOW })).rejects.toThrow("weather_unavailable");
    expect(inserted).toHaveLength(0);
  });
});
