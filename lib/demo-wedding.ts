import type { PublicSeatGuest, Table } from "@/types/seating";

export const demoWedding = {
    bride_name: "Maya",
    groom_name: "Leo",
    wedding_date: "2027-06-12",
    wedding_settings: { enable_find_seat: true, enable_photo_upload: true, theme_hue: 355 },
};

export const demoTables: Table[] = [{
    id: "demo-table",
    number: 1,
    seats: 6,
    label: "Garden",
    pos_x: 0,
    pos_y: 0,
    created_at: "2027-06-12T00:00:00Z",
    shape: "round",
    width: 128,
    height: 128,
    table_seats: [],
}];

export const demoGuests: PublicSeatGuest[] = [
    { id: "demo-guest-1", first_name: "Alex", last_name: "Morgan", initials: "AM", table_id: "demo-table",
        seat_id: null, tables: demoTables[0], table_seats: null },
    { id: "demo-guest-2", first_name: "Sam", last_name: "Taylor", initials: "ST", table_id: "demo-table",
        seat_id: null, tables: demoTables[0], table_seats: null },
];

