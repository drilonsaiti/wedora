import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";
import type { CoupleGuest, CoupleReply, GuestWithTable, Table, VenueElement } from "@/types/seating";

type Service = ReturnType<typeof createServiceClient>;

/*
 * Seating data for the staff and couple pages. These functions use the
 * service role and check nothing themselves: authorize the visitor for this
 * exact wedding first.
 *
 * Nothing here is cached. Staff must see their own edit at once, and a
 * cached guest list would outlive the wedding it belongs to. Only the public
 * floor plan, which holds no guest data, is cached (lib/public-seating.ts).
 */
const PAGE_SIZE = 1000;

/*
 * The Data API returns at most 1,000 rows per request and says nothing about
 * the rest, so large guest lists are read page by page. Continuing after the
 * last id keeps pages stable while guests are being added.
 */
async function loadAllGuests<Row extends { id: string; created_at: string }>(
    page: (after: string) => PromiseLike<{ data: Row[] | null; error: unknown; count: number | null }>,
): Promise<Row[]> {
    const rows: Row[] = [];
    let total = 0;
    do {
        const { data, error, count } = await page(rows.at(-1)?.id ?? "00000000-0000-0000-0000-000000000000");
        if (error || !data) throw new Error("Unable to load guests");
        // Each page counts what is left after its starting point, itself included.
        total = rows.length + (count ?? data.length);
        rows.push(...data);
        if (!data.length) break;
    } while (rows.length < total);

    return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function loadGuests(service: Service, weddingId: string): Promise<GuestWithTable[]> {
    return loadAllGuests((after) => service.from("guests")
        .select(`
            id, first_name, last_name, initials, table_id, seat_id, created_at, guest_token,
            rsvp_status, rsvp_party_size, rsvp_note, rsvp_responded_at, rsvp_version,
            tables(id, number, shape, label), table_seats(seat_index)
        `, { count: "exact" })
        .eq("wedding_id", weddingId).gt("id", after).order("id").limit(PAGE_SIZE));
}

/** What the couple's read-only view shows: no notes, no private links. */
export function loadCoupleGuests(service: Service, weddingId: string): Promise<CoupleGuest[]> {
    return loadAllGuests((after) => service.from("guests")
        .select("id, first_name, last_name, initials, table_id, created_at, tables(number)", { count: "exact" })
        .eq("wedding_id", weddingId).gt("id", after).order("id").limit(PAGE_SIZE));
}

/** The couple's guest list with replies and notes. Private links stay on the server. */
export async function loadCoupleReplies(service: Service, weddingId: string): Promise<CoupleReply[]> {
    const guests = await loadAllGuests<CoupleReply>((after) => service.from("guests")
        .select("id, first_name, last_name, created_at, rsvp_status, rsvp_party_size, rsvp_note, tables(number)", { count: "exact" })
        .eq("wedding_id", weddingId).gt("id", after).order("id").limit(PAGE_SIZE));
    return guests.sort((a, b) =>
        a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name));
}

export async function loadTables(service: Service, weddingId: string) {
    const { data, error } = await service.from("tables").select("*, table_seats(*)")
        .eq("wedding_id", weddingId).order("number");
    if (error || !data) throw new Error("Unable to load tables");
    return data as Table[];
}

export async function loadVenueElements(service: Service, weddingId: string) {
    const { data, error } = await service.from("venue_elements")
        .select("id, type, label, icon, shape, color, pos_x, pos_y, width, height")
        .eq("wedding_id", weddingId).order("created_at");
    if (error || !data) throw new Error("Unable to load the venue layout");
    return data as VenueElement[];
}
