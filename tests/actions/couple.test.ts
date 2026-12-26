import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operator", () => ({ getSession: vi.fn() }));
const { updateTag } = vi.hoisted(() => ({ updateTag: vi.fn() }));
vi.mock("next/cache", () => ({ updateTag }));

import { saveEventDetailsAction } from "@/actions/couple";
import { getSession } from "@/lib/operator";

const weddingId = "10000000-1111-4111-8111-111111111111";
const wedding = {
    slug: "ana-ben", wedding_date: "2027-06-20", groom_email: "ben@x.test", bride_email: null,
    wedding_settings: { enable_couple_login: true },
};
const update = vi.fn((_changes: object) => ({ eq: async () => ({ error: null }) }));

function signIn(user: object | null, row: object | null = wedding) {
    vi.mocked(getSession).mockResolvedValue(user && {
        user, isOperator: false,
        service: { from: (table: string) => (table === "weddings"
            ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }
            : { update }) },
    } as never);
}
const couple = { email: "Ben@x.test", app_metadata: { role: "couple", wedding_id: weddingId } };

beforeEach(() => { vi.clearAllMocks(); signIn(couple); });

describe("couples saving their event details", () => {
    it("writes only the fields that were sent and shows them to guests", async () => {
        await expect(saveEventDetailsAction(weddingId, { venue_name: "  Hotel Panorama ", program: "" })).resolves.toEqual({ success: true });
        expect(update).toHaveBeenCalledWith({ venue_name: "Hotel Panorama", program: null });
        expect(updateTag).toHaveBeenCalledWith("wedding-ana-ben");
    });

    it("cannot be used to change anything else", async () => {
        await saveEventDetailsAction(weddingId, { venue_name: "X", plan: "custom", photo_retention_days: 3650, wedding_id: "other", enable_reminders: false } as never);
        expect(update).toHaveBeenCalledWith({ venue_name: "X" });
    });

    it.each([
        ["a deadline after the wedding", { rsvp_deadline: "2027-06-21" }],
        ["an impossible time", { event_time: "25:00" }],
        ["a text that is too long", { venue_name: "x".repeat(121) }],
        ["control characters", { venue_address: "a\u0000b" }],
        ["something that is not text", { venue_name: { neq: "" } }],
        ["no object at all", null],
    ])("refuses %s", async (_name, input) => {
        await expect(saveEventDetailsAction(weddingId, input as never)).resolves.toEqual({ success: false });
        expect(update).not.toHaveBeenCalled();
    });

    it("accepts the wedding day itself as the deadline", async () => {
        await expect(saveEventDetailsAction(weddingId, { rsvp_deadline: "2027-06-20" })).resolves.toEqual({ success: true });
    });

    it.each([
        ["nobody signed in", null, wedding],
        ["another couple", { ...couple, app_metadata: { role: "couple", wedding_id: "20000000-1111-4111-8111-111111111111" } }, wedding],
        ["an email that was replaced", { ...couple, email: "old@x.test" }, wedding],
        ["a first password that was not changed yet", { ...couple, app_metadata: { ...couple.app_metadata, must_change_password: true } }, wedding],
        ["login switched off", couple, { ...wedding, wedding_settings: { enable_couple_login: false } }],
    ])("is closed to %s", async (_name, user, row) => {
        signIn(user, row);
        await expect(saveEventDetailsAction(weddingId, { venue_name: "X" })).resolves.toEqual({ success: false });
        expect(update).not.toHaveBeenCalled();
    });
});
