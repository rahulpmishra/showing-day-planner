// Builds a fake Open-Meteo response (timeformat=unixtime) the way the real API does:
// consecutive UTC hours. Values are set by Toronto local time, keyed like "2026-12-01T11".
import { addDays, torontoParts } from "@/lib/time";

export type HourValues = {
  chance?: number | null;
  mm?: number | null;
  snow?: number | null;
  feels?: number | null;
  gust?: number | null;
  code?: number | null;
};

const BASE = { chance: 0, mm: 0, snow: 0, feels: 5, gust: 10, code: 0 };

// The UTC instant of a Toronto wall-clock time (tries EST, then EDT).
export function torontoToUtc(date: string, hour: number, minute = 0): number {
  const [y, m, d] = date.split("-").map(Number);
  for (const offset of [5, 4]) {
    const ms = Date.UTC(y, m - 1, d, hour + offset, minute);
    const p = torontoParts(ms);
    if (p.date === date && p.hour === hour && p.minute === minute) return ms;
  }
  throw new Error(`no such Toronto time ${date} ${hour}:${minute}`);
}

export function makePayload(opts: {
  start: string; // first Toronto date
  days?: number;
  base?: HourValues;
  hours?: Record<string, HourValues>;
  sunset?: string; // "16:42", same every day
}) {
  const days = opts.days ?? 8;
  const base = { ...BASE, ...opts.base };
  const [sh, sm] = (opts.sunset ?? "16:42").split(":").map(Number);
  const end = addDays(opts.start, days);

  const hourly = {
    time: [] as number[],
    precipitation_probability: [] as (number | null)[],
    precipitation: [] as (number | null)[],
    snowfall: [] as (number | null)[],
    apparent_temperature: [] as (number | null)[],
    wind_gusts_10m: [] as (number | null)[],
    weather_code: [] as (number | null)[],
  };
  for (let ms = torontoToUtc(opts.start, 0); torontoParts(ms).date < end; ms += 3_600_000) {
    const p = torontoParts(ms);
    const v = { ...base, ...opts.hours?.[`${p.date}T${String(p.hour).padStart(2, "0")}`] };
    hourly.time.push(ms / 1000);
    hourly.precipitation_probability.push(v.chance);
    hourly.precipitation.push(v.mm);
    hourly.snowfall.push(v.snow);
    hourly.apparent_temperature.push(v.feels);
    hourly.wind_gusts_10m.push(v.gust);
    hourly.weather_code.push(v.code);
  }

  const daily = {
    time: [] as number[],
    sunrise: [] as number[],
    sunset: [] as number[],
    temperature_2m_max: [] as number[],
    temperature_2m_min: [] as number[],
    precipitation_probability_max: [] as number[],
    precipitation_sum: [] as number[],
    snowfall_sum: [] as number[],
    wind_gusts_10m_max: [] as number[],
  };
  for (let i = 0; i < days; i++) {
    const date = addDays(opts.start, i);
    daily.time.push(torontoToUtc(date, 0) / 1000);
    daily.sunrise.push(torontoToUtc(date, 7, 30) / 1000);
    daily.sunset.push(torontoToUtc(date, sh, sm) / 1000);
    daily.temperature_2m_max.push(6);
    daily.temperature_2m_min.push(-1);
    daily.precipitation_probability_max.push(10);
    daily.precipitation_sum.push(0);
    daily.snowfall_sum.push(0);
    daily.wind_gusts_10m_max.push(20);
  }
  return { utc_offset_seconds: -18000, timezone: "America/Toronto", hourly, daily };
}
