import { getTranslations } from "next-intl/server";

import type { PlanQuestion } from "@/components/admin/plan-check";
import { WeddingsPageClient } from "@/components/admin/weddings-page-client";
import { formatDay } from "@/lib/dates";
import { logFailure } from "@/lib/log";
import { requireOperatorPage } from "@/lib/operator-page";
import { addonsInUse, albumEndsOn, retentionAfterChange, suggestPlan, usedBeyondPlan } from "@/lib/plan-check";
import { getWeddingEntitlements, isPlanId, PLAN_IDS } from "@/lib/plans";

export const dynamic = "force-dynamic";

export default async function AdminWeddingsListPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    const { user, service } = await requireOperatorPage(locale);

    /*
     * Everything the quick-edit form on this page shows. Its Wedding type
     * lists the fields as required: one missing here does not compile.
     */
    const [{ data: weddings, error }, usage, t] = await Promise.all([
        service.from("weddings")
            .select(`
                id, groom_name, bride_name, groom_email, bride_email, slug, wedding_date, created_at, plan, addons,
                wedding_settings(
                    theme_hue, enable_find_seat, enable_photo_upload, auto_approve_uploads, notification_locale,
                    venue_name, venue_address, event_time, program, rsvp_deadline, enable_reminders, photo_retention_days
                )
            `)
            .order("created_at", { ascending: false }),
        service.rpc("wedding_plan_usage"),
        getTranslations({ locale, namespace: "weddings.planCheck" }),
    ]);
    if (error) throw new Error("Unable to load weddings");
    // Only a hint: the list works without it.
    if (usage.error) logFailure("Unable to compare plans with their use", usage.error);

    const usageOf = new Map(usage.data?.map((row) => [row.wedding_id, row]));
    const list = new Intl.ListFormat(locale, { type: "conjunction" });
    const questions = weddings.flatMap((wedding): PlanQuestion[] => {
        const used = usageOf.get(wedding.id);
        const beyond = used ? usedBeyondPlan(wedding.plan, wedding.addons, used) : [];
        if (!used || !beyond.length) return [];

        const date = wedding.wedding_date;
        const days = wedding.wedding_settings?.photo_retention_days ?? null;
        const addons = addonsInUse(wedding.addons, used.api);
        return [{
            id: wedding.id,
            name: [wedding.groom_name, wedding.bride_name].filter(Boolean).join(" & ") || (wedding.slug ?? ""),
            date: date && formatDay(locale, date),
            uses: list.format(beyond.map((feature) => t(`uses.${feature}`, { count: used.guests }))),
            plan: isPlanId(wedding.plan) ? wedding.plan : "basic",
            suggested: suggestPlan(wedding.plan, wedding.addons, used),
            // Shown for the selected plan, so nobody shortens an album without seeing it.
            photosUntil: used.photos && date
                ? Object.fromEntries(PLAN_IDS.map((plan) => [plan, formatDay(locale, albumEndsOn(date, retentionAfterChange({
                    storageDays: getWeddingEntitlements(plan, addons).storageDays,
                    weddingDate: date, before: { weddingDate: date, days },
                })))])) as PlanQuestion["photosUntil"]
                : null,
        }];
    });

    return <WeddingsPageClient weddings={weddings} planQuestions={questions} adminEmail={user.email ?? ""} />;
}
