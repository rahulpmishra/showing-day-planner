---
name: verify-live
description: Smoke-test a deployed URL against docs/spec.md and explain any failure
argument-hint: [base-url]
disable-model-invocation: true
---

Smoke-test the deployment at `$ARGUMENTS` against `docs/spec.md`.

If no URL was given, stop and ask for one. Don't guess it.

1. Run the smoke test with the URL in `BASE_URL`:
   - Bash: `BASE_URL=$ARGUMENTS node scripts/smoke.mjs`
   - PowerShell: `$env:BASE_URL='$ARGUMENTS'; node scripts/smoke.mjs`
2. If every check passes, say so in one line with the URL. Add one line on the fallback: the `?weather=down` check proves the forecast is served from the cache, but it only shows `stale: true` when the cached copy is over 60 minutes old. Say which case this run hit. Then stop.
3. For each `FAIL` line:
   - Read the part of `docs/spec.md` that states the rule.
   - Read the code for that request: the route under `app/api/`, then what it calls in `lib/`.
   - Decide which side is wrong: the deployment (an old build or a missing environment variable), the code, the spec, or the smoke test. Give the reason in one or two sentences. If the spec can be read two ways, say "spec unclear" and give both readings.
4. Report a table: check, expected, got, which side is wrong, suggested fix.

Don't change the code, the spec or the smoke test from this command, and don't deploy. Propose the fix and wait.

A run saves one showing on the live database (agent `smoke-test`, date today+6, 10 AM–12 PM). It shows on the Showings tab until its slot ends. There is no delete route, so only a person starts this command. Set `SMOKE_SAVE=0` to skip the save.
