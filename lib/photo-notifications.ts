import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";
import { deliverEmail, getWeddingNotificationEmails, photoUploadDigestEmail } from "@/lib/email";

type Service = ReturnType<typeof createServiceClient>;

/*
 * Photo-upload emails are batched: the first upload schedules a digest
 * this far ahead, and every upload until then joins it. After a digest is
 * sent, uploads that keep arriving wait at least this long for the next.
 */
export const PHOTO_DIGEST_DELAY_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 6;
const CLAIM_SECONDS = 10 * 60;

/** Records one upload for the wedding's next digest. Never throws. */
export async function queuePhotoUploadNotification(service: Service, weddingId: string, guestName: string | null) {
    const { error } = await service.rpc("enqueue_photo_upload_notification", {
        p_wedding_id: weddingId,
        p_guest_name: guestName,
        p_delay_seconds: PHOTO_DIGEST_DELAY_SECONDS,
    });
    if (error) console.error("Unable to queue photo upload notification", error.code);
}

/** Sends due digests. Run by the minute worker. */
export async function drainPhotoUploadNotifications(service: Service) {
    const { data, error } = await service.from("photo_upload_notifications").select("*")
        .lte("notify_at", new Date().toISOString()).order("notify_at").limit(10);
    if (error) throw new Error("Unable to read photo notification queue");

    for (const pending of data ?? []) {
        // Claim the row first so an overlapping worker run cannot send the same digest.
        const { data: claimed } = await service.from("photo_upload_notifications")
            .update({ notify_at: new Date(Date.now() + CLAIM_SECONDS * 1000).toISOString() })
            .eq("wedding_id", pending.wedding_id).eq("updated_at", pending.updated_at).eq("attempts", pending.attempts)
            .select("wedding_id").maybeSingle();
        if (!claimed) continue;

        const [wedding, settings] = await Promise.all([
            service.from("weddings").select("groom_name, bride_name, groom_email, bride_email")
                .eq("id", pending.wedding_id).maybeSingle(),
            service.from("wedding_settings").select("notification_locale")
                .eq("wedding_id", pending.wedding_id).maybeSingle(),
        ]);

        let delivered = false;
        if (!wedding.error && !settings.error) {
            const recipients = wedding.data ? getWeddingNotificationEmails(wedding.data) : [];
            if (!recipients.length || !process.env.RESEND_API_KEY) {
                delivered = true; // Nobody to tell: drop the digest rather than retry forever.
            } else {
                const details = photoUploadDigestEmail({
                    weddingName: [wedding.data?.groom_name, wedding.data?.bride_name].filter(Boolean).join(" & "),
                    count: pending.pending_count,
                    latestGuestName: pending.latest_guest_name,
                    locale: settings.data?.notification_locale,
                });
                delivered = await deliverEmail({ to: recipients, ...details },
                    `photos/${pending.wedding_id}/${pending.updated_at}`);
            }
        }

        if (delivered) {
            const { error: completeError } = await service.rpc("complete_photo_upload_notification", {
                p_wedding_id: pending.wedding_id,
                p_delivered: pending.pending_count,
                p_delay_seconds: PHOTO_DIGEST_DELAY_SECONDS,
            });
            if (completeError) console.error("Unable to complete photo notification", completeError.code);
            continue;
        }

        const attempts = pending.attempts + 1;
        if (attempts >= MAX_ATTEMPTS) {
            await service.from("photo_upload_notifications").delete().eq("wedding_id", pending.wedding_id);
            continue;
        }
        const { error: retryError } = await service.from("photo_upload_notifications")
            .update({ attempts, notify_at: new Date(Date.now() + 60_000 * 2 ** attempts).toISOString() })
            .eq("wedding_id", pending.wedding_id);
        if (retryError) console.error("Unable to reschedule photo notification", retryError.code);
    }
}
