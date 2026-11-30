# Showing Day Planner

Pick a GTA city, see the next 7 days, and get the best times for a property showing. Save showings and get warned when one's forecast turns bad. Next.js on Vercel, Supabase Postgres, Open-Meteo, TypeScript, Vitest.

`docs/spec.md` is the source of truth for behaviour. Read it before changing anything.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Local app on http://localhost:3000. Needs `.env.local` (names are in `.env.example`). |
| `npm test` | Unit tests. No network, no database. |
| `npm run test:integration` | Real route handlers against the Supabase project in `.env.local`. |
| `npm run typecheck` | Generates Next's route types, then runs `tsc`. |
| `BASE_URL=<url> node scripts/smoke.mjs` | Checks a running app against the spec. Saves one showing (agent `smoke-test`); `SMOKE_SAVE=0` skips that. |
| `BASE_URL=<url> node scripts/check-browser.mjs` | Browser checks in Edge (`BROWSER=chrome` for Chrome): one save per tap, a rejected save keeps the address, the app works with site storage blocked, the city and agent name are remembered, and a tab back after 10 minutes reloads (not over an open form). Answers the save itself and refuses any other write, so nothing is stored. |
| `node scripts/check-secrets.mjs` | Secret scan of everything git could commit. Add `--history` to scan every commit. |

## Where things live

| Path | What |
|---|---|
| `docs/spec.md` | Cities, slots, scoring, cache, showings, API, screens |
| `docs/decisions/` | Short records of why each main decision was made |
| `docs/ai-log.md` | What the AI got wrong and what changed |
| `app/page.tsx` | The one page: city picker, Plan and Showings tabs |
| `app/api/forecast/route.ts` | `GET /api/forecast?city=` |
| `app/api/showings/route.ts` | `GET` and `POST /api/showings` |
| `app/api/cron/refresh/route.ts` | Daily cache refresh, scheduled in `vercel.json`. Also keeps the free database awake. |
| `lib/cities.ts` | City ids, names and coordinates |
| `lib/slots.ts` | Slot ids and hours, Toronto local time |
| `lib/scoring.ts` | `THRESHOLDS`, the score, bands, hard stops and reason text. Pure, no I/O. |
| `lib/time.ts` | Toronto time: instant to Toronto date and hour, clock and day labels, date arithmetic |
| `lib/week.ts` | Open-Meteo payload to the week: which hours belong to a slot, ratings, ranking, best 3 |
| `lib/weather.ts` | The only code that calls Open-Meteo: request parameters, 4 s timeout, shape check |
| `lib/forecast.ts` | The Supabase weather cache: 60-minute freshness, stale fallback, `?weather=down`, cron refresh |
| `lib/showings.ts` | Saved showings: rating at booking, re-rating, turned-bad rule, better-time suggestion |
| `lib/validation.ts` | Checks a new showing (zod plus the Toronto date window) |
| `lib/http.ts`, `lib/db.ts`, `lib/format.ts` | JSON responses and errors, the server-only Supabase client, display helpers |
| `components/` | The screen: `Planner` (city, tabs, loading), `PlanView`, `SaveSheet`, `ShowingsView`, `States`, and `browser.ts` (remembered settings, reload when a tab comes back) |
| `supabase/migrations/` | Tables, check constraints, grants |
| `tests/` | Vitest, unit and integration |
| `vercel.json` | The daily cron schedule for `/api/cron/refresh` |
| `.vercelignore` | Keeps env files and local-only settings out of CLI deploy uploads |
| `scripts/` | Smoke test, secret scanner, git pre-commit hook. Plain Node, no dependencies. |

## Deploying

Deploys are done with the Vercel CLI from this folder, not a Git connection: a push to GitHub does not deploy. Production reads its keys from the Vercel project's environment variables. After a deploy, run `/verify-live <url>`.

## Conventions

- Behaviour and `docs/spec.md` change in the same commit. If they disagree, that is a bug.
- Tests first. One slice per commit.
- Scoring stays a pure function with every number in `THRESHOLDS`. The reason text comes from the same penalties as the score.
- All dates and times are Toronto local time, computed with `Intl` and `America/Toronto`. Never use the server clock's zone (Vercel runs in UTC).
- Only the server talks to Supabase and Open-Meteo. The browser calls the app's own `/api` routes.
- `SUPABASE_SECRET_KEY` and `CRON_SECRET` are server only and never get a `NEXT_PUBLIC_` prefix. Don't read or print `.env.local`.
- A schema change is a new migration file. Don't edit a migration that has been applied.
- Tests never write fake weather into `weather_cache`: reviewers share that database. Test showings use the agent name `test-run`.
- Stage files by path. No `git add -A` and no `git add .`. Commit messages are one line with no trailers.
- Keep the code plain: few files, no clever types, a comment only where a decision needs explaining.
- When the AI gets something wrong, add a row to `docs/ai-log.md` at the time.
- Check the current docs for Next.js, Supabase, zod and Open-Meteo before relying on memory.

## Common changes

| Change | Files |
|---|---|
| Add a city | `lib/cities.ts`, a migration that adds it to both city check constraints (`weather_cache` and `showings`), the city table in the spec, and the words "six cities" in `lib/validation.ts` and the spec |
| Change slot hours or add a slot | `lib/slots.ts`, a migration for the check constraint, the spec, `SLOTS` in `scripts/smoke.mjs`. Slot ids are sorted as text (ranking ties, the showings list), so keep them in time order as text: `08-10`, not `8-10`. The day card's "10 AM to 6 PM" follows `SLOTS` |
| Change a scoring threshold | `THRESHOLDS` in `lib/scoring.ts`, its edge tests, the points table in the spec. A band edge also lives in `bandFor` in `scripts/smoke.mjs`, an independent copy on purpose |
| Add a weather factor | The Open-Meteo request parameters, `lib/scoring.ts` (penalty and reason), tests, the spec |
| Change the cache lifetime | `FRESH_FOR_MS` in `lib/forecast.ts`, the spec's cache section and call count |
| Add a field to a showing | A migration, the zod schema, the save form, the list shape, the spec |

## Tooling in `.claude/`

- `agents/spec-check.md` compares the code, tests and examples with the spec, rule by rule. Read-only.
- `agents/security-review.md` checks secrets, keys staying on the server, the database lockdown, the public save route and what errors reveal. Read-only.
- `skills/verify-live/SKILL.md` is `/verify-live <url>`: runs the smoke test against a deployment and explains each failure.
- `settings.json` holds one hook. Before any `git commit` it runs `scripts/check-secrets.mjs` over the working tree, and before any `git push` over the full history. A finding blocks the command.
- For commits made outside Claude Code, `git config core.hooksPath scripts/git-hooks` turns on the same scan as a git pre-commit hook.
