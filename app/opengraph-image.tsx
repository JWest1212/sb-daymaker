import { ImageResponse } from "next/og";
import { OG } from "@/lib/seo/ogCard";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "SB Daymaker, find what's worth doing in Santa Barbara, daily";

export default function OpengraphImage() {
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
        <div style={{ fontSize: 38, letterSpacing: 8, textTransform: "uppercase", color: OG.accent }}>
          Santa Barbara, daily
        </div>
        <div style={{ fontSize: 110, fontWeight: 700, color: OG.roofText, marginTop: 8 }}>
          SB Daymaker
        </div>
        <div style={{ fontSize: 40, color: OG.ink, marginTop: 28, maxWidth: 920, lineHeight: 1.3 }}>
          Find what&rsquo;s worth doing. Find it, save it, share it.
        </div>
      </div>
    ),
    { ...size },
  );
}
