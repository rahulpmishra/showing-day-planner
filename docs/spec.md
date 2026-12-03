# Showing Day Planner: spec

Written before the code. The README and the live app must match this file. If the build changes a rule, this file changes in the same commit.

## Problem

Realtors in the GTA plan showings and open houses days ahead. Bad weather means fewer visitors, muddy floors and worse photos. Today they check a weather app and guess. This app gives them, for one city, the next 7 days ranked by showing slot with a short reason for each, and a shared list of planned showings that warns when a booked slot's forecast has turned bad.

Users are busy realtors on phones. No login.

## Stack

- Next.js 16 (App Router) and TypeScript, deployed on Vercel.
- Supabase Postgres for saved showings and the weather cache. Only the server talks to it, with the secret key.
- Open-Meteo Forecast API for weather, called only from the server. No key needed.
- zod for input validation, Vitest for tests. Plain CSS in one file.

## Cities

Brampton, Mississauga, Toronto, Vaughan, Oakville, Milton. Coordinates are hard-coded in `lib/cities.ts` (taken from Open-Meteo's geocoding API). Adding a city is one line there plus a migration that adds it to both database check constraints (`weather_cache.city` and `showings.city`).

| id | Name | Lat | Lon |
|---|---|---|---|
| `brampton` | Brampton | 43.6834 | -79.7663 |
| `mississauga` | Mississauga | 43.5789 | -79.6583 |
| `toronto` | Toronto | 43.7064 | -79.3986 |
| `vaughan` | Vaughan | 43.8361 | -79.4983 |
| `oakville` | Oakville | 43.4501 | -79.6829 |
| `milton` | Milton | 43.5168 | -79.8829 |

## Slots and days

- Four slots a day, Toronto local time, listed once in `lib/slots.ts`:
  `10-12` (10 AM–12 PM), `12-14` (12–2 PM), `14-16` (2–4 PM), `16-18` (4–6 PM).
- The week is today plus the next 6 days, by the Toronto calendar.
- Slots today that have already started are not shown or ranked.
- A slot is also left out when the forecast is missing any value it needs for any of its hours (rain chance, rain, snow, gusts, feels-like or weather code), or the day's sunset (without it nobody knows how dark the slot is). A missing number is not good weather: read as 0 it would show "Dry". A saved showing in such a slot shows "Current forecast unavailable", and booking it fails like a missing forecast. Each day reports how many open slots were left out (`unrated`). A day with none left to rate says "The forecast is missing values for this day, so its times can't be rated."; a day with some says "2 times are left out because the forecast is missing values." If nothing in the week can be rated, the top says "The forecast is missing values, so no times can be rated right now." instead of the weather-warning message. If the only saved copy ends before today (the weather service has been down for days), the top says "The only saved forecast is from 13 days ago, so it doesn't cover this week. Try again later." and no day cards show.
- Days 5–7 carry an "Early look" tag: forecasts that far out still change, so the agent should check again.

## Toronto time

- The app asks Open-Meteo for `timeformat=unixtime` (plain UTC instants) and converts every instant to Toronto local time itself with `Intl` and `America/Toronto`.
- Why not Open-Meteo's own `timezone=America/Toronto` times: it applies one fixed UTC offset to the whole response. Checked on 30 Nov 2026 with a request spanning the 1 Nov clock change: the offset stayed at −5 h for the whole month, so every time before the change was an hour off. A week that contains a clock change would show slots an hour wrong.
- "Now", "today" and "has this slot started" are always computed in Toronto time, never from the server clock's own zone (Vercel runs in UTC).
- A saved showing is stored as a calendar `date` plus a slot id, both meaning Toronto local time. It never shifts when the clocks change.

## What makes a slot good or bad

The score is deterministic: a pure function in `lib/scoring.ts`, no AI. Every number below lives in one `THRESHOLDS` object in that file.

**Which hours count.** Open-Meteo's rain, rain chance, snow and gusts at hour H describe the hour *before* H. Feels-like temperature and the weather code are values at H. So for the 10–12 slot:
- rain chance, rain amount, snowfall and gusts come from the 11:00 and 12:00 values;
- feels-like comes from the 10:00 and 11:00 values;
- hazard weather codes are checked at 10:00, 11:00 and 12:00.

**Score.** Start at 100 and subtract:

| Factor | Rule | Points |
|---|---|---|
| Chance of rain or snow | highest in the slot, 30–49% | −25 |
| | 50–69% | −40 |
| | 70% or more | −60 |
| Amount | 1 mm or more over the slot | −10 |
| Snow | any snowfall in the slot | −15 |
| Feels-like (coldest hour) | below −10°C | −25 |
| | −10°C to below 0°C | −10 |
| Feels-like (warmest hour) | above 30°C | −15 |
| Gusts | strongest in the slot, 40–59 km/h | −10 |
| | 60 km/h or more | −25 |
| Darkness | under an hour of the slot is after sunset | −10 |
| | an hour or more of the slot is after sunset | −25 |

The score never goes below 0.

**Bands.** Great 90 and up, Good 60–89, Fair 40–59, Poor below 40. Great means at most one minor issue (one −10: a cold feels-like, 40–59 km/h gusts, partly dark, or 1 mm of rain). Two minor issues (80), any snow or heat above 30°C (85), or an uncertain rain chance (75) is Good at best.

**Hard stops.** The slot is **Avoid**, whatever its score, if any of these appear:
- freezing drizzle or freezing rain (WMO codes 56, 57, 66, 67),
- thunderstorm (95, 96, 99),
- heavy snow (75, 86), or 2 cm or more of snow in any one hour (rounded to 0.1 cm, like every other rule).

**Why these rules.** Rain chance weighs most: it is what keeps visitors home and brings mud onto floors. Even a 30–49% chance costs enough (25) that the slot can be Good at best: "44% chance of rain" should never read as Great. Amount and snow add to that. Cold and wind matter at the door and on the walk from the car, but nearly every December day in the GTA is cold, so they separate days without swamping rain. A showing after dark loses curb appeal and photos; Toronto's sunset is around 4:40 PM in December, so the 4–6 PM slot usually pays for it. Freezing rain, storms and heavy snow are safety problems (steps, driveways, roads), so no other good number can rescue them.

**Reasons.** Built from the same values and penalties that made the score, so the text can never disagree with the rank. Order: precipitation, then temperature, then wind, then darkness.

- Precipitation: "Dry" when the chance is under 30%, under 1 mm and no snow. Otherwise "40% chance of rain", or "snow" instead of "rain" when snowfall is forecast. With no snowfall forecast but every hour of the slot feeling below 0°C, it says "rain or snow" ("45% chance of rain or snow"), because a chance often comes with no amount and could fall either way. The amount follows: rain in mm when it is 1 mm or more ("70% chance of rain, 3 mm"); snow in cm, plus its water in mm when that is 1 mm or more, so the amount penalty is always visible ("60% chance of snow, 1.5 cm (2 mm of water)"). With a chance under 30% but some rain or snow forecast, it reads "Some rain, 1.2 mm" or "Some snow, 0.4 cm", or "Some rain or snow, 1.2 mm" below freezing as above.
- Temperature: "feels like 3°C" (the coldest hour; the warmest when it is above 30°C).
- Wind: "light wind" for gusts under 20 km/h, "breezy" for 20–39, "gusts to 45 km/h" from 40.
- Darkness: "dark after 4:42 PM" when any part of the slot is after sunset.
- Avoid: "Avoid: freezing rain expected." (or freezing drizzle, thunderstorm, heavy snow), followed by the usual details. "Dry" is left out of an Avoid reason, so it never reads "freezing rain expected. Dry": the text goes straight on to "Feels like…".

Example: "Dry, feels like 3°C, light wind".

## Ranking

- All upcoming slots in the week are sorted best to worst: Avoid slots last, then by score, highest first. Avoid slots are ordered the same way among themselves (by score, then sooner first), so the least bad one comes first. A tie goes to the sooner slot, because a nearer forecast is more reliable.
- A slot's `rank` is its place in that whole-week ranking (1 = best time this week), not its place within its day.
- Days are ranked by the average score of their open slots, with an Avoid slot counting as 0. A tie goes to the sooner day. Today averages only the slots that haven't started; when none are left, today has no rank and its card says "No showing times left today." A day of four Great slots outranks a day with one perfect slot and three bad ones: the best single time is already the sign at the top, so the day rank says which day has room for several showings.
- The screen shows "Best time in {city} this week" (the best slot that is not Avoid, as a sign, with the next two under it), then the 7 days in date order, each with its rank ("2nd best day") and its 4 slots. A "See all N times, best to worst" list shows the full ranking (28 when no slot has started yet).
- Bands are always shown as a word next to the colour, never colour alone.

## Weather cache

- One table, `weather_cache`, with one row per city: `city`, `fetched_at`, `payload` (Open-Meteo's response as received).
- A row is **fresh for 60 minutes**. The North American models in Open-Meteo's default blend update hourly, so refreshing more often mostly returns the same numbers.
- On a request for a city:
  1. Fresh row: use it. No call to Open-Meteo.
  2. Missing or older than 60 minutes: call Open-Meteo with a 4-second timeout. On success, save the row and use it.
  3. Call fails or is slow: use the old row and say so ("The weather service isn't answering right now, so this is the forecast saved 2 h ago. Ratings may change when it's back.").
  4. No row at all and the call fails: a plain message ("No forecast to show") with a "Try again" button.
- Database calls give up after 3 seconds and are not retried. A cache read that fails or times out counts as no copy, so Open-Meteo is still tried.
- Scores are computed when the data is read, not stored in the cache. A change to a threshold shows up on the next page load.
- How often the app calls Open-Meteo: in normal use, once per city per hour at most, and only when someone looks, so about 6 × 24 = 144 calls a day at most, plus 6 from the daily cron. The free limit is 10,000 a day per IP. This is not a hard cap: only a successful call updates the cache, so while Open-Meteo is failing every page load tries again, and two requests at the same moment can both call.
- The request asks for: hourly `precipitation_probability, precipitation, snowfall, apparent_temperature, wind_gusts_10m, weather_code`; daily `sunset, temperature_2m_max, temperature_2m_min`; `timezone=America/Toronto` (day boundaries only); `timeformat=unixtime`; `forecast_days=8` (one spare day, so the Toronto week is always covered).
- Thresholds are applied to the rounded numbers the reason shows (feels-like to the degree, rain to 0.1 mm), so "feels like 0°C" is never penalised as below zero.

**Down switch.** `?weather=down` on the page (or on `/api/forecast`) makes the server skip Open-Meteo for the forecast request, as if it were down. It applies to the Plan tab's forecast only; the Showings tab and saving a showing use the normal path. It only reads the cache and never writes, so it is harmless on the live app. The response then carries `weather_service_down: true`, so the screen shows the fallback notice even when the cached copy is recent. It exists to demonstrate the fallback. Blocking `/api/forecast` in the browser's dev tools shows the client-side error state. Blocking Open-Meteo in dev tools does nothing, because the browser never calls it.

## Saved showings

Fields:

| Field | Rules |
|---|---|
| `city` | One of the city ids. Taken from the city picker. The brief's field list leaves it out, but there is no forecast without it. |
| `address` | 5–200 characters after trimming, counted as the database counts them (an emoji is one). No NUL characters or broken emoji halves, which Postgres can't store ("Remove the unusual characters.") |
| `date` | `YYYY-MM-DD`, Toronto calendar date, today to today+6 |
| `slot` | One of the slot ids. If the date is today, the slot must not have started. |
| `agent_name` | 1–100 characters after trimming, same character rules as the address |

At booking, the server scores the slot from the current forecast and stores the result with the showing: `booked_score`, `booked_band`, `booked_reason`. When the list compares booked with now, the booked band is worked out again from `booked_score` with today's bands, so a change to the band edges alone never makes a showing look worse. A slot booked as Avoid stays Avoid, because Avoid comes from a hazard, not the score. If there is no forecast at all for the city (no cache and Open-Meteo down), saving fails with a plain "can't check the weather right now" message, because a showing with no booking rating could never be flagged.

**The list** shows upcoming showings for all cities (the slot has not ended yet, in Toronto time), soonest first, at most 200. Each has its booked rating and its current rating side by side.

**Turned bad.** A showing is flagged **Turned bad** (red) when its band is worse than at booking AND it is now Fair, Poor or Avoid. A drop that stays Good or better (Great → Good) shows as "Slightly worse" with no red flag. Band order: Great > Good > Fair > Poor > Avoid. Turned-bad showings are listed first.

**Alternative.** A turned-bad showing also shows the best upcoming slot in the same city this week that is rated Good or Great ("Better time in Toronto: Thu Dec 3, 12–2 PM (Great, Dry, feels like 3°C, light wind)"), or nothing if there is none.

If the current forecast can't be loaded, the list still shows, with the booked rating and "current forecast unavailable".

**Example card (`?demo=turned-bad`).** A real "Turned bad" needs a forecast to get worse after booking, which nobody can arrange on demand, so a reviewer could otherwise never see the flag. With `?demo=turned-bad` on the page, the Showings tab adds one card first, for the chosen city. The card takes that city's worst real time this week (it must be Fair or worse) and assumes it was booked when it was rated Great. It then goes through the same comparison (`statusFor`) and better-time suggestion as real showings, and is drawn by the same card component. It is labelled on screen "Example, not a real showing", has a dashed frame, has no "Booked by", and is not counted in the "N showings have a worse forecast" notice. It is never stored. If no time this week is Fair or worse, there is nothing honest to show, so no card appears. `GET /api/showings?demo=turned-bad&city=toronto` returns it first, with `"example": true`.

## Protecting the public save route

No login, so anyone can post. The guard:
- zod validation of every field (above). Unknown fields are ignored.
- The same rules as database check constraints (city list, slot list, lengths, score range, band list).
- A honeypot: the form has a hidden `website` field that people never see. Any non-empty value (a string or anything else) marks a bot. The request is validated like any other (a bot with bad fields gets the same `422` a person would), then gets exactly the `201` answer a real save gives, with a made-up id, and nothing is stored. So the reply to the save can't tell a bot it was caught. A bot that then reads the public list will see its showing is missing; the honeypot is there to stop simple form-spamming scripts, not a determined attacker.
- No edit or delete route.
- Not built: rate limiting (listed in the README as a next step).

## API

The browser only calls these routes. JSON in and out. Success bodies are `{ "data": ... }`. Errors are `{ "error": { "code", "message", "details"? } }`, with messages written for a realtor.

### GET /api/forecast?city=toronto

`200`:

```json
{ "data": {
  "city": { "id": "toronto", "name": "Toronto" },
  "fetched_at": "2026-12-01T15:02:11Z",
  "stale": false,
  "weather_service_down": false,
  "days": [
    { "date": "2026-12-01", "label": "Tue Dec 1", "early_look": false, "rank": 2,
      "sunset": "4:42 PM", "high": 3, "low": -2, "summary_hours": "10 AM to 6 PM", "precip_chance": 40, "precip_mm": 1.2,
      "snow_cm": 0, "gust_max": 35, "unrated": 0,
      "slots": [
        { "date": "2026-12-01", "slot": "10-12", "label": "10 AM–12 PM", "rank": 1,
          "score": 90, "band": "Great", "reason": "Dry, feels like 3°C, light wind", "hazard": null }
      ] }
  ],
  "best": [ "...the top 3 slots that are not Avoid, same shape as a day's slot" ],
  "ranked": [ "...every upcoming slot, best to worst, same shape as best" ]
} }
```

`stale: true` means the copy is older than 60 minutes (Open-Meteo could not be reached to refresh it). `weather_service_down: true` means Open-Meteo failed, or was switched off with `?weather=down`, on this request. The screen shows the fallback notice when either is true. `fetched_at` is always UTC in the `...Z` form. `hazard` is the hard stop's name ("freezing rain") when the band is Avoid, otherwise `null`. Other errors: `400 unknown_city`, `503 weather_unavailable` (no copy at all).

### GET /api/showings

`200`: `{ "data": [ { "id", "city", "address", "date", "slot", "agent_name", "created_at", "booked": { "score", "band", "reason" }, "now": { "score", "band", "reason", "fetched_at", "stale" } | null, "status": "turned_bad" | "slightly_worse" | "ok" | "unknown", "alternative": { "date", "slot", "score", "band", "reason" } | null } ] }`. The fields always come in this order, and `created_at` is UTC in the `...Z` form, for a real save and the honeypot alike.

### POST /api/showings

Body: `{ "city", "address", "date", "slot", "agent_name", "website" }`. `201` with the saved showing in the same shape as the list. `422 validation_failed` lists every field problem at once in `details`, each naming its field (`city`, `address`, `date`, `slot` or `agent_name`) with a message for the realtor. A body that isn't a JSON object is `400 invalid_json`. `503 weather_unavailable` when there is no forecast to rate the slot.

### GET /api/cron/refresh

Called once a day by Vercel Cron (`vercel.json`, schedule `0 10 * * *`: Vercel Hobby runs it some time between 10:00 and 10:59 UTC, which is 5–6 AM in Toronto in winter) with `Authorization: Bearer <CRON_SECRET>`. It refreshes every city even if its copy is fresh, and reports which cities failed. With no `CRON_SECRET` set it refuses every request. Refreshes all 6 cities' cache rows, which also keeps the free Supabase project from pausing. `401` without the secret.

## Screens (one page, phone first)

- Top: app name, city picker (six buttons), and two tabs, **Plan** and **Showings**.
- Plan: "Best time in {city} this week" (the top 3), then the 7 day cards. Each card shows high and low, then the rain chance, rain or snow amount and strongest gust between 10 AM and 6 PM (overnight weather doesn't matter for a showing; the hours come from the slot list, and today counts only the slots still open, so at 3 PM the card reads "4 PM to 6 PM: …" and morning rain doesn't show; if an hour has a missing value, the card summarises the hours it has, while the slots that need that hour are left out), sunset, an "Early look" tag on days 5–7, and its 4 slots with band and reason. Snow shows in cm, with its water in mm when that is 1 mm or more ("0.1 cm of snow (8 mm of water)"), so a trace of snow never hides a day of rain. One line under "The week" explains the Early look tag, because phones have no hover tooltips. Tapping a slot opens the save form, already filled with city, date and slot.
- Save form: address and agent name, then Save. The button locks while saving, so a second tap sends nothing. A rejected save keeps what was typed and marks the fields to fix. The phone remembers the agent name and the last city (browser storage only). If the browser blocks site storage, nothing is remembered and the app works as normal.
- A tab that comes back after 10 minutes or more in the background loads the week, or the showings list, again, so slots that have started drop off. A quick switch to another app doesn't reload, and neither does coming back to an open save form.
- Showings: turned-bad ones first with a red flag, then the rest. Booked vs now on each, plus the alternative where there is one. When the forecast behind "now" is older than 60 minutes (the weather service is down), the label says so: "Now (forecast saved 3 h ago)".
- States: a skeleton while loading; a yellow notice when the forecast is stale; a plain message with "Try again" when the weather can't be loaded; "No showings planned yet" with a pointer to the Plan tab when the list is empty. Never a blank page.
- Footer: "Weather data by Open-Meteo.com" with a link (required by its CC BY 4.0 licence).

## Data model

SQL lives in `supabase/migrations/`.

- `weather_cache`: `city` (primary key, check in the city list), `fetched_at`, `payload` jsonb.
- `showings`: `id` uuid, `city`, `address`, `date`, `slot`, `agent_name`, `booked_score` (0–100), `booked_band` (check in the band list), `booked_reason`, `created_at`. Check constraints on every list and length. Index on `(date, slot)`.
- Row-level security on both tables with no policies, and all rights revoked from `anon` and `authenticated`, so the public key can read nothing. Rights are granted explicitly, and only to `service_role` (the secret key).

## Keys

- `SUPABASE_URL` and `SUPABASE_SECRET_KEY`: server only, never with a `NEXT_PUBLIC_` prefix. The browser bundle contains no Supabase key at all.
- `CRON_SECRET`: server only.
- All in Vercel environment variables and the local `.env.local`, which is never committed. `.env.example` lists the names.

## Tests

- `npm test`: unit tests, no network. Every scoring threshold at its edges, every hard stop, darkness, that each penalty shows up in the reason, ranking and ties, the preceding-hour mapping, Toronto conversion across a clock change, the cache flow (fresh, refresh, timeout, Open-Meteo 400, stale fallback, no copy, down switch) with a fake store and fake fetch, validation and the honeypot, the turned-bad rule, the database client's time limit (against a local stand-in server), and that every table in `supabase/migrations/` keeps the lockdown (row level security on, nothing for `anon` or `authenticated`). GitHub Actions runs these, the type check and the history secret scan on every push.
- `BASE_URL=<url> node scripts/check-browser.mjs`: the browser behaviours unit tests can't reach, in Edge or Chrome: one save per tap, a rejected save keeps the address, blocked site storage, the remembered city and agent name, and the 10-minute tab return (never over an open save form). It answers every save itself and refuses any other write, so nothing is stored.
- `npm run test:integration`: the real route handlers against the Supabase project in `.env.local`: saving and listing showings, validation errors, the honeypot, and the lockdown (the publishable key can read nothing). Test showings use the agent name `test-run` and are deleted at the start and end of each run. These tests never write fake weather into the cache, because reviewers share that database.

## Out of scope (written down, not built)

- Login, editing or deleting showings, rate limiting.
- Showings more than 7 days ahead (no forecast to rate them against).
- Push or email alerts when a showing turns bad.
- An AI-written summary. The deterministic reason is the explanation.
