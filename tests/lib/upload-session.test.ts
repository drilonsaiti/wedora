import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUploadSession, readUploadSession, uploadSessionSeconds } from "@/lib/upload-session";

beforeEach(() => {
    vi.stubEnv("UPLOAD_RATE_LIMIT_SECRET", "synthetic-test-key");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T00:00:00Z"));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe("upload sessions", () => {
    it("recognizes a newly issued session without surfacing the signature", () => {
        const cookie = createUploadSession();
        expect(readUploadSession(cookie)).toMatch(/^[0-9a-f]{32}$/);
        expect(readUploadSession(createUploadSession())).not.toBe(readUploadSession(cookie));
    });

    it("rejects an unissued or expired session", () => {
        expect(readUploadSession(undefined)).toBeNull();
        const cookie = createUploadSession();
        vi.advanceTimersByTime(uploadSessionSeconds * 1000);
        expect(readUploadSession(cookie)).toBeNull();
    });
});

