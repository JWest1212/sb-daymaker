import { describe, it, expect } from "vitest";
import { artUrlsFor, pictureVariants, pictureFor, type PicInput } from "./picture";

// Rebuild Wave 4 acceptance: no two neighbouring cards in a list share a
// picture when the subject has another variant.
const band = (id: string): PicInput => ({
  id, title: "Rock band at the club", type: "event" as const, happening_category: "live_music" as const,
  activities: [], neighborhood: "downtown", nearby_zone: "downtown" as const, starts_at: "2026-12-12T20:00:00-08:00",
});

describe("artUrlsFor", () => {
  it("never repeats the picture of the row above when another variant exists", () => {
    const list = Array.from({ length: 30 }, (_, i) => band(`id-${i}`));
    expect(pictureVariants(list[0])).toBeGreaterThan(1);
    const urls = list.map((t) => artUrlsFor(list).get(t.id)!);
    for (let i = 1; i < urls.length; i++) expect(urls[i]).not.toBe(urls[i - 1]);
  });
  it("uses the night version for an 8 PM start", () => {
    expect(pictureFor(band("x"))).toMatch(/night/);
    expect(artUrlsFor([band("x")]).get("x")).toMatch(/^\/art\/256\/.+night.*\.webp$/);
  });
});
