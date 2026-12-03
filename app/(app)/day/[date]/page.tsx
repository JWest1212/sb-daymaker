import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageMeta } from "@/lib/seo/pageMeta";
import { dayHeading } from "@/lib/home/view";
import { MyDayClient } from "@/components/day/MyDayClient";

// Rebuild Wave 3, task 8 (P1 to P3). My day: the saved things on one date, in
// time order. The saves live on the device, so the page is a shell the browser
// fills; nothing about the visitor reaches the server but the ids it looks up.
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function valid(date: string): boolean {
  if (!DAY.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export async function generateMetadata({ params }: { params: Promise<{ date: string }> }): Promise<Metadata> {
  const { date } = await params;
  if (!valid(date)) return { title: "Not found · SB Daymaker" };
  return pageMeta({
    title: `My day, ${dayHeading(date)} · SB Daymaker`,
    description: "Your saved things for the day, in time order, with travel time between stops.",
    noindex: true,
  });
}

export default async function MyDayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!valid(date)) notFound();
  return <MyDayClient date={date} heading={dayHeading(date)} />;
}
