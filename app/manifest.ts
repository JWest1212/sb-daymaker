import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SB Daymaker",
    short_name: "SB Daymaker",
    description: "What's happening in Santa Barbara today, this weekend, and this month.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Rebuild Wave 3 (V1): the page ground, so the splash and the bar match.
    background_color: "#FAF5EC",
    theme_color: "#FAF5EC",
    orientation: "portrait",
    // The painted pin icon (December 4, 2026), made by scripts/gen-icons.mjs.
    // No SVG entry: Android would pick a scalable icon over these PNGs.
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
