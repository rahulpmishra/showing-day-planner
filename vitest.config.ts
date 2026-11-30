import path from "node:path";
import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";

// "server-only" throws outside Next's server build, so tests swap it for an empty module.
const alias = {
  "@": path.resolve(import.meta.dirname),
  "server-only": path.resolve(import.meta.dirname, "tests/helpers/empty.ts"),
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          // reads .env.local (Supabase URL + secret key); the tests talk to the real project
          env: loadEnv("development", process.cwd(), ""),
          // files share one database, so they run one at a time
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
