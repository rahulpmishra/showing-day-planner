import { CITIES, findCity } from "@/lib/cities";
import { getForecast } from "@/lib/forecast";
import { apiError, guarded, json } from "@/lib/http";
import { buildWeek } from "@/lib/week";

// GET /api/forecast?city=toronto[&weather=down]
export function GET(request: Request) {
  return guarded("GET /api/forecast", async () => {
    const params = new URL(request.url).searchParams;
    const city = findCity(params.get("city"));
    if (!city) {
      return apiError(400, "unknown_city", `Pick one of: ${CITIES.map((c) => c.name).join(", ")}.`);
    }

    const result = await getForecast(city.id, { simulateDown: params.get("weather") === "down" });
    if (!result) {
      return apiError(503, "weather_unavailable", "We can't load the weather right now. Please try again in a few minutes.");
    }

    const week = buildWeek(result.payload, Date.now());
    return json({
      data: {
        city: { id: city.id, name: city.name },
        fetched_at: result.fetched_at,
        stale: result.stale,
        weather_service_down: result.weather_service_down,
        ...week,
      },
    });
  });
}
