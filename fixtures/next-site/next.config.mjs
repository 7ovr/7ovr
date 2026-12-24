export default {
  // The optimizer must never cache a session-dependent media response.
  images: { localPatterns: [{ pathname: "/public-images/**" }] },
  serverExternalPackages: ["better-auth", "pg", "sharp"],
  async headers() {
    const policy = (source, ancestors, frames) => ({
      source,
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors " + ancestors },
        { key: "X-Frame-Options", value: frames },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    });
    return [
      policy("/admin/:path*", "'none'", "DENY"),
      policy("/cms-preview/:path*", "'self'", "SAMEORIGIN"),
    ];
  },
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
