# AI log

What the AI produced, what was wrong with it, and what changed. One entry per real catch, added when it happens.

| Date | Where | What the AI produced | What was wrong | What changed |
|---|---|---|---|---|
| 30 Nov | `tests/unit/scoring.test.ts`, `lib/scoring.ts` | The first test table had −0.4°C feels-like losing 10 points for "below 0°C", while the reason for the same slot would print "feels like 0°C". | The score and its own explanation disagreed: a realtor would read "0°C" and see a cold penalty. That breaks the rule that the reason can never contradict the rating. Caught while writing the tests, before the code. | Every threshold now applies to the rounded number the reason shows (degrees to the unit, rain to 0.1 mm). Tests pin the edges: −0.4°C is no penalty, −0.6°C (shown as −1°C) is. |
| 30 Nov | `lib/forecast.ts` | The cache returned `fetched_at` exactly as Postgres stored it, while a fresh fetch returned `new Date().toISOString()`. | The same moment came back as `…Z` from a live fetch and `…+00:00` from the cache, so "is this the same copy?" checks failed, including the deployment smoke test's comparison. Unit tests with a fake store never saw it; the integration test against real Supabase did. | `getForecast` normalises the cached time to the `Z` form. A unit test now feeds a `+00:00` value through. |
