import type { Metadata } from "next";
import Link from "next/link";
import { getPublishedThingsCached } from "@/lib/cachedData";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { pageMeta } from "@/lib/seo/pageMeta";
import { TOPIC_BY_KEY, buildTopic, type TopicKey } from "@/lib/lists/pages";
import { ListPage } from "./ListPage";

/** Rebuild Wave 6 (T7). The metadata for /tonight, /live-music, /free and
 *  /family: each its own title, description and canonical address. */
export function topicMetadata(key: TopicKey): Metadata {
  const p = TOPIC_BY_KEY[key];
  return pageMeta({ title: p.title, description: p.description, path: p.path });
}

const EMPTY: Record<TopicKey, string> = {
  tonight: "Nothing else starts tonight.",
  "live-music": "No live music is listed for the next 7 days yet.",
  free: "Nothing free is listed for the next 7 days yet.",
  family: "No family events are listed for this weekend yet.",
};

export async function TopicListPage({ topic }: { topic: TopicKey }) {
  const p = TOPIC_BY_KEY[topic];
  // eslint-disable-next-line react-hooks/purity -- a server component, rendered once per rebuild
  const now = Date.now();
  const [things, venues] = await Promise.all([getPublishedThingsCached(), getVenueIndex()]);
  const list = buildTopic(topic, things, venues, now);
  return (
    <ListPage
      h1={p.h1}
      path={p.path}
      list={list}
      empty={
        <>
          <p>{EMPTY[topic]}</p>
          <Link className="sbd-btn2" href="/weekend">
            See this weekend
          </Link>
        </>
      }
    />
  );
}
