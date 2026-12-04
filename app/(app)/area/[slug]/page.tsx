import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedThingsCached } from "@/lib/cachedData";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { getPublishedGuides } from "@/lib/guides";
import { areaForNearbyZone, AREA_BY_KEY } from "@/lib/areas";
import { guidePath } from "@/lib/seo/site";
import { pageMeta } from "@/lib/seo/pageMeta";
import { AREA_PAGES, areaPageBySlug, buildArea } from "@/lib/lists/pages";
import { ListPage } from "@/components/lists/ListPage";

// Rebuild Wave 6 (T7). One lasting page per public area (D5): the next 30
// days there, by day, then its weekly regulars and its places. Exactly the 8
// areas exist; any other address is a real 404. Rebuilt at most every five
// minutes and after each nightly run.
export const revalidate = 300;
export const dynamicParams = false;

export function generateStaticParams() {
  return AREA_PAGES.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const a = areaPageBySlug(slug);
  if (!a) return { title: "Not found · SB Daymaker" };
  return pageMeta({
    title: a.title,
    description: `What's happening ${a.phrase} in the next 30 days, by day, with the time and the place on every one, plus the places worth knowing there.`,
    path: a.path,
  });
}

export default async function AreaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = areaPageBySlug(slug);
  if (!a) notFound();
  // eslint-disable-next-line react-hooks/purity -- a server component, rendered once per rebuild
  const now = Date.now();
  const [things, venues, guides] = await Promise.all([getPublishedThingsCached(), getVenueIndex(), getPublishedGuides()]);
  const list = buildArea(things, venues, now, a.key);
  const label = AREA_BY_KEY[a.key].label;
  const guide = guides.find((g) => areaForNearbyZone(g.zone) === a.key) ?? null;

  return (
    <ListPage
      h1={label}
      path={a.path}
      list={list}
      empty={
        <>
          <p>Nothing is listed {a.phrase} for the next 30 days yet.</p>
          <Link className="sbd-btn2" href="/weekend">
            See this weekend
          </Link>
        </>
      }
    >
      {guide ? (
        <section className="sbd-group" aria-labelledby="sbd-area-guide">
          <h2 id="sbd-area-guide" className="sbd-group__h">
            The guide
          </h2>
          <ul className="sbd-ev__nearby">
            <li>
              <Link href={guidePath(guide)}>{guide.title}</Link>
            </li>
          </ul>
        </section>
      ) : null}
      {list.places.length ? (
        <section className="sbd-group" id="places" aria-labelledby="sbd-area-places">
          <h2 id="sbd-area-places" className="sbd-group__h">
            Places {a.phrase}
            <span className="sbd-group__n"> · {list.places.length}</span>
          </h2>
          <ul className="sbd-ev__nearby">
            {list.places.map((p) => (
              <li key={p.href}>
                <Link href={p.href}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </ListPage>
  );
}
