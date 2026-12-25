import { locales, type Locale } from "@/lib/i18n";

/** Public origin of the deployment, without a trailing slash. */
export function siteUrl(): string {
    const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
    return configured || "http://localhost:3000";
}

/** hreflang map for a path that exists in every locale ("" is the home page). */
export function languageAlternates(path = ""): Record<string, string> {
    const alternates: Record<string, string> = Object.fromEntries(
        locales.map((locale: Locale) => [locale, `/${locale}${path}`]),
    );
    alternates["x-default"] = `/en${path}`;
    return alternates;
}
