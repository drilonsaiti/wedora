import { generateSeatPositions } from "@/lib/seat-generator";
import type { PublicSeatGuest, Table, VenueElement } from "@/types/seating";

/*
 * Sample wedding behind /demo. It is the first thing a visitor opens from
 * the landing page, so it shows a believable venue: six tables, a couple
 * table, bar, music and an entrance, which lets the map draw the route to
 * a guest's seat. Nothing here touches the database.
 */
export const demoWedding = {
    bride_name: "Maya",
    groom_name: "Leo",
    wedding_date: "2027-06-12",
    wedding_settings: {
        enable_find_seat: true, enable_photo_upload: true, theme_hue: 355,
        venue_name: "Villa Limonaia", venue_address: "Bellagio, Lago di Como", event_time: "16:00:00", program: null,
    },
};

const TABLE_SIZE = 128;
const SEATS_PER_TABLE = 8;

// Two columns with a centre aisle, so the route from the entrance stays clear of other tables.
const tableLayout = [
    { number: 1, label: "Garden", pos_x: 130, pos_y: 190 },
    { number: 2, label: "Olive", pos_x: 742, pos_y: 190 },
    { number: 3, label: "Rose", pos_x: 130, pos_y: 430 },
    { number: 4, label: "Laurel", pos_x: 742, pos_y: 430 },
    { number: 5, label: "Jasmine", pos_x: 130, pos_y: 670 },
    { number: 6, label: "Linden", pos_x: 742, pos_y: 670 },
];

export const demoTables: Table[] = tableLayout.map((table) => {
    const id = `demo-table-${table.number}`;

    return {
        ...table,
        id,
        seats: SEATS_PER_TABLE,
        created_at: "2027-06-12T00:00:00Z",
        shape: "round",
        width: TABLE_SIZE,
        height: TABLE_SIZE,
        table_seats: generateSeatPositions("round", SEATS_PER_TABLE, TABLE_SIZE, TABLE_SIZE).map((seat) => ({
            ...seat,
            id: `${id}-seat-${seat.seat_index}`,
            table_id: id,
        })),
    };
});

// Labels match the designer's presets, so they are shown in the visitor's language.
export const demoVenueElements: VenueElement[] = [
    { id: "demo-bar", type: "bar", label: "Bar", icon: "Wine", shape: "rectangle", color: "amber",
        pos_x: 60, pos_y: 30, width: 170, height: 70 },
    { id: "demo-couple", type: "couple_table", label: "Couple", icon: "Heart", shape: "rectangle", color: "rose",
        pos_x: 390, pos_y: 30, width: 220, height: 90 },
    { id: "demo-music", type: "music", label: "Music", icon: "Music", shape: "circle", color: "purple",
        pos_x: 790, pos_y: 20, width: 100, height: 100 },
    { id: "demo-entrance", type: "entrance", label: "Entrance", icon: "DoorOpen", shape: "rectangle", color: "gray",
        pos_x: 415, pos_y: 880, width: 170, height: 70 },
];

// [first name, last name, table number, seat index]
const guestList: [string, string, number, number][] = [
    ["Alex", "Morgan", 2, 1],
    ["Sam", "Taylor", 2, 2],
    ["Nora", "Bennett", 1, 0],
    ["Daniel", "Reyes", 1, 3],
    ["Elena", "Petrova", 3, 5],
    ["Marco", "Conti", 3, 6],
    ["Aylin", "Demir", 4, 2],
    ["Luan", "Krasniqi", 4, 7],
    ["Sophie", "Laurent", 5, 0],
    ["Jonas", "Weber", 5, 4],
    ["Ana", "Stojanova", 6, 1],
    ["Tom", "Hughes", 6, 6],
];

export const demoGuests: PublicSeatGuest[] = guestList.map(([first_name, last_name, tableNumber, seatIndex], index) => {
    const table = demoTables[tableNumber - 1];
    const seat = table.table_seats[seatIndex];

    return {
        id: `demo-guest-${index + 1}`,
        first_name,
        last_name,
        initials: `${first_name[0]}${last_name[0]}`,
        table_id: table.id,
        seat_id: seat.id,
        tables: table,
        table_seats: seat,
    };
});
