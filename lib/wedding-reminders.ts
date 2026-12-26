import "server-only";

import { deliverEmail, getWeddingNotificationEmails, weddingReminderEmail } from "@/lib/email";
import { isEmailLocale } from "@/lib/email-copy";
import { daysUntil, todayUtc } from "@/lib/event-details";
import { siteUrl } from "@/lib/site";
import type { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type Service = ReturnType<typeof createServiceClient>;
type Reminder = Database["public"]["Functions"]["claim_wedding_reminders"]["Returns"][number];

const PER_RUN = 20;
// Daytime in Europe, summer and winter, so nobody's phone rings at night.
const FROM_HOUR_UTC = 7;
const UNTIL_HOUR_UTC = 17;

async function sendReminder(service: Service, { wedding_id, kind, due_on }: Reminder, now: Date): Promise<boolean> {
    const [wedding, totals, photos] = await Promise.all([
        service.from("weddings")
            .select("groom_name, bride_name, groom_email, bride_email, wedding_settings(notification_locale, enable_couple_login)")
            .eq("id", wedding_id).maybeSingle(),
        service.rpc("wedding_rsvp_totals", { p_wedding_id: wedding_id }).single(),
        service.from("photos").select("id", { count: "exact", head: true }).eq("wedding_id", wedding_id),
    ]);
    if (wedding.error || totals.error || photos.error) return false;

    const recipients = wedding.data ? getWeddingNotificationEmails(wedding.data) : [];
    if (!wedding.data || !recipients.length) return true; // Nobody to tell: do not try again.

    const settings = wedding.data.wedding_settings;
    const locale = isEmailLocale(settings?.notification_locale) ? settings.notification_locale : "en";
    const page = kind.startsWith("album") ? "photos" : "guests";
    const message = weddingReminderEmail({
        kind, locale, date: due_on, days: daysUntil(due_on, now),
        weddingName: [wedding.data.groom_name, wedding.data.bride_name].filter(Boolean).join(" & "),
        totals: totals.data, photos: photos.count ?? 0,
        link: settings?.enable_couple_login ? `${siteUrl()}/${locale}/couple/weddings/${wedding_id}/${page}` : null,
    });
    return deliverEmail({ to: recipients, ...message }, `reminder/${wedding_id}/${kind}/${due_on}`);
}

/** Emails couples about open replies, their final numbers and an album that is about to be deleted. */
export async function drainWeddingReminders(service: Service, now = new Date()) {
    const hour = now.getUTCHours();
    // Without email nothing is marked as sent, so reminders start working once it is set up.
    if (!process.env.RESEND_API_KEY || hour < FROM_HOUR_UTC || hour >= UNTIL_HOUR_UTC) return;

    const { data, error } = await service.rpc("claim_wedding_reminders", { p_today: todayUtc(now), p_limit: PER_RUN });
    if (error) throw new Error("Unable to read due reminders");

    for (const reminder of data ?? []) {
        if (!await sendReminder(service, reminder, now)) continue; // Claimed again after its waiting time.
        const { error: finishError } = await service.from("wedding_reminders").update({ sent_at: new Date().toISOString() })
            .eq("wedding_id", reminder.wedding_id).eq("kind", reminder.kind).eq("due_on", reminder.due_on);
        if (finishError) console.error("Unable to record a sent reminder", finishError.code);
    }
}
