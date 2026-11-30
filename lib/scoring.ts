// How good a showing slot is. Pure function: same weather in, same rating out.
// Every number lives in THRESHOLDS or HAZARDS, so a rule change is a one-line edit.

export const THRESHOLDS = {
  start: 100,
  chance: [
    { from: 70, points: 60 },
    { from: 50, points: 40 },
    { from: 30, points: 25 }, // an uncertain rain chance tops out at Good, never Great
  ],
  amountMm: { from: 1, points: 10 },
  snow: { points: 15 }, // any snowfall: slush on floors and slower roads
  cold: [
    { below: -10, points: 25 },
    { below: 0, points: 10 },
  ],
  heat: { above: 30, points: 15 },
  gusts: [
    { from: 60, points: 25 },
    { from: 40, points: 10 },
  ],
  windWords: { breezy: 20 }, // under 20 km/h gusts reads "light wind"
  dark: [
    { minutes: 60, points: 25 },
    { minutes: 1, points: 10 },
  ],
  bands: [
    { from: 90, band: "Great" }, // at most one minor (-10) issue
    { from: 60, band: "Good" },
    { from: 40, band: "Fair" },
    { from: 0, band: "Poor" },
  ],
  heavySnowCmPerHour: 2,
} as const;

// Weather that makes a slot "Avoid" whatever its score. Listed in order of priority.
export const HAZARDS = [
  { codes: [66, 67], name: "freezing rain" },
  { codes: [56, 57], name: "freezing drizzle" },
  { codes: [95, 96, 99], name: "thunderstorm" },
  { codes: [75, 86], name: "heavy snow" },
] as const;

export type Band = "Great" | "Good" | "Fair" | "Poor" | "Avoid";
export const BAND_ORDER: Band[] = ["Great", "Good", "Fair", "Poor", "Avoid"];

// The weather for one slot, already reduced to the numbers the rules need.
export type SlotWeather = {
  precipChance: number; // highest % in the slot
  precipMm: number; // total over the slot (rain plus melted snow)
  snowCm: number; // total snowfall over the slot
  maxSnowHourCm: number; // snowiest single hour
  feelsMin: number | null;
  feelsMax: number | null;
  gustMax: number; // km/h
  codes: number[]; // WMO weather codes during the slot
  darkMinutes: number; // minutes of the slot after sunset
  sunset: string | null; // "4:42 PM"
};

export type Rating = { score: number; band: Band; reason: string; hazard: string | null };

export function bandFor(score: number): Band {
  return THRESHOLDS.bands.find((b) => score >= b.from)!.band;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round0 = (x: number) => Math.round(x) || 0; // "|| 0" turns -0 into 0

export function scoreSlot(w: SlotWeather): Rating {
  const T = THRESHOLDS;
  // Rules use the same rounded numbers the reason shows, so text and score always agree.
  const chance = round0(w.precipChance);
  const mm = round1(w.precipMm);
  const snow = round1(w.snowCm);
  const feelsMin = w.feelsMin === null ? null : round0(w.feelsMin);
  const feelsMax = w.feelsMax === null ? null : round0(w.feelsMax);
  const gust = round0(w.gustMax);

  let score: number = T.start;
  const parts: string[] = [];

  // Hard stops first, so the text can leave out "Dry" when there's a hazard: the hazard's code can sit on
  // an hour whose rain isn't in the slot's chance or amount. Snow per hour is rounded like every other rule.
  const hazard =
    HAZARDS.find((h) => w.codes.some((c) => (h.codes as readonly number[]).includes(c)))?.name ??
    (round1(w.maxSnowHourCm) >= T.heavySnowCmPerHour ? "heavy snow" : null);

  // precipitation
  // A chance often comes with no amount. With every hour feeling below freezing it may well fall as snow.
  const freezing = feelsMax !== null && feelsMax < 0;
  let what = "rain";
  if (snow > 0) what = "snow";
  else if (freezing) what = "rain or snow";
  const wet = mm >= T.amountMm.from;
  const chanceRule = T.chance.find((c) => chance >= c.from);
  if (chanceRule) score -= chanceRule.points;
  if (wet) score -= T.amountMm.points;
  if (snow > 0) score -= T.snow.points;
  // Snow is named in cm; when it also carries 1 mm or more of water, both show, so that penalty is visible too.
  const amount = snow > 0 ? (wet ? `${snow} cm (${mm} mm of water)` : `${snow} cm`) : wet ? `${mm} mm` : null;
  if (!chanceRule && !amount) {
    if (!hazard) parts.push("Dry");
  } else parts.push([chanceRule ? `${chance}% chance of ${what}` : `Some ${what}`, amount].filter(Boolean).join(", "));

  // feels-like: the warmest hour when it's hot, otherwise the coldest
  if (feelsMax !== null && feelsMax > T.heat.above) {
    score -= T.heat.points;
    parts.push(`feels like ${feelsMax}°C`);
  } else if (feelsMin !== null) {
    const coldRule = T.cold.find((c) => feelsMin < c.below);
    if (coldRule) score -= coldRule.points;
    parts.push(`feels like ${feelsMin}°C`);
  }

  // wind
  const gustRule = T.gusts.find((g) => gust >= g.from);
  if (gustRule) {
    score -= gustRule.points;
    parts.push(`gusts to ${gust} km/h`);
  } else {
    parts.push(gust >= T.windWords.breezy ? "breezy" : "light wind");
  }

  // daylight
  const darkRule = T.dark.find((d) => w.darkMinutes >= d.minutes);
  if (darkRule) {
    score -= darkRule.points;
    parts.push(`dark after ${w.sunset}`);
  }

  score = Math.max(0, score);
  const joined = parts.join(", ");
  const details = joined.charAt(0).toUpperCase() + joined.slice(1); // "feels like..." starts the text when "Dry" is left out

  if (hazard) return { score, band: "Avoid", reason: `Avoid: ${hazard} expected. ${details}`, hazard };

  return { score, band: bandFor(score), reason: details, hazard: null };
}
