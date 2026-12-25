import { describe, expect, it } from "vitest";
import { demoGuests, demoTables, demoVenueElements } from "@/lib/demo-wedding";

describe("demo wedding", () => {
    it("seats every guest on an existing seat, one guest per seat", () => {
        const seats = new Set(demoTables.flatMap((table) => table.table_seats.map((seat) => seat.id)));
        const taken = demoGuests.map((guest) => guest.seat_id);

        for (const guest of demoGuests) {
            expect(seats.has(guest.seat_id!)).toBe(true);
            expect(guest.tables?.id).toBe(guest.table_id);
        }
        expect(new Set(taken).size).toBe(taken.length);
    });

    it("keeps the guest named in the search hint and has an entrance for the route", () => {
        expect(demoGuests.some((guest) => `${guest.first_name} ${guest.last_name}` === "Alex Morgan")).toBe(true);
        expect(demoVenueElements.some((element) => element.type === "entrance")).toBe(true);
    });

    it("does not overlap tables with each other or with venue elements", () => {
        const boxes = [
            // seats sit about 56px outside a round table's edge
            ...demoTables.map((t) => ({ id: t.id, x1: t.pos_x - 56, y1: t.pos_y - 56, x2: t.pos_x + t.width + 56, y2: t.pos_y + t.height + 56 })),
            ...demoVenueElements.map((e) => ({ id: e.id, x1: e.pos_x, y1: e.pos_y, x2: e.pos_x + e.width, y2: e.pos_y + e.height })),
        ];
        for (const a of boxes) {
            for (const b of boxes) {
                if (a.id >= b.id) continue;
                const apart = a.x2 <= b.x1 || b.x2 <= a.x1 || a.y2 <= b.y1 || b.y2 <= a.y1;
                expect(apart, `${a.id} overlaps ${b.id}`).toBe(true);
            }
        }
    });
});
