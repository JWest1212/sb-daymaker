import type { Metadata, Viewport } from "next";
import { figtree } from "./fonts";
import { SavesProvider } from "@/components/saves/SavesProvider";
import { FirstSaveAsk } from "@/components/saves/FirstSaveAsk";
import { TourProvider } from "@/components/tour/TourProvider";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { SvgDefs } from "@/components/visuals";
import { Analytics } from "@vercel/analytics/react";
// CSS load order is the cascade order: tokens first, then Tailwind + token-var
// overrides (globals), then the component layer.
import "./sbdaymaker_tokens.css";
import "./globals.css";
import "./components.css";
import "./daymaker.css";


const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.sbdaymaker.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "SB Daymaker",
    template: "%s",
  },
  description: "What's happening in Santa Barbara today, this weekend, and this month.",
  applicationName: "SB Daymaker",
  appleWebApp: {
    capable: true,
    title: "SB Daymaker",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icon-192.png",
    apple: "/apple-icon-180.png",
  },
  openGraph: {
    title: "SB Daymaker",
    description: "What's happening in Santa Barbara today, this weekend, and this month.",
    siteName: "SB Daymaker",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#FAF5EC",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} h-full`}
    >
      <body className="min-h-full">
        <SvgDefs />
        <SavesProvider>
          {/* R1 W8.3. Here, not in the (app) group: now that the tour never
              opens itself, every page's "How it works" can offer it, Plan and
              the not-found page included. */}
          <TourProvider>{children}</TourProvider>
          {/* Rebuild Wave 5 (E9 B): the one-time ask after a first save. */}
          <FirstSaveAsk />
        </SavesProvider>
        <ServiceWorkerRegister />
        <Analytics />
      </body>
    </html>
  );
}
