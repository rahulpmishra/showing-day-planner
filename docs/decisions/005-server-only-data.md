# 005: Only the server touches Supabase and Open-Meteo; the save route is guarded without a login

**Context.** No login, a public save form, and a rule that full-access database keys never reach the browser.

**Decision.** The browser only calls the app's own `/api/forecast` and `/api/showings`. The server holds the Supabase secret key and calls Open-Meteo. Row-level security is on with no policies, and `anon` and `authenticated` get no rights, so even the public key reads nothing. The save route validates every field with zod, the database repeats the rules as check constraints, and a hidden honeypot field catches simple bots (they get exactly the answer a real save gives, and nothing is stored; a bot that then reads the public list could see its showing is missing, which is fine for stopping simple scripts). `lib/db.ts` imports `server-only`, so the build fails if browser code ever imports the database client. There is no edit or delete route. Rate limiting is left for later.

**Why.** One server path means one shared cache for every user and no key in the bundle. Checks in both code and database mean a bug in one layer can't store bad rows. A honeypot costs one hidden input and stops form-spamming scripts. A real rate limit needs shared state and a policy for Vercel's shared IPs, which is more than this task needs.
