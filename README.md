# Showing Day Planner

Start reading at `lib/scoring.ts`, `lib/week.ts`, `lib/forecast.ts`, `lib/showings.ts` and `app/api/forecast/route.ts`.

Pick a GTA city, see the best times for a showing this week, and save showings for the team. A saved showing is flagged if its forecast turns bad. Live: https://showing-day-planner-tau.vercel.app. Full rules: [`docs/spec.md`](docs/spec.md).

## Run it locally

1. Use Node 24, then run `npm ci`.
2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and secret key.
3. Run the two SQL files in `supabase/migrations/` on that project.
4. Run `npm run dev` and open http://localhost:3000.

Tests: `npm test` (unit tests, no network; CI runs them on every push). `npm run test:integration` runs the API against your Supabase project and proves the publishable key can read nothing; I run it by hand.

## What makes a slot good or bad

Each 2-hour slot from 10 AM to 6 PM starts at 100 and loses points:

| Factor | Points lost |
|---|---|
| Rain or snow chance | 30–49%: 25. 50–69%: 40. 70%+: 60 |
| 1 mm+ of rain | 10 |
| Any snow | 15 |
| Feels like | Below −10°C: 25. Below 0°C: 10. Above 30°C: 15 |
| Gusts | 40–59 km/h: 10. 60+: 25 |
| After sunset | Under an hour: 10. An hour+: 25 |

90+ is Great, 60–89 Good, 40–59 Fair, below 40 Poor. Freezing rain, thunderstorms and heavy snow mean "Avoid" whatever the score.

Rain chance weighs most because it keeps visitors home. Cold and wind weigh less, since most December days here are cold. Sunset is about 4:40 PM, so 4–6 PM usually loses points. The rating uses no AI model, so the same weather always gives the same rating and every rule can be tested. Days rank by the average of their slots.

## Toronto time

All times use `Intl` with `America/Toronto`, never the server's clock (Vercel runs in UTC). Open-Meteo sends Unix timestamps, because its own Toronto times kept one offset across the November clock change.

## Caching and failures

- Forecasts are cached in Supabase per city for 60 minutes, since the weather models update hourly. In normal use that's about 144 Open-Meteo calls a day, plus 6 from a daily cron that keeps Supabase awake. During an outage each page load tries again.
- If Open-Meteo is slow (4 seconds) or down, the app shows the saved copy and its age; with no copy, a plain message and "Try again". `?weather=down` shows this live.
- `?demo=turned-bad` shows an example "Turned bad" card built from this week's worst real time, labelled as an example and never stored.
- Only the server talks to Open-Meteo and Supabase.

## Assumptions and what I'd do next

- Bookings only within the 7-day forecast. "Turned bad" means the band dropped to Fair or worse.
- The showings list is public, because the brief asks for no login. A shared team passcode is next.
- Booking a Poor or Avoid slot gives no warning yet. A warning with that day's best slot is next.
- No rate limit yet. A hidden honeypot field stops simple bots.
- **Real phones.** Phone sizes were tested in desktop Chrome and Edge, not on iOS Safari or Android.
- A check that phone autofill never fills the hidden honeypot field.
- A save that times out after 3 seconds can still be stored, so a retry could duplicate it.

## How I used AI

Claude Code wrote the code. I made the calls: the scoring rules, what "turned bad" means, the cache lifetime, Great starting at 90, ranking days by average, and leaving out slots with missing data. The spec came first, then small slices with tests first, then separate AI review sessions. Mistakes are logged in [`docs/ai-log.md`](docs/ai-log.md). Two examples:

- **Day ranking.** I asked why Monday ranked above Thursday on the live week. Days ranked by their best slot, so Tuesday was "Best day" over a Wednesday better in three of four slots. Now they rank by average.
- **Double saves.** A review session's browser test found the Save button never locked: three taps saved three showings, and a rejected save erased the address. That likely explains five identical showings from my own testing.
