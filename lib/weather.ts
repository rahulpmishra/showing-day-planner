// The only code that talks to Open-Meteo. Server-side only.
import type { City } from "./cities";
import type { OpenMeteoForecast } from "./week";

export const TIMEOUT_MS = 4000;

const HOURLY = ["precipitation_probability", "precipitation", "snowfall", "apparent_temperature", "wind_gusts_10m", "weather_code"];
const DAILY = [
  "sunset", "temperature_2m_max", "temperature_2m_min", "precipitation_probability_max",
  "precipitation_sum", "snowfall_sum", "wind_gusts_10m_max",
];

export function forecastUrl(city: City): string {
  const q = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    hourly: HOURLY.join(","),
    daily: DAILY.join(","),
    // Unix instants, converted to Toronto time by lib/time.ts. Open-Meteo's own local times
    // use one fixed offset for the whole response and drift an hour across a clock change.
    timeformat: "unixtime",
    timezone: "America/Toronto", // only sets where each daily row starts
    forecast_days: "8", // one spare day so today+6 is always covered
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

// A light shape check: every series we use exists and lines up with its time axis.
export function isForecast(x: unknown): x is OpenMeteoForecast {
  const f = x as OpenMeteoForecast | null;
  if (!f || typeof f !== "object" || !f.hourly || !f.daily) return false;
  const lined = (block: Record<string, unknown>, keys: string[]) => {
    const n = Array.isArray(block.time) ? block.time.length : -1;
    return n > 0 && keys.every((k) => Array.isArray(block[k]) && (block[k] as unknown[]).length === n);
  };
  return lined(f.hourly, HOURLY) && lined(f.daily, DAILY);
}

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export async function fetchForecast(
  city: City,
  { timeoutMs = TIMEOUT_MS, fetchImpl = fetch as FetchImpl }: { timeoutMs?: number; fetchImpl?: FetchImpl } = {},
): Promise<OpenMeteoForecast> {
  const res = await fetchImpl(forecastUrl(city), { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${body?.reason ?? "no reason given"}`);
  if (!isForecast(body)) throw new Error("Open-Meteo sent an unexpected response");
  return body;
}
