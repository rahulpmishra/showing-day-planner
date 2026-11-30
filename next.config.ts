import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // stop `next dev` from writing an AGENTS.md into the project; CLAUDE.md already holds the conventions
  agentRules: false,
};

export default nextConfig;
