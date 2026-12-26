export type TableShape = "round" | "rectangle" | "square";

export interface Table {
    id: string;
    number: number;
    seats: number;
    label: string | null;
    pos_x: number;
    pos_y: number;
    created_at: string;
    shape: TableShape;
    width: number;
    height: number;
    table_seats: TableSeat[];
}

export interface TableSeat {
    id: string;
    table_id: string;
    seat_index: number;
    relative_x: number;
    relative_y: number;
}

export type RsvpStatus = "pending" | "confirmed" | "declined";

export interface Guest {
    id: string;
    first_name: string;
    last_name: string;
    initials: string;
    table_id: string | null;
    seat_id: string | null;
    created_at: string;
    guest_token: string;
    rsvp_status: RsvpStatus;
    rsvp_party_size: number | null;
    rsvp_note: string | null;
    rsvp_responded_at: string | null;
    rsvp_version: number;
}

export interface GuestWithTable extends Guest {
    tables: Pick<Table, "id" | "number" | "shape" | "label"> | null;
    table_seats: Pick<TableSeat, "seat_index"> | null;
}

export type CoupleGuest = Pick<GuestWithTable,
    "id" | "first_name" | "last_name" | "initials" | "table_id" | "created_at"
> & { tables: Pick<Table, "number"> | null };

/** The couple's guest list, with what each guest answered. */
export type CoupleReply = Pick<GuestWithTable,
    "id" | "first_name" | "last_name" | "created_at" | "rsvp_status" | "rsvp_party_size" | "rsvp_note"
> & { tables: Pick<Table, "number"> | null };

export type PublicSeatGuest = Pick<GuestWithTable,
    "id" | "first_name" | "last_name" | "initials" | "table_id" | "seat_id" | "tables" | "table_seats"
>;

export type PersonalLinkGuest = PublicSeatGuest & Pick<Guest,
    "rsvp_status" | "rsvp_party_size" | "rsvp_note" | "rsvp_responded_at" | "rsvp_version"
>;

export interface PublicSeatResult {
    guest: PublicSeatGuest;
    tables: Table[];
    venueElements: VenueElement[];
}

export type PublicSeatLookup =
    | ({ status: "found" } & PublicSeatResult)
    | { status: "not_found" }
    | { status: "rate_limited"; retryAfterSeconds: number }
    | { status: "error" };

export interface TableWithSeats extends Table {
    table_seats: TableSeat[];
}

export interface SeatWithGuest extends TableSeat {
    guests: Pick<Guest, "id" | "first_name" | "last_name" | "initials"> | null;
}

export const GALLERY_PAGE_SIZE = 30;

export type VenueElementShape = "circle" | "square" | "rectangle";

export interface VenueElement {
    id: string;
    type: string;
    label: string;
    icon: string;
    shape: VenueElementShape;
    color: string;
    pos_x: number;
    pos_y: number;
    width: number;
    height: number;
}
