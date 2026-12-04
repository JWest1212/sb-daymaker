// components/brand/Mark.tsx
//
// Rebuild Wave 3, task 2 (V10, V11, V19). The one mark: an arch with the sun in
// it, beside a sans "Daymaker" wordmark (Figtree 700). The arch lives in the
// mark and the app icon only (V11). Drawn in code, so it is the same on every
// page, in the share pages, the link previews and the error screens.
//
// December 4, 2026: the painted brand banner replaced the mark on the pages,
// and Jim's painted pin replaced the arch app icon (scripts/gen-icons.mjs now
// sizes that picture). The arch geometry stays here for anything that still
// draws the mark.

/** The arch, as a stroke, in a 32 by 32 box. */
export const ARCH_PATH = "M7.5 28V15.5a8.5 8.5 0 0 1 17 0V28";
/** The sun, rising inside the arch. */
export const SUN = { cx: 16, cy: 19.6, r: 4.4 } as const;
/** The horizon line the sun sits on. */
export const HORIZON_PATH = "M11 24.6h10";

export function MarkGlyph({
  size = 28,
  arch = "var(--accent)",
  sun = "var(--warm)",
  className,
}: {
  size?: number;
  arch?: string;
  sun?: string;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={ARCH_PATH} stroke={arch} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={SUN.cx} cy={SUN.cy} r={SUN.r} fill={sun} />
      <path d={HORIZON_PATH} stroke={arch} strokeWidth={2.4} strokeLinecap="round" />
    </svg>
  );
}

/** Mark and wordmark together, as one unit. The text is real text, so it reads
 *  as "Daymaker" to a screen reader when the caller does not label the link. */
export function Wordmark({ size = 28 }: { size?: number }) {
  return (
    <span className="sbd-mark">
      <MarkGlyph size={size} className="sbd-mark__glyph" />
      <span className="sbd-mark__word">Daymaker</span>
    </span>
  );
}
