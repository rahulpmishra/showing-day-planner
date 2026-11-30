// Showing slots, Toronto local time. Changing slot hours: edit this list
// (and the slot check constraint in supabase/migrations).
export const SLOTS = [
  { id: "10-12", label: "10 AM–12 PM", start: 10, end: 12 },
  { id: "12-14", label: "12–2 PM", start: 12, end: 14 },
  { id: "14-16", label: "2–4 PM", start: 14, end: 16 },
  { id: "16-18", label: "4–6 PM", start: 16, end: 18 },
] as const;

// An hour of the day as a clock time: 10 -> "10 AM", 12 -> "12 PM", 18 -> "6 PM".
export function hourLabel(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour === 12) return "12 PM";
  if (hour < 12) return `${hour} AM`;
  return `${hour - 12} PM`;
}

// "10 AM to 6 PM": from the first slot's start to the last slot's end, so it follows any change to SLOTS.
export const SHOWING_DAY = `${hourLabel(SLOTS[0].start)} to ${hourLabel(SLOTS[SLOTS.length - 1].end)}`;

export type Slot = (typeof SLOTS)[number];
export type SlotId = Slot["id"];
export const SLOT_IDS = SLOTS.map((s) => s.id) as [SlotId, ...SlotId[]];

export function findSlot(id: string | null | undefined): Slot | undefined {
  return SLOTS.find((s) => s.id === id);
}

// Has this slot started, given Toronto's current date and time?
export function hasStarted(date: string, slot: Slot, now: { date: string; hour: number }): boolean {
  return date < now.date || (date === now.date && now.hour >= slot.start);
}

// Has this slot ended?
export function hasEnded(date: string, slot: Slot, now: { date: string; hour: number }): boolean {
  return date < now.date || (date === now.date && now.hour >= slot.end);
}
