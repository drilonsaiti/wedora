import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";
import type { Database, Guest } from "@/types/database";
import { RsvpApiError } from "@/lib/rsvp-auth";

type RsvpGuest = Pick<Guest, "id" | "first_name" | "last_name" | "rsvp_status" | "rsvp_party_size" |
    "rsvp_note" | "rsvp_responded_at" | "rsvp_version">;
type Service = ReturnType<typeof createServiceClient>;

export const rsvpGuestFields = "id, first_name, last_name, rsvp_status, rsvp_party_size, rsvp_note, rsvp_responded_at, rsvp_version";

export function serializeGuest(guest: RsvpGuest) {
    return {
        id: guest.id, firstName: guest.first_name, lastName: guest.last_name,
        rsvpStatus: guest.rsvp_status, rsvpPartySize: guest.rsvp_party_size,
        rsvpNote: guest.rsvp_note, rsvpRespondedAt: guest.rsvp_responded_at, version: guest.rsvp_version,
    };
}

export async function resolveRsvpGuest(
    service: Service, weddingId: string, input: { guestId?: string; firstName?: string; lastName?: string },
) {
    let id = input.guestId;
    if (!id) {
        const { data, error } = await service.rpc("lookup_wedding_guest_ids", {
            p_wedding_id: weddingId,
            p_name: `${input.firstName} ${input.lastName}`,
            p_public: false,
        });
        if (error) throw new RsvpApiError(500, "GUEST_LOOKUP_FAILED", "Unable to load guest");
        if (data && data.length > 1) throw new RsvpApiError(409, "AMBIGUOUS_GUEST", "Multiple guests match. Use a guest ID.");
        id = data?.[0]?.id;
    }
    if (!id) throw new RsvpApiError(404, "GUEST_NOT_FOUND", "Guest not found");
    const { data, error } = await service.from("guests").select(rsvpGuestFields)
        .eq("id", id).eq("wedding_id", weddingId).maybeSingle();
    if (error) throw new RsvpApiError(500, "GUEST_LOOKUP_FAILED", "Unable to load guest");
    if (!data) throw new RsvpApiError(404, "GUEST_NOT_FOUND", "Guest not found");
    return data;
}

export async function recordRsvp(
    service: Service, args: Database["public"]["Functions"]["record_guest_rsvp"]["Args"],
) {
    const { data, error } = await service.rpc("record_guest_rsvp", args).single();
    if (error?.code === "40001") throw new RsvpApiError(409, "RSVP_CONFLICT", "The RSVP changed. Refresh and try again.");
    if (error?.code === "WD001") throw new RsvpApiError(409, "RSVP_CLOSED", "The deadline for replies has passed.");
    if (error?.code === "P0002" || error?.code === "42501") {
        throw new RsvpApiError(404, "GUEST_NOT_FOUND", "Guest not found");
    }
    if (error || !data) throw new RsvpApiError(500, "UPDATE_FAILED", "Unable to update RSVP");
    return data;
}
