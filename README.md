# Showing Day Planner

Pick a GTA city, see the next 7 days, and get the best times to hold a showing. Save a showing for the team, and the app warns you if its forecast turns bad.

- Live app: https://showing-day-planner-tau.vercel.app
- How it should behave, rule by rule: [`docs/spec.md`](docs/spec.md). Why I chose each rule: [`docs/decisions/`](docs/decisions/).

Built with Next.js, TypeScript, Supabase and Open-Meteo. It runs on Vercel.

## Run it locally

1. Use Node 24, then run `npm ci`.
2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and secret key. `CRON_SECRET` is only needed for the daily refresh.
3. Run the two SQL files in `supabase/migrations/` on that project.
4. Run `npm run dev` and open http://localhost:3000.

## Tests

- `npm test`: unit tests, no network or database. They cover every scoring rule at its edges, Toronto time across a clock change, ranking, the cache and its fallbacks, validation and the turned-bad rule. GitHub Actions runs them on every push, with the type check and a secret scan of the full history.
- `npm run test:integration`: the real API routes against the Supabase project in `.env.local`, including proof that the publishable key (`SUPABASE_PUBLISHABLE_KEY`) can't read or write anything. I run them by hand, because they need real keys.
- `BASE_URL=<url> node scripts/smoke.mjs` checks a running app against the spec. `scripts/check-browser.mjs` checks the save form and phone behaviour in a real browser.

## What makes a slot good or bad

Each 2-hour slot from 10 AM to 6 PM starts at 100 and loses points:

| Factor | Points lost |
|---|---|
| Chance of rain or snow | 30–49%: 25. 50–69%: 40. 70% or more: 60 |
| 1 mm or more of rain | 10 |
| Any snow | 15 |
| Feels-like temperature | Below −10°C: 25. Below 0°C: 10. Above 30°C: 15 |
| Gusts | 40–59 km/h: 10. 60 km/h or more: 25 |
| Darkness | Under an hour after sunset: 10. An hour or more: 25 |

90 and up is Great, 60–89 Good, 40–59 Fair, below 40 Poor. Freezing rain, thunderstorms and heavy snow make a slot "Avoid" whatever its score, because they're a safety problem.

Rain chance weighs most: it keeps visitors home and brings mud inside, so even a 30–49% chance can't be Great. Cold and wind weigh less, because nearly every December day here is cold. Sunset is around 4:40 PM in December, so 4–6 PM usually loses points for darkness. Great means at most one small problem.

The rating uses no AI model, so the same weather always gives the same rating and every rule can be tested. The reason ("Dry, feels like 3°C, light wind") comes from the same numbers as the score, so the two can't disagree. Days rank by the average of their slots. A slot missing a forecast value is left out, not shown as "Dry".

## Toronto time

All dates and times are worked out in Toronto time with JavaScript's `Intl` and `America/Toronto`, never the server's clock (Vercel runs in UTC). I ask Open-Meteo for Unix timestamps: in a live test across the 1 November clock change, its own Toronto times used one fixed offset, so one side of the change was an hour off.

## Caching and failures

- Forecasts are cached in Supabase, one row per city, fresh for 60 minutes, because the North American weather models update hourly.
- In normal use the app calls Open-Meteo at most once per city per hour, and only when someone looks: about 144 calls a day, plus 6 from a daily Vercel cron refresh that also keeps the free Supabase project awake. It isn't a hard cap: during an outage each page load tries again.
- If Open-Meteo is slow (4 seconds) or down, the app shows the saved copy and says how old it is. With no copy at all, it shows a plain message and a "Try again" button. Add `?weather=down` to the URL to see the fallback on the live app. Add `?demo=turned-bad` to see an example "Turned bad" card on the Showings tab, built from this week's worst real time, labelled as an example and never stored.
- Only the server talks to Open-Meteo and Supabase, so blocking Open-Meteo in the browser's dev tools does nothing; blocking `/api/forecast` shows the error screen.
- The database refuses the publishable key completely (row-level security, no policies, no grants), and the secret key never reaches the browser.

## Assumptions and what I'd do next

- **Assumptions:**
  - Four 2-hour slots from 10 AM to 6 PM.
  - Showings can only be booked within the 7-day forecast, so each has a rating from booking day.
  - "Turned bad" means the band dropped and the slot is now Fair or worse. A smaller drop shows as "slightly worse".
  - One shared showings list for the team, with no login, editing or deleting.
- **Skipped:**
  - **Rate limiting on saving.** A hidden honeypot field stops simple bots, and that's all.
  - **Real phones.** Phone sizes were tested in desktop Chrome and Edge, not on iOS Safari or Android.
- **Next:**
  - A real rate limit.
  - A check that phone autofill never fills the hidden honeypot field.
  - A save that times out after 3 seconds can still reach the database, so a retry could make a duplicate. Saves should be safe to retry.
  - Letting agents cancel a showing.

## How I used AI

I used Claude Code. I wrote the spec and decision records with it before any code, then built in small slices with tests first. Separate review sessions checked the code against the spec and for security. Every real mistake is in [`docs/ai-log.md`](docs/ai-log.md). Three examples:

- **The best day was ranked on one slot.** Checking the live week showed Tuesday as "Best day" over a Wednesday that was better in three of four slots. Days now rank by their average.
- **The Save button never locked.** A separate review session found it with a browser test: React's form action held back "Saving…" and then cleared the form, so three taps saved three showings and a rejected save erased the address. A browser check now covers both.
- **A missing weather value counted as 0.** The same review found it by blanking the rain chance in a real forecast: a 50 Fair slot read as 75 Good "Dry". Missing values now leave the slot out.
