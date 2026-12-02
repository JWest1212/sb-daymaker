import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";

// Brand type per CLAUDE.md §5: Fraunces (display), Inter (body/UI), JetBrains Mono (data).
// Declared once here and imported by app/layout.tsx and app/global-error.tsx:
// declaring the same fonts a second time in global-error broke `next build`
// (Rebuild Wave 1, task 12).

export const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  weight: ["400", "600", "700", "900"],
  display: "swap",
});

export const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});
