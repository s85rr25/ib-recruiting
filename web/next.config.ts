import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // google-auth-library pulls in Node-only modules; keep it out of the bundle.
  serverExternalPackages: ["google-auth-library"],
};

export default nextConfig;
