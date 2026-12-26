import { CoupleGuestsView } from "@/components/couple/couple-guests-view";
import { requireCouplePage } from "@/lib/couple-page";
import { todayUtc } from "@/lib/event-details";
import { getWeddingEntitlements } from "@/lib/plans";
import { loadCoupleReplies } from "@/lib/seating-data";

export const dynamic = "force-dynamic";

export default async function CoupleGuestsPage({ params }: { params: Promise<{ weddingId: string }> }) {
    const { weddingId } = await params;
    const { service, plan, addons, slug, settings } = await requireCouplePage(weddingId);
    const guests = await loadCoupleReplies(service, weddingId);
    const deadline = settings.rsvp_deadline;

    return (
        <CoupleGuestsView
            guests={guests}
            weddingId={weddingId}
            slug={slug ?? "wedding"}
            rsvpDeadline={deadline}
            rsvpClosed={deadline !== null && deadline < todayUtc()}
            canSendLinks={settings.enable_find_seat && getWeddingEntitlements(plan, addons).personalGuestLinks}
        />
    );
}
