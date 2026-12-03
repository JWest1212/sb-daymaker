"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { FeedItem, HomeHorizon } from "@/lib/home/feed";
import {
  catsPresent,
  daysView,
  headline,
  isLive,
  todayView,
  type Filter,
  type Row,
  type TabView,
} from "@/lib/home/view";
import { CATEGORIES, CHIP_ROW_MAX, isCategoryKey, type CategoryKey } from "@/lib/home/categories";
import { AREAS, AREA_BY_KEY, type AreaKey } from "@/lib/areas";
import { getPreviousVisit } from "@/lib/home/lastVisit";
import { eventClock } from "@/lib/format/eventTime";
import { EventCard } from "@/components/card/EventCard";
import { EmailSignup } from "@/components/signup/EmailSignup";
import { trackEvent } from "@/lib/analytics";

export interface GuideTeaser {
  href: string;
  title: string;
  kicker: string | null;
  area: AreaKey;
}

/** Month counts before the month list is fetched: by area ("" = any), then by
 *  category ("" = any). Computed on the server with the same daysView(). */
export type CountMatrix = Record<string, Record<string, number>>;

const TABS: { key: HomeHorizon; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "weekend", label: "This weekend" },
  { key: "month", label: "This month" },
];

const AREA_KEYS = new Set<string>(AREAS.map((a) => a.key));

/** Cards shown before the newsletter block appears in the feed (E8). */
const SIGNUP_AFTER = 4;

function clockFromMs(ms: number): string {
  return eventClock(new Date(ms).toISOString());
}

function liveLabel(item: FeedItem): string {
  if (item.end != null) return `until ${clockFromMs(item.end)}`;
  return item.start != null ? `started ${clockFromMs(item.start)}` : "";
}

function readUrl(): { tab: HomeHorizon | null; area: AreaKey | null; cat: CategoryKey | null } {
  const sp = new URLSearchParams(window.location.search);
  const when = sp.get("when");
  // ?place= and ?activity= are the names older shared links used.
  const area = sp.get("area") ?? sp.get("place");
  const cat = sp.get("cat") ?? sp.get("activity");
  return {
    tab: when === "today" || when === "weekend" || when === "month" ? when : null,
    area: area && AREA_KEYS.has(area) ? (area as AreaKey) : null,
    cat: isCategoryKey(cat) ? cat : null,
  };
}

function RowView({
  row,
  view,
  nowMs,
  showDay,
}: {
  row: Row;
  view: TabView;
  nowMs: number;
  showDay: boolean;
}) {
  if (row.kind === "programs") {
    return (
      <details className="sbd-programs">
        <summary className="sbd-programs__sum">
          <span className="sbd-programs__label">{row.label}</span>
          <span className="sbd-programs__hint">Show</span>
        </summary>
        <div className="sbd-list">
          {row.items.map((it) => (
            <EventCard key={it.id} item={it} showDay={showDay} isNew={view.fresh.has(it.id)} headingLevel={4} />
          ))}
        </div>
      </details>
    );
  }
  const it = row.item;
  return (
    <EventCard
      item={it}
      showDay={showDay}
      live={isLive(it, nowMs) ? liveLabel(it) : null}
      isNew={view.fresh.has(it.id)}
    />
  );
}

export function HomeClient({
  today,
  weekend,
  weekendFirstDay,
  monthFirstDay,
  monthCounts,
  serverNow,
  guides,
  initialTab = "today",
}: {
  today: FeedItem[];
  weekend: FeedItem[];
  weekendFirstDay: string;
  monthFirstDay: string;
  monthCounts: CountMatrix;
  serverNow: number;
  guides: GuideTeaser[];
  initialTab?: HomeHorizon;
}) {
  const [tab, setTab] = useState<HomeHorizon>(initialTab);
  const [area, setArea] = useState<AreaKey | null>(null);
  const [cat, setCat] = useState<CategoryKey | null>(null);
  // The server's clock and no last visit on first paint, so the markup the
  // browser receives matches what React renders; both update right after.
  const [nowMs, setNowMs] = useState(serverNow);
  const [lastVisit, setLastVisit] = useState<number | null>(null);
  const [month, setMonth] = useState<FeedItem[] | null>(null);
  const [monthError, setMonthError] = useState(false);
  const [barHidden, setBarHidden] = useState(false);
  const loadingMonth = useRef(false);

  const loadMonth = useCallback(() => {
    if (loadingMonth.current) return;
    loadingMonth.current = true;
    setMonthError(false);
    fetch("/api/home/month")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { items: FeedItem[] }) => setMonth(d.items))
      .catch(() => {
        loadingMonth.current = false;
        setMonthError(true);
      });
  }, []);

  // After load: the browser's own clock, this device's last visit, and any view
  // named in the address (a shared link opens on the same tab and filters).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the clock, storage and the URL, which only exist after hydration
    setNowMs(Date.now());
    setLastVisit(getPreviousVisit());
    const u = readUrl();
    if (u.tab) setTab(u.tab);
    if (u.area) setArea(u.area);
    if (u.cat) setCat(u.cat);
    if (u.tab === "month") loadMonth();
    const tick = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(tick);
  }, [loadMonth]);

  // X5. The filter bar hides on scroll down and comes back on scroll up.
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setBarHidden(y > last && y > 160);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const writeUrl = (next: { tab?: HomeHorizon; area?: AreaKey | null; cat?: CategoryKey | null }) => {
    const sp = new URLSearchParams();
    const t = next.tab ?? tab;
    const a = next.area !== undefined ? next.area : area;
    const c = next.cat !== undefined ? next.cat : cat;
    if (t !== initialTab) sp.set("when", t);
    if (a) sp.set("area", a);
    if (c) sp.set("cat", c);
    const qs = sp.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  };

  const filter: Filter = useMemo(() => ({ area, cat }), [area, cat]);
  const opts = useMemo(() => ({ nowMs, filter, lastVisit }), [nowMs, filter, lastVisit]);

  const views = useMemo(() => {
    const t = todayView(today, opts);
    const w = daysView(weekend, "This weekend", weekendFirstDay, opts);
    const m = month ? daysView(month, "This month", monthFirstDay, opts) : null;
    return { today: t, weekend: w, month: m };
  }, [today, weekend, month, opts, weekendFirstDay, monthFirstDay]);

  const counts: Record<HomeHorizon, number> = {
    today: views.today.count,
    weekend: views.weekend.count,
    month: views.month ? views.month.count : (monthCounts[area ?? ""]?.[cat ?? ""] ?? 0),
  };

  const tabTitle = (k: HomeHorizon) => (k === "today" ? views.today.title : TABS.find((t) => t.key === k)!.label);

  const active: TabView | null = views[tab];
  const sourceItems = tab === "today" ? today : tab === "weekend" ? weekend : (month ?? []);
  const present = catsPresent(sourceItems, area);
  // A chip with nothing in this list is hidden, unless it is the one selected.
  const chips = CATEGORIES.filter((c) => present.has(c.key)).slice(0, CHIP_ROW_MAX);
  if (cat && !chips.some((c) => c.key === cat)) chips.push(CATEGORIES.find((c) => c.key === cat)!);
  const guide = area ? guides.find((g) => g.area === area) : undefined;

  const chooseTab = (k: HomeHorizon) => {
    setTab(k);
    writeUrl({ tab: k });
    if (k === "month" && !month) loadMonth();
  };
  const chooseCat = (k: CategoryKey) => {
    const next = cat === k ? null : k;
    setCat(next);
    writeUrl({ cat: next });
    if (next) trackEvent("lens_select", { tag: next, dimension: "activity" });
  };
  const chooseArea = (v: string) => {
    const next = v && AREA_KEYS.has(v) ? (v as AreaKey) : null;
    setArea(next);
    writeUrl({ area: next });
    if (next) trackEvent("lens_select", { tag: next, dimension: "place" });
  };
  const reset = () => {
    setArea(null);
    setCat(null);
    writeUrl({ area: null, cat: null });
  };

  // The signup block follows the section in which the list passes
  // SIGNUP_AFTER cards; with fewer, it closes the list.
  const signupSection = (() => {
    let n = 0;
    if (!active) return -1;
    for (let i = 0; i < active.sections.length; i++) {
      n += active.sections[i].rows.length;
      if (n >= SIGNUP_AFTER) return i;
    }
    return -1;
  })();
  const showDay = (sectionKey: string) => tab !== "today" && (sectionKey === "live" || sectionKey === "new" || sectionKey === "regulars");

  return (
    <div className="sbd-home">
      <div className={`sbd-filters${barHidden ? " is-hidden" : ""}`}>
        <div className="sbd-tabs" role="group" aria-label="When">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className="sbd-tab"
              aria-pressed={tab === t.key}
              onClick={() => chooseTab(t.key)}
            >
              <span className="sbd-tab__label">{tabTitle(t.key)}</span>
              <span className="sbd-tab__count">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <div className="sbd-chips" role="group" aria-label="Filter">
          <label className={`sbd-chip sbd-chip--area${area ? " is-on" : ""}`}>
            {/* The chip shows its own label; the phone's own picker opens on tap. */}
            <span className="sbd-chip__text" aria-hidden="true">
              {area ? AREA_BY_KEY[area].short : "Area"}
            </span>
            <select
              aria-label="Area"
              className="sbd-chip__select"
              value={area ?? ""}
              onChange={(e) => chooseArea(e.target.value)}
            >
              <option value="">Area</option>
              {AREAS.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.short}
                </option>
              ))}
            </select>
          </label>
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`sbd-chip${cat === c.key ? " is-on" : ""}`}
              aria-pressed={cat === c.key}
              onClick={() => chooseCat(c.key)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <section className="sbd-feed" aria-labelledby="sbd-feed-h">
        <h1 id="sbd-feed-h" className="sbd-feed__h" aria-live="polite">
          {active ? headline(active.title, active.count) : `${tabTitle(tab)} · ${counts[tab]} things happening`}
        </h1>
        {area || cat ? (
          <p className="sbd-feed__filters">
            {[area ? AREA_BY_KEY[area].label : null, cat ? CATEGORIES.find((c) => c.key === cat)?.label : null]
              .filter(Boolean)
              .join(" · ")}
            <button type="button" className="sbd-linkbtn" onClick={reset}>
              Show everything
            </button>
          </p>
        ) : null}

        {guide ? (
          <Link href={guide.href} className="sbd-guideteaser">
            <span className="sbd-guideteaser__k">Guide</span>
            <span className="sbd-guideteaser__t">{guide.title}</span>
            {guide.kicker ? <span className="sbd-guideteaser__d">{guide.kicker}</span> : null}
          </Link>
        ) : null}

        {!active ? (
          monthError ? (
            <p className="sbd-feed__note">
              This month did not load.{" "}
              <button type="button" className="sbd-linkbtn" onClick={loadMonth}>
                Try again
              </button>
            </p>
          ) : (
            <p className="sbd-feed__note" role="status">Loading this month</p>
          )
        ) : (
          <>
            {active.count === 0 ? (
              <div className="sbd-empty2">
                <p>
                  {area || cat
                    ? `Nothing matches that ${tab === "today" ? "today" : tab === "weekend" ? "this weekend" : "this month"}.`
                    : tab === "today"
                      ? `Nothing else starts ${active.title === "Tonight" ? "tonight" : "today"}.`
                      : `Nothing listed ${tab === "weekend" ? "this weekend" : "this month"} yet.`}
                </p>
                {area || cat ? (
                  <button type="button" className="sbd-btn2" onClick={reset}>
                    Show everything
                  </button>
                ) : tab === "today" && counts.weekend > 0 ? (
                  <button type="button" className="sbd-btn2" onClick={() => chooseTab("weekend")}>
                    See this weekend · {counts.weekend}
                  </button>
                ) : null}
              </div>
            ) : null}
            {active.sections.map((s, si) => {
              const rows = s.rows.map((row) => (
                <RowView key={row.kind === "card" ? row.item.id : row.key} row={row} view={active} nowMs={nowMs} showDay={tab === "today" ? true : showDay(s.key)} />
              ));
              const placeSignup = si === signupSection;
              return (
                <div key={s.key} className="sbd-group">
                  {s.heading ? (
                    <h2 className={`sbd-group__h${s.tone ? ` sbd-group__h--${s.tone}` : ""}`}>
                      {s.tone === "live" ? <span className="sbd-live__dot" aria-hidden="true" /> : null}
                      {s.heading}
                      <span className="sbd-group__n"> · {s.rows.reduce((n, r) => n + (r.kind === "card" ? 1 : r.items.length), 0)}</span>
                    </h2>
                  ) : null}
                  <div className="sbd-list">{rows}</div>
                  {placeSignup ? (
                    <div className="sbd-signupslot">
                      <EmailSignup />
                    </div>
                  ) : null}
                </div>
              );
            })}
            {active.earlier.length > 0 ? (
              <details className="sbd-earlier">
                <summary className="sbd-earlier__sum">
                  Earlier today · {active.earlier.reduce((n, r) => n + (r.kind === "card" ? 1 : r.items.length), 0)}
                </summary>
                <div className="sbd-list">
                  {active.earlier.map((row) => (
                    <RowView key={row.kind === "card" ? row.item.id : row.key} row={row} view={active} nowMs={nowMs} showDay={true} />
                  ))}
                </div>
              </details>
            ) : null}
            {signupSection === -1 ? (
              <div className="sbd-signupslot">
                <EmailSignup />
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* T6. Crawlable links to every event in Today and This weekend, in the
          first response, whichever tab is showing. Visually hidden: the visible
          list above already shows them to people. */}
      {tab !== "weekend" ? (
        <nav className="sbd-sr-only" aria-label="This weekend, all events">
          <ul>
            {weekend.map((it) => (
              <li key={it.id}>
                <a href={it.href} tabIndex={-1}>{it.title}</a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
