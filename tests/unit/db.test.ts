import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for Supabase on this machine: it either never answers, or always answers 503.
let mode: "hang" | "busy" = "hang";
let requests = 0;
const server = http.createServer((_req, res) => {
  requests++;
  if (mode === "busy") {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: "busy" }));
  } // "hang": never answer
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SUPABASE_SECRET_KEY = "test-key";
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  requests = 0;
  vi.resetModules(); // a new client per test
});

async function readCache() {
  const { db } = await import("@/lib/db");
  const started = Date.now();
  const { error } = await db().from("weather_cache").select("city").eq("city", "toronto").maybeSingle();
  return { error, ms: Date.now() - started };
}

describe("the database client", () => {
  it("gives up on a database that doesn't answer within 3 seconds", async () => {
    mode = "hang";
    const { error, ms } = await readCache();
    expect(error).not.toBeNull();
    expect(ms).toBeLessThan(4000);
  }, 10_000);

  it("doesn't retry, so a busy database costs one request, not several seconds of retries", async () => {
    mode = "busy";
    const { error, ms } = await readCache();
    expect(error).not.toBeNull();
    expect(requests).toBe(1);
    expect(ms).toBeLessThan(1000);
  }, 15_000);
});
