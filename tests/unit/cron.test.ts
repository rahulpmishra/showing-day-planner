import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refreshCity = vi.fn();
vi.mock("@/lib/forecast", () => ({ refreshCity: (...a: unknown[]) => refreshCity(...a) }));
const { GET } = await import("@/app/api/cron/refresh/route");

const call = (auth?: string) =>
  GET(new Request("http://localhost/api/cron/refresh", { headers: auth ? { authorization: auth } : {} }));

beforeEach(() => {
  refreshCity.mockReset();
  vi.stubEnv("CRON_SECRET", "s3cret-value-for-tests");
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/cron/refresh", () => {
  it.each([undefined, "Bearer wrong", "s3cret-value-for-tests", "Bearer undefined"])("refuses %s with 401", async (auth) => {
    const res = await call(auth);
    expect(res.status).toBe(401);
    expect(refreshCity).not.toHaveBeenCalled();
  });

  it("refuses everything when CRON_SECRET isn't set, even 'Bearer undefined'", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer undefined")).status).toBe(401);
    expect((await call("Bearer ")).status).toBe(401);
  });

  it("refreshes all six cities and reports which failed, without stopping at the first failure", async () => {
    refreshCity.mockImplementation(async (city: string) => city !== "milton");
    const res = await call("Bearer s3cret-value-for-tests");
    expect(res.status).toBe(200);
    expect(refreshCity).toHaveBeenCalledTimes(6);
    expect((await res.json()).data).toEqual({
      refreshed: ["brampton", "mississauga", "toronto", "vaughan", "oakville"],
      failed: ["milton"],
    });
  });
});
