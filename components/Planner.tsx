"use client";
// The whole app is this one screen: pick a city, then the Plan or Showings tab.
// The browser only ever calls our own /api routes; the server talks to Open-Meteo and Supabase.
import { useCallback, useEffect, useState } from "react";
import { CITIES, findCity, type CityId } from "@/lib/cities";
import type { SlotView, Week } from "@/lib/week";
import { recall, remember, useComeBack } from "./browser";
import PlanView from "./PlanView";
import SaveSheet from "./SaveSheet";
import ShowingsView from "./ShowingsView";
import { ErrorState, LoadingWeek } from "./States";

export type Forecast = Week & {
  city: { id: CityId; name: string };
  fetched_at: string;
  stale: boolean;
  weather_service_down: boolean;
};

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: Forecast };

const CITY_KEY = "sdp.city";
const REQUEST_TIMEOUT_MS = 15_000;

export default function Planner() {
  const [city, setCity] = useState<CityId | null>(null);
  const [tab, setTab] = useState<"plan" | "showings">("plan");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [booking, setBooking] = useState<SlotView | null>(null);
  const [saved, setSaved] = useState(false);

  // Restore the last city on this phone (browser storage only).
  useEffect(() => {
    setCity(findCity(recall(CITY_KEY))?.id ?? "toronto");
  }, []);

  useEffect(() => {
    if (!city) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort("timeout"), REQUEST_TIMEOUT_MS);
    // ?weather=down on the page is passed through, to demonstrate the fallback.
    const down = new URLSearchParams(window.location.search).get("weather") === "down" ? "&weather=down" : "";
    setLoad({ status: "loading" });
    fetch(`/api/forecast?city=${city}${down}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.ok && body?.data) setLoad({ status: "ready", data: body.data });
        else setLoad({ status: "error", message: body?.error?.message ?? "We can't load the weather right now." });
      })
      .catch(() => {
        if (controller.signal.reason === "replaced") return; // a newer request replaced this one
        setLoad({ status: "error", message: "We can't reach the planner. Check your connection and try again." });
      })
      .finally(() => clearTimeout(timer));
    return () => controller.abort("replaced");
  }, [city, attempt]);

  // Back after a while: load the week again so slots that have started drop off. Not while the save form is open.
  const reloadWeek = useCallback(() => {
    if (!booking) setAttempt((n) => n + 1);
  }, [booking]);
  useComeBack(reloadWeek);

  const pickCity = useCallback((id: CityId) => {
    remember(CITY_KEY, id);
    setCity(id);
  }, []);

  return (
    <div className="app">
      <header className="masthead">
        <h1>Showing Day Planner</h1>
        <p>The best days and times this week to show a home, rated against the forecast.</p>
      </header>

      <nav className="cities" aria-label="City">
        {CITIES.map((c) => (
          <button key={c.id} type="button" aria-pressed={city === c.id} onClick={() => pickCity(c.id)}>
            {c.name}
          </button>
        ))}
      </nav>

      <div className="tabs" role="tablist" aria-label="View">
        <button type="button" role="tab" aria-selected={tab === "plan"} onClick={() => { setTab("plan"); setSaved(false); }}>
          Plan
        </button>
        <button type="button" role="tab" aria-selected={tab === "showings"} onClick={() => setTab("showings")}>
          Showings
        </button>
      </div>

      <main>
        {tab === "plan" &&
          (load.status === "loading" ? (
            <LoadingWeek />
          ) : load.status === "error" ? (
            <ErrorState message={load.message} onRetry={() => setAttempt((n) => n + 1)} />
          ) : (
            <PlanView forecast={load.data} onPick={setBooking} />
          ))}
        {tab === "showings" && (
          <>
            {saved && (
              <p className="saved" role="status">
                Showing saved. The whole team can see it here.
              </p>
            )}
            <ShowingsView onPlan={() => setTab("plan")} city={city} />
          </>
        )}
      </main>

      {booking && load.status === "ready" && (
        <SaveSheet
          slot={booking}
          city={load.data.city}
          onClose={() => setBooking(null)}
          onSaved={() => {
            setBooking(null);
            setSaved(true);
            setTab("showings");
          }}
        />
      )}

      <footer className="footer">
        <p>All times are Toronto time.</p>
        <p>
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Weather data by Open-Meteo.com
          </a>
        </p>
      </footer>
    </div>
  );
}
