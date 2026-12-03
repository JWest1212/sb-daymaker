import Link from "next/link";
import { HeaderSearch } from "@/components/explore/HeaderSearch";
import { Wordmark } from "@/components/brand/Mark";

/** Rebuild Wave 3 (V12). The compact brand bar: mark, wordmark, search. No hero.
 *  A server component, rendered once by the (app) layout and the not-found page. */
export default function BrandHeader() {
  return (
    <header className="sbd-bar">
      <div className="sbd-bar__row">
        <Link href="/" className="sbd-bar__home" aria-label="Daymaker, home">
          <Wordmark />
        </Link>
        <HeaderSearch />
      </div>
    </header>
  );
}
