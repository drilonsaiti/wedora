import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { logFailure } from "@/lib/log";

describe("logFailure", () => {
    afterEach(() => vi.restoreAllMocks());

    it("keeps the row Postgres quotes in `details` out of the logs", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        logFailure("Insert failed:", {
            code: "23514", message: 'new row for relation "guests" violates check constraint "guests_rsvp_note_check"',
            details: "Failing row contains (Ana, Smith, severe nut allergy).", hint: null,
        });
        logFailure("Input failed:", new ZodError([]));
        logFailure("Unknown:", null);
        const logged = JSON.stringify(spy.mock.calls);
        expect(logged).toContain("23514");
        expect(logged).not.toContain("allergy");
    });
});
