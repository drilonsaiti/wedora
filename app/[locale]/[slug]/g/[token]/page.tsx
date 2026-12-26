import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { getWeddingBySlug } from "@/lib/public-wedding";
import { getGuestByToken, getPublicSeatingLayout } from "@/lib/public-seating";
import { GuestPersonalLinkClient } from "@/components/guest-personal-link-client";
import { BottomNav } from "@/components/bottom-nav";
import { EventDetails } from "@/components/event-details";
import { formatDay } from "@/lib/dates";
import { todayUtc } from "@/lib/event-details";

type Props = {
    params: Promise<{
        locale: string;
        slug: string;
        token: string;
    }>;
};

/*
 * Public, unauthenticated personal-link page: /{locale}/{slug}/g/{token}.
 *
 * Unlike /{slug}/find-seat, this resolves and shows exactly ONE guest --
 * the one the token belongs to -- never the rest of the roster. See
 * actions/seating.ts#getGuestByToken for the authorization gate (same
 * wedding_settings.enable_find_seat public-access check the find-seat
 * page uses) and why a bad token, a disabled wedding, and a missing
 * wedding all fall through to the same not-found result here.
 */
export default async function GuestPersonalLinkPage({ params }: Props) {
    const { locale, slug, token } = await params;

    const wedding = await getWeddingBySlug(slug);

    if (!wedding) notFound();

    if (!wedding.wedding_settings?.enable_find_seat) notFound();

    const resolved = await getGuestByToken(slug, token);

    if (!resolved) notFound();

    const [{ tables, venueElements }, t] = await Promise.all([
        getPublicSeatingLayout(wedding.id),
        getTranslations({ locale, namespace: "guestLink" }),
    ]);
    const deadline = wedding.wedding_settings.rsvp_deadline;

    return (
        <>
            <GuestPersonalLinkClient
                guest={resolved.guest}
                weddingSlug={slug}
                token={token}
                tables={tables ?? []}
                venueElements={venueElements ?? []}
                groomName={wedding.groom_name ?? ""}
                brideName={wedding.bride_name ?? ""}
                rsvpDeadline={deadline}
                rsvpClosed={deadline !== null && deadline < todayUtc()}
                eventDetails={
                    <>
                        {wedding.wedding_date && (
                            <p className="mt-4 text-center font-serif text-lg italic text-muted-foreground">
                                {formatDay(locale, wedding.wedding_date)}
                            </p>
                        )}
                        <EventDetails
                            locale={locale}
                            slug={slug}
                            title={t("weddingOf", { bride: wedding.bride_name ?? "", groom: wedding.groom_name ?? "" })}
                            date={wedding.wedding_date}
                            details={wedding.wedding_settings}
                            className="mt-6 rounded-[1.75rem] border border-border/70 bg-card/80 p-5 shadow-sm sm:p-6"
                        />
                    </>
                }
            />

            <BottomNav
                slug={slug}
                enableFindSeat={wedding.wedding_settings?.enable_find_seat}
                enablePhotoUpload={wedding.wedding_settings?.enable_photo_upload}
            />
        </>
    );
}
