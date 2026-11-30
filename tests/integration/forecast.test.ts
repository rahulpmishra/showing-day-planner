// Real route, real Open-Meteo, real Supabase cache. Only real weather is ever written to the cache,
// because reviewers share this database.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/forecast/route";

const get = async (query: string) => {
  const res = await GET(new Request(`http://localhost/api/forecast${query}`));
  return { status: res.status, body: await res.json() };
};

describe("GET /api/forecast against the real services", () => {
  it("returns 7 Toronto days, then serves the second call from the cache", async () => {
    const first = await get("?city=oakville");
    expect(first.status).toBe(200);
    expect(first.body.data.days).toHaveLength(7);
    expect(first.body.data.stale).toBe(false);

    const second = await get("?city=oakville");
    expect(second.body.data.fetched_at).toBe(first.body.data.fetched_at); // no new Open-Meteo call
  });

  it("?weather=down serves the cached copy and says the service is down", async () => {
    await get("?city=oakville");
    const down = await get("?city=oakville&weather=down");
    expect(down.status).toBe(200);
    expect(down.body.data.weather_service_down).toBe(true);
  });
});

describe("lockdown: the publishable key can read and write nothing", () => {
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  it("can't read the weather cache", async () => {
    const { data, error } = await anon.from("weather_cache").select("city");
    expect(error?.code === "42501" || (Array.isArray(data) && data.length === 0)).toBe(true);
  });

  it("can't write the weather cache", async () => {
    // A city id that doesn't exist: if the lockdown ever broke, the city check would refuse the row,
    // so this test can never overwrite a real city's forecast in the shared cache.
    const { error } = await anon.from("weather_cache").upsert({ city: "lockdown-test", fetched_at: new Date().toISOString(), payload: {} });
    expect(error?.code).toBe("42501"); // permission denied, not just any error (a bad key would also error)
  });
});
