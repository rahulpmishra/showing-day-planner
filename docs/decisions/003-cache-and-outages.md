# 003: One cache row per city, fresh for an hour, and an old copy beats an error

**Context.** The brief wants weather cached in Supabase so the app doesn't call Open-Meteo on every page load, and wants the app to keep working when Open-Meteo is slow or down.

**Decision.** `weather_cache` holds Open-Meteo's raw response, one row per city. A row is fresh for 60 minutes. When it is older, the server calls Open-Meteo with a 4-second timeout. If that fails, the app serves the old row with an "updated X ago" notice. Only with no row at all does it show an error, with a Retry button. Scores are computed on read. A daily cron refreshes all six cities. A `?weather=down` switch skips Open-Meteo for one request so the fallback can be shown; it only reads.

**Why.** The North American models in Open-Meteo's blend update hourly, so an hour loses nothing. In normal use that keeps calls to about 144 a day, far under the free limit (not a hard cap: during an outage each page load tries again), which is counted per IP and shared with other Vercel apps. A realtor is better served by a two-hour-old forecast with a clear note than by an error. Storing raw data means a threshold change applies at once without refetching. Open-Meteo is called from the server, so blocking it in browser dev tools would show nothing; the switch makes the fallback visible on the live app.
