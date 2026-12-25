import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/*
 * Crawlers may fetch pages (so they can see the noindex that every
 * non-marketing page carries), but have no business in the API.
 */
export default function robots(): MetadataRoute.Robots {
    return {
        rules: [{ userAgent: "*", allow: "/", disallow: ["/api/"] }],
        sitemap: `${siteUrl()}/sitemap.xml`,
    };
}
