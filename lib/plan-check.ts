import { addDays, daysBetween, todayUtc } from "@/lib/event-details";
import { getWeddingEntitlements, isPlanId, PLAN_IDS, type PlanId } from "@/lib/plans";
import type { Database } from "@/types/database";

export type PlanUsage = Omit<Database["public"]["Functions"]["wedding_plan_usage"]["Returns"][number], "wedding_id">;
export type UsedFeature = "photos" | "gallery" | "seating" | "personalLinks" | "api" | "guests";

/** What a wedding uses although its plan does not include it: a sign that the plan is wrong. */
export function usedBeyondPlan(plan: string | null, addons: string[] | null, usage: PlanUsage): UsedFeature[] {
    const included = getWeddingEntitlements(plan, addons);
    const checks: [UsedFeature, boolean][] = [
        ["photos", usage.photos && !included.photoUpload],
        ["gallery", usage.gallery && !included.publicGallery],
        ["seating", usage.seating && !included.tableArrangement],
        ["personalLinks", usage.personal_links && !included.personalGuestLinks],
        ["api", usage.api && !included.rsvpApiAccess],
        ["guests", included.guestLimit !== null && usage.guests > included.guestLimit],
    ];
    return checks.filter(([, beyond]) => beyond).map(([feature]) => feature);
}

/** The API is sold as an add-on only, so an active key proves that it was bought. */
export const addonsInUse = (addons: string[] | null, hasApiKey: boolean) =>
    [...new Set([...(addons ?? []), ...(hasApiKey ? ["rsvpApiAccess"] : [])])];

/** The smallest plan, never below the current one, that includes everything the wedding uses. */
export function suggestPlan(plan: string | null, addons: string[] | null, usage: PlanUsage): PlanId {
    const current = isPlanId(plan) ? plan : "basic";
    return PLAN_IDS.slice(PLAN_IDS.indexOf(current))
        .find((id) => usedBeyondPlan(id, addonsInUse(addons, usage.api), usage).length === 0) ?? "unlimited";
}

const DEFAULT_DAYS = 90;
const NOTICE_DAYS = 14;
const MAX_DAYS = 3650;

/*
 * How long an album is kept after its plan or wedding date was changed.
 *
 * Albums are deleted at night, for good. A change that would end the storage
 * right away therefore leaves two weeks, enough for the couple to get both
 * warning emails and for a mistake to be noticed. It never keeps an album
 * longer than it would have been kept without the change.
 */
export function retentionAfterChange({ storageDays, weddingDate, before, today = todayUtc() }: {
    storageDays: number;
    weddingDate: string | null;
    before: { weddingDate: string | null; days: number | null };
    today?: string;
}): number {
    if (!weddingDate || !before.weddingDate) return storageDays;

    const planned = addDays(weddingDate, storageDays);
    const previous = addDays(before.weddingDate, before.days ?? DEFAULT_DAYS);
    const notice = addDays(today, NOTICE_DAYS);
    if (planned >= notice || planned >= previous) return storageDays;

    const end = previous < notice ? previous : notice;
    return Math.min(MAX_DAYS, Math.max(1, daysBetween(weddingDate, end)));
}

/** The night in which the album is deleted. */
export const albumEndsOn = (weddingDate: string, days: number | null) => addDays(weddingDate, days ?? DEFAULT_DAYS);
