import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";

import { buildCalendarFile, hasEventDetails } from "@/lib/event-details";
import { defaultLocale, locales } from "@/lib/i18n";
import { getWeddingBySlug } from "@/lib/public-wedding";
import { siteUrl } from "@/lib/site";

/** The wedding as a calendar file, for the button on the guest pages. */
export async function GET(_request: Request, { params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale: requested, slug } = await params;
    const locale = hasLocale(locales, requested) ? requested : defaultLocale;
    const wedding = await getWeddingBySlug(slug);
    const settings = wedding?.wedding_settings;
    if (!wedding?.wedding_date || !settings || !hasEventDetails(settings)) return new Response(null, { status: 404 });

    const t = await getTranslations({ locale, namespace: "guestLink" });
    const file = buildCalendarFile({
        uid: `${wedding.id}@wedora`,
        title: t("weddingOf", { bride: wedding.bride_name ?? "", groom: wedding.groom_name ?? "" }),
        date: wedding.wedding_date,
        details: settings,
        url: `${siteUrl()}/${locale}/${slug}`,
    });
    return new Response(file, {
        headers: {
            "Content-Type": "text/calendar; charset=utf-8",
            // "inline" lets iPhones open the calendar directly instead of saving a file.
            "Content-Disposition": `inline; filename="${slug}.ics"`,
            "Cache-Control": "public, max-age=300",
            "X-Robots-Tag": "noindex",
        },
    });
}
