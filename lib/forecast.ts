// Weather for a city: from the Supabase cache when it's recent, from Open-Meteo when it isn't,
// and the old cached copy when Open-Meteo fails. Scores are not stored; they're computed on read.
import type { CityId } from "./cities";
import { findCity } from "./cities";
import { db } from "./db";
import { fetchForecast, isForecast } from "./weather";
import type { OpenMeteoForecast } from "./week";

export const FRESH_FOR_MS = 60 * 60 * 1000; // Open-Meteo's North American models update hourly

export type CacheRow = { city: CityId; fetched_at: string; payload: OpenMeteoForecast };
export type CacheStore = {
  read(city: CityId): Promise<CacheRow | null>;
  write(row: CacheRow): Promise<void>;
};

export type ForecastResult = {
  payload: OpenMeteoForecast;
  fetched_at: string;
  stale: boolean; // older than FRESH_FOR_MS
  weather_service_down: boolean; // Open-Meteo failed (or was switched off) on this request
};

export async function getForecast(
  city: CityId,
  opts: {
    store?: CacheStore;
    fetcher?: () => Promise<OpenMeteoForecast>;
    now?: number;
    simulateDown?: boolean; // the ?weather=down switch: behave as if Open-Meteo were unreachable
  } = {},
): Promise<ForecastResult | null> {
  const store = opts.store ?? supabaseStore;
  const fetcher = opts.fetcher ?? (() => fetchForecast(findCity(city)!));
  const now = opts.now ?? Date.now();

  let cached: CacheRow | null = null;
  try {
    const row = await store.read(city);
    // Postgres returns "+00:00"; normalise to the same "Z" form a fresh fetch reports.
    if (row && isForecast(row.payload)) cached = { ...row, fetched_at: new Date(row.fetched_at).toISOString() };
  } catch (err) {
    console.error(`weather cache read failed for ${city}`, err);
  }

  const age = cached ? now - Date.parse(cached.fetched_at) : Infinity;
  const fromCache = (down: boolean): ForecastResult | null =>
    cached && { payload: cached.payload, fetched_at: cached.fetched_at, stale: age > FRESH_FOR_MS, weather_service_down: down };

  if (opts.simulateDown) return fromCache(true);
  if (age <= FRESH_FOR_MS) return fromCache(false);

  try {
    const payload = await fetcher();
    const row: CacheRow = { city, fetched_at: new Date(now).toISOString(), payload };
    try {
      await store.write(row);
    } catch (err) {
      console.error(`weather cache write failed for ${city}`, err);
    }
    return { payload, fetched_at: row.fetched_at, stale: false, weather_service_down: false };
  } catch (err) {
    console.warn(`Open-Meteo failed for ${city}; ${cached ? "serving the cached copy" : "no cached copy"}`, err);
    return fromCache(true);
  }
}

export const supabaseStore: CacheStore = {
  async read(city) {
    const { data, error } = await db().from("weather_cache").select("city, fetched_at, payload").eq("city", city).maybeSingle();
    if (error) throw error;
    return data as CacheRow | null;
  },
  async write(row) {
    const { error } = await db().from("weather_cache").upsert(row);
    if (error) throw error;
  },
};

// The daily cron: fetch and save one city whatever the cache's age. Returns false if Open-Meteo or the save failed.
export async function refreshCity(
  city: CityId,
  opts: { store?: CacheStore; fetcher?: () => Promise<OpenMeteoForecast>; now?: number } = {},
): Promise<boolean> {
  const store = opts.store ?? supabaseStore;
  const fetcher = opts.fetcher ?? (() => fetchForecast(findCity(city)!));
  try {
    const payload = await fetcher();
    await store.write({ city, fetched_at: new Date(opts.now ?? Date.now()).toISOString(), payload });
    return true;
  } catch (err) {
    console.error(`cron refresh failed for ${city}`, err);
    return false;
  }
}
