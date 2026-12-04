import { ImageResponse } from "next/og";

/**
 * R1 W7.8 (META-001). The per-page preview card.
 *
 * Every route without an image of its own used to fall through to the single
 * sitewide card, so a shared Saved list, a Discover link and the Submit form all
 * previewed identically. Each route now has a colocated `opengraph-image.tsx`
 * that calls this with its own words. Same design as the root card.
 *
 * Brand hexes are written out because ImageResponse (satori) cannot read CSS
 * tokens. OG holds the Soft terracotta ones (app/sbdaymaker_tokens.css) for
 * every preview image. No em dash anywhere.
 */
export const OG_SIZE = { width: 1200, height: 630 };

/** The Soft terracotta palette for preview images (December 4, 2026). */
export const OG = {
  ground: "#FAF5EC", // stucco
  surface: "#FFFFFF",
  ink: "#403A36",
  accent: "#377196", // ocean
  accentDeep: "#2C5976",
  roof: "#C27A5D", // fills only
  roofText: "#99553A", // roof red for words
  /** The dark scrim over photos, warm like the ink. */
  scrim: (top: number, bottom: number) => `linear-gradient(180deg, rgba(38,33,30,${top}) 0%, rgba(38,33,30,${bottom}) 100%)`,
} as const;

export function ogCard({ eyebrow, title, line }: { eyebrow: string; title: string; line: string }) {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: OG.ground,
        }}
      >
        <div style={{ fontSize: 34, letterSpacing: 7, textTransform: "uppercase", color: OG.accent }}>{eyebrow}</div>
        <div style={{ fontSize: title.length > 28 ? 84 : 104, fontWeight: 700, color: OG.roofText, marginTop: 10, lineHeight: 1.05, maxWidth: 1040 }}>
          {title}
        </div>
        <div style={{ fontSize: 38, color: OG.ink, marginTop: 28, maxWidth: 960, lineHeight: 1.3 }}>{line}</div>
        <div style={{ fontSize: 30, color: OG.accent, marginTop: 44, fontWeight: 700 }}>SB Daymaker</div>
      </div>
    ),
    { ...OG_SIZE },
  );
}
