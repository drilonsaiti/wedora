import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createServiceClient: vi.fn() }));

import { getOperator, getSession } from "@/lib/operator";
import { createClient, createServiceClient } from "@/lib/supabase/server";

function mock(user: { id: string } | null, admin: { data: unknown; error: unknown }) {
    vi.mocked(createClient).mockResolvedValue(
        { auth: { getUser: async () => ({ data: { user } }) } } as unknown as Awaited<ReturnType<typeof createClient>>);
    vi.mocked(createServiceClient).mockReturnValue(
        { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => admin }) }) }) } as unknown as ReturnType<typeof createServiceClient>);
}

describe("operator access", () => {
    beforeEach(() => vi.clearAllMocks());

    it("needs a session and a row in admins", async () => {
        mock({ id: "u1" }, { data: { id: "u1" }, error: null });
        expect((await getOperator())?.user.id).toBe("u1");

        mock({ id: "u1" }, { data: null, error: null });
        expect((await getSession())?.isOperator).toBe(false);
        expect(await getOperator()).toBeNull();

        mock(null, { data: { id: "u1" }, error: null });
        expect(await getSession()).toBeNull();
    });

    it("fails closed when the lookup fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        mock({ id: "u1" }, { data: null, error: { code: "57014", message: "timeout" } });
        await expect(getOperator()).rejects.toThrow("Unable to verify access");
    });
});
