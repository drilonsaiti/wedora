import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";
import { deliverEmail, getWeddingNotificationEmails, rsvpNotificationEmail } from "@/lib/email";

export async function drainRsvpNotifications(service: ReturnType<typeof createServiceClient>) {
    const { data, error } = await service.from("rsvp_changes").select("*")
        .lte("notify_at", new Date().toISOString()).order("notify_at").limit(10);
    if (error) throw new Error("Unable to read RSVP notification queue");

    for (const pending of data ?? []) {
        let delivered = false;
        const [guest, wedding, settings] = await Promise.all([
            service.from("guests").select("first_name, last_name, rsvp_version")
                .eq("id", pending.guest_id).eq("wedding_id", pending.wedding_id).maybeSingle(),
            service.from("weddings").select("groom_name, bride_name, groom_email, bride_email")
                .eq("id", pending.wedding_id).maybeSingle(),
            service.from("wedding_settings").select("notification_locale")
                .eq("wedding_id", pending.wedding_id).maybeSingle(),
        ]);
        if (!guest.error && !wedding.error && !settings.error) {
            const recipients = wedding.data ? getWeddingNotificationEmails(wedding.data) : [];
            if (!guest.data || !recipients.length || pending.version !== guest.data.rsvp_version || !process.env.RESEND_API_KEY) {
                delivered = true;
            } else {
                const details = rsvpNotificationEmail({
                    weddingName: [wedding.data?.groom_name, wedding.data?.bride_name].filter(Boolean).join(" & "),
                    guestName: `${guest.data.first_name} ${guest.data.last_name}`,
                    status: pending.status,
                    partySize: pending.party_size,
                    locale: settings.data?.notification_locale,
                });
                delivered = await deliverEmail({ to: recipients, ...details }, `rsvp/${pending.id}`);
            }
        }

        const attempts = pending.notification_attempts + 1;
        const retry = new Date(Date.now() + 60_000 * 2 ** attempts).toISOString();
        const { error } = await service.from("rsvp_changes")
            .update({ notification_attempts: attempts, notify_at: delivered || attempts >= 6 ? null : retry })
            .eq("id", pending.id).eq("notification_attempts", pending.notification_attempts);
        if (error) console.error("Unable to advance RSVP notification", error.code);
    }
}
