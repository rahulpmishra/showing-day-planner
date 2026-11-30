"use client";
// The "book this time" form. Opens over the plan with the city, day and time already filled in.
import { useEffect, useRef, useState } from "react";
import type { CityId } from "@/lib/cities";
import { dayLabel } from "@/lib/time";
import type { SlotView } from "@/lib/week";
import { recall, remember } from "./browser";
import { Band } from "./PlanView";

const AGENT_KEY = "sdp.agent";

type Props = { slot: SlotView; city: { id: CityId; name: string }; onClose: () => void; onSaved: () => void };

export default function SaveSheet({ slot, city, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [agent, setAgent] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAgent(recall(AGENT_KEY) ?? "");
    dialog.current?.showModal();
  }, []);

  async function save(form: FormData) {
    setSaving(true);
    setErrors({});
    setProblem(null);
    const agentName = String(form.get("agent_name") ?? "");
    try {
      const res = await fetch("/api/showings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          city: city.id,
          date: slot.date,
          slot: slot.slot,
          address: form.get("address"),
          agent_name: agentName,
          website: form.get("website"), // honeypot, empty for people
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        remember(AGENT_KEY, agentName.trim());
        onSaved();
        return;
      }
      const details: { field: string; message: string }[] = body?.error?.details ?? [];
      setErrors(Object.fromEntries(details.map((d) => [d.field, d.message])));
      // Problems with the two fields on the form show under them (above). Problems with the rest
      // (date, slot, city) go in one message at the bottom. No details at all: show the server's message.
      const onForm = ["address", "agent_name"];
      const others = details.filter((d) => !onForm.includes(d.field)).map((d) => d.message);
      if (others.length > 0) setProblem(others.join(" "));
      else if (details.length === 0) setProblem(body?.error?.message ?? "The showing wasn't saved. Please try again.");
    } catch {
      setProblem("We can't reach the planner. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className="sheet" onClose={onClose} aria-labelledby="sheet-title">
      {/* A plain submit handler, not a form action: React would hold "Saving…" back until the save
          finished and then clear the form, so the button never locked and a rejected save lost the address. */}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save(new FormData(e.currentTarget));
        }}
      >
        <h2 id="sheet-title">Book a showing</h2>
        <p className="sheet-when">
          {dayLabel(slot.date)}, {slot.label} in {city.name}
        </p>
        <p className="sheet-rating">
          <Band band={slot.band} /> {slot.reason}
        </p>

        <label htmlFor="address">Property address</label>
        <input id="address" name="address" autoComplete="street-address" required maxLength={200} aria-invalid={!!errors.address} aria-describedby={errors.address ? "address-error" : undefined} />
        {errors.address && <p id="address-error" className="field-error">{errors.address}</p>}

        <label htmlFor="agent_name">Your name</label>
        <input id="agent_name" name="agent_name" autoComplete="name" required maxLength={100} value={agent} onChange={(e) => setAgent(e.target.value)} aria-invalid={!!errors.agent_name} aria-describedby={errors.agent_name ? "agent-error" : undefined} />
        {errors.agent_name && <p id="agent-error" className="field-error">{errors.agent_name}</p>}

        {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
        <div className="trap" aria-hidden="true">
          <label htmlFor="website">Website</label>
          <input id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>

        {problem && (
          <p className="field-error" role="alert">
            {problem}
          </p>
        )}

        <div className="sheet-actions">
          <button type="submit" className="button" disabled={saving}>
            {saving ? "Saving…" : "Save showing"}
          </button>
          <button type="button" className="button button-quiet" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
