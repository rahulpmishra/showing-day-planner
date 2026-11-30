import { describe, expect, it, vi } from "vitest";
import { FRESH_FOR_MS, getForecast, refreshCity, type CacheRow, type CacheStore } from "@/lib/forecast";
import type { OpenMeteoForecast } from "@/lib/week";
import { makePayload } from "../helpers/payload";

const NOW = Date.parse("2026-12-01T15:00:00Z");
const oldPayload = makePayload({ start: "2026-12-01", base: { feels: 1 } });
const newPayload = makePayload({ start: "2026-12-01", base: { feels: 2 } });
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

function fakeStore(row: CacheRow | null, opts: { readFails?: boolean; writeFails?: boolean } = {}) {
  const writes: CacheRow[] = [];
  const store: CacheStore = {
    read: vi.fn(async () => {
      if (opts.readFails) throw new Error("db down");
      return row;
    }),
    write: vi.fn(async (r: CacheRow) => {
      if (opts.writeFails) throw new Error("db down");
      writes.push(r);
    }),
  };
  return { store, writes };
}
const fetchOk = () => vi.fn(async (): Promise<OpenMeteoForecast> => newPayload);
const fetchFails = () => vi.fn(async (): Promise<OpenMeteoForecast> => { throw new Error("timeout"); });

const row = (minutes: number): CacheRow => ({ city: "toronto", fetched_at: minutesAgo(minutes), payload: oldPayload });
const run = (store: CacheStore, fetcher: () => Promise<OpenMeteoForecast>, simulateDown = false) =>
  getForecast("toronto", { store, fetcher, now: NOW, simulateDown });

describe("getForecast: the cache", () => {
  it("a copy under 60 minutes old is used as is: no call to Open-Meteo", async () => {
    const { store, writes } = fakeStore(row(59));
    const fetcher = fetchOk();
    const r = await run(store, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    expect(writes).toHaveLength(0);
    expect(r).toMatchObject({ payload: oldPayload, stale: false, weather_service_down: false });
  });

  it("an older copy is refreshed from Open-Meteo and saved", async () => {
    const { store, writes } = fakeStore(row(61));
    const fetcher = fetchOk();
    const r = await run(store, fetcher);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(writes).toEqual([{ city: "toronto", fetched_at: new Date(NOW).toISOString(), payload: newPayload }]);
    expect(r).toMatchObject({ payload: newPayload, stale: false, weather_service_down: false });
  });

  it("no copy yet: fetch and save", async () => {
    const { store, writes } = fakeStore(null);
    const r = await run(store, fetchOk());
    expect(writes).toHaveLength(1);
    expect(r?.payload).toEqual(newPayload);
  });

  it("FRESH_FOR_MS is one hour", () => expect(FRESH_FOR_MS).toBe(3_600_000));

  it("reports fetched_at in one format, whether fresh or read back from Postgres (+00:00)", async () => {
    const pgRow = { ...row(10), fetched_at: "2026-12-01T14:50:00.123+00:00" };
    const { store } = fakeStore(pgRow);
    expect((await run(store, fetchOk()))?.fetched_at).toBe("2026-12-01T14:50:00.123Z");
  });
});

describe("getForecast: when Open-Meteo fails", () => {
  it("serves the old copy, marked stale, and saves nothing", async () => {
    const { store, writes } = fakeStore(row(180));
    const r = await run(store, fetchFails());
    expect(writes).toHaveLength(0);
    expect(r).toMatchObject({ payload: oldPayload, fetched_at: minutesAgo(180), stale: true, weather_service_down: true });
  });

  it("with no copy at all, returns null (the route turns that into a plain error)", async () => {
    const { store } = fakeStore(null);
    expect(await run(store, fetchFails())).toBeNull();
  });
});

describe("getForecast: when Supabase fails", () => {
  it("a failed cache read still gets live weather", async () => {
    const { store } = fakeStore(null, { readFails: true });
    expect((await run(store, fetchOk()))?.payload).toEqual(newPayload);
  });

  it("a failed cache write still returns the live weather", async () => {
    const { store } = fakeStore(row(90), { writeFails: true });
    expect(await run(store, fetchOk())).toMatchObject({ payload: newPayload, stale: false });
  });

  it("a broken cached payload counts as no copy", async () => {
    const { store } = fakeStore({ city: "toronto", fetched_at: minutesAgo(5), payload: { nope: 1 } as unknown as OpenMeteoForecast });
    const fetcher = fetchOk();
    expect((await run(store, fetcher))?.payload).toEqual(newPayload);
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

describe("refreshCity (the daily cron)", () => {
  it("fetches and saves even when the copy is still fresh", async () => {
    const { store, writes } = fakeStore(row(5));
    expect(await refreshCity("toronto", { store, fetcher: fetchOk(), now: NOW })).toBe(true);
    expect(writes).toHaveLength(1);
  });

  it("reports false and keeps the old copy when Open-Meteo fails", async () => {
    const { store, writes } = fakeStore(row(5));
    expect(await refreshCity("toronto", { store, fetcher: fetchFails(), now: NOW })).toBe(false);
    expect(writes).toHaveLength(0);
  });
});

describe("getForecast: the ?weather=down switch", () => {
  it("never calls Open-Meteo and never writes, even when the copy is due a refresh", async () => {
    const { store, writes } = fakeStore(row(120));
    const fetcher = fetchOk();
    const r = await run(store, fetcher, true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(writes).toHaveLength(0);
    expect(r).toMatchObject({ payload: oldPayload, stale: true, weather_service_down: true });
  });

  it("with a recent copy: serves it and says the service is down, but stale stays false", async () => {
    const { store } = fakeStore(row(10));
    expect(await run(store, fetchOk(), true)).toMatchObject({ stale: false, weather_service_down: true });
  });

  it("with no copy: null, like a real outage", async () => {
    const { store } = fakeStore(null);
    expect(await run(store, fetchOk(), true)).toBeNull();
  });
});
