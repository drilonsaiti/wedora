import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({ Resend: class { emails = { send }; } }));

import { weddingReminderEmail } from "@/lib/email";
import { emailLocales } from "@/lib/email-copy";
import { drainWeddingReminders } from "@/lib/wedding-reminders";
import type { WeddingReminderKind } from "@/types/database";

const kinds: WeddingReminderKind[] = ["rsvp_reminder", "rsvp_closed", "wedding_week", "album_two_weeks", "album_last_days"];
const totals = { people: 84, confirmed: 40, declined: 5, pending: 3, unseated: 2, notes: 1 };
const noon = new Date("2027-06-08T12:00:00Z");

describe("reminder text", () => {
    it.each(emailLocales)("is complete in %s for one and for many", (locale) => {
        const failures = vi.spyOn(console, "error").mockImplementation(() => {});
        for (const kind of kinds) for (const count of [0, 1, 2, 21]) {
            const { subject, html } = weddingReminderEmail({
                kind, locale, weddingName: "Ana & Ben", date: "2027-06-12", days: count, photos: count,
                totals: { people: count, confirmed: count, declined: count, pending: count, unseated: count, notes: count },
                link: "https://wedora.test/x",
            });
            expect(subject + html).not.toMatch(/reminders\.|undefined|NaN|[{}]/);
            expect(html).toContain("https://wedora.test/x");
        }
        expect(failures).not.toHaveBeenCalled();
        failures.mockRestore();
    });

    it("escapes names in the body but not in the subject", () => {
        const { subject, html } = weddingReminderEmail({
            kind: "wedding_week", weddingName: "<b>Ana</b> & O'Ben", date: "2027-06-12", days: 4, totals, photos: 0, link: null,
        });
        expect(subject).toBe("Your wedding is in 4 days");
        expect(html).toContain("&lt;b&gt;Ana&lt;/b&gt; &amp; O&#39;Ben");
        expect(html).not.toContain("<a ");
    });
});

function fakeService(reminders: object[], wedding: object | null) {
    const update = vi.fn();
    const chain = (result: object) => {
        const query: Record<string, unknown> = { then: (done: (value: object) => unknown) => done(result) };
        for (const name of ["select", "eq", "maybeSingle", "single"]) query[name] = () => query;
        query.update = (values: object) => { update(values); return query; };
        return query;
    };
    const rpc = vi.fn((name: string) => chain({ data: name === "claim_wedding_reminders" ? reminders : totals, error: null }));
    const from = (table: string) => chain(table === "weddings" ? { data: wedding, error: null } : { count: 12, error: null });
    return { service: { rpc, from } as never, rpc, update };
}
const reminder = { wedding_id: "w1", kind: "wedding_week", due_on: "2027-06-12", attempts: 1 };
const wedding = {
    groom_name: "Ben", bride_name: "Ana", groom_email: "ben@x.test", bride_email: null,
    wedding_settings: { notification_locale: "de", enable_couple_login: true },
};

describe("sending reminders", () => {
    beforeEach(() => { vi.stubEnv("RESEND_API_KEY", "re_test"); send.mockReset().mockResolvedValue({ error: null }); });
    afterEach(() => vi.unstubAllEnvs());

    it("sends once, in the couple's language, and records it", async () => {
        const { service, update } = fakeService([reminder], wedding);
        await drainWeddingReminders(service, noon);
        expect(send).toHaveBeenCalledTimes(1);
        const [message, options] = send.mock.calls[0];
        expect(message).toMatchObject({ to: ["ben@x.test"], subject: "In 4 Tagen ist eure Hochzeit" });
        expect(message.html).toContain("/de/couple/weddings/w1/guests");
        expect(options).toEqual({ idempotencyKey: "reminder/w1/wedding_week/2027-06-12" });
        expect(update).toHaveBeenCalledWith({ sent_at: expect.any(String) });
    });

    it("leaves a failed one for the next try", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        send.mockResolvedValue({ error: { message: "down" } });
        const { service, update } = fakeService([reminder], wedding);
        await drainWeddingReminders(service, noon);
        expect(update).not.toHaveBeenCalled();
    });

    it("does not link to a login the couple does not have", async () => {
        const { service } = fakeService([reminder], { ...wedding, wedding_settings: { notification_locale: "en", enable_couple_login: false } });
        await drainWeddingReminders(service, noon);
        expect(send.mock.calls[0][0].html).not.toContain("<a ");
    });

    it("reserves nothing at night or without email", async () => {
        const night = fakeService([reminder], wedding);
        await drainWeddingReminders(night.service, new Date("2027-06-08T02:00:00Z"));
        vi.stubEnv("RESEND_API_KEY", "");
        await drainWeddingReminders(night.service, noon);
        expect(night.rpc).not.toHaveBeenCalled();
    });
});
