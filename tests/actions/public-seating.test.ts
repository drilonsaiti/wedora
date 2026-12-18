import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn(), cookies: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn(() => ({})) }));
vi.mock("@/lib/request-rate-limit", () => ({ consumeRequestBudget: vi.fn(), getTrustedClientIp: vi.fn() }));
vi.mock("@/lib/upload-session", () => ({ readUploadSession: vi.fn(), uploadCookie: "wedora_upload" }));
vi.mock("@/lib/public-seating", () => ({ lookupPublicSeat: vi.fn() }));

import { cookies, headers } from "next/headers";
import { findPublicSeat } from "@/actions/public-seating";
import { consumeRequestBudget, getTrustedClientIp } from "@/lib/request-rate-limit";
import { readUploadSession } from "@/lib/upload-session";
import { lookupPublicSeat } from "@/lib/public-seating";

const weddingId = "10000000-1111-4111-8111-111111111111";

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(headers).mockResolvedValue(new Headers() as never);
    vi.mocked(cookies).mockResolvedValue({ get: () => ({ value: "cookie" }) } as never);
    vi.mocked(getTrustedClientIp).mockReturnValue("198.51.100.7");
    vi.mocked(readUploadSession).mockReturnValue("session-1");
    vi.mocked(consumeRequestBudget).mockResolvedValue(0);
});

describe("findPublicSeat", () => {
    it("reports a limit instead of pretending the guest is missing", async () => {
        vi.mocked(consumeRequestBudget).mockResolvedValueOnce(12);
        await expect(findPublicSeat(weddingId, "Ana Lee")).resolves.toEqual({ status: "rate_limited", retryAfterSeconds: 12 });
        expect(lookupPublicSeat).not.toHaveBeenCalled();
    });

    it("checks the browser, the network and the wedding, narrowest first", async () => {
        vi.mocked(lookupPublicSeat).mockResolvedValue(null);
        await expect(findPublicSeat(weddingId, "Ana Lee")).resolves.toEqual({ status: "not_found" });
        expect(vi.mocked(consumeRequestBudget).mock.calls.map(([, scope, limit]) => [scope, limit])).toEqual([
            ["seat:session:session-1", 20],
            ["seat:source:198.51.100.7", 120],
            [`seat:wedding:${weddingId}`, 600],
        ]);
    });

    it("still caps lookups per wedding without a session or trusted address", async () => {
        vi.mocked(getTrustedClientIp).mockReturnValue(null);
        vi.mocked(readUploadSession).mockReturnValue(null);
        vi.mocked(lookupPublicSeat).mockResolvedValue(null);
        await findPublicSeat(weddingId, "Ana Lee");
        expect(vi.mocked(consumeRequestBudget).mock.calls.map(([, scope]) => scope)).toEqual([`seat:wedding:${weddingId}`]);
    });

    it("returns the seat when found and an error when the limiter is down", async () => {
        const found = { guest: { id: "g" }, tables: [], venueElements: [] };
        vi.mocked(lookupPublicSeat).mockResolvedValue(found as never);
        await expect(findPublicSeat(weddingId, "Ana Lee")).resolves.toEqual({ status: "found", ...found });
        vi.mocked(consumeRequestBudget).mockRejectedValueOnce(new Error("down"));
        await expect(findPublicSeat(weddingId, "Ana Lee")).resolves.toEqual({ status: "error" });
    });

    it("rejects malformed input without spending budget", async () => {
        await expect(findPublicSeat(weddingId, "Ana")).resolves.toEqual({ status: "not_found" });
        expect(consumeRequestBudget).not.toHaveBeenCalled();
    });
});
