import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMock = vi.fn();

/*
 * `Resend` is called with `new Resend(...)` in lib/email.ts, so the mock
 * implementation must be a real constructor -- an arrow function has no
 * `[[Construct]]` internal method and throws "is not a constructor" under
 * `new`. vitest's own mocking used to paper over this by not actually
 * emulating `new`, but from vitest 4 it uses real construct semantics.
 */
vi.mock("resend", () => ({
    Resend: vi.fn().mockImplementation(function MockResend() {
        return {
            emails: { send: sendMock },
        };
    }),
}));

describe("getWeddingNotificationEmails", () => {
    it("returns both addresses when both are set", async () => {
        const { getWeddingNotificationEmails } = await import("@/lib/email");

        expect(
            getWeddingNotificationEmails({
                groom_email: "drilon@example.com",
                bride_email: "sara@example.com",
            }),
        ).toEqual(["drilon@example.com", "sara@example.com"]);
    });

    it("returns only the non-null address when one is missing", async () => {
        const { getWeddingNotificationEmails } = await import("@/lib/email");

        expect(
            getWeddingNotificationEmails({
                groom_email: null,
                bride_email: "sara@example.com",
            }),
        ).toEqual(["sara@example.com"]);

        expect(
            getWeddingNotificationEmails({
                groom_email: "drilon@example.com",
                bride_email: null,
            }),
        ).toEqual(["drilon@example.com"]);
    });

    it("returns an empty array when neither is set", async () => {
        const { getWeddingNotificationEmails } = await import("@/lib/email");

        expect(
            getWeddingNotificationEmails({ groom_email: null, bride_email: null }),
        ).toEqual([]);
    });
});

describe("sendEmail", () => {
    const originalApiKey = process.env.RESEND_API_KEY;

    beforeEach(() => {
        vi.resetModules();
        sendMock.mockReset();
    });

    afterEach(() => {
        if (originalApiKey === undefined) {
            delete process.env.RESEND_API_KEY;
        } else {
            process.env.RESEND_API_KEY = originalApiKey;
        }
    });

    it("does not throw and does not call Resend when RESEND_API_KEY is unset", async () => {
        delete process.env.RESEND_API_KEY;

        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

        const { sendEmail } = await import("@/lib/email");

        await expect(
            sendEmail({ to: "couple@example.com", subject: "Hi", html: "<p>Hi</p>" }),
        ).resolves.toBeUndefined();

        expect(sendMock).not.toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalledTimes(1);

        warnSpy.mockRestore();
    });

    it("only warns once about a missing API key across multiple calls", async () => {
        delete process.env.RESEND_API_KEY;

        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

        const { sendEmail } = await import("@/lib/email");

        await sendEmail({ to: "a@example.com", subject: "Hi", html: "<p>Hi</p>" });
        await sendEmail({ to: "b@example.com", subject: "Hi", html: "<p>Hi</p>" });
        await sendEmail({ to: "c@example.com", subject: "Hi", html: "<p>Hi</p>" });

        expect(warnSpy).toHaveBeenCalledTimes(1);

        warnSpy.mockRestore();
    });

    it("sends via Resend when RESEND_API_KEY is set", async () => {
        process.env.RESEND_API_KEY = "test-key";
        sendMock.mockResolvedValue({ data: { id: "email_123" }, error: null });

        const { sendEmail } = await import("@/lib/email");

        await sendEmail({
            to: "couple@example.com",
            subject: "New RSVP",
            html: "<p>hi</p>",
        });

        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(sendMock).toHaveBeenCalledWith(
            expect.objectContaining({
                to: "couple@example.com",
                subject: "New RSVP",
                html: "<p>hi</p>",
            }),
        );
    });

    it("never throws when the Resend API call itself fails", async () => {
        process.env.RESEND_API_KEY = "test-key";
        sendMock.mockRejectedValue(new Error("network down"));

        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const { sendEmail } = await import("@/lib/email");

        await expect(
            sendEmail({ to: "couple@example.com", subject: "Hi", html: "<p>Hi</p>" }),
        ).resolves.toBeUndefined();

        expect(errorSpy).toHaveBeenCalled();

        errorSpy.mockRestore();
    });

    it("never throws when Resend returns an error payload instead of throwing", async () => {
        process.env.RESEND_API_KEY = "test-key";
        sendMock.mockResolvedValue({
            data: null,
            error: { name: "validation_error", message: "invalid `to` field" },
        });

        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        const { sendEmail } = await import("@/lib/email");

        await expect(
            sendEmail({ to: "not-an-email", subject: "Hi", html: "<p>Hi</p>" }),
        ).resolves.toBeUndefined();

        expect(errorSpy).toHaveBeenCalled();

        errorSpy.mockRestore();
    });
});

describe("rsvpNotificationEmail", () => {
    it("builds a subject and html mentioning the guest and status", async () => {
        const { rsvpNotificationEmail } = await import("@/lib/email");

        const { subject, html } = rsvpNotificationEmail({
            weddingName: "Sara & Drilon",
            guestName: "Elira Krasniqi",
            status: "confirmed",
            partySize: 2,
        });

        expect(subject).toBe("RSVP from Elira Krasniqi: attending");
        expect(html).toContain("Sara &amp; Drilon");
        expect(html).toContain("<strong>Elira Krasniqi</strong>");
        expect(html).toContain("Party size: 2");
    });

    it("keeps names readable in the plain-text subject but escapes them in html", async () => {
        const { rsvpNotificationEmail } = await import("@/lib/email");

        const { subject, html } = rsvpNotificationEmail({
            weddingName: "Ana & Ben",
            guestName: "Liam O'Brien <script>",
            status: "declined",
        });

        expect(subject).toBe("RSVP from Liam O'Brien <script>: not attending");
        expect(html).toContain("Liam O&#39;Brien &lt;script&gt;");
        expect(html).not.toContain("<script>");
    });

    it("uses the wedding's email language and falls back to English", async () => {
        const { rsvpNotificationEmail } = await import("@/lib/email");

        expect(rsvpNotificationEmail({ weddingName: "A & B", guestName: "Ema", status: "confirmed", locale: "de" }).subject)
            .toBe("Rückmeldung von Ema: kommt");
        expect(rsvpNotificationEmail({ weddingName: "A & B", guestName: "Ema", status: "pending", locale: "xx" }).subject)
            .toBe("RSVP from Ema: pending");
    });
});

describe("photoUploadDigestEmail", () => {
    it("summarises several uploads in one email", async () => {
        const { photoUploadDigestEmail } = await import("@/lib/email");

        const { subject, html } = photoUploadDigestEmail({
            weddingName: "Sara & Drilon",
            count: 12,
            latestGuestName: "Ben",
        });

        expect(subject).toBe("12 new photos for Sara & Drilon");
        expect(html).toContain("Guests added 12 photos");
        expect(html).toContain("<strong>Ben</strong>");
    });

    it("uses the singular form and a fallback wedding name", async () => {
        const { photoUploadDigestEmail } = await import("@/lib/email");

        const { subject, html } = photoUploadDigestEmail({ weddingName: " ", count: 1, latestGuestName: null });

        expect(subject).toBe("1 new photo for your wedding");
        expect(html).toContain("A guest added 1 photo");
        expect(html).not.toContain("Latest from");
    });

    it("formats every language", async () => {
        const { photoUploadDigestEmail } = await import("@/lib/email");
        const { emailLocales } = await import("@/lib/email-copy");

        for (const locale of emailLocales) {
            for (const count of [1, 3]) {
                const { subject, html } = photoUploadDigestEmail({ weddingName: "A & B", count, latestGuestName: "Ema", locale });
                expect(subject).toContain(String(count));
                expect(html).toContain("Ema");
            }
        }
    });
});
