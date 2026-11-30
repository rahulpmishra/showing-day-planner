import { timingSafeEqual } from "node:crypto";
import { CITIES } from "@/lib/cities";
import { refreshCity } from "@/lib/forecast";
import { apiError, guarded, json } from "@/lib/http";

// GET /api/cron/refresh: run once a day by Vercel Cron (vercel.json), which sends
// "Authorization: Bearer <CRON_SECRET>". Refreshes every city's weather, which also keeps
// the free Supabase project from pausing for inactivity.
export function GET(request: Request) {
  return guarded("GET /api/cron/refresh", async () => {
    if (!authorized(request.headers.get("authorization"))) {
      return apiError(401, "unauthorized", "This route is only for the scheduled refresh.");
    }
    const results = await Promise.all(CITIES.map(async (c) => [c.id, await refreshCity(c.id)] as const));
    return json({
      data: {
        refreshed: results.filter(([, ok]) => ok).map(([id]) => id),
        failed: results.filter(([, ok]) => !ok).map(([id]) => id),
      },
    });
  });
}

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false; // no secret configured: refuse everything, even "Bearer undefined"
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
