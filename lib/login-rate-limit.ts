import { createHmac } from "node:crypto";

import { readSecret } from "@/lib/secrets";

/*
 * Login attempts are windowed per bucket: this many failures inside this
 * many seconds trips the lock. 5 attempts / 15 minutes is a common,
 * conservative default -- generous enough that a real person mistyping
 * their password a couple of times never gets caught, tight enough to
 * make online password guessing impractical.
 */
export const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
export const LOGIN_EMAIL_RATE_LIMIT_MAX = 5;

/*
 * The IP bucket is deliberately looser than the email bucket: several
 * people (e.g. wedding party members, or an office) can share one IP,
 * and it exists to catch credential stuffing across many different
 * emails from one source, not to be the primary defense for one account.
 */
export const LOGIN_IP_RATE_LIMIT_MAX = 20;

/*
 * Used only when no trusted client address is available (self-hosted
 * without TRUSTED_CLIENT_IP_HEADER): a per-account budget still stops
 * password guessing. It is looser than the per-source-and-account bucket
 * because everyone shares it, so a stranger can at worst delay the real
 * owner's login for one window.
 */
export const LOGIN_ACCOUNT_RATE_LIMIT_MAX = 10;

export type LoginRole = "admin" | "couple";

export function getLoginRateLimitSecret(): string {
    const secret =
        readSecret("LOGIN_RATE_LIMIT_SECRET") ?? readSecret("SUPABASE_SERVICE_ROLE_KEY");

    if (!secret) {
        throw new Error("Missing LOGIN_RATE_LIMIT_SECRET");
    }

    return secret;
}

/*
 * HMAC (not a plain hash) so the stored key can't be reversed into the
 * raw email/IP even if the login_rate_limits table were ever exposed --
 * same reasoning as actions/upload.ts's rate-limit key hashing.
 */
export function hashLoginRateLimitKey(value: string, secret: string): string {
    return createHmac("sha256", secret).update(value).digest("hex");
}

export function normalizeLoginEmail(email: string): string {
    return email.trim().toLowerCase();
}

export function buildEmailRateLimitKey(
    role: LoginRole,
    email: string,
    secret: string
): string {
    return hashLoginRateLimitKey(
        `login:${role}:email:${normalizeLoginEmail(email)}`,
        secret
    );
}

export function buildIpRateLimitKey(
    role: LoginRole,
    ip: string,
    secret: string
): string {
    return hashLoginRateLimitKey(`login:${role}:ip:${ip}`, secret);
}
