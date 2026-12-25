import { getGuestByToken } from "@/lib/public-seating";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/supabase/server", () => ({
    createClient: vi.fn(),
    createServiceClient: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    redirect: vi.fn(() => {
        throw new Error("REDIRECT");
    }),
}));

vi.mock("@/lib/operator", () => ({ getSession: vi.fn() }));

vi.mock("next/cache", () => ({
    revalidatePath: vi.fn(),
    revalidateTag: vi.fn(),
    updateTag: vi.fn(),
    unstable_cache: vi.fn((fn: (...args: unknown[]) => unknown) => fn),
}));

import {
    bulkImportGuestsAction,
    deleteTable,
    updateTable,
} from "@/actions/seating";
import { getSession } from "@/lib/operator";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * ============================================================
 * ACCESS AND PLAN CHECKS
 * ============================================================
 *
 * Every action asks getSession() who is calling and looks the wedding up in
 * the same step. These tests fake both and record what reaches the database.
 */
type MockResult<T> = { data: T | null; error: { message: string } | null };

function signIn(isOperator: boolean) {
    const service = createServiceClient();
    vi.mocked(getSession).mockResolvedValue(
        { user: { id: "user-1" }, service, isOperator } as unknown as Awaited<ReturnType<typeof getSession>>,
    );
}

function mockDatabase(options: { plan?: string; wedding?: null; rpcError?: { message: string } } = {}) {
    const plan = { plan: options.plan ?? "basic", addons: [] };
    const changes: string[] = [];
    const service = {
        rpc: vi.fn(async (name: string, args: { p_rows?: unknown[] }) => {
            changes.push(name);
            return options.rpcError ? { data: null, error: options.rpcError } : { data: args.p_rows?.length ?? null, error: null };
        }),
        from: (table: string) => ({
            select: () => ({
                eq: () => ({
                    maybeSingle: async () => ({
                        data: options.wedding === null ? null
                            : table === "weddings" ? { id: "wedding-1", ...plan }
                                : { wedding_id: "wedding-1", weddings: plan },
                        error: null,
                    }),
                }),
            }),
            delete: () => ({ eq: () => ({ eq: async () => { changes.push(`delete ${table}`); return { error: null }; } }) }),
        }),
    };
    vi.mocked(createServiceClient).mockReturnValue(service as unknown as ReturnType<typeof createServiceClient>);
    return changes;
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("bulkImportGuestsAction", () => {
    it("imports valid rows, skips blank/invalid rows and reports both counts", async () => {
        mockDatabase();
        signIn(true);

        const result = await bulkImportGuestsAction("wedding-1", [
            { firstName: "Jane", lastName: "Doe" },
            { firstName: "  ", lastName: "  " },
            { firstName: "John", lastName: "Smith" },
        ]);

        expect(result).toEqual({ imported: 2, skipped: 1, errors: [] });
    });

    it("rejects a batch larger than the max allowed size", async () => {
        mockDatabase();
        signIn(true);
        const tooMany = Array.from({ length: 501 }, (_, i) => ({ firstName: `Guest${i}`, lastName: "Test" }));

        await expect(bulkImportGuestsAction("wedding-1", tooMany)).rejects.toThrow(/500/);
    });

    it("surfaces a database insert error rather than reporting a false success", async () => {
        mockDatabase({ rpcError: { message: "insert failed" } });
        signIn(true);

        await expect(bulkImportGuestsAction("wedding-1", [{ firstName: "Jane", lastName: "Doe" }]))
            .rejects.toThrow("Unable to import guests");
    });
});

describe("who may change seating", () => {
    const attempts = () => [
        bulkImportGuestsAction("wedding-1", [{ firstName: "Jane", lastName: "Doe" }]),
        updateTable("table-1", { number: 1, seats: 4, shape: "round" }),
        deleteTable("table-1"),
    ];

    it("refuses signed-in accounts that are not operators, including whoever created the wedding", async () => {
        const changes = mockDatabase({ plan: "unlimited" });
        signIn(false);
        for (const attempt of attempts()) await expect(attempt).rejects.toThrow("REDIRECT");
        expect(changes).toEqual([]);
    });

    it("refuses visitors without a session", async () => {
        const changes = mockDatabase({ plan: "unlimited" });
        vi.mocked(getSession).mockResolvedValue(null);
        for (const attempt of attempts()) await expect(attempt).rejects.toThrow("REDIRECT");
        expect(changes).toEqual([]);
    });
});

/*
 * A wedding downgraded off a plan with table arrangement can still remove
 * tables to fit, but not redesign them.
 */
describe("updateTable / deleteTable (table-arrangement entitlement)", () => {
    it("rejects redesigning an existing table when the wedding's current plan doesn't include table arrangement", async () => {
        const changes = mockDatabase();
        signIn(true);
        await expect(updateTable("table-1", { number: 1, seats: 4, shape: "round" }))
            .rejects.toThrow("Table arrangement is not included");
        expect(changes).toEqual([]);
    });

    it("still allows deleting a table on that plan", async () => {
        const changes = mockDatabase();
        signIn(true);
        await expect(deleteTable("table-1")).resolves.toBeUndefined();
        expect(changes).toEqual(["delete tables"]);
    });
});

/*
 * ============================================================
 * getGuestByToken
 * ============================================================
 *
 * Unlike bulkImportGuestsAction, this is the PUBLIC personal-link path:
 * it never asks for a session at all, and goes
 * straight through createServiceClient() after re-checking
 * wedding_settings.enable_find_seat for the resolved wedding. This
 * fakes just that surface:
 *   1. createServiceClient().from('weddings').select(...).eq('slug', ...).maybeSingle()
 *   2. createServiceClient().from('guests').select(...).eq('wedding_id', ...).eq('guest_token', ...).maybeSingle()
 */
const VALID_TOKEN = "11111111-1111-4111-8111-111111111111";
const OTHER_TOKEN = "22222222-2222-4222-8222-222222222222";

function makeTokenServiceClient(options: {
    wedding?: MockResult<{
        id: string;
        plan?: string;
        addons?: string[];
        wedding_settings: { enable_find_seat: boolean } | null;
    }>;
    guest?: MockResult<{
        id: string;
        first_name: string;
        last_name: string;
        guest_token: string;
    }>;
}) {
    const weddingResult = options.wedding ?? {
        data: {
            id: "wedding-1",
            // Personal guest links are Unlimited+/addon-only (see
            // lib/plans.ts) -- entitled here by default so these
            // tests exercise the enable_find_seat gate they're
            // actually about, not the plan gate.
            plan: "unlimited",
            addons: [],
            wedding_settings: { enable_find_seat: true },
        },
        error: null,
    };

    const guestResult = options.guest ?? { data: null, error: null };

    return {
        from: (table: string) => {
            if (table === "weddings") {
                return {
                    select: () => ({
                        eq: () => ({
                            maybeSingle: async () => weddingResult,
                        }),
                    }),
                };
            }

            if (table === "guests") {
                return {
                    select: () => ({
                        eq: () => ({
                            eq: () => ({
                                maybeSingle: async () => guestResult,
                            }),
                        }),
                    }),
                };
            }

            throw new Error(`Unexpected table in mock: ${table}`);
        },
    };
}

describe("getGuestByToken", () => {
    it("returns null for a wrong/unmatched token", async () => {
        vi.mocked(createServiceClient).mockReturnValue(
            makeTokenServiceClient({
                guest: { data: null, error: null },
            }) as unknown as ReturnType<typeof createServiceClient>,
        );

        const result = await getGuestByToken("sara-drilon", OTHER_TOKEN);

        expect(result).toBeNull();
    });

    it("returns null when a malformed token is supplied, without querying the database", async () => {
        const serviceClient = makeTokenServiceClient({});

        vi.mocked(createServiceClient).mockReturnValue(
            serviceClient as unknown as ReturnType<typeof createServiceClient>,
        );

        const fromSpy = vi.spyOn(serviceClient, "from");

        const result = await getGuestByToken("sara-drilon", "not-a-uuid");

        expect(result).toBeNull();
        expect(fromSpy).not.toHaveBeenCalled();
    });

    it("returns null when enable_find_seat is false, even with a correct token", async () => {
        vi.mocked(createServiceClient).mockReturnValue(
            makeTokenServiceClient({
                wedding: {
                    data: {
                        id: "wedding-1",
                        wedding_settings: { enable_find_seat: false },
                    },
                    error: null,
                },
                // A matching guest exists, but the gate must still block it.
                guest: {
                    data: {
                        id: "guest-1",
                        first_name: "Elira",
                        last_name: "Krasniqi",
                        guest_token: VALID_TOKEN,
                    },
                    error: null,
                },
            }) as unknown as ReturnType<typeof createServiceClient>,
        );

        const result = await getGuestByToken("sara-drilon", VALID_TOKEN);

        expect(result).toBeNull();
    });

    it("returns null when the wedding does not exist", async () => {
        vi.mocked(createServiceClient).mockReturnValue(
            makeTokenServiceClient({
                wedding: { data: null, error: null },
            }) as unknown as ReturnType<typeof createServiceClient>,
        );

        const result = await getGuestByToken("no-such-wedding", VALID_TOKEN);

        expect(result).toBeNull();
    });

    it("returns exactly the one matching guest (and nothing about other guests) for a valid token + enabled wedding", async () => {
        vi.mocked(createServiceClient).mockReturnValue(
            makeTokenServiceClient({
                wedding: {
                    data: {
                        id: "wedding-1",
                        plan: "unlimited",
                        addons: [],
                        wedding_settings: { enable_find_seat: true },
                    },
                    error: null,
                },
                guest: {
                    data: {
                        id: "guest-1",
                        first_name: "Elira",
                        last_name: "Krasniqi",
                        guest_token: VALID_TOKEN,
                    },
                    error: null,
                },
            }) as unknown as ReturnType<typeof createServiceClient>,
        );

        const result = await getGuestByToken("sara-drilon", VALID_TOKEN);

        expect(result).not.toBeNull();
        expect(result?.weddingId).toBe("wedding-1");
        expect(result?.guest).toEqual({
            id: "guest-1",
            first_name: "Elira",
            last_name: "Krasniqi",
            guest_token: VALID_TOKEN,
        });

        // The single-guest shape carries no array/roster of other guests.
        expect(Array.isArray(result?.guest)).toBe(false);
    });
});
