// Checks a "save showing" request. Every problem is reported at once, in plain words.
// The database repeats these rules as check constraints (supabase/migrations).
import { z } from "zod";
import { CITY_IDS, type CityId } from "./cities";
import type { FieldProblem } from "./http";
import { SLOT_IDS, findSlot, hasStarted, type SlotId } from "./slots";
import { addDays, torontoParts } from "./time";
import { WEEK_DAYS } from "./week";

export type ShowingInput = { city: CityId; address: string; date: string; slot: SlotId; agent_name: string };

// Postgres can't store a NUL character or half of an emoji pair; refuse them here instead of failing with a 500.
const storable = (s: string) => !s.includes("\u0000") && s.isWellFormed();
const UNUSUAL = "Remove the unusual characters.";

const schema = z.object({
  city: z.enum(CITY_IDS, { error: "Pick one of the six cities." }),
  address: z
    .string({ error: "Enter the property address." })
    .trim()
    .min(5, "Enter the property address (at least 5 characters).")
    .max(200, "Keep the address under 200 characters.")
    .refine(storable, UNUSUAL),
  date: z.iso.date({ error: "Pick a date in the next 7 days." }),
  slot: z.enum(SLOT_IDS, { error: "Pick one of the four time slots." }),
  agent_name: z
    .string({ error: "Enter your name." })
    .trim()
    .min(1, "Enter your name.")
    .max(100, "Keep your name under 100 characters.")
    .refine(storable, UNUSUAL),
});

export function parseShowing(body: unknown, nowMs: number): { ok: true; value: ShowingInput } | { ok: false; details: FieldProblem[] } {
  const parsed = schema.safeParse(body);
  const details: FieldProblem[] = parsed.success
    ? []
    : parsed.error.issues.map((i) => ({ field: String(i.path[0] ?? "body"), message: i.message }));

  // The date window and "already started" are checked in Toronto time, alongside the other fields.
  const raw = (body ?? {}) as Record<string, unknown>;
  const date = z.iso.date().safeParse(raw.date).success ? (raw.date as string) : null;
  const slot = findSlot(typeof raw.slot === "string" ? raw.slot : null);
  const now = torontoParts(nowMs);
  if (date && (date < now.date || date > addDays(now.date, WEEK_DAYS - 1))) {
    details.push({ field: "date", message: "Pick a date in the next 7 days." });
  } else if (date && slot && hasStarted(date, slot, now)) {
    details.push({ field: "slot", message: "That time has already started today. Pick a later one." });
  }

  if (details.length || !parsed.success) return { ok: false, details: firstPerField(details) };
  return { ok: true, value: parsed.data };
}

function firstPerField(details: FieldProblem[]): FieldProblem[] {
  return details.filter((d, i) => details.findIndex((x) => x.field === d.field) === i);
}
