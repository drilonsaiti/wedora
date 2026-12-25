import "server-only";

import { unstable_cache } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { getWeddingEntitlements } from "@/lib/plans";
import type { Table, VenueElement } from "@/types/seating";
import { z } from "zod";

const publicSeatFields = `
    id, first_name, last_name, initials, table_id, seat_id,
    tables(id, number, shape, label), table_seats(seat_index)
`;

async function loadPublicSeatingLayout(weddingId: string) {
    const service = createServiceClient();
    const [tables, venue] = await Promise.all([
        service.from("tables")
            .select("id, number, seats, pos_x, pos_y, label, created_at, shape, width, height, table_seats(*)")
            .eq("wedding_id", weddingId).order("number"),
        service.from("venue_elements")
            .select("id, type, label, icon, shape, color, pos_x, pos_y, width, height")
            .eq("wedding_id", weddingId),
    ]);
    // Never cache a failed read as an empty floor plan.
    if (tables.error || venue.error) throw new Error("Unable to load seating layout");
    return { tables: (tables.data ?? []) as Table[], venueElements: (venue.data ?? []) as VenueElement[] };
}

export const floorPlanTag = (weddingId: string) => `floor-plan-${weddingId}`;

/*
 * The floor plan is the same for every guest of a wedding, so one cached
 * copy serves every lookup. It holds tables and venue elements only, never
 * guests. Changing the plan or erasing the wedding expires the tag.
 */
export async function getPublicSeatingLayout(weddingId: string) {
    return unstable_cache(loadPublicSeatingLayout, ["public-seating-layout", weddingId], {
        tags: [floorPlanTag(weddingId)],
        revalidate: 300,
    })(weddingId);
}

export async function lookupPublicSeat(weddingId: string, fullName: string) {
    const service = createServiceClient();
    const { data: match, error } = await service.rpc("lookup_wedding_guest_ids", {
        p_wedding_id: weddingId,
        p_name: fullName,
        p_public: true,
    });
    if (error || match?.length !== 1) return null;

    const { data } = await service.from("guests")
        .select(publicSeatFields)
        .eq("wedding_id", weddingId)
        .eq("id", match[0].id)
        .maybeSingle();
    if (!data) return null;

    return {
        guest: data,
        ...await getPublicSeatingLayout(weddingId),
    };
}

export async function getGuestByToken(weddingSlug: string, token: string) {
    if (!z.string().uuid().safeParse(token).success) return null;

    const service = createServiceClient();
    const { data: wedding } = await service.from("weddings")
        .select("id, plan, addons, wedding_settings(enable_find_seat)")
        .eq("slug", weddingSlug)
        .maybeSingle();
    if (!wedding) return null;
    const settings = Array.isArray(wedding.wedding_settings)
        ? wedding.wedding_settings[0]
        : wedding.wedding_settings;
    if (!settings?.enable_find_seat ||
        !getWeddingEntitlements(wedding.plan, wedding.addons).personalGuestLinks) return null;

    const { data: guest } = await service.from("guests")
        .select(`${publicSeatFields}, rsvp_status, rsvp_party_size, rsvp_note, rsvp_responded_at, rsvp_version`)
        .eq("wedding_id", wedding.id)
        .eq("guest_token", token)
        .maybeSingle();
    return guest ? { weddingId: wedding.id, guest } : null;
}

