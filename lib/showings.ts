// Saved showings: store the rating at booking, re-rate against the current forecast,
// and flag the ones that have turned bad since.
import { randomUUID } from "node:crypto";
import type { CityId } from "./cities";
import { db } from "./db";
import { getForecast, type ForecastResult } from "./forecast";
import { BAND_ORDER, bandFor, type Band, type Rating } from "./scoring";
import { findSlot, hasEnded, type SlotId } from "./slots";
import { torontoParts } from "./time";
import type { ShowingInput } from "./validation";
import { buildWeek, rateSlot, type Week } from "./week";

export type ShowingRow = {
  id: string;
  city: CityId;
  address: string;
  date: string;
  slot: SlotId;
  agent_name: string;
  booked_score: number;
  booked_band: Band;
  booked_reason: string;
  created_at: string;
};

export type Status = "turned_bad" | "slightly_worse" | "ok" | "unknown";
type Summary = Pick<Rating, "score" | "band" | "reason">;

export type ShowingView = Omit<ShowingRow, "booked_score" | "booked_band" | "booked_reason"> & {
  booked: Summary;
  // fetched_at: when the forecast behind "now" was saved; stale: older than the cache's 60 minutes
  now: (Summary & { fetched_at: string; stale: boolean }) | null;
  status: Status;
  alternative: (Summary & { date: string; slot: SlotId }) | null;
  example?: true; // the ?demo=turned-bad card: never stored, labelled on screen
};

export type ShowingStore = {
  upcoming(fromDate: string): Promise<ShowingRow[]>;
  insert(row: Omit<ShowingRow, "id" | "created_at">): Promise<ShowingRow>;
};

type Deps = { store?: ShowingStore; forecastFor?: (city: CityId) => Promise<ForecastResult | null>; now?: number };

// Bands from best to worst. A showing has "turned bad" when its band dropped AND it's now Fair or worse.
const BAD_FROM = BAND_ORDER.indexOf("Fair");

export function statusFor(booked: Band, now: Band | null): Status {
  if (now === null) return "unknown";
  const was = BAND_ORDER.indexOf(booked);
  const is = BAND_ORDER.indexOf(now);
  if (is <= was) return "ok";
  return is >= BAD_FROM ? "turned_bad" : "slightly_worse";
}

const summary = (r: Rating): Summary => ({ score: r.score, band: r.band, reason: r.reason });

function toView(row: ShowingRow, forecast: ForecastResult | null, week: Week | null): ShowingView {
  const { booked_score, booked_band, booked_reason } = row;
  // Band the booked score with today's rules, so a rule change alone never makes a showing look worse.
  // Avoid comes from a hazard, not the score, so it stays as saved.
  const bookedBand = booked_band === "Avoid" ? "Avoid" : bandFor(booked_score);
  const nowRating = forecast ? rateSlot(forecast.payload, row.date, row.slot) : null;
  const status = statusFor(bookedBand, nowRating?.band ?? null);
  // The best Good-or-Great slot in the same city this week (cut first if time ran short).
  const better = status === "turned_bad" ? week?.ranked.find((s) => s.band === "Great" || s.band === "Good") : undefined;
  // Fields listed one by one, in one fixed order, with the time in one format ("…Z"). A real save and the
  // honeypot's fake one then look identical, whatever order and format the database returns.
  return {
    id: row.id,
    city: row.city,
    address: row.address,
    date: row.date,
    slot: row.slot,
    agent_name: row.agent_name,
    created_at: new Date(row.created_at).toISOString(),
    booked: { score: booked_score, band: bookedBand, reason: booked_reason },
    now: nowRating && forecast ? { ...summary(nowRating), fetched_at: forecast.fetched_at, stale: forecast.stale } : null,
    status,
    alternative: better ? { date: better.date, slot: better.slot, ...summary(better) } : null,
  };
}

// The ?demo=turned-bad card. A real "turned bad" needs a forecast to worsen after booking, which can't be
// arranged on demand. So: take this week's worst real time in the city (Fair or worse), assume it was booked
// when it was rated Great, and run it through the same toView/statusFor as real showings. Never stored.
export async function exampleShowing(city: CityId, { forecastFor = (c) => getForecast(c), now = Date.now() }: Deps = {}) {
  const forecast = await forecastFor(city);
  if (!forecast) return null;
  const week = buildWeek(forecast.payload, now);
  const worst = week.ranked.at(-1);
  if (!worst || BAND_ORDER.indexOf(worst.band) < BAD_FROM) return null; // nothing bad this week: nothing honest to show
  const row: ShowingRow = {
    id: "example",
    city,
    address: "Example only, not a real showing",
    date: worst.date,
    slot: worst.slot,
    agent_name: "Example",
    booked_score: 100,
    booked_band: "Great",
    booked_reason: "Assumed for this example: rated Great when it was booked",
    created_at: new Date(now).toISOString(),
  };
  return { ...toView(row, forecast, week), example: true as const };
}

export async function listShowings({ store = supabaseShowings, forecastFor = (c) => getForecast(c), now = Date.now() }: Deps = {}) {
  const today = torontoParts(now);
  const rows = (await store.upcoming(today.date)).filter((r) => !hasEnded(r.date, findSlot(r.slot)!, today));

  // One forecast per city, however many showings it has.
  const cities = [...new Set(rows.map((r) => r.city))];
  const fetched = await Promise.all(cities.map((city) => forecastFor(city))); // all cities at the same time
  const forecasts = new Map<CityId, ForecastResult | null>();
  const weeks = new Map<CityId, Week | null>();
  cities.forEach((city, i) => {
    const forecast = fetched[i];
    forecasts.set(city, forecast);
    weeks.set(city, forecast ? buildWeek(forecast.payload, now) : null);
  });

  const views = rows.map((r) => toView(r, forecasts.get(r.city) ?? null, weeks.get(r.city) ?? null));
  // Turned-bad first, then soonest first (the store already returns them by date and slot).
  return [...views.filter((v) => v.status === "turned_bad"), ...views.filter((v) => v.status !== "turned_bad")];
}

export async function createShowing(input: ShowingInput, { store = supabaseShowings, forecastFor = (c) => getForecast(c), now = Date.now() }: Deps = {}) {
  const forecast = await forecastFor(input.city);
  const rating = forecast ? rateSlot(forecast.payload, input.date, input.slot) : null;
  // Without a rating at booking, "turned bad since booking" could never be checked.
  if (!rating) throw new Error("weather_unavailable");
  const saved = await store.insert({
    ...input,
    booked_score: rating.score,
    booked_band: rating.band,
    booked_reason: rating.reason,
  });
  return toView(saved, forecast, forecast ? buildWeek(forecast.payload, now) : null);
}

// For the honeypot: answers exactly like a real save, stores nothing.
export const discardStore: ShowingStore = {
  upcoming: async () => [],
  insert: async (row) => ({ ...row, id: randomUUID(), created_at: new Date().toISOString() }),
};

const COLUMNS = "id, city, address, date, slot, agent_name, booked_score, booked_band, booked_reason, created_at";

export const supabaseShowings: ShowingStore = {
  async upcoming(fromDate) {
    const { data, error } = await db()
      .from("showings")
      .select(COLUMNS)
      .gte("date", fromDate)
      .order("date")
      .order("slot")
      .limit(200);
    if (error) throw error;
    return data as ShowingRow[];
  },
  async insert(row) {
    const { data, error } = await db().from("showings").insert(row).select(COLUMNS).single();
    if (error) throw error;
    return data as ShowingRow;
  },
};
