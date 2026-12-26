/*
 * ============================================================
 * COUPLE NOTIFICATION EMAILS
 * ============================================================
 *
 * A thin wrapper around Resend used to let the couple know, by email,
 * when a guest RSVPs or uploads a photo. This is a best-effort side
 * effect, never a dependency: a missing/misconfigured RESEND_API_KEY,
 * or any failure while talking to Resend, must never surface as a
 * user-facing error on an RSVP submission or a photo upload. Every
 * function here therefore swallows its own errors and never rejects.
 */

import { createTranslator } from "next-intl";
import { Resend } from "resend";

import { emailCopy, isEmailLocale, type EmailLocale } from "@/lib/email-copy";
import { formatDay } from "@/lib/dates";
import type { WeddingReminderKind } from "@/types/database";

const CONTACT_EMAIL = "contact@wedora.com";

let warnedMissingApiKey = false;

let cachedClient: Resend | null = null;

function getResendClient(): Resend | null {
    const apiKey = process.env.RESEND_API_KEY;

    if (!apiKey) {
        if (!warnedMissingApiKey) {
            warnedMissingApiKey = true;

            console.warn("RESEND_API_KEY is not set; skipping email notifications.");
        }

        return null;
    }

    if (!cachedClient) {
        cachedClient = new Resend(apiKey);
    }

    return cachedClient;
}

/*
 * The address notification emails are sent from. Resend requires a
 * verified sending domain in production; this can be overridden via
 * env without code changes once a domain is set up.
 */
function getFromAddress(): string {
    return process.env.RESEND_FROM_EMAIL ?? "Wedora <notifications@wedora.app>";
}

export type SendEmailInput = {
    to: string | string[];
    subject: string;
    html: string;
};

/*
 * Sends an email via Resend. NEVER throws:
 *   - if RESEND_API_KEY is unset, warns once and returns (no-op)
 *   - if the Resend call itself fails, logs the error and returns
 *
 * Safe to `void sendEmail(...)` for fire-and-forget, or to `await` it
 * inline -- either way it can never fail the caller's flow.
 */
export async function sendEmail(input: SendEmailInput): Promise<void> {
    await deliverEmail(input);
}

export async function deliverEmail(input: SendEmailInput, idempotencyKey?: string): Promise<boolean> {
    try {
        const client = getResendClient();
        if (!client) return false;
        const message = { from: getFromAddress(), ...input };
        const { error } = idempotencyKey
            ? await client.emails.send(message, { idempotencyKey })
            : await client.emails.send(message);
        if (error) console.error("Email provider rejected the message");
        return !error;
    } catch {
        console.error("Email delivery failed");
        return false;
    }
}

/*
 * ============================================================
 * RECIPIENTS
 * ============================================================
 */

export function getWeddingNotificationEmails(wedding: {
    groom_email?: string | null;
    bride_email?: string | null;
}): string[] {
    return [wedding.groom_email, wedding.bride_email].filter(
        (email): email is string => Boolean(email),
    );
}

/*
 * ============================================================
 * TEMPLATES
 * ============================================================
 *
 * Deliberately simple: a heading and one or two lines of information.
 * Inline styles only -- email clients don't support external CSS.
 */

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function emailLayout(bodyHtml: string, footer: string): string {
    return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #1f2933;">
${bodyHtml}
<p style="margin-top: 32px; font-size: 12px; color: #9aa5b1;">${escapeHtml(footer)}</p>
</div>`;
}

function emailTranslator(locale: EmailLocale | string | null | undefined) {
    const resolved = isEmailLocale(locale) ? locale : "en";
    return createTranslator({ locale: resolved, messages: emailCopy[resolved] });
}

/*
 * Subjects are plain text: names go in unescaped ("O'Brien", "Ana & Ben").
 * HTML bodies receive escaped values, since ICU formatting does not escape.
 */
export function rsvpNotificationEmail({
                                          weddingName,
                                          guestName,
                                          status,
                                          partySize,
                                          locale,
                                      }: {
    weddingName: string;
    guestName: string;
    status: "confirmed" | "declined" | "pending";
    partySize?: number | null;
    locale?: EmailLocale | string | null;
}): { subject: string; html: string } {
    const t = emailTranslator(locale);

    const subject = t("rsvp.subject", { guest: guestName, status });

    const partySizeLine =
        typeof partySize === "number"
            ? `<p style="margin: 4px 0; font-size: 15px;">${escapeHtml(t("rsvp.partySize", { count: partySize }))}</p>`
            : "";

    const html = emailLayout(`
<h1 style="font-size: 20px; margin-bottom: 16px;">${t("rsvp.heading", { wedding: escapeHtml(weddingName) })}</h1>
<p style="margin: 4px 0; font-size: 15px;">${t("rsvp.body", { guest: `<strong>${escapeHtml(guestName)}</strong>`, status })}</p>
${partySizeLine}
`, t("footer"));

    return { subject, html };
}

const DIGEST_NAMES = 40;

/*
 * One email for all replies since the last one (see lib/rsvp-notifications.ts).
 */
export function rsvpDigestEmail({ weddingName, replies, locale }: {
    weddingName: string;
    replies: { guestName: string; status: "confirmed" | "declined" | "pending"; partySize: number | null }[];
    locale?: EmailLocale | string | null;
}): { subject: string; html: string } {
    const t = emailTranslator(locale);
    const wedding = weddingName.trim() || t("photos.fallbackWedding");
    const line = (text: string) => `<p style="margin: 4px 0; font-size: 15px;">${text}</p>`;

    const lines = replies.slice(0, DIGEST_NAMES).map(({ guestName, status, partySize }) => line(
        `<strong>${escapeHtml(guestName)}</strong>: ${escapeHtml(t("rsvpDigest.status", { status }))}${partySize && partySize > 1 ? ` (${partySize})` : ""}`,
    ));
    const more = replies.length - lines.length;
    const count = (status: string) => replies.filter((reply) => reply.status === status).length;

    return {
        subject: t("rsvpDigest.subject", { count: replies.length, wedding }),
        html: emailLayout(`
<h1 style="font-size: 20px; margin-bottom: 16px;">${t("rsvpDigest.heading", { wedding: escapeHtml(wedding) })}</h1>
${line(escapeHtml(t("rsvpDigest.summary", { confirmed: count("confirmed"), declined: count("declined") })))}
<div style="margin-top: 16px;">${lines.join("")}${more > 0 ? line(escapeHtml(t("rsvpDigest.more", { count: more }))) : ""}</div>
`, t("footer")),
    };
}

/*
 * One digest for every photo uploaded since the last email, instead of
 * one email per photo (see lib/photo-notifications.ts).
 */
export function photoUploadDigestEmail({
                                           weddingName,
                                           count,
                                           latestGuestName,
                                           locale,
                                       }: {
    weddingName: string;
    count: number;
    latestGuestName?: string | null;
    locale?: EmailLocale | string | null;
}): { subject: string; html: string } {
    const t = emailTranslator(locale);
    const wedding = weddingName.trim() || t("photos.fallbackWedding");
    const latest = latestGuestName?.trim();

    const subject = t("photos.subject", { count, wedding });

    const latestLine = latest
        ? `<p style="margin: 4px 0; font-size: 15px;">${t("photos.latest", { guest: `<strong>${escapeHtml(latest)}</strong>` })}</p>`
        : "";

    const html = emailLayout(`
<h1 style="font-size: 20px; margin-bottom: 16px;">${t("photos.heading", { wedding: escapeHtml(wedding) })}</h1>
<p style="margin: 4px 0; font-size: 15px;">${escapeHtml(t("photos.body", { count }))}</p>
${latestLine}
`, t("footer"));

    return { subject, html };
}

const button = (href: string, label: string) =>
    `<p style="margin: 24px 0 0;"><a href="${escapeHtml(href)}" style="display: inline-block; padding: 12px 20px; border-radius: 999px; background: #1f2933; color: #ffffff; text-decoration: none; font-size: 15px;">${escapeHtml(label)}</a></p>`;

/*
 * Scheduled messages to the couple (see lib/wedding-reminders.ts).
 * `link` opens their guest list or their photos; it is left out when they
 * have no login of their own.
 */
export function weddingReminderEmail({ kind, weddingName, locale, date, days, totals, photos, link }: {
    kind: WeddingReminderKind;
    weddingName: string;
    locale?: EmailLocale | string | null;
    /** The day this is about, "2027-05-01". */
    date: string;
    days: number;
    totals: { people: number; confirmed: number; declined: number; pending: number; unseated: number; notes: number };
    photos: number;
    link: string | null;
}): { subject: string; html: string } {
    const t = emailTranslator(locale);
    const wedding = weddingName.trim() || t("photos.fallbackWedding");
    const values = {
        ...totals, wedding, days: Math.max(days, 0), photos,
        date: formatDay(isEmailLocale(locale) ? locale : "en", date),
    };
    const album = kind === "album_two_weeks" || kind === "album_last_days";
    const lines = kind === "rsvp_reminder" ? [t("reminders.rsvpOpen", values), t("reminders.askThem")]
        : kind === "rsvp_closed" ? [t("reminders.replies", values), ...(totals.pending ? [t("reminders.noReply", values)] : [])]
        : kind === "wedding_week" ? [
            t("reminders.people", values),
            ...(totals.unseated ? [t("reminders.unseated", values)] : []),
            ...(totals.notes ? [t("reminders.notes", values)] : []),
        ]
        : [t("reminders.album", values), t("reminders.moreTime", { contact: CONTACT_EMAIL })];

    return {
        subject: t(`reminders.subject.${kind}`, values),
        html: emailLayout(`
<h1 style="font-size: 20px; margin-bottom: 16px;">${escapeHtml(t(`reminders.heading.${kind}`, values))}</h1>
${lines.map((line) => `<p style="margin: 8px 0; font-size: 15px; line-height: 1.5;">${escapeHtml(line)}</p>`).join("\n")}
${link ? button(link, t(album ? "reminders.openPhotos" : "reminders.openGuests")) : ""}
`, t("footer")),
    };
}
