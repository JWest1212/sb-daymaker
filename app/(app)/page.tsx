import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo/pageMeta";
import { PROMISE } from "@/lib/strings";
import { getHomeData } from "@/lib/home/homeData";
import { HomeClient } from "@/components/home/HomeClient";

// Rebuild Wave 3, task 5 (T6). The home page is built ahead and kept: rebuilt
// at most every five minutes, and at once after each nightly run and cockpit
// edit (revalidatePublic expires it). Visitors are served the stored page.
// The tab, Area and category come from the address in the browser, after load,
// so one stored page serves every filtered link.
export const revalidate = 300;

// S3. The promise is the page's title and description, not a hero.
export const metadata: Metadata = pageMeta({
  title: `${PROMISE.replace(/\.$/, "")} · SB Daymaker`,
  ogTitle: "What's happening in Santa Barbara",
  description: `${PROMISE} Events, live music, markets and more, with the time and the place on every one.`,
  path: "/",
});

export default async function HomePage() {
  // eslint-disable-next-line react-hooks/purity -- a server component, rendered once per rebuild, so reading the clock here is the point
  const data = await getHomeData(Date.now());
  return <HomeClient {...data} />;
}
