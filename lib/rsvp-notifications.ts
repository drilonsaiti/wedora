import "server-only";

import { createHash } from "node:crypto";

import { deliverEmail, getWeddingNotificationEmails, rsvpDigestEmail, rsvpNotificationEmail } from "@/lib/email";
import type { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type Service = ReturnType<typeof createServiceClient>;
type Change = Database["public"]["Functions"]["claim_rsvp_notifications"]["Returns"][number];

const WEDDINGS_PER_RUN = 20;
const CLAIM_SECONDS = 10 * 60;

async function notifyWedding(service: Service, weddingId: string, changes: Change[]) {
    // A guest who changed their mind meanwhile is listed once, with the latest answer.
    const replies = changes.filter((change) => change.is_current)
        .map((change) => ({ guestName: change.guest_name, status: change.status, partySize: change.party_size }));

    const { data: wedding, error } = await service.from("weddings")
        .select("groom_name, bride_name, groom_email, bride_email, wedding_settings(notification_locale)")
        .eq("id", weddingId).maybeSingle();

    let delivered = false;
    if (!error) {
        const recipients = wedding ? getWeddingNotificationEmails(wedding) : [];
        if (!replies.length || !recipients.length || !process.env.RESEND_API_KEY) {
            delivered = true; // Nothing to say or nobody to tell: do not retry forever.
        } else {
            const weddingName = [wedding?.groom_name, wedding?.bride_name].filter(Boolean).join(" & ");
            const locale = wedding?.wedding_settings?.notification_locale;
            const message = replies.length === 1
                ? rsvpNotificationEmail({ weddingName, locale, ...replies[0] })
                : rsvpDigestEmail({ weddingName, locale, replies });
            // The same set of replies always has the same key, so a retry cannot send it twice.
            const key = createHash("sha256").update(changes.map((change) => change.change_id).sort().join()).digest("hex");
            delivered = await deliverEmail({ to: recipients, ...message }, `rsvp/${key.slice(0, 40)}`);
        }
    }

    const { error: finishError } = await service.rpc("finish_rsvp_notifications", {
        p_change_ids: changes.map((change) => change.change_id), p_delivered: delivered,
    });
    if (finishError) console.error("Unable to advance RSVP notifications", finishError.code);
}

/** Sends one email per wedding with everything that is waiting. Run by the minute worker. */
export async function drainRsvpNotifications(service: Service) {
    const { data, error } = await service.rpc("claim_rsvp_notifications", {
        p_weddings: WEDDINGS_PER_RUN, p_claim_seconds: CLAIM_SECONDS,
    });
    if (error) throw new Error("Unable to read RSVP notification queue");

    const byWedding = new Map<string, Change[]>();
    for (const change of data ?? []) {
        byWedding.set(change.wedding_id, [...(byWedding.get(change.wedding_id) ?? []), change]);
    }
    for (const [weddingId, changes] of byWedding) await notifyWedding(service, weddingId, changes);
}
