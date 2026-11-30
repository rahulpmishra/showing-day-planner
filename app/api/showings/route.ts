import { randomUUID } from "node:crypto";
import { apiError, guarded, json } from "@/lib/http";
import { createShowing, listShowings } from "@/lib/showings";
import { parseShowing } from "@/lib/validation";

// GET /api/showings: upcoming showings for every city, turned-bad ones first.
export function GET() {
  return guarded("GET /api/showings", async () => json({ data: await listShowings() }));
}

// POST /api/showings: save a showing and the slot's rating at booking time.
export function POST(request: Request) {
  return guarded("POST /api/showings", async () => {
    const body = await request.json().catch(() => undefined);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return apiError(400, "invalid_json", "Send the showing as a JSON object.");
    }

    // Honeypot: people never see the "website" field, so anything in it came from a bot.
    // The bot gets a normal-looking answer and nothing is saved.
    if (typeof body.website === "string" && body.website.trim() !== "") {
      return json({ data: { id: randomUUID(), status: "ok" } }, 201);
    }

    const parsed = parseShowing(body, Date.now());
    if (!parsed.ok) {
      return apiError(422, "validation_failed", "Some details need fixing.", parsed.details);
    }

    try {
      return json({ data: await createShowing(parsed.value) }, 201);
    } catch (err) {
      if (err instanceof Error && err.message === "weather_unavailable") {
        return apiError(503, "weather_unavailable", "We can't check the weather for that time right now, so the showing wasn't saved. Please try again in a few minutes.");
      }
      throw err;
    }
  });
}
