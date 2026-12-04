import { ogCard, OG_SIZE } from "@/lib/seo/ogCard";
import { AREA_BY_KEY } from "@/lib/areas";
import { areaPageBySlug } from "@/lib/lists/pages";

// Rebuild Wave 6. Each area page's own preview card (R1 W7.8).
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "What's happening in this part of Santa Barbara";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = areaPageBySlug(slug);
  return ogCard({
    eyebrow: "Santa Barbara",
    title: a ? AREA_BY_KEY[a.key].label : "Santa Barbara",
    line: a ? `What's happening ${a.phrase} in the next 30 days.` : "What's happening in the next 30 days.",
  });
}
