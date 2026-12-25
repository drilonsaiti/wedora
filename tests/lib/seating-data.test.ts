import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { loadGuests } from "@/lib/seating-data";

/** Behaves like the Data API: never more than `cap` rows, whatever was asked for. */
function service(total: number, cap: number) {
    const rows = Array.from({ length: total }, (_, i) => ({
        id: String(i).padStart(8, "0"), created_at: `2026-01-01T00:00:${String(i % 60).padStart(2, "0")}Z`,
    }));
    let requests = 0;
    const query = (after = "") => ({
        select: () => query(after), eq: () => query(after), order: () => query(after),
        gt: (_: string, id: string) => query(id.includes("-") ? "" : id),
        limit: async (limit: number) => {
            requests++;
            const rest = rows.filter((row) => row.id > after);
            return { data: rest.slice(0, Math.min(limit, cap)), count: rest.length, error: null };
        },
    });
    return { client: { from: () => query() } as never, requests: () => requests };
}

describe("loadGuests", () => {
    it.each([[0, 1000, 1], [200, 1000, 1], [1000, 1000, 1], [1300, 1000, 2], [1300, 500, 3]])(
        "loads all %i guests with a server cap of %i in %i request(s)", async (total, cap, requests) => {
            const fake = service(total, cap);
            const guests = await loadGuests(fake.client, "wedding-1");
            expect(new Set(guests.map((guest) => guest.id)).size).toBe(total);
            expect(fake.requests()).toBe(requests);
        });
});
