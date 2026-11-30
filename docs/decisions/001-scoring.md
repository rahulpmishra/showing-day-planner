# 001: A slot's rating is a fixed points rule, with hard stops for dangerous weather

**Context.** The brief asks what makes a slot good or bad and wants a reason a realtor can read. The rating has to be explainable on a call and changeable in one place.

**Decision.** Each slot starts at 100 and loses named points for rain chance, rain or snow amount, snow, feels-like cold or heat, gusts, and time after sunset. The score maps to Great, Good, Fair or Poor. Freezing rain or drizzle, thunderstorms and heavy snow make the slot Avoid, whatever its score. All numbers live in one `THRESHOLDS` object in `lib/scoring.ts`. The reason text is built from the same penalties. No AI.

**Why.** Rain chance is what keeps buyers home, so it weighs most. A 30–49% chance costs 25 points, so an uncertain slot tops out at Good. It was 20 at first, which let "44% chance of rain" read as Great on the live forecast; Rahul changed it after seeing that. Cold and wind matter, but most GTA December days are cold, so they separate days without swamping rain. Darkness costs curb appeal, and the brief's own 4–6 PM slot is after sunset in December. The hazards are about safety, so no good number should rescue them. A pure function is free, repeatable and easy to test, and because the reason comes from the same penalties it can never contradict the ranking.
