import { afterEach, describe, expect, it, vi } from "vitest";
import { readBearerSecret, readSecret } from "@/lib/secrets";
import { hasCronSecret } from "@/lib/cron-auth";
import { getLoginRateLimitSecret } from "@/lib/login-rate-limit";

const strong = "q3Zl8yT0vN1x6Kb2W9cR4hJ7mP5sD0aF";
const request = (authorization?: string) =>
    new Request("https://example.test/api/cron", { headers: authorization ? { authorization } : {} });

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("readSecret", () => {
    it("treats empty and whitespace values as unset", () => {
        vi.stubEnv("WEDORA_TEST_SECRET", "   ");
        expect(readSecret("WEDORA_TEST_SECRET")).toBeUndefined();
    });

    it("rejects placeholders copied from .env.example", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        for (const value of ["YOUR_LONG_RANDOM_SECRET", "your-secret-key-for-cron-job", "change-me-please-now", "placeholder-value"]) {
            vi.stubEnv("WEDORA_TEST_SECRET", value);
            expect(readSecret("WEDORA_TEST_SECRET")).toBeUndefined();
        }
    });

    it("returns real values trimmed", () => {
        vi.stubEnv("WEDORA_TEST_SECRET", ` ${strong} `);
        expect(readSecret("WEDORA_TEST_SECRET")).toBe(strong);
    });
});

describe("readBearerSecret", () => {
    it("rejects secrets too short to guard an endpoint", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.stubEnv("WEDORA_SHORT_SECRET", "abc123");
        expect(readBearerSecret("WEDORA_SHORT_SECRET")).toBeUndefined();
    });
});

describe("hasCronSecret", () => {
    it("accepts the configured bearer secret", () => {
        vi.stubEnv("CRON_SECRET", strong);
        expect(hasCronSecret(request(`Bearer ${strong}`), "CRON_SECRET")).toBe(true);
        expect(hasCronSecret(request(`Bearer ${strong}x`), "CRON_SECRET")).toBe(false);
        expect(hasCronSecret(request(), "CRON_SECRET")).toBe(false);
    });

    it("never matches an unset or placeholder secret", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.stubEnv("CRON_SECRET", "your-secret-key-for-cron-job");
        expect(hasCronSecret(request("Bearer your-secret-key-for-cron-job"), "CRON_SECRET")).toBe(false);
        vi.stubEnv("CRON_SECRET", "");
        expect(hasCronSecret(request("Bearer "), "CRON_SECRET")).toBe(false);
    });

    it("checks each named secret", () => {
        vi.stubEnv("CRON_SECRET", "");
        vi.stubEnv("ZIP_WORKER_SECRET", strong);
        expect(hasCronSecret(request(`Bearer ${strong}`), "ZIP_WORKER_SECRET", "CRON_SECRET")).toBe(true);
    });
});

describe("HMAC secret fallback", () => {
    it("falls back to the service-role key when the dedicated secret is empty", () => {
        vi.stubEnv("LOGIN_RATE_LIMIT_SECRET", "");
        vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", strong);
        expect(getLoginRateLimitSecret()).toBe(strong);
    });
});
