# 002: Ask Open-Meteo for UTC instants and convert to Toronto time ourselves

**Context.** The times agents see must make sense in Toronto. The server runs in UTC on Vercel. Open-Meteo has a `timezone=America/Toronto` option.

**Decision.** Request `timeformat=unixtime` and convert every instant with `Intl` and `America/Toronto`. Compute "now", "today" and "has this slot started" in Toronto time. Store a showing as a calendar date plus a slot id, both meaning Toronto local time.

**Why.** We checked Open-Meteo's timezone option on 30 Nov 2026 with a request spanning the 1 Nov clock change. It applies one fixed offset (−5 h) to the whole response, so every hour before the change was labelled an hour wrong. A week containing a clock change would show slots an hour off. Unix instants are unambiguous, and `Intl` knows Toronto's clock changes. Storing date plus slot means a booked "Tue 2–4 PM" stays 2–4 PM whatever the clocks do.
