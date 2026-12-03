import { permanentRedirect } from "next/navigation";

// Rebuild Wave 3, task 8. The day generator is retired: a day is now built from
// what you saved (Saved, then "See it as a day"). Old links and bookmarks to
// /plan land on Saved. Shared plans (/p/[token]) still open as they did.
export default function PlanPage(): never {
  permanentRedirect("/saved");
}
