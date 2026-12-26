import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/slug";

describe("slugify", () => {
    it.each([
        ["Ana-Ben", "ana-ben"],
        ["Марија-Ѓорѓи", "marija-gjorgji"],
        ["Љубица-Џингис", "ljubica-dzingis"],
        ["Işıl-Çağrı", "isil-cagri"],
        ["Gëzim-Xhemë", "gezim-xheme"],
        ["  O'Brien & Zoë!  ", "obrien-zoe"],
        ["Đorđe-Müller", "djordje-muller"],
        ["李-王", ""],
    ])("turns %s into %s", (name, slug) => expect(slugify(name)).toBe(slug));

    it("stays within the length the address allows", () => {
        const slug = slugify(`${"Alexandra ".repeat(8)}-Ben`);
        expect(slug.length).toBeLessThanOrEqual(60);
        expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    });
});
