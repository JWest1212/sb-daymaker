import { Figtree } from "next/font/google";

// Rebuild Wave 3 (V2). Figtree throughout, 400 to 800. The serif (Fraunces) and
// the coding typeface (JetBrains Mono) are retired on every surface.
// Declared once here and imported by app/layout.tsx and app/global-error.tsx:
// declaring the same font a second time in global-error broke `next build`
// (Rebuild Wave 1, task 12).

export const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});
