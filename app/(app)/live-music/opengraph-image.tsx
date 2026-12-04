import { ogCard, OG_SIZE } from "@/lib/seo/ogCard";
import { TOPIC_BY_KEY } from "@/lib/lists/pages";

// Rebuild Wave 6. This page's own preview card (R1 W7.8).
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = TOPIC_BY_KEY["live-music"].h1;

export default function Image() {
  return ogCard(TOPIC_BY_KEY["live-music"].og);
}
