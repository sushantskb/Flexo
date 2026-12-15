import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  ...(process.env.FLEXO_CONTAINER_BUILD === "1" ? { experimental: { cpus: 2 } } : {}),
  reactStrictMode: true,
  images: {
    domains: ["api.dicebear.com", "res.cloudinary.com", "lh3.googleusercontent.com"],
  },
};

export default nextConfig;
