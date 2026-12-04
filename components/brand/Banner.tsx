// components/brand/Banner.tsx
//
// The brand banner (December 4, 2026). Jim's painted banner, the waterfront
// at golden hour with the "Santa Barbara Daymaker" wordmark, replaces the
// compact mark-and-wordmark bar across the top of every page. It is shown
// whole: full width, its own height, never cropped. It scrolls away with the
// page, so the sticky filter bar and day headings pin to the top of the
// screen instead.

import Link from "next/link";
import type { ReactNode } from "react";

/** The banner's own size; the files in public/brand are this shape. */
export const BANNER_WIDTH = 1179;
export const BANNER_HEIGHT = 300;

/** The banner picture. The wordmark is in the picture, so the link around it
 *  carries the name; the picture itself is alt="". */
export function BannerImage({ className = "sbd-bar__img" }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- three WebP sizes made for this one picture; nothing to optimize at request time
    <img
      className={className}
      src="/brand/banner-1179.webp"
      srcSet="/brand/banner-640.webp 640w, /brand/banner-900.webp 900w, /brand/banner-1179.webp 1179w"
      sizes="(max-width: 560px) 100vw, 560px"
      alt=""
      width={BANNER_WIDTH}
      height={BANNER_HEIGHT}
      fetchPriority="high"
      decoding="async"
    />
  );
}

/** The header every page wears: the banner as the link home, and anything
 *  laid over it (the search button) as children. */
export function BrandBanner({ children }: { children?: ReactNode }) {
  return (
    <header className="sbd-bar">
      <Link href="/" className="sbd-bar__home" aria-label="Santa Barbara Daymaker, home">
        <BannerImage />
      </Link>
      {children}
    </header>
  );
}
