"use server";

import { z } from "zod";

import { isCoupleOf } from "@/lib/couple-access";
import { logFailure } from "@/lib/log";
import { getSession } from "@/lib/operator";
import { getWeddingEntitlements } from "@/lib/plans";
import { refreshPublicWedding } from "@/lib/wedding-cache";
import { eventDetailsSchema, type EventDetailsInput } from "@/schemas";

/*
 * The private reply link of one guest, so the couple can send it themselves.
 * Loaded one at a time when it is needed instead of with the whole list:
 * whoever has a link can answer for that guest.
 */
export async function getGuestReplyLinkAction(weddingId: string, guestId: string): Promise<string | null> {
    if (!z.object({ weddingId: z.string().uuid(), guestId: z.string().uuid() }).safeParse({ weddingId, guestId }).success) {
        return null;
    }
    const session = await getSession();
    if (!session) return null;

    const { data: wedding } = await session.service.from("weddings")
        .select("slug, plan, addons, groom_email, bride_email, wedding_settings(enable_couple_login, enable_find_seat)")
        .eq("id", weddingId).maybeSingle();
    if (!wedding || !isCoupleOf(session.user, weddingId, wedding)) return null;
    if (!wedding.wedding_settings?.enable_find_seat ||
        !getWeddingEntitlements(wedding.plan, wedding.addons).personalGuestLinks) return null;

    const { data: guest } = await session.service.from("guests").select("guest_token")
        .eq("wedding_id", weddingId).eq("id", guestId).maybeSingle();
    return guest ? `/${wedding.slug}/g/${guest.guest_token}` : null;
}

/** Place, time, programme and reply deadline, changed by the couple themselves. Takes only the changed fields. */
export async function saveEventDetailsAction(weddingId: string, input: EventDetailsInput): Promise<{ success: boolean }> {
    if (!z.string().uuid().safeParse(weddingId).success) return { success: false };
    const session = await getSession();
    if (!session) return { success: false };

    const { data: wedding } = await session.service.from("weddings")
        .select("slug, wedding_date, groom_email, bride_email, wedding_settings(enable_couple_login)")
        .eq("id", weddingId).maybeSingle();
    if (!wedding || !isCoupleOf(session.user, weddingId, wedding)) return { success: false };

    const parsed = eventDetailsSchema(wedding.wedding_date).safeParse(input);
    if (!parsed.success) return { success: false };
    // An empty field clears the stored value; a field that was not sent stays as it is.
    const changes: Partial<Record<keyof EventDetailsInput, string | null>> = {};
    for (const key of ["venue_name", "venue_address", "event_time", "program", "rsvp_deadline"] as const) {
        const value = parsed.data[key];
        if (value !== undefined) changes[key] = value || null;
    }
    if (!Object.keys(changes).length) return { success: true };

    const { error } = await session.service.from("wedding_settings").update(changes).eq("wedding_id", weddingId);
    if (error) {
        logFailure("Unable to save event details", error);
        return { success: false };
    }
    refreshPublicWedding(wedding.slug);
    return { success: true };
}
