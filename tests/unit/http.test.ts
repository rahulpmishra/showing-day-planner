import { afterEach, describe, expect, it, vi } from "vitest";
import { guarded } from "@/lib/http";

afterEach(() => vi.restoreAllMocks());

describe("guarded: an unexpected error", () => {
  it("becomes a plain 500, and the log gets the error's code and message but not its details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // What PostgREST throws when a check constraint fails: details holds the whole row
    const dbError = { code: "23514", message: "new row violates check constraint", details: "Failing row contains (12 Maple Ave, Priya)" };
    const res = await guarded("save showing", async () => {
      throw dbError;
    });
    expect(res.status).toBe(500);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("23514");
    expect(logged).toContain("new row violates check constraint");
    expect(logged).not.toContain("Maple");
  });

  it("still logs a plain Error's message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await guarded("list showings", async () => {
      throw new Error("boom");
    });
    expect(JSON.stringify(log.mock.calls)).toContain("boom");
  });
});
