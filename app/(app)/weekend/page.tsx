import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo/pageMeta";
import { getHomeData } from "@/lib/home/homeData";
import { HomeClient } from "@/components/home/HomeClient";

// Elevation v1 · Gate 3 · G3.3 made /weekend the crawlable "This weekend" view.
// Rebuild Wave 3 keeps the address: it is the home page, opened on the weekend
// tab, built ahead and kept the same way (T6).
export const revalidate = 300;

export const metadata: Metadata = pageMeta({
  title: "Things to Do in Santa Barbara This Weekend · SB Daymaker",
  description:
    "What's happening in Santa Barbara this weekend: events, live music, markets and more, with the time and the place on every one.",
  path: "/weekend",
});

export default async function WeekendPage() {
  // eslint-disable-next-line react-hooks/purity -- a server component, rendered once per rebuild
  const data = await getHomeData(Date.now());
  return <HomeClient {...data} initialTab="weekend" />;
}
