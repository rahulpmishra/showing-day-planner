import { describe, expect, it } from "vitest";
import { findCity } from "@/lib/cities";
import { TIMEOUT_MS, fetchForecast, forecastUrl, isForecast } from "@/lib/weather";
import { makePayload } from "../helpers/payload";

const toronto = findCity("toronto")!;
const ok = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });

describe("forecastUrl", () => {
  it("asks for UTC instants, a spare day and only the fields the rules use", () => {
    const url = new URL(forecastUrl(toronto));
    const q = url.searchParams;
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(q.get("latitude")).toBe("43.7064");
    expect(q.get("longitude")).toBe("-79.3986");
    expect(q.get("timeformat")).toBe("unixtime");
    expect(q.get("timezone")).toBe("America/Toronto");
    expect(q.get("forecast_days")).toBe("8");
    expect(q.get("hourly")).toBe("precipitation_probability,precipitation,snowfall,apparent_temperature,wind_gusts_10m,weather_code");
    expect(q.get("daily")).toBe("sunset,temperature_2m_max,temperature_2m_min");
  });
});

describe("fetchForecast", () => {
  it("waits at most 4 seconds by default", () => expect(TIMEOUT_MS).toBe(4000));

  it("returns the payload when Open-Meteo answers properly", async () => {
    const payload = makePayload({ start: "2026-12-01" });
    await expect(fetchForecast(toronto, { fetchImpl: ok(payload) })).resolves.toEqual(payload);
  });

  it("passes on Open-Meteo's own reason for a 400", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ error: true, reason: "Invalid value" }), { status: 400 });
    await expect(fetchForecast(toronto, { fetchImpl })).rejects.toThrow("Open-Meteo 400: Invalid value");
  });

  it("gives up after the timeout instead of hanging", async () => {
    const hang = (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
    const started = Date.now();
    await expect(fetchForecast(toronto, { fetchImpl: hang, timeoutMs: 50 })).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("rejects a 200 whose body isn't a forecast", async () => {
    await expect(fetchForecast(toronto, { fetchImpl: ok({ hello: "world" }) })).rejects.toThrow("unexpected");
  });
});

describe("isForecast", () => {
  it("accepts a real-shaped payload and refuses broken ones", () => {
    const p = makePayload({ start: "2026-12-01" });
    expect(isForecast(p)).toBe(true);
    expect(isForecast(null)).toBe(false);
    expect(isForecast({ ...p, hourly: { ...p.hourly, precipitation: [] } })).toBe(false); // lengths differ
    expect(isForecast({ ...p, daily: { time: [] } })).toBe(false);
  });
});
