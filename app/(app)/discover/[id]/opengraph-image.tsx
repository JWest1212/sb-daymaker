import { ImageResponse } from "next/og";
import { OG } from "@/lib/seo/ogCard";
import { getGuideBySlugOrId, shortGuideTitle } from "@/lib/guides";
import { areaForThing } from "@/lib/areas";
import { artFor } from "@/lib/art/pick";
import { ogArtDataUri } from "@/lib/seo/ogArt";

// Gate 2 · G2.4, per-guide OG card. Same branded treatment as the per-thing card
// so a shared guide previews as a designed artifact. Brand hexes come from OG
// in lib/seo/ogCard.tsx, the Soft terracotta palette (ImageResponse can't read
// CSS vars).

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "SB Daymaker guide";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getGuideBySlugOrId(id);

  if (!result) {
    return new ImageResponse(
      (
        <div style={{ height: "100%", width: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: OG.ground, color: OG.roofText, fontSize: 90, fontWeight: 700 }}>
          SB Daymaker
        </div>
      ),
      { ...size },
    );
  }

  const g = result.guide;
  const eyebrow = `${g.kind === "theme" ? "Theme guide" : "Neighborhood guide"}   ·   Discover SB`;
  const title = shortGuideTitle(g.title);
  // Rebuild Wave 4 (task 10): the guide's area painting (a theme guide gets the
  // painting its title names), never a cover photograph.
  const art = await ogArtDataUri(
    artFor({ id: g.id, title: g.title, area: areaForThing({ neighborhood: null, nearby_zone: g.zone as never }) }),
  );

  return new ImageResponse(
    (
      <div style={{ height: "100%", width: "100%", display: "flex", flexDirection: "column", position: "relative", background: OG.ground }}>
        {art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={art} alt="" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, background: `linear-gradient(135deg, ${OG.roof}, ${OG.accent})` }} />
        )}
        <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, background: OG.scrim(0.2, 0.85) }} />

        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", padding: 72 }}>
          <div style={{ fontSize: 30, letterSpacing: 2, textTransform: "uppercase", color: OG.ground, opacity: 0.92, marginBottom: 18 }}>
            {eyebrow}
          </div>
          <div style={{ fontSize: title.length > 40 ? 74 : 92, fontWeight: 700, color: OG.surface, lineHeight: 1.05, maxWidth: 1000, display: "flex" }}>
            {title}
          </div>
          {g.kicker ? (
            <div style={{ fontSize: 34, color: OG.ground, opacity: 0.92, marginTop: 20, maxWidth: 940, display: "flex" }}>
              {g.kicker}
            </div>
          ) : null}
          <div style={{ display: "flex", alignItems: "center", marginTop: 34 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: OG.roof, display: "flex", alignItems: "center", justifyContent: "center", color: OG.surface, fontSize: 26, fontWeight: 700 }}>
              SB
            </div>
            <div style={{ fontSize: 30, fontWeight: 600, color: OG.ground, marginLeft: 18, letterSpacing: 1 }}>
              SB Daymaker
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
