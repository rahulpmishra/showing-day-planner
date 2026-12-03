// Turns an Open-Meteo response into the week the app shows: days, rated slots and the ranking.
// Pure: the same payload and "now" always give the same week.
import { scoreSlot, type Rating, type SlotWeather } from "./scoring";
import { SLOTS, findSlot, hasStarted, hourLabel, type SlotId } from "./slots";
import { addDays, dayLabel, formatClock, torontoParts } from "./time";

type Series = (number | null)[];

// The parts of Open-Meteo's response we ask for (timeformat=unixtime, so times are UTC seconds).
export type OpenMeteoForecast = {
  hourly: {
    time: number[];
    precipitation_probability: Series;
    precipitation: Series;
    snowfall: Series;
    apparent_temperature: Series;
    wind_gusts_10m: Series;
    weather_code: Series;
  };
  daily: {
    time: number[];
    sunset: number[];
    temperature_2m_max: Series;
    temperature_2m_min: Series;
  };
};

export type SlotView = Rating & { date: string; slot: SlotId; label: string; rank: number };

export type DayView = {
  date: string;
  label: string;
  early_look: boolean;
  rank: number | null;
  sunset: string | null;
  high: number | null;
  low: number | null;
  summary_hours: string | null; // "10 AM to 6 PM", or for today only the hours still open ("4 PM to 6 PM")
  precip_chance: number | null;
  precip_mm: number | null;
  snow_cm: number | null;
  gust_max: number | null;
  slots: SlotView[];
  unrated: number; // open slots left out because the forecast is missing a value they need
};

export type Week = { days: DayView[]; ranked: SlotView[]; best: SlotView[] };

export const WEEK_DAYS = 7;
export const EARLY_LOOK_FROM_DAY = 5; // days 5-7 are "early look"
const BEST_COUNT = 3;

type Parsed = { raw: OpenMeteoForecast; hourIndex: Map<string, number>; dayIndex: Map<string, number> };

const hourKey = (date: string, hour: number) => `${date}T${hour}`;

function parse(raw: OpenMeteoForecast): Parsed {
  const hourIndex = new Map<string, number>();
  raw.hourly.time.forEach((t, i) => {
    const p = torontoParts(t * 1000);
    if (!hourIndex.has(hourKey(p.date, p.hour))) hourIndex.set(hourKey(p.date, p.hour), i);
  });
  const dayIndex = new Map<string, number>();
  // Daily rows start at local midnight with Open-Meteo's fixed offset; noon is safely inside the right day.
  raw.daily.time.forEach((t, i) => dayIndex.set(torontoParts(t * 1000 + 12 * 3_600_000).date, i));
  return { raw, hourIndex, dayIndex };
}

const nums = (xs: (number | null | undefined)[]) => xs.filter((x): x is number => typeof x === "number");
const max = (xs: number[]) => (xs.length ? Math.max(...xs) : null);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
// Round to `digits` decimal places. A missing value stays missing (null).
function round(x: number | null | undefined, digits = 0): number | null {
  if (typeof x !== "number") return null;
  const factor = 10 ** digits; // 1 for whole numbers, 10 for one decimal place
  return Math.round(x * factor) / factor || 0; // "|| 0" turns -0 into 0
}

// The whole hours from one to another, both included: range(10, 12) is [10, 11, 12].
function range(from: number, to: number): number[] {
  const hours: number[] = [];
  for (let h = from; h <= to; h++) hours.push(h);
  return hours;
}

// Reduce the hourly forecast to one slot's numbers.
// Open-Meteo's rain, rain chance, snow and gusts at hour H cover the hour before H;
// feels-like and weather code are values at H.
function slotWeather(p: Parsed, date: string, slot: { start: number; end: number }): SlotWeather | null {
  const h = p.raw.hourly;
  const idx = (hours: number[]) => hours.map((hr) => p.hourIndex.get(hourKey(date, hr)));
  const preceding = idx(range(slot.start + 1, slot.end));
  const instant = idx(range(slot.start, slot.end - 1));
  const touching = idx(range(slot.start, slot.end));
  if ([...preceding, ...instant].some((i) => i === undefined)) return null;
  const pick = (series: Series, at: (number | undefined)[]) => nums(at.map((i) => (i === undefined ? null : series[i])));

  const feels = pick(h.apparent_temperature, instant);
  const snowByHour = pick(h.snowfall, preceding);

  let darkMinutes = 0;
  let sunset: string | null = null;
  const d = p.dayIndex.get(date);
  if (d !== undefined && typeof p.raw.daily.sunset[d] === "number") {
    const ms = p.raw.daily.sunset[d] * 1000;
    const s = torontoParts(ms);
    sunset = formatClock(ms);
    const sunsetMin = s.hour * 60 + s.minute;
    darkMinutes = Math.min(Math.max(slot.end * 60 - Math.max(slot.start * 60, sunsetMin), 0), (slot.end - slot.start) * 60);
  }

  return {
    precipChance: max(pick(h.precipitation_probability, preceding)) ?? 0,
    precipMm: sum(pick(h.precipitation, preceding)),
    snowCm: sum(snowByHour),
    maxSnowHourCm: max(snowByHour) ?? 0,
    feelsMin: feels.length ? Math.min(...feels) : null,
    feelsMax: feels.length ? Math.max(...feels) : null,
    gustMax: max(pick(h.wind_gusts_10m, preceding)) ?? 0,
    codes: pick(h.weather_code, touching),
    darkMinutes,
    sunset,
  };
}

// A slot is only rated when every value it needs is there. A missing number is not good weather:
// read as 0 it would turn "no rain chance given" into "Dry", and a slot nobody can rate could become the best time.
function hasEveryValue(p: Parsed, date: string, slot: { start: number; end: number }): boolean {
  const h = p.raw.hourly;
  const at = (hours: number[]) => hours.map((hr) => p.hourIndex.get(hourKey(date, hr)));
  const preceding = at(range(slot.start + 1, slot.end));
  const instant = at(range(slot.start, slot.end - 1));
  const touching = at(range(slot.start, slot.end));
  const complete = (series: Series, hours: (number | undefined)[]) =>
    hours.every((i) => i !== undefined && typeof series[i] === "number");

  // Without the day's sunset nobody knows how much of the slot is dark.
  const d = p.dayIndex.get(date);
  if (d === undefined || typeof p.raw.daily.sunset[d] !== "number") return false;

  const hourBefore = [h.precipitation_probability, h.precipitation, h.snowfall, h.wind_gusts_10m];
  if (!hourBefore.every((series) => complete(series, preceding))) return false;
  if (!complete(h.apparent_temperature, instant)) return false;
  return complete(h.weather_code, touching);
}

function rateable(p: Parsed, date: string, slot: { start: number; end: number }): Rating | null {
  if (!hasEveryValue(p, date, slot)) return null;
  const w = slotWeather(p, date, slot);
  return w ? scoreSlot(w) : null;
}

// Rate one slot (used when booking a showing and when re-checking it).
// Null if the forecast doesn't cover it or is missing a value it needs.
export function rateSlot(raw: OpenMeteoForecast, date: string, slotId: string): Rating | null {
  const slot = findSlot(slotId);
  if (!slot) return null;
  return rateable(parse(raw), date, slot);
}

// Best first: anything but Avoid, then higher score, then the sooner slot.
function compareSlots(a: SlotView, b: SlotView): number {
  const avoid = (s: SlotView) => (s.band === "Avoid" ? 1 : 0);
  return avoid(a) - avoid(b) || b.score - a.score || `${a.date} ${a.slot}`.localeCompare(`${b.date} ${b.slot}`);
}

export function buildWeek(raw: OpenMeteoForecast, nowMs: number): Week {
  const p = parse(raw);
  const now = torontoParts(nowMs);
  const dl = p.raw.daily;
  const days: DayView[] = [];

  for (let i = 0; i < WEEK_DAYS; i++) {
    const date = addDays(now.date, i);
    const d = p.dayIndex.get(date);
    if (d === undefined) continue;
    // The day summary covers the showing hours, not 3 AM, and only the ones still open: from the first slot
    // that hasn't started to the last slot's end. Today at 3 PM that's 4-6 PM, so morning rain doesn't show.
    const firstOpen = SLOTS.find((s) => !hasStarted(date, s, now));
    const summaryHours = firstOpen ? { start: firstOpen.start, end: SLOTS[SLOTS.length - 1].end } : null;
    const daytime = summaryHours ? slotWeather(p, date, summaryHours) : null;
    const slots: SlotView[] = [];
    let unrated = 0;
    for (const slot of SLOTS) {
      if (hasStarted(date, slot, now)) continue;
      const rating = rateable(p, date, slot);
      if (rating) slots.push({ date, slot: slot.id, label: slot.label, rank: 0, ...rating });
      else unrated++;
    }
    days.push({
      date,
      label: dayLabel(date),
      early_look: i + 1 >= EARLY_LOOK_FROM_DAY,
      rank: null,
      sunset: typeof dl.sunset[d] === "number" ? formatClock(dl.sunset[d] * 1000) : null,
      high: round(dl.temperature_2m_max?.[d]),
      low: round(dl.temperature_2m_min?.[d]),
      summary_hours: summaryHours ? `${hourLabel(summaryHours.start)} to ${hourLabel(summaryHours.end)}` : null,
      precip_chance: round(daytime?.precipChance),
      precip_mm: round(daytime?.precipMm, 1),
      snow_cm: round(daytime?.snowCm, 1),
      gust_max: round(daytime?.gustMax),
      slots,
      unrated,
    });
  }

  const ranked = days.flatMap((d) => d.slots).sort(compareSlots);
  ranked.forEach((s, i) => (s.rank = i + 1));

  // A day ranks by the average of its open slots, ties to the sooner day. A day with none left gets no rank.
  const dayOrder = days
    .filter((d) => d.slots.length > 0)
    .sort((a, b) => dayAverage(b) - dayAverage(a) || a.date.localeCompare(b.date));
  dayOrder.forEach((d, i) => (d.rank = i + 1));

  return { days, ranked, best: ranked.filter((s) => s.band !== "Avoid").slice(0, BEST_COUNT) };
}

// Why the top of the screen has no best time to show. Null when there is one.
// "too_old": the only saved forecast ends before today (the weather service has been down for days).
export function whyNoBestTime(week: Week): "too_old" | "missing_values" | "all_avoid" | null {
  if (week.best.length > 0) return null;
  if (week.days.length === 0) return "too_old";
  if (week.ranked.length === 0) return "missing_values";
  return "all_avoid";
}

// An Avoid slot counts as 0: its score says nothing about the hazard. Only called with at least one slot.
const dayAverage = (d: DayView) => d.slots.reduce((sum, s) => sum + (s.band === "Avoid" ? 0 : s.score), 0) / d.slots.length;

