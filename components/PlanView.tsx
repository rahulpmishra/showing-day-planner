// The Plan tab: the best time as a lawn sign, the runners-up, then the week day by day.
import { ago, ordinal } from "@/lib/format";
import { SLOTS } from "@/lib/slots";
import { whyNoBestTime, type DayView, type SlotView } from "@/lib/week";
import type { Forecast } from "./Planner";
import { StaleNotice } from "./States";

type Props = { forecast: Forecast; onPick?: (slot: SlotView) => void };

export default function PlanView({ forecast, onPick }: Props) {
  const { days, best, ranked } = forecast;
  const dayOf = (date: string) => days.find((d) => d.date === date)!;
  const [top, ...runnersUp] = best;
  const noBest = whyNoBestTime(forecast);

  return (
    <div className="plan">
      {(forecast.stale || forecast.weather_service_down) && <StaleNotice fetchedAt={forecast.fetched_at} />}

      <section aria-labelledby="best-heading">
        <h2 id="best-heading" className="section-title">
          Best time in {forecast.city.name} this week
        </h2>
        {top ? (
          <>
            <div className="lawn-sign">
              <div className="sign-board">
                <p className="sign-day">{dayOf(top.date).label}</p>
                <p className="sign-time">{top.label}</p>
                <p className="sign-reason">
                  <Band band={top.band} /> {top.reason}
                </p>
                {dayOf(top.date).early_look && <EarlyLook />}
                {onPick && (
                  <button type="button" className="button sign-button" onClick={() => onPick(top)}>
                    Book this time
                  </button>
                )}
              </div>
              <div className="sign-posts" aria-hidden="true" />
            </div>
            {runnersUp.length > 0 && (
              <ol className="runners-up" start={2} aria-label="Next best times">
                {runnersUp.map((s) => (
                  <li key={`${s.date}-${s.slot}`}>
                    <SlotButton slot={s} dayLabel={dayOf(s.date).label} onPick={onPick} />
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : noBest === "too_old" ? (
          <p className="problem">
            The only saved forecast is from {ago(forecast.fetched_at)}, so it doesn&rsquo;t cover this week. Try again later.
          </p>
        ) : noBest === "missing_values" ? (
          <p className="problem">The forecast is missing values, so no times can be rated right now. Try again later.</p>
        ) : (
          <p className="problem">
            Every slot this week has a weather warning (freezing rain, a storm or heavy snow). Check the days below and
            pick the least bad, or plan for next week.
          </p>
        )}
      </section>

      {/* A copy that ends before today has no days to list (the message above explains). */}
      {days.length > 0 && (
        <>
          <section aria-labelledby="week-heading">
            <h2 id="week-heading" className="section-title">
              The week
            </h2>
            {days.some((d) => d.early_look) && (
              <p className="quiet">&ldquo;Early look&rdquo; marks days 5 to 7: forecasts that far out often change, so check again closer to the day.</p>
            )}
            {days.map((d) => (
              <DayRow key={d.date} day={d} onPick={onPick} />
            ))}
          </section>

          <details className="all-slots">
            <summary>See all {ranked.length} times, best to worst</summary>
            <ol>
              {ranked.map((s) => (
                <li key={`${s.date}-${s.slot}`}>
                  <SlotButton slot={s} dayLabel={dayOf(s.date).label} onPick={onPick} />
                </li>
              ))}
            </ol>
          </details>
        </>
      )}

      <p className="quiet">Forecast updated {ago(forecast.fetched_at)}.</p>
    </div>
  );
}

function DayRow({ day, onPick }: { day: DayView; onPick?: Props["onPick"] }) {
  // Rain and wind cover the showing hours only (see lib/week.ts); the high and low are the whole day.
  // Snow in cm; when there's also 1 mm or more of water, both show, as in the slot reasons,
  // so a trace of morning snow can't hide an afternoon of rain.
  const wet = day.precip_mm !== null && day.precip_mm >= 1;
  let amount: string | null = null;
  if (day.snow_cm && wet) amount = `${day.snow_cm} cm of snow (${day.precip_mm} mm of water)`;
  else if (day.snow_cm) amount = `${day.snow_cm} cm of snow`;
  else if (wet) amount = `${day.precip_mm} mm of rain`;
  const showingHours = [
    day.precip_chance !== null ? `${day.precip_chance}% chance of rain or snow` : null,
    amount,
    day.gust_max !== null ? `gusts to ${day.gust_max} km/h` : null,
  ].filter(Boolean);
  const facts = [
    day.high !== null && day.low !== null ? `High ${day.high}°, low ${day.low}°.` : null,
    day.summary_hours && showingHours.length ? `${day.summary_hours}: ${showingHours.join(", ")}.` : null,
    day.sunset ? `Sunset ${day.sunset}.` : null,
  ].filter(Boolean);

  return (
    <article className="day">
      <header className="day-head">
        <h3>{day.label}</h3>
        {day.rank !== null && <span className="day-rank">{day.rank === 1 ? "Best day" : `${ordinal(day.rank)} best day`}</span>}
        {day.early_look && <EarlyLook />}
      </header>
      <p className="day-facts">{facts.join(" ")}</p>
      {day.slots.length > 0 && day.unrated > 0 && (
        <p className="quiet">
          {day.unrated === 1 ? "1 time is" : `${day.unrated} times are`} left out because the forecast is missing values.
        </p>
      )}
      {day.slots.length ? (
        <ul className="slots">
          {SLOTS.map((slot) => {
            const s = day.slots.find((x) => x.slot === slot.id);
            return s ? (
              <li key={slot.id}>
                <SlotButton slot={s} onPick={onPick} />
              </li>
            ) : null;
          })}
        </ul>
      ) : (
        <p className="quiet">
          {day.unrated > 0 ? "The forecast is missing values for this day, so its times can't be rated." : "No showing times left today."}
        </p>
      )}
    </article>
  );
}

function SlotButton({ slot, dayLabel, onPick }: { slot: SlotView; dayLabel?: string; onPick?: Props["onPick"] }) {
  const body = (
    <>
      <span className="slot-time">{dayLabel ? `${dayLabel}, ${slot.label}` : slot.label}</span>
      <Band band={slot.band} />
      <span className="slot-reason">{slot.reason}</span>
    </>
  );
  return onPick ? (
    <button type="button" className={`slot band-${slot.band.toLowerCase()}`} onClick={() => onPick(slot)}>
      {body}
    </button>
  ) : (
    <div className={`slot band-${slot.band.toLowerCase()}`}>{body}</div>
  );
}

export function Band({ band }: { band: SlotView["band"] }) {
  return <span className={`band band-${band.toLowerCase()}`}>{band}</span>;
}

function EarlyLook() {
  return (
    <span className="early-look" title="Forecasts this far out often change. Check again closer to the day.">
      Early look
    </span>
  );
}
