"use client";
// The Showings tab: every upcoming showing, rated then and now. Turned-bad ones come first.
import { useCallback, useEffect, useState } from "react";
import { findCity, type CityId } from "@/lib/cities";
import type { ShowingView } from "@/lib/showings";
import { ago } from "@/lib/format";
import { findSlot } from "@/lib/slots";
import { dayLabel } from "@/lib/time";
import { useComeBack } from "./browser";
import { Band } from "./PlanView";
import { ErrorState } from "./States";

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; list: ShowingView[] };

const when = (date: string, slot: string) => `${dayLabel(date)}, ${findSlot(slot)?.label ?? slot}`;

export default function ShowingsView({ onPlan, city }: { onPlan: () => void; city: CityId | null }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Back after a while: load the list again, so ended showings drop off and ratings are current.
  useComeBack(useCallback(() => setAttempt((n) => n + 1), []));

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    // ?demo=turned-bad on the page adds a labelled example card for the chosen city.
    const demo = new URLSearchParams(window.location.search).get("demo") === "turned-bad" && city ? `?demo=turned-bad&city=${city}` : "";
    fetch(`/api/showings${demo}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.ok && Array.isArray(body?.data)) setLoad({ status: "ready", list: body.data });
        else setLoad({ status: "error", message: body?.error?.message ?? "We can't load the showings right now." });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ status: "error", message: "We can't reach the planner. Check your connection and try again." });
      });
    return () => controller.abort();
  }, [attempt, city]);

  if (load.status === "loading") {
    return (
      <div className="loading" aria-busy="true">
        <p>Loading showings&hellip;</p>
        <div className="skeleton row-skeleton" />
        <div className="skeleton row-skeleton" />
      </div>
    );
  }
  if (load.status === "error") return <ErrorState title="No showings to show" message={load.message} onRetry={() => setAttempt((n) => n + 1)} />;
  if (load.list.length === 0) {
    return (
      <div className="empty">
        <h2>No showings planned yet</h2>
        <p>Pick a time on the Plan tab to book one. Everyone on the team will see it here.</p>
        <button type="button" className="button" onClick={onPlan}>
          Go to Plan
        </button>
      </div>
    );
  }

  const bad = load.list.filter((s) => s.status === "turned_bad" && !s.example).length;
  return (
    <div className="showings">
      <h2 className="section-title">Upcoming showings</h2>
      {bad > 0 && (
        <p className="notice" role="status">
          {bad === 1 ? "1 showing has" : `${bad} showings have`} a worse forecast than when it was booked.
        </p>
      )}
      <ul className="showing-list">
        {load.list.map((s) => (
          <li key={s.id} className={`showing status-${s.status}${s.example ? " example" : ""}`}>
            {s.example && (
              <p className="example-label">
                <strong>Example, not a real showing.</strong> It shows what a warning looks like, using this week&rsquo;s
                worst real time in {findCity(s.city)?.name} and assuming it was booked when it was rated Great.
              </p>
            )}
            <p className="showing-when">{when(s.date, s.slot)}</p>
            <p className="showing-where">
              {s.address}, {findCity(s.city)?.name ?? s.city}
            </p>
            {!s.example && <p className="showing-who">Booked by {s.agent_name}</p>}
            {s.status === "turned_bad" && <p className="flag">Turned bad since booking</p>}
            {s.status === "slightly_worse" && <p className="flag flag-mild">Slightly worse than when booked</p>}
            <dl className="then-now">
              <div>
                <dt>When booked</dt>
                <dd>
                  <Band band={s.booked.band} /> {s.booked.reason}
                </dd>
              </div>
              <div>
                <dt>{s.now?.stale ? `Now (forecast saved ${ago(s.now.fetched_at)})` : "Now"}</dt>
                <dd>{s.now ? <><Band band={s.now.band} /> {s.now.reason}</> : "Current forecast unavailable."}</dd>
              </div>
            </dl>
            {s.alternative && (
              <p className="alternative">
                Better time in {findCity(s.city)?.name}: {when(s.alternative.date, s.alternative.slot)} (
                {s.alternative.band}, {s.alternative.reason})
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
