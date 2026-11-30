import { beforeEach, describe, expect, it, vi } from "vitest";

const createShowing = vi.fn();
const exampleShowing = vi.fn();
vi.mock("@/lib/showings", () => ({
  createShowing: (...a: unknown[]) => createShowing(...a),
  exampleShowing: (...a: unknown[]) => exampleShowing(...a),
  listShowings: async () => [{ id: "real" }],
  discardStore: { name: "discard" },
}));
const { GET, POST } = await import("@/app/api/showings/route");

describe("GET /api/showings?demo=turned-bad", () => {
  const list = async (query: string) => (await (await GET(new Request(`http://localhost/api/showings${query}`))).json()).data;
  beforeEach(() => {
    exampleShowing.mockReset();
    exampleShowing.mockResolvedValue({ id: "example", example: true });
  });

  it("puts the example card first, for the chosen city", async () => {
    expect(await list("?demo=turned-bad&city=milton")).toEqual([{ id: "example", example: true }, { id: "real" }]);
    expect(exampleShowing).toHaveBeenCalledWith("milton");
  });

  it("without the switch, or with an unknown city, there is no example", async () => {
    expect(await list("")).toEqual([{ id: "real" }]);
    expect(await list("?demo=turned-bad&city=atlantis")).toEqual([{ id: "real" }]);
    expect(exampleShowing).not.toHaveBeenCalled();
  });

  it("no bad time this week: just the real list", async () => {
    exampleShowing.mockResolvedValue(null);
    expect(await list("?demo=turned-bad&city=toronto")).toEqual([{ id: "real" }]);
  });
});

const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
const good = { city: "toronto", address: "12 Maple Ave", date: tomorrow, slot: "14-16", agent_name: "Priya" };
const post = async (body: unknown) => {
  const res = await POST(new Request("http://localhost/api/showings", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  createShowing.mockReset();
  createShowing.mockImplementation(async (input: object) => ({ ...input, id: "x", status: "ok" }));
});

describe("POST /api/showings: the honeypot", () => {
  it.each([["http://spam.example"], [["x"]], [1], [true]])("a filled website field (%j) goes to the discarding store", async (website) => {
    const r = await post({ ...good, website });
    expect(r.status).toBe(201);
    expect(createShowing).toHaveBeenCalledWith(expect.objectContaining({ address: "12 Maple Ave" }), { store: { name: "discard" } });
  });

  it("an empty website field is a person: saved for real", async () => {
    await post({ ...good, website: "" });
    expect(createShowing).toHaveBeenCalledWith(expect.anything(), {});
  });

  it("a bot with bad fields gets the same 422 a person would", async () => {
    const r = await post({ ...good, city: "atlantis", website: "x" });
    expect(r.status).toBe(422);
    expect(createShowing).not.toHaveBeenCalled();
  });
});

describe("POST /api/showings: no forecast", () => {
  it("turns 'no forecast to rate it' into a 503 a realtor can read", async () => {
    createShowing.mockImplementation(async () => {
      throw new Error("weather_unavailable");
    });
    const r = await post(good);
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("weather_unavailable");
  });
});
