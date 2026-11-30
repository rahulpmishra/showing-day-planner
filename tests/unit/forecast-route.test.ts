import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePayload } from "../helpers/payload";

const getForecast = vi.fn();
vi.mock("@/lib/forecast", () => ({ getForecast: (...args: unknown[]) => getForecast(...args) }));
const { GET } = await import("@/app/api/forecast/route");

const call = (query: string) => GET(new Request(`http://localhost/api/forecast${query}`));

beforeEach(() => getForecast.mockReset());

describe("GET /api/forecast", () => {
  it("unknown city: 400 with the list of cities", async () => {
    const res = await call("?city=atlantis");
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("unknown_city");
    expect(body.error.message).toContain("Brampton");
    expect(getForecast).not.toHaveBeenCalled();
  });

  it("no weather at all: 503 with a message a realtor can read", async () => {
    getForecast.mockResolvedValue(null);
    const res = await call("?city=toronto");
    expect(res.status).toBe(503);
    expect((await res.json()).error).toEqual({
      code: "weather_unavailable",
      message: "We can't load the weather right now. Please try again in a few minutes.",
    });
  });

  it("returns the week with its freshness flags, never cached by the browser", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
    getForecast.mockResolvedValue({ payload: makePayload({ start: today }), fetched_at: "2026-12-01T15:00:00.000Z", stale: true, weather_service_down: true });
    const res = await call("?city=toronto");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { data } = await res.json();
    expect(data).toMatchObject({ city: { id: "toronto", name: "Toronto" }, stale: true, weather_service_down: true });
    expect(data.days).toHaveLength(7);
    expect(data.days[0].date).toBe(today);
  });

  it("passes the ?weather=down switch through", async () => {
    getForecast.mockResolvedValue(null);
    await call("?city=milton&weather=down");
    expect(getForecast).toHaveBeenCalledWith("milton", { simulateDown: true });
  });

  it("an unexpected failure is a plain 500 with no internals", async () => {
    // a payload that makes the week builder throw deep inside the route
    getForecast.mockResolvedValue({ payload: { hourly: null, secret: "secret internals" }, fetched_at: "x", stale: false, weather_service_down: false });
    const res = await call("?city=toronto");
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret internals");
  });
});
