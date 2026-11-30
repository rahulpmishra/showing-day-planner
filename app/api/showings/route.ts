import { findCity } from "@/lib/cities";
import { apiError, guarded, json } from "@/lib/http";
import { createShowing, discardStore, exampleShowing, listShowings } from "@/lib/showings";
import { parseShowing } from "@/lib/validation";

// GET /api/showings: upcoming showings for every city, turned-bad ones first.
// ?demo=turned-bad&city=toronto adds a labelled example card first (see exampleShowing).
export function GET(request: Request) {
  return guarded("GET /api/showings", async () => {
    const params = new URL(request.url).searchParams;
    const city = findCity(params.get("city"));
    const example = params.get("demo") === "turned-bad" && city ? await exampleShowing(city.id) : null;
    const list = await listShowings();
    return json({ data: example ? [example, ...list] : list });
  });
}

// POST /api/showings: save a showing and the slot's rating at booking time.
export function POST(request: Request) {
  return guarded("POST /api/showings", async () => {
    const body = await request.json().catch(() => undefined);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return apiError(400, "invalid_json", "Send the showing as a JSON object.");
    }

    const parsed = parseShowing(body, Date.now());
    if (!parsed.ok) {
      return apiError(422, "validation_failed", "Some details need fixing.", parsed.details);
    }

    // Honeypot: people never see the "website" field, so anything in it came from a bot.
    // The bot gets exactly the answer a real save gives, but nothing is stored.
    const bot = body.website != null && body.website !== "";
    try {
      return json({ data: await createShowing(parsed.value, bot ? { store: discardStore } : {}) }, 201);
    } catch (err) {
      if (err instanceof Error && err.message === "weather_unavailable") {
        return apiError(503, "weather_unavailable", "We can't check the weather for that time right now, so the showing wasn't saved. Please try again in a few minutes.");
      }
      throw err;
    }
  });
}
