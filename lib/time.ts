// Every date and hour the app reasons about is Toronto wall-clock time.
// The server runs in UTC, so nothing here uses the machine's own time zone.
export const TZ = "America/Toronto";

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const clockFormat = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// Calendar dates ("2026-12-01") are labelled in UTC so the label never shifts by a day.
const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export type TorontoParts = { date: string; hour: number; minute: number };

// A UTC instant (ms) as a Toronto calendar date, hour and minute.
export function torontoParts(ms: number): TorontoParts {
  const p = Object.fromEntries(partsFormat.formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

// "4:42 PM"
export function formatClock(ms: number): string {
  // Some versions of Intl (in Node and in browsers) put a narrow no-break space between "4:42" and "PM"
  // (character U+202F, invisible in an editor); others use a normal space.
  // Swap it for an ordinary space so the text is the same everywhere.
  const NARROW_SPACE = "\u202f";
  return clockFormat.format(ms).replaceAll(NARROW_SPACE, " ");
}

// "Tue Dec 1"
export function dayLabel(date: string): string {
  return dayFormat.format(Date.parse(`${date}T12:00:00Z`)).replace(",", "");
}

// Calendar arithmetic on "YYYY-MM-DD" strings (no time zone involved).
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
