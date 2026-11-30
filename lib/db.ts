// Fails the build if any browser code ever imports this file (and through it, the secret key).
import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

// Server-only client with the secret key. Created on first use so importing this file never needs the env vars.
export function db(): SupabaseClient {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      // Give up after 3 s and don't retry: the default retries for about 7 s and never times out,
      // and the cache read runs before Open-Meteo, so a slow database would hold up a forecast we could still serve.
      db: { timeout: 3000, retry: false },
    });
  }
  return client;
}
