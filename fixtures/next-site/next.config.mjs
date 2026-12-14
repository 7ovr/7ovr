export default {
  // The optimizer must never cache a session-dependent media response.
  images: { localPatterns: [{ pathname: "/public-images/**" }] },
  serverExternalPackages: ["better-auth", "pg", "sharp"],
  async rewrites() {
    return [
      {
        source: "/cms-preview",
        has: [{ type: "query", key: "locale", value: "(?<previewLocale>[A-Za-z0-9-]+)" }],
        destination: "/cms-preview/:previewLocale",
      },
    ];
  },
};
