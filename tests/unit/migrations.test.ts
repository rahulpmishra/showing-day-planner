import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The database lockdown, checked from the SQL itself so CI catches a migration that forgets it
// (the integration tests prove it against the real database, but they need keys and don't run in CI).
const dir = path.resolve(import.meta.dirname, "../../supabase/migrations");
const sql = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => readFileSync(path.join(dir, f), "utf8"))
  .join("\n")
  .toLowerCase();
const tables = [...sql.matchAll(/create table (?:if not exists )?([a-z_.]+)/g)].map((m) => m[1]);

describe("every table in the migrations is locked down", () => {
  it("finds the tables", () => {
    expect(tables).toEqual(expect.arrayContaining(["public.weather_cache", "public.showings"]));
  });

  it.each(tables)("%s has row level security on and nothing for anon or authenticated", (table) => {
    expect(sql).toContain(`alter table ${table} enable row level security`);
    expect(sql).toContain(`revoke all on ${table} from anon, authenticated`);
    expect(sql).not.toMatch(new RegExp(`grant [^;]* on ${table.replace(".", "\.")} to [^;]*(anon|authenticated)`));
    expect(sql).not.toMatch(new RegExp(`create policy [^;]* on ${table.replace(".", "\.")}`));
  });
});
