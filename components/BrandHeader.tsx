import { HeaderSearch } from "@/components/explore/HeaderSearch";
import { BrandBanner } from "@/components/brand/Banner";

/** The brand banner across the top (December 4, 2026; it replaced the Rebuild
 *  Wave 3 mark-and-wordmark bar), with search over the water at its right.
 *  A server component, rendered once by the (app) layout and the not-found page. */
export default function BrandHeader() {
  return (
    <BrandBanner>
      <HeaderSearch />
    </BrandBanner>
  );
}
