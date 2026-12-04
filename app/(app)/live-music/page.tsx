import type { Metadata } from "next";
import { TopicListPage, topicMetadata } from "@/components/lists/TopicListPage";

// Rebuild Wave 6 (T7, G7). A lasting list page; see lib/lists/pages.ts.
// Rebuilt at most every five minutes and after each nightly run.
export const revalidate = 300;

export const metadata: Metadata = topicMetadata("live-music");

export default function Page() {
  return <TopicListPage topic="live-music" />;
}
