"use server";

import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { redirect } from "next/navigation";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { generateSeatPositions } from "@/lib/seat-generator";
import {
    bucketRsvpResponsesByDay,
    type RsvpResponseRow,
    type RsvpTrendPoint,
} from "@/lib/rsvp-trend";
import { getWeddingEntitlements } from "@/lib/plans";
import { hasCoupleAccess } from "@/lib/couple-access";
import { z } from "zod";
import type { Json } from "@/types/database";
import { guestSchema, type SeatSides, tableSchema } from "@/schemas";
import type { Table, VenueElement } from "@/types/seating";

async function requireActor() {
    const authClient = await createClient();

    const {
        data: { user },
    } = await authClient.auth.getUser();

    if (!user) {
        redirect("/admin/login");
    }

    /*
     * Check global-admin status after authentication.
     * We use the service client here so this lookup
     * does not depend on RLS on the admins table.
     */
    const serviceClient = createServiceClient();

    const { data: admin, error: adminError } = await serviceClient
        .from("admins")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();

    if (adminError) {
        console.error("Admin check failed:", adminError);

        throw new Error("Failed to verify access");
    }

    return {
        user,
        role: admin ? ("admin" as const) : ("owner" as const),
    };
}

/*
 * ============================================
 * WEDDING ACCESS
 * ============================================
 *
 * Admin:
 *   may access every wedding.
 *
 * Owner:
 *   may access only a wedding whose
 *   owner_user_id equals the current auth user.
 *
 * The service client is returned only after
 * the exact wedding has been authorized.
 */
async function requireWeddingAccess(
    weddingId: string,
    actor?: Awaited<ReturnType<typeof requireActor>>,
) {
    const access = actor ?? (await requireActor());

    const { user, role } = access;

    const supabase = createServiceClient();

    let query = supabase
        .from("weddings")
        .select("id, owner_user_id")
        .eq("id", weddingId);

    if (role === "owner") {
        query = query.eq("owner_user_id", user.id);
    }

    const { data: wedding, error } = await query.maybeSingle();

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    if (!wedding) {
        if (role === "owner") {
            redirect("/admin/unauthorized");
        }

        throw new Error("Wedding not found");
    }

    return {
        user,
        role,
        supabase,
        weddingId: wedding.id,
    };
}

async function requireWeddingReadAccess(weddingId: string) {
    const authClient = await createClient();
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) throw new Error("Unauthorized");

    const service = createServiceClient();
    if (await hasCoupleAccess(service, user, weddingId)) return;
    await requireWeddingAccess(weddingId);
}

async function requireGuestAccess(guestId: string) {
    const actor = await requireActor();

    const lookupClient = createServiceClient();

    const { data, error } = await lookupClient
        .from("guests")
        .select("wedding_id")
        .eq("id", guestId)
        .maybeSingle();

    if (error || !data) {
        throw new Error("Guest not found");
    }

    return requireWeddingAccess(data.wedding_id, actor);
}

async function requireTableAccess(tableId: string) {
    const actor = await requireActor();

    const lookupClient = createServiceClient();

    const { data, error } = await lookupClient
        .from("tables")
        .select("wedding_id")
        .eq("id", tableId)
        .maybeSingle();

    if (error || !data) {
        throw new Error("Table not found");
    }

    return requireWeddingAccess(data.wedding_id, actor);
}

async function requireVenueElementAccess(elementId: string) {
    const actor = await requireActor();

    const lookupClient = createServiceClient();

    const { data, error } = await lookupClient
        .from("venue_elements")
        .select("wedding_id")
        .eq("id", elementId)
        .maybeSingle();

    if (error || !data) {
        throw new Error("Venue element not found");
    }

    return requireWeddingAccess(data.wedding_id, actor);
}

/*
 * Destination validation helper.
 * Called only with an already-authorized
 * service client.
 */
async function getTableWeddingId(
    supabase: ReturnType<typeof createServiceClient>,
    tableId: string,
) {
    const { data, error } = await supabase
        .from("tables")
        .select("wedding_id")
        .eq("id", tableId)
        .maybeSingle();

    if (error || !data) {
        throw new Error("Table not found");
    }

    return data.wedding_id;
}

/*
 * ============================================
 * CACHE INVALIDATION
 * ============================================
 */
function revalidateSeating(weddingId: string) {
    revalidateTag(`guests-${weddingId}`, "max");

    revalidateTag(`tables-${weddingId}`, "max");

    revalidateTag(`venue-elements-${weddingId}`, "max");

    /*
     * Physical App Router pattern.
     * Route groups do not appear here.
     */
    revalidatePath("/[locale]/admin/weddings/[weddingId]", "page");
}

/*
 * ============================================
 * GUESTS
 * ============================================
 */

export async function getGuests(weddingId: string) {
    /*
     * Admin, owner and the couple assigned to this
     * exact wedding may read the guest list.
     */
    await requireWeddingReadAccess(weddingId);

    return unstable_cache(
        async (wId: string) => {
            /*
             * Safe to use service role here because
             * access to THIS wedding was verified
             * before entering the cached query.
             */
            const supabase = createServiceClient();

            const { data: wedding, error: weddingError } = await supabase
                .from("weddings")
                .select("id")
                .eq("id", wId)
                .maybeSingle();

            if (weddingError || !wedding) {
                throw new Error("Wedding not found");
            }

            const { data, error } = await supabase
                .from("guests")
                .select(
                    `
                        *,
                        tables (
                            id,
                            number,
                            shape,
                            label
                        ),
                        table_seats (
                            id,
                            seat_index
                        )
                    `,
                )
                .eq("wedding_id", wId)
                .order("created_at", {
                    ascending: false,
                });

            if (error) {
                throw new Error("Unable to complete seating request");
            }

            return data;
        },
        ["wedding-guests", weddingId],
        {
            tags: [`guests-${weddingId}`],
        },
    )(weddingId);
}

/*
 * Fetches a wedding's plan/addons and resolves them to full entitlements
 * (lib/plans.ts). Used to gate paid-only actions server-side -- never
 * trust a client-passed "my plan includes this" flag.
 */
async function getEntitlementsForWedding(
    supabase: ReturnType<typeof createServiceClient>,
    weddingId: string,
) {
    const { data: wedding, error } = await supabase
        .from("weddings")
        .select("plan, addons")
        .eq("id", weddingId)
        .maybeSingle();

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    return getWeddingEntitlements(wedding?.plan, wedding?.addons);
}

/*
 * Resolves how many more guests this wedding is allowed to add, based on
 * its plan/addons (lib/plans.ts) minus the guests it already has. Used by
 * both addGuest() and bulkImportGuestsAction() so the guest cap set on the
 * pricing page is actually enforced server-side, not just suggested by
 * the UI. `remaining: null` means unlimited.
 */
export async function addGuest(
    weddingId: string,
    formData: {
        first_name: string;
        last_name: string;
        table_id?: string | null;
    },
) {
    const { supabase } = await requireWeddingAccess(weddingId);

    const parsed = guestSchema.safeParse(formData);

    if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues[0]?.message ?? ""}`);
    }

    const { guestLimit } = await getEntitlementsForWedding(supabase, weddingId);
    const { data: inserted, error } = await supabase.rpc("insert_wedding_guests", {
        p_wedding_id: weddingId,
        p_guest_limit: guestLimit,
        p_rows: [parsed.data],
    });
    if (error) throw new Error("Unable to add guest");
    if (!inserted) throw new Error("Guest limit reached for this wedding's plan");

    revalidateSeating(weddingId);
}

/*
 * Maximum number of rows accepted in a single CSV import.
 * Keeps a malicious or accidental giant upload from hammering
 * the database with one request.
 */
const MAX_BULK_IMPORT_ROWS = 500;

export interface BulkImportGuestRow {
    firstName: string;
    lastName: string;
}

export interface BulkImportGuestsResult {
    imported: number;
    skipped: number;
    errors: string[];
}

/*
 * Bulk-creates guests for a wedding from parsed CSV rows.
 *
 * Uses the exact same authorization as addGuest() above
 * (requireWeddingAccess), since this is just a batched version
 * of the same single-guest insert.
 */
export async function bulkImportGuestsAction(
    weddingId: string,
    guests: BulkImportGuestRow[],
): Promise<BulkImportGuestsResult> {
    const { supabase } = await requireWeddingAccess(weddingId);

    if (!Array.isArray(guests)) {
        throw new Error("Invalid input");
    }

    if (guests.length > MAX_BULK_IMPORT_ROWS) {
        throw new Error(
            `Cannot import more than ${MAX_BULK_IMPORT_ROWS} guests at once`,
        );
    }

    const errors: string[] = [];
    const rowsToInsert: { first_name: string; last_name: string }[] = [];

    let skipped = 0;

    guests.forEach((row, index) => {
        const firstName = (row?.firstName ?? "").toString().trim();

        const lastName = (row?.lastName ?? "").toString().trim();

        /*
         * Skip fully-empty rows silently -- these are
         * common in exported/edited CSVs (trailing blank
         * lines) and are not worth surfacing as errors.
         */
        if (!firstName && !lastName) {
            skipped++;
            return;
        }

        const parsed = guestSchema.safeParse({
            first_name: firstName,
            last_name: lastName,
            table_id: null,
        });

        if (!parsed.success) {
            skipped++;

            errors.push(
                `Row ${index + 1}: ${parsed.error.issues[0]?.message ?? "invalid data"}`,
            );
            return;
        }

        rowsToInsert.push({ first_name: parsed.data.first_name, last_name: parsed.data.last_name });
    });

    if (rowsToInsert.length === 0) {
        return {
            imported: 0,
            skipped,
            errors,
        };
    }

    const { guestLimit } = await getEntitlementsForWedding(supabase, weddingId);
    const { data: imported, error } = await supabase.rpc("insert_wedding_guests", {
        p_wedding_id: weddingId,
        p_guest_limit: guestLimit,
        p_rows: rowsToInsert,
    });
    if (error || imported === null) throw new Error("Unable to import guests");

    const overflow = rowsToInsert.length - imported;
    if (overflow) errors.push(overflow + " guests skipped: the wedding has reached its guest limit");
    if (imported) revalidateSeating(weddingId);
    return { imported, skipped: skipped + overflow, errors };
}

export async function updateGuest(
    id: string,
    formData: {
        first_name: string;
        last_name: string;
        table_id?: string | null;
    },
) {
    const { supabase, weddingId } = await requireGuestAccess(id);

    const parsed = guestSchema.safeParse(formData);

    if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues[0]?.message ?? ""}`);
    }

    if (parsed.data.table_id) {
        const tableWeddingId = await getTableWeddingId(
            supabase,
            parsed.data.table_id,
        );

        if (tableWeddingId !== weddingId) {
            throw new Error("Table does not belong to this wedding");
        }
    }

    const { error } = await supabase
        .from("guests")
        .update({
            first_name: parsed.data.first_name,

            last_name: parsed.data.last_name,

            ...(parsed.data.table_id === undefined ? {} : { table_id: parsed.data.table_id }),
        })
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateSeating(weddingId);
}

export async function deleteGuest(id: string) {
    const { supabase, weddingId } = await requireGuestAccess(id);

    const { error } = await supabase
        .from("guests")
        .delete()
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateSeating(weddingId);
}

export async function assignGuestToTable(
    guestId: string,
    tableId: string | null,
) {
    const { supabase, weddingId } = await requireGuestAccess(guestId);

    if (tableId) {
        /*
         * Only the assign path needs the entitlement check -- passing
         * tableId=null (unseating a guest) is cleanup, same as
         * deleteTable()/deleteVenueElement(), and stays allowed
         * regardless of plan.
         */
        const entitlements = await getEntitlementsForWedding(supabase, weddingId);
        if (!entitlements.tableArrangement) {
            throw new Error(
                "Table arrangement is not included in this wedding's plan",
            );
        }

        const tableWeddingId = await getTableWeddingId(supabase, tableId);

        if (tableWeddingId !== weddingId) {
            throw new Error("Table does not belong to this wedding");
        }
    }

    const { error } = await supabase
        .from("guests")
        .update({
            table_id: tableId,
            seat_id: null,
        })
        .eq("id", guestId)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateSeating(weddingId);
}

/*
 * ============================================
 * TABLES
 * ============================================
 */

export async function getTables(weddingId: string) {
    await requireWeddingReadAccess(weddingId);

    return unstable_cache(
        async (wId: string) => {
            const supabase = createServiceClient();

            const { data: wedding, error: weddingError } = await supabase
                .from("weddings")
                .select("id")
                .eq("id", wId)
                .maybeSingle();

            if (weddingError || !wedding) {
                throw new Error("Wedding not found");
            }

            const { data, error } = await supabase
                .from("tables")
                .select("*, table_seats(*)")
                .eq("wedding_id", wId)
                .order("number", {
                    ascending: true,
                });

            if (error) {
                throw new Error("Unable to complete seating request");
            }

            return data as Table[];
        },
        ["wedding-tables", weddingId],
        {
            tags: [`tables-${weddingId}`],
        },
    )(weddingId);
}

type TableInput = {
    number: number;
    seats: number;
    label?: string | null;
    shape: Table["shape"];
    seatSides?: SeatSides;
};

const tableDimensions: Record<Table["shape"], { width: number; height: number }> = {
    round: { width: 128, height: 128 },
    square: { width: 140, height: 140 },
    rectangle: { width: 240, height: 100 },
};

async function saveTable(
    supabase: ReturnType<typeof createServiceClient>,
    weddingId: string,
    tableId: string | null,
    input: TableInput,
) {
    const entitlements = await getEntitlementsForWedding(supabase, weddingId);
    if (!entitlements.tableArrangement) throw new Error("Table arrangement is not included in this wedding's plan");
    const { seatSides, ...table } = tableSchema.parse(input);
    const { width, height } = tableDimensions[table.shape];
    const positions = table.shape === "round" ? [] : generateSeatPositions(table.shape, table.seats, width, height, seatSides);
    const { data, error } = await supabase.rpc("save_wedding_table", {
        p_wedding_id: weddingId,
        p_table_id: tableId,
        p_table: { ...table, width, height },
        p_positions: positions.map((position): Json => ({ ...position })),
    }).single();
    if (error || !data) throw new Error(error?.code === "23514" ? "Unseat guests before shrinking this table" : "Unable to save table");
    revalidateSeating(weddingId);
    return data;
}

export async function addTable(input: TableInput & { weddingId: string }) {
    const { supabase, weddingId } = await requireWeddingAccess(input.weddingId);
    return saveTable(supabase, weddingId, null, input);
}

export async function assignGuestToSeat(guestId: string, seatId: string | null, tableId: string | null) {
    const id = z.string().uuid().nullable();
    if (!id.safeParse(seatId).success || !id.safeParse(tableId).success || (seatId && !tableId)) {
        throw new Error("Invalid table or seat");
    }
    if (!seatId) return assignGuestToTable(guestId, tableId);

    const { supabase, weddingId } = await requireGuestAccess(guestId);
    const entitlements = await getEntitlementsForWedding(supabase, weddingId);
    if (!entitlements.tableArrangement) throw new Error("Table arrangement is not included in this wedding's plan");

    const { error } = await supabase.from("guests")
        .update({ table_id: tableId, seat_id: seatId })
        .eq("id", guestId).eq("wedding_id", weddingId);
    if (error) throw new Error(error.code === "23505" ? "This seat is already occupied" : "Unable to assign this seat");
    revalidateSeating(weddingId);
}

export async function updateTable(id: string, input: TableInput) {
    const { supabase, weddingId } = await requireTableAccess(id);
    return saveTable(supabase, weddingId, id, input);
}

export async function deleteTable(id: string) {
    const { supabase, weddingId } = await requireTableAccess(id);

    const { error } = await supabase
        .from("tables")
        .delete()
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateSeating(weddingId);
}

const coordinate = z.number().finite().min(-10_000).max(10_000);

export async function updateTablePosition(
    id: string,
    pos_x: number,
    pos_y: number,
) {
    coordinate.parse(pos_x);
    coordinate.parse(pos_y);
    const { supabase, weddingId } = await requireTableAccess(id);

    /*
     * Dragging a table around the designer canvas is still "using" the
     * table-arrangement feature, same as updateTable() above.
     */
    const entitlements = await getEntitlementsForWedding(supabase, weddingId);
    if (!entitlements.tableArrangement) {
        throw new Error("Table arrangement is not included in this wedding's plan");
    }

    const { error } = await supabase
        .from("tables")
        .update({
            pos_x,
            pos_y,
        })
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateTag(`tables-${weddingId}`, "max");
}

/*
 * ============================================
 * VENUE ELEMENTS
 * ============================================
 */

export async function createVenueElement(input: {
    weddingId: string;
    type: string;
    label: string;
    icon: string;
    shape: "circle" | "square" | "rectangle";
    color: string;
    posX?: number;
    posY?: number;
}) {
    input = z.object({
        weddingId: z.string().uuid(), type: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(80), icon: z.string().trim().min(1).max(40),
        shape: z.enum(["circle", "square", "rectangle"]), color: z.string().trim().min(1).max(80),
        posX: coordinate.optional(), posY: coordinate.optional(),
    }).parse(input);
    const { supabase } = await requireWeddingAccess(input.weddingId);

    const entitlements = await getEntitlementsForWedding(
        supabase,
        input.weddingId,
    );
    if (!entitlements.tableArrangement) {
        throw new Error("Table arrangement is not included in this wedding's plan");
    }

    const dimensions: Record<
        string,
        {
            width: number;
            height: number;
        }
    > = {
        circle: {
            width: 90,
            height: 90,
        },

        square: {
            width: 100,
            height: 100,
        },

        rectangle: {
            width: 160,
            height: 90,
        },
    };

    const { width, height } = dimensions[input.shape];

    const { data, error } = await supabase
        .from("venue_elements")
        .insert({
            wedding_id: input.weddingId,

            type: input.type,

            label: input.label,

            icon: input.icon,

            shape: input.shape,

            color: input.color,

            pos_x: input.posX ?? 200,

            pos_y: input.posY ?? 200,

            width,
            height,
        })
        .select()
        .single();

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateTag(`venue-elements-${input.weddingId}`, "max");

    return data;
}

export async function updateVenueElementPosition(
    id: string,
    posX: number,
    posY: number,
) {
    coordinate.parse(posX);
    coordinate.parse(posY);
    const { supabase, weddingId } = await requireVenueElementAccess(id);

    /*
     * Same reasoning as updateTablePosition() -- moving a venue element
     * around the canvas is "using" the table-arrangement designer.
     * deleteVenueElement() below deliberately has no such check, mirroring
     * deleteTable(): removing things is always allowed, only
     * adding/rearranging beyond the plan is not.
     */
    const entitlements = await getEntitlementsForWedding(supabase, weddingId);
    if (!entitlements.tableArrangement) {
        throw new Error("Table arrangement is not included in this wedding's plan");
    }

    const { error } = await supabase
        .from("venue_elements")
        .update({
            pos_x: posX,
            pos_y: posY,
        })
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateTag(`venue-elements-${weddingId}`, "max");
}

export async function deleteVenueElement(id: string) {
    const { supabase, weddingId } = await requireVenueElementAccess(id);

    const { error } = await supabase
        .from("venue_elements")
        .delete()
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    revalidateTag(`venue-elements-${weddingId}`, "max");
}
export async function getVenueElements(weddingId: string) {
    await requireWeddingReadAccess(weddingId);

    return unstable_cache(
        async (wId: string) => {
            const supabase = createServiceClient();

            const { data: wedding, error: weddingError } = await supabase
                .from("weddings")
                .select("id")
                .eq("id", wId)
                .maybeSingle();

            if (weddingError || !wedding) {
                throw new Error("Wedding not found");
            }

            const { data, error } = await supabase
                .from("venue_elements")
                .select(
                    `
                        id,
                        type,
                        label,
                        icon,
                        shape,
                        color,
                        pos_x,
                        pos_y,
                        width,
                        height
                    `,
                )
                .eq("wedding_id", wId)
                .order("created_at", {
                    ascending: true,
                });

            if (error) {
                throw new Error("Unable to complete seating request");
            }

            return data as VenueElement[];
        },
        ["wedding-venue-elements", weddingId],
        {
            tags: [`venue-elements-${weddingId}`],
        },
    )(weddingId);
}

/*
 * ============================================
 * RSVP TREND
 * ============================================
 *
 * There is no `updated_at` audit trail on `guests`, so a true
 * "status changed over time" history does not exist. What we do
 * have is `rsvp_responded_at`, set once when a guest's RSVP is
 * first submitted/changed (see submitGuestRsvpByTokenAction and
 * the admin RSVP-cycle path in updateGuestRsvpAction, both in
 * actions/rsvp.ts). That is enough to build a "cumulative RSVPs
 * responded per day" trend without any new schema.
 */
export type { RsvpTrendPoint, RsvpResponseRow };

/*
 * Loads the day-bucketed, cumulative RSVP trend for a wedding's
 * dashboard chart.
 *
 * Authorization deliberately uses requireWeddingAccess() (admin, or
 * the owning couple) rather than requireWeddingReadAccess() -- this
 * is internal dashboard analytics, not the public find-seat/guest-
 * token surface, so it must never fall back to a public
 * enable_find_seat check.
 *
 * Only the two columns needed for bucketing are selected, so this
 * stays cheap even for a wedding with a large guest list, instead
 * of pulling every guest row's full data (name, table, seats, ...)
 * just to compute a trend line.
 */
export async function getRsvpTrend(
    weddingId: string,
): Promise<RsvpTrendPoint[]> {
    await requireWeddingAccess(weddingId);

    return unstable_cache(
        async (wId: string) => {
            /*
             * Safe to use the service role here because access to
             * THIS wedding was verified before entering the cached
             * query, same as getGuests()/getTables() above.
             */
            const supabase = createServiceClient();

            const { data, error } = await supabase
                .from("guests")
                .select("rsvp_responded_at, rsvp_status")
                .eq("wedding_id", wId)
                .not("rsvp_responded_at", "is", null);

            if (error) {
                throw new Error("Unable to complete seating request");
            }

            return bucketRsvpResponsesByDay((data ?? []) as RsvpResponseRow[]);
        },
        ["wedding-rsvp-trend", weddingId],
        {
            tags: [`guests-${weddingId}`],
        },
    )(weddingId);
}
