import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operator", () => ({ getOperator: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: vi.fn() }));

import { confirmWeddingPlan, createWedding, updateWedding } from "@/actions/wedding";
import { getOperator } from "@/lib/operator";

const fixture = {
    groom_name: "Alex", bride_name: "Sam",
    groom_email: "alex@example.test", bride_email: "sam@example.test",
    slug: "sample-wedding", wedding_date: "2099-06-20",
    theme_hue: 355, enable_find_seat: true, enable_photo_upload: true,
    auto_approve_uploads: false, plan: "basic" as const, addons: [], notification_locale: "en" as const,
};
const weddingId = "10000000-1111-4111-8111-111111111111";

const createUser = vi.fn(async () => ({ data: { user: null }, error: { code: "email_exists" } }));
const updateUserById = vi.fn();
const listUsers = vi.fn();
const rpc = vi.fn(async (_name: string, _args: { p_wedding: object; p_settings: object }) => ({ data: weddingId, error: null }));
const confirm = vi.fn();
let activeKeys = 0;
let stored: object;

beforeEach(() => {
    vi.clearAllMocks();
    activeKeys = 0;
    stored = {
        slug: fixture.slug, plan: "unlimited", addons: ["qrCode"], groom_email: "previous@example.test", bride_email: null,
        wedding_date: fixture.wedding_date, wedding_settings: { rsvp_deadline: null, photo_retention_days: 365 },
    };
    vi.mocked(getOperator).mockResolvedValue({
        user: { id: "20000000-1111-4111-8111-111111111111" },
        service: {
            rpc,
            auth: { admin: { createUser, updateUserById, listUsers } },
            from: (table: string) => ({
                update: (values: object) => { confirm(table, values); return { eq: async () => ({ error: null }) }; },
                select: () => ({
                    eq: () => ({
                        is: async () => ({ count: activeKeys, error: null }),
                        maybeSingle: async () => ({ data: stored }),
                    }),
                }),
            }),
        },
    } as unknown as Awaited<ReturnType<typeof getOperator>>);
});

describe("wedding account provisioning", () => {
    it("reports a reused email without reading or modifying an existing account", async () => {
        const result = await createWedding(fixture);
        expect(result).toMatchObject({ success: true, credentials: [], failedEmails: [fixture.groom_email, fixture.bride_email] });
        expect(createUser).toHaveBeenCalledTimes(2);
        expect(updateUserById).not.toHaveBeenCalled();
        expect(listUsers).not.toHaveBeenCalled();
    });

    it("keeps a conflicting replacement email out of account mutation", async () => {
        const result = await updateWedding(weddingId, { groom_email: fixture.groom_email });
        expect(result).toMatchObject({ success: true, credentials: [], failedEmails: [fixture.groom_email] });
        expect(updateUserById).not.toHaveBeenCalled();
    });

    it("rejects unauthenticated provisioning before any service calls", async () => {
        vi.mocked(getOperator).mockResolvedValue(null);
        await expect(createWedding(fixture)).resolves.toMatchObject({ success: false });
        expect(rpc).not.toHaveBeenCalled();
        expect(createUser).not.toHaveBeenCalled();
    });
});

describe("saving a wedding", () => {
    const saved = () => rpc.mock.calls[0][1];

    it("leaves plan, storage time and everything else alone when they are not sent", async () => {
        await updateWedding(weddingId, { venue_name: "Hotel Panorama" });
        expect(saved()).toMatchObject({ p_wedding: {}, p_settings: { venue_name: "Hotel Panorama" } });
        expect(Object.keys(saved().p_settings)).toEqual(["venue_name"]);
        expect(confirm).not.toHaveBeenCalled();
    });

    it("does not delete an album overnight when a smaller plan is chosen", async () => {
        const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
        stored = { ...stored, wedding_date: day(-100) };
        await updateWedding(weddingId, { plan: "basic" });
        expect(saved().p_settings).toEqual({ photo_retention_days: 114 });
        expect(confirm).toHaveBeenCalledWith("wedding_settings", { plan_confirmed_at: expect.any(String) });
    });

    it("restores the storage time and the API add-on with the right plan", async () => {
        stored = { ...stored, plan: "basic", addons: [], wedding_settings: { rsvp_deadline: null, photo_retention_days: 30 } };
        activeKeys = 1;
        await expect(confirmWeddingPlan(weddingId, "unlimited")).resolves.toEqual({ success: true });
        expect(saved()).toMatchObject({
            p_wedding: { plan: "unlimited", addons: ["rsvpApiAccess"] }, p_settings: { photo_retention_days: 365 },
        });
    });

    it("lets only operators choose a plan, and only existing ones", async () => {
        await expect(confirmWeddingPlan(weddingId, "gold" as never)).resolves.toEqual({ success: false });
        vi.mocked(getOperator).mockResolvedValue(null);
        await expect(confirmWeddingPlan(weddingId, "premium")).resolves.toEqual({ success: false });
        expect(rpc).not.toHaveBeenCalled();
    });
});
