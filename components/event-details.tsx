import { CalendarPlus, MapPin } from "lucide-react";
import { getTranslations } from "next-intl/server";

import {
    daysUntil, directionsUrl, type EventDetails as Details, formatDaysUntil, googleCalendarUrl, hasEventDetails, parseProgram,
} from "@/lib/event-details";
import { siteUrl } from "@/lib/site";
import { cn } from "@/lib/utils";

/*
 * Where and when, with directions, a calendar entry and the programme.
 * Renders nothing until the operator has filled in at least one detail.
 */
export async function EventDetails({ locale, slug, title, date, details, demo = false, className }: {
    locale: string;
    slug: string;
    title: string;
    date: string | null;
    details: Details;
    /** The sample wedding has no calendar file. */
    demo?: boolean;
    className?: string;
}) {
    if (!hasEventDetails(details)) return null;

    const t = await getTranslations({ locale, namespace: "wedding.event" });
    const program = parseProgram(details.program);
    const directions = directionsUrl(details);
    const days = date ? daysUntil(date) : null;
    const upcoming = days !== null && days >= 0;
    const time = details.event_time?.slice(0, 5);

    return (
        <section aria-label={t("title")} className={cn("text-center", className)}>
            {details.venue_name && (
                <p className="text-balance break-words font-serif text-2xl leading-snug text-foreground">{details.venue_name}</p>
            )}
            {details.venue_address && (
                <p className="mt-1 text-balance break-words text-sm leading-6 text-muted-foreground">{details.venue_address}</p>
            )}
            {(time || upcoming) && (
                <p className="mt-3 text-sm text-foreground first-letter:uppercase">
                    {time && t("startsAt", { time })}
                    {time && upcoming && ", "}
                    {upcoming && formatDaysUntil(locale, days)}
                </p>
            )}

            {(directions || upcoming) && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {directions && (
                        <a href={directions} target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-11 px-5">
                            <MapPin aria-hidden className="h-4 w-4" />
                            {t("directions")}
                        </a>
                    )}
                    {upcoming && date && !demo && (
                        <a href={`/${locale}/${slug}/calendar`} className="btn-secondary min-h-11 px-5">
                            <CalendarPlus aria-hidden className="h-4 w-4" />
                            {t("addToCalendar")}
                        </a>
                    )}
                </div>
            )}
            {upcoming && date && (
                // Some in-app browsers cannot open a calendar file; this link works in all of them.
                <a
                    href={googleCalendarUrl({ title, date, details, url: `${siteUrl()}/${locale}/${slug}` })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                    {t("googleCalendar")}
                </a>
            )}

            {program.length > 0 && (
                <div className="mt-6">
                    <h2 className="font-serif text-xl text-foreground">{t("program")}</h2>
                    <ol className="mx-auto mt-3 w-fit max-w-full space-y-2 text-left">
                        {program.map((item, index) => (
                            <li key={index} className="flex gap-4 text-sm leading-6">
                                {item.time && <span className="w-11 shrink-0 tabular-nums text-muted-foreground">{item.time}</span>}
                                <span className="min-w-0 break-words text-foreground">{item.text}</span>
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </section>
    );
}
