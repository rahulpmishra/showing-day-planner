// Smoke test for a running Showing Day Planner, checked against docs/spec.md. No dependencies.
//   BASE_URL=https://your-app.vercel.app node scripts/smoke.mjs
// BASE_URL defaults to http://localhost:3000. Needs no keys.
//
// Each run saves ONE showing (agent "smoke-test") on the live database. There is no delete
// route, so set SMOKE_SAVE=0 to skip the save and its checks.

const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const save = process.env.SMOKE_SAVE !== "0";
console.log(`Smoke test against ${base}${save ? "" : " (no save)"}\n`);

const SLOTS = { "10-12": 10, "12-14": 12, "14-16": 14, "16-18": 16 }; // slot id -> start hour
const BANDS = ["Great", "Good", "Fair", "Poor", "Avoid"];
const STATUSES = ["turned_bad", "slightly_worse", "ok", "unknown"];

let failed = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `  -> ${detail}`}`);
  if (!ok) failed++;
}

async function call(method, path, { body, headers = {} } = {}) {
  if (body !== undefined) headers["content-type"] = "application/json";
  let res;
  try {
    res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    console.error(`Could not reach ${base}: ${err.cause?.code ?? err.message}`);
    process.exit(1);
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {} // not JSON: the checks below fail on the missing fields
  return { status: res.status, json, text };
}

function expectError(name, r, status, code) {
  const e = r.json?.error;
  check(name, r.status === status && e?.code === code && typeof e.message === "string", `got ${r.status} ${JSON.stringify(e ?? r.text.slice(0, 200))}`);
}

// Toronto calendar date and minutes since midnight, the way the spec defines "today" and "started".
function torontoNow() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function bandFor(score) {
  return score >= 90 ? "Great" : score >= 60 ? "Good" : score >= 40 ? "Fair" : "Poor";
}
const minutesOld = (iso) => (Date.now() - Date.parse(iso)) / 60000;

const now = torontoNow();
let r;

// --- page
r = await call("GET", "/");
check("GET / returns the page", r.status === 200 && /<html/i.test(r.text), `got ${r.status}`);
check("Open-Meteo attribution on the page", /open-meteo\.com/i.test(r.text));

// The browser bundle must hold no Supabase key or URL at all.
const scripts = [...new Set([...r.text.matchAll(/["'](\/_next\/static\/[^"']+\.js)["']/g)].map((m) => m[1]))];
let leaks = /sb_secret_|sb_publishable_|service_role|supabase.co/.test(r.text) ? ["the page HTML"] : [];
for (const src of scripts) {
  const js = (await call("GET", src)).text;
  if (/sb_secret_|sb_publishable_|service_role|supabase\.co/.test(js)) leaks.push(src);
}
check(`no Supabase key or URL in ${scripts.length} browser scripts`, scripts.length > 0 && leaks.length === 0, leaks.length ? leaks.join(", ") : "no scripts found on the page");

// --- forecast
r = await call("GET", "/api/forecast?city=toronto");
const f = r.json?.data;
check("GET /api/forecast?city=toronto -> 200", r.status === 200 && !!f, `got ${r.status} ${r.text.slice(0, 200)}`);
if (f) {
  check("city is toronto", f.city?.id === "toronto" && f.city?.name === "Toronto");
  check("stale matches the age of fetched_at (60 min)", typeof f.stale === "boolean" && f.stale === minutesOld(f.fetched_at) > 60, `stale ${f.stale}, fetched_at ${f.fetched_at}`);
  const days = f.days ?? [];
  const dates = days.map((d) => d.date);
  const expected = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(now.date, n));
  check("7 days, today to today+6 in Toronto", dates.join() === expected.join(), `got ${dates.join()}`);
  check("Early look on days 5-7 only", days.every((d, i) => d.early_look === i >= 4));
  const started = (days[0]?.slots ?? []).filter((s) => SLOTS[s.slot] * 60 <= now.minutes);
  check("no slot today that has already started", started.length === 0, `shown: ${started.map((s) => s.slot).join(", ")}`);

  const slots = days.flatMap((d) => (d.slots ?? []).map((s) => ({ ...s, date: d.date })));
  const bad = slots.filter((s) => !(s.slot in SLOTS) || !BANDS.includes(s.band) || !(s.score >= 0 && s.score <= 100) || !s.reason);
  check(`every slot has a known id, band, 0-100 score and a reason (${slots.length})`, slots.length > 0 && bad.length === 0, JSON.stringify(bad[0]));
  const wrongBand = slots.filter((s) => s.band !== "Avoid" && s.band !== bandFor(s.score));
  check("band matches score (Great 90+, Good 60+, Fair 40+)", wrongBand.length === 0, JSON.stringify(wrongBand[0]));

  // Ranking: Avoid last, then score high to low, then sooner first.
  const byRank = [...slots].sort((a, b) => a.rank - b.rank);
  const order = byRank.every((s, i) => {
    const p = byRank[i - 1];
    if (!p) return true;
    if ((p.band === "Avoid") !== (s.band === "Avoid")) return s.band === "Avoid";
    return p.score > s.score || (p.score === s.score && `${p.date} ${p.slot}` < `${s.date} ${s.slot}`);
  });
  check("slot ranks follow the spec order", order && new Set(slots.map((s) => s.rank)).size === slots.length);
  const best = f.best ?? [];
  const top = byRank.filter((s) => s.band !== "Avoid").slice(0, 3);
  check("best = top 3 slots that are not Avoid", best.length === top.length && best.every((b, i) => b.date === top[i].date && b.slot === top[i].slot), JSON.stringify(best));

  // Down switch: serve the cache, never call Open-Meteo. Just loaded, so the same copy comes back.
  r = await call("GET", "/api/forecast?city=toronto&weather=down");
  const d = r.json?.data;
  check("?weather=down -> 200 from the cache", r.status === 200 && d?.fetched_at === f.fetched_at, `got ${r.status}, fetched_at ${d?.fetched_at} vs ${f.fetched_at}`);
  if (d) check("?weather=down: stale matches the age of the cached copy", d.stale === minutesOld(d.fetched_at) > 60, `stale ${d.stale}`);
}
expectError("unknown city -> 400 unknown_city", await call("GET", "/api/forecast?city=atlantis"), 400, "unknown_city");

// --- showings: validation and honeypot
const good = { city: "toronto", address: "1 Smoke Test Ave (automated check)", date: addDays(now.date, 6), slot: "10-12", agent_name: "smoke-test", website: "" };
r = await call("POST", "/api/showings", { body: { city: "atlantis", address: "x", date: addDays(now.date, 7), slot: "9-11", agent_name: "" } });
expectError("five bad fields -> 422 validation_failed", r, 422, "validation_failed");
const details = JSON.stringify(r.json?.error?.details ?? "");
const missing = ["city", "address", "date", "slot", "agent_name"].filter((k) => !details.includes(k));
check("422 names every bad field", missing.length === 0, `not named: ${missing.join(", ")}`);
expectError("yesterday -> 422", await call("POST", "/api/showings", { body: { ...good, date: addDays(now.date, -1) } }), 422, "validation_failed");

const trap = `${Date.now()} Honeypot Rd (automated check)`;
r = await call("POST", "/api/showings", { body: { ...good, address: trap, website: "http://spam.example" } });
check("honeypot -> looks like success", r.status >= 200 && r.status < 300, `got ${r.status}`);

// --- showings: save and list
let saved = null;
if (save) {
  r = await call("POST", "/api/showings", { body: { ...good, address: `  ${good.address}  `, agent_name: ` ${good.agent_name} ` } });
  saved = r.json?.data;
  check("save a showing -> 201", r.status === 201 && !!saved?.id, `got ${r.status} ${r.text.slice(0, 200)}`);
  if (saved) {
    const b = saved.booked;
    check("saved showing has a booked score, band and reason", BANDS.includes(b?.band) && b.score >= 0 && b.score <= 100 && !!b.reason, JSON.stringify(b));
    check("saved showing has a known status", STATUSES.includes(saved.status), saved.status);
    check("address and agent name are trimmed", saved.address === good.address && saved.agent_name === good.agent_name);
  }
}

r = await call("GET", "/api/showings");
const list = r.json?.data;
check("GET /api/showings -> 200 list", r.status === 200 && Array.isArray(list), `got ${r.status}`);
if (Array.isArray(list)) {
  check("honeypot showing was not saved", !list.some((s) => s.address === trap));
  if (saved) check("saved showing is in the list", list.some((s) => s.id === saved.id));
  check("every showing has booked and status", list.every((s) => s.booked && STATUSES.includes(s.status)));
  const firstOk = list.findIndex((s) => s.status !== "turned_bad");
  check("turned-bad showings come first", firstOk === -1 || list.slice(firstOk).every((s) => s.status !== "turned_bad"));
  check("no showing whose slot has ended", list.every((s) => s.date > now.date || (s.date === now.date && (SLOTS[s.slot] + 2) * 60 > now.minutes)));
}

// --- cron
check("cron without the secret -> 401", (await call("GET", "/api/cron/refresh")).status === 401);
r = await call("GET", "/api/cron/refresh", { headers: { authorization: "Bearer undefined" } });
check("cron with 'Bearer undefined' -> 401", r.status === 401, `got ${r.status}`);

console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
