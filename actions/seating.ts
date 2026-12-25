"use server";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getSession } from "@/lib/operator";
import { getWeddingEntitlements, type WeddingEntitlements } from "@/lib/plans";
import { floorPlanTag } from "@/lib/public-seating";
import { generateSeatPositions } from "@/lib/seat-generator";
import { createServiceClient } from "@/lib/supabase/server";
import { guestSchema, type SeatSides, tableSchema } from "@/schemas";
import type { Json } from "@/types/database";
import type { Table } from "@/types/seating";

type Service = ReturnType<typeof createServiceClient>;

/*
 * ============================================
 * ACCESS
 * ============================================
 *
 * Seating is managed by operators only. Couples read it through their own
 * page (lib/seating-data.ts). The wedding is looked up while the operator is
 * being verified; nothing is returned or changed until both succeed.
 */
async function requireOperator() {
    const session = await getSession();
    if (!session?.isOperator) redirect(session ? "/admin/unauthorized" : "/admin/login");
    return session;
}

async function requireWedding(weddingId: string) {
    const [operator, { data: wedding }] = await Promise.all([
        requireOperator(),
        createServiceClient().from("weddings").select("id, plan, addons").eq("id", weddingId).maybeSingle(),
    ]);
    if (!wedding) throw new Error("Wedding not found");
    return {
        supabase: operator.service, weddingId: wedding.id,
        entitlements: getWeddingEntitlements(wedding.plan, wedding.addons),
    };
}

/** Same, for actions that receive the id of a row inside the wedding. */
async function requireWeddingOf(table: "guests" | "tables" | "venue_elements", id: string) {
    const [operator, { data: row }] = await Promise.all([
        requireOperator(),
        createServiceClient().from(table).select("wedding_id, weddings(plan, addons)").eq("id", id).maybeSingle(),
    ]);
    if (!row?.weddings) throw new Error("Not found");
    return {
        supabase: operator.service, weddingId: row.wedding_id,
        entitlements: getWeddingEntitlements(row.weddings.plan, row.weddings.addons),
    };
}

/*
 * Adding and rearranging tables needs the plan feature. Removing things and
 * unseating guests is always allowed, so a downgraded wedding can shrink.
 */
function requireTableArrangement(entitlements: WeddingEntitlements) {
    if (!entitlements.tableArrangement) {
        throw new Error("Table arrangement is not included in this wedding's plan");
    }
}

/*
 * ============================================
 * REFRESHING PAGES
 * ============================================
 */

/** Sends the updated guest and table lists back with the action's response. */
function refreshLists() {
    revalidatePath("/[locale]/admin/weddings/[weddingId]", "page");
}

/*
 * The designer already shows the change itself, so its actions only mark the
 * public floor plan for a background refresh. Re-rendering the whole page
 * after every drag would cost seven more queries each time.
 */
function refreshFloorPlanLater(weddingId: string) {
    revalidateTag(floorPlanTag(weddingId), "max");
}

/*
 * ============================================
 * GUESTS
 * ============================================
 */
export async function addGuest(
    weddingId: string,
    formData: {
        first_name: string;
        last_name: string;
        table_id?: string | null;
    },
) {
    const { supabase, entitlements } = await requireWedding(weddingId);

    const parsed = guestSchema.safeParse(formData);

    if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues[0]?.message ?? ""}`);
    }

    const { data: inserted, error } = await supabase.rpc("insert_wedding_guests", {
        p_wedding_id: weddingId,
        p_guest_limit: entitlements.guestLimit,
        p_rows: [parsed.data],
    });
    if (error) throw new Error("Unable to add guest");
    if (!inserted) throw new Error("Guest limit reached for this wedding's plan");

    refreshLists();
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
 * Same authorization as addGuest() above: this is a batched version
 * of the same insert.
 */
export async function bulkImportGuestsAction(
    weddingId: string,
    guests: BulkImportGuestRow[],
): Promise<BulkImportGuestsResult> {
    const { supabase, entitlements } = await requireWedding(weddingId);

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

    const { data: imported, error } = await supabase.rpc("insert_wedding_guests", {
        p_wedding_id: weddingId,
        p_guest_limit: entitlements.guestLimit,
        p_rows: rowsToInsert,
    });
    if (error || imported === null) throw new Error("Unable to import guests");

    const overflow = rowsToInsert.length - imported;
    if (overflow) errors.push(overflow + " guests skipped: the wedding has reached its guest limit");
    if (imported) refreshLists();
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
    const { supabase, weddingId } = await requireWeddingOf("guests", id);

    const parsed = guestSchema.safeParse(formData);

    if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues[0]?.message ?? ""}`);
    }

    // The database rejects a table that belongs to another wedding.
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

    refreshLists();
}

export async function deleteGuest(id: string) {
    const { supabase, weddingId } = await requireWeddingOf("guests", id);

    const { error } = await supabase
        .from("guests")
        .delete()
        .eq("id", id)
        .eq("wedding_id", weddingId);

    if (error) {
        throw new Error("Unable to complete seating request");
    }

    refreshLists();
}

export async function assignGuestToTable(guestId: string, tableId: string | null) {
    const { supabase, weddingId, entitlements } = await requireWeddingOf("guests", guestId);
    if (tableId) requireTableArrangement(entitlements);

    // The database rejects a full table and a table of another wedding.
    const { error } = await supabase.from("guests").update({ table_id: tableId, seat_id: null })
        .eq("id", guestId).eq("wedding_id", weddingId);
    if (error) throw new Error("Unable to complete seating request");
}

/*
 * ============================================
 * TABLES
 * ============================================
 */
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

async function saveTable(supabase: Service, weddingId: string, tableId: string | null, input: TableInput) {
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
    updateTag(floorPlanTag(weddingId));
    refreshLists();
    return data;
}

export async function addTable(input: TableInput & { weddingId: string }) {
    const { supabase, weddingId, entitlements } = await requireWedding(input.weddingId);
    requireTableArrangement(entitlements);
    return saveTable(supabase, weddingId, null, input);
}

export async function updateTable(id: string, input: TableInput) {
    const { supabase, weddingId, entitlements } = await requireWeddingOf("tables", id);
    requireTableArrangement(entitlements);
    return saveTable(supabase, weddingId, id, input);
}

export async function deleteTable(id: string) {
    const { supabase, weddingId } = await requireWeddingOf("tables", id);
    const { error } = await supabase.from("tables").delete().eq("id", id).eq("wedding_id", weddingId);
    if (error) throw new Error("Unable to complete seating request");
    updateTag(floorPlanTag(weddingId));
    refreshLists();
}

export async function assignGuestToSeat(guestId: string, seatId: string | null, tableId: string | null) {
    const id = z.string().uuid().nullable();
    if (!id.safeParse(seatId).success || !id.safeParse(tableId).success || (seatId && !tableId)) {
        throw new Error("Invalid table or seat");
    }
    if (!seatId) return assignGuestToTable(guestId, tableId);

    const { supabase, weddingId, entitlements } = await requireWeddingOf("guests", guestId);
    requireTableArrangement(entitlements);

    const { error } = await supabase.from("guests")
        .update({ table_id: tableId, seat_id: seatId })
        .eq("id", guestId).eq("wedding_id", weddingId);
    if (error) throw new Error(error.code === "23505" ? "This seat is already occupied" : "Unable to assign this seat");
}

const coordinate = z.number().finite().min(-10_000).max(10_000);

async function moveOnFloorPlan(table: "tables" | "venue_elements", id: string, x: number, y: number) {
    const position = { pos_x: coordinate.parse(x), pos_y: coordinate.parse(y) };
    const { supabase, weddingId, entitlements } = await requireWeddingOf(table, id);
    requireTableArrangement(entitlements);

    const { error } = await supabase.from(table).update(position).eq("id", id).eq("wedding_id", weddingId);
    if (error) throw new Error("Unable to complete seating request");
    refreshFloorPlanLater(weddingId);
}

export async function updateTablePosition(id: string, x: number, y: number) {
    await moveOnFloorPlan("tables", id, x, y);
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
    const { supabase, entitlements } = await requireWedding(input.weddingId);
    requireTableArrangement(entitlements);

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

    refreshFloorPlanLater(input.weddingId);

    return data;
}

export async function updateVenueElementPosition(id: string, x: number, y: number) {
    await moveOnFloorPlan("venue_elements", id, x, y);
}

export async function deleteVenueElement(id: string) {
    const { supabase, weddingId } = await requireWeddingOf("venue_elements", id);
    const { error } = await supabase.from("venue_elements").delete().eq("id", id).eq("wedding_id", weddingId);
    if (error) throw new Error("Unable to complete seating request");
    refreshFloorPlanLater(weddingId);
}
