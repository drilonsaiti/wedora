import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operator", () => ({ getOperator: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: vi.fn() }));

import { createWedding, updateWedding } from "@/actions/wedding";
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
const rpc = vi.fn(async () => ({ data: weddingId, error: null }));

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOperator).mockResolvedValue({
        user: { id: "20000000-1111-4111-8111-111111111111" },
        service: {
            rpc,
            auth: { admin: { createUser, updateUserById, listUsers } },
            from: () => ({
                select: () => ({
                    eq: () => ({
                        maybeSingle: () => Promise.resolve({
                            data: { slug: fixture.slug, plan: fixture.plan, addons: [], groom_email: "previous@example.test" },
                        }),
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

