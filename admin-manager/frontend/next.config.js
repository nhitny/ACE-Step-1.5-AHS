module.exports = {
  output: "export",
  basePath: "/summer/ai-agent-roleplay/admin",
  assetPrefix: "/summer/ai-agent-roleplay/admin",
  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  env: {
    NEXT_PUBLIC_API_URL: "https://api.siu.edu.vn/ai-agent-generate-music/admin",
  },
}
