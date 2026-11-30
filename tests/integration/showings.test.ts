// Real route handlers against the real Supabase project. Reviewers share this database, so every
// test showing uses the agent name "test-run" and is deleted before and after the run.
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/showings/route";
import { db } from "@/lib/db";
import { addDays, torontoParts } from "@/lib/time";

const AGENT = "test-run";
const cleanup = async () => {
  const { error } = await db().from("showings").delete().eq("agent_name", AGENT);
  if (error) throw error;
};
beforeAll(cleanup);
afterAll(cleanup);

const post = async (body: unknown) => {
  const res = await POST(new Request("http://localhost/api/showings", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const testRows = async () => (await db().from("showings").select("id, address").eq("agent_name", AGENT)).data ?? [];

const today = torontoParts(Date.now()).date;
const good = { city: "milton", address: "1 Test Lane (automated test)", date: addDays(today, 3), slot: "12-14", agent_name: AGENT };

describe("POST /api/showings", () => {
  it("saves a showing with its rating at booking, then lists it", async () => {
    const saved = await post(good);
    expect(saved.status).toBe(201);
    expect(saved.body.data).toMatchObject({ city: "milton", date: good.date, slot: "12-14", status: "ok" });
    expect(["Great", "Good", "Fair", "Poor", "Avoid"]).toContain(saved.body.data.booked.band);

    const list = await (await GET(new Request("http://localhost/api/showings"))).json();
    expect(list.data.some((s: { id: string }) => s.id === saved.body.data.id)).toBe(true);
  });

  it("bad fields: 422 listing each one, and nothing saved", async () => {
    const before = (await testRows()).length;
    const r = await post({ ...good, city: "atlantis", date: addDays(today, 9) });
    expect(r.status).toBe(422);
    expect(r.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["city", "date"]);
    expect((await testRows()).length).toBe(before);
  });

  it("not JSON: 400", async () => {
    const res = await POST(new Request("http://localhost/api/showings", { method: "POST", body: "address=1 Main St" }));
    expect(res.status).toBe(400);
  });

  it("honeypot filled: the same answer as a real save, but nothing is stored", async () => {
    const trap = { ...good, address: "9 Honeypot Rd (automated test)", website: "http://spam.example" };
    const r = await post(trap);
    expect(r.status).toBe(201);
    const real = (await post(good)).body.data;
    expect(Object.keys(r.body.data)).toEqual(Object.keys(real)); // same order, not just the same names
    expect(real.created_at.endsWith("Z") && r.body.data.created_at.endsWith("Z")).toBe(true);
    expect(r.body.data).toMatchObject({ address: trap.address, city: "milton", status: "ok" });
    expect((await testRows()).some((row) => row.address === trap.address)).toBe(false);
  });

  it("a NUL character is a 422, not a 500 from the database", async () => {
    const r = await post({ ...good, address: "12 Main St\u0000" });
    expect(r.status).toBe(422);
  });

  it("the database refuses bad rows even if the code let one through", async () => {
    const { error } = await db().from("showings").insert({
      city: "atlantis", address: "x", date: today, slot: "9-11", agent_name: AGENT, booked_score: 101, booked_band: "Meh", booked_reason: "",
    });
    expect(error?.code).toBe("23514"); // check constraint
  });
});

describe("lockdown: the publishable key can read and write no showings", () => {
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  it("can't read them", async () => {
    const { data, error } = await anon.from("showings").select("id");
    expect(error?.code === "42501" || (Array.isArray(data) && data.length === 0)).toBe(true);
  });

  it("can't add one", async () => {
    const { error } = await anon.from("showings").insert({ ...good, booked_score: 90, booked_band: "Great", booked_reason: "x" });
    expect(error?.code).toBe("42501"); // permission denied, not just any error (a bad key would also error)
  });
});
