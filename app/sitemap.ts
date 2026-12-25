import type { MetadataRoute } from "next";
import { locales } from "@/lib/i18n";
import { siteUrl } from "@/lib/site";

// Only the marketing pages are listed; wedding pages and galleries are private.
const publicPaths = ["", "/demo", "/demo/find-seat", "/demo/upload"];

export default function sitemap(): MetadataRoute.Sitemap {
    const base = siteUrl();
    return publicPaths.flatMap((path) =>
        locales.map((locale) => ({
            url: `${base}/${locale}${path}`,
            changeFrequency: "monthly" as const,
            priority: path === "" ? 1 : 0.5,
            alternates: {
                languages: Object.fromEntries(locales.map((other) => [other, `${base}/${other}${path}`])),
            },
        })),
    );
}
