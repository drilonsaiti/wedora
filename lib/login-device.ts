import { timingSafeEqual } from "node:crypto";

import { getLoginRateLimitSecret, hashLoginRateLimitKey, type LoginRole } from "@/lib/login-rate-limit";

/*
 * Remembers that this browser has signed in to this account before.
 *
 * Guessing is capped per account across all networks. On its own that cap
 * would let a stranger lock the real owner out by guessing on purpose, so a
 * browser that already signed in gets its own budget instead. The cookie
 * holds no personal data and does not sign anyone in.
 */
const KNOWN_DEVICE_SECONDS = 180 * 24 * 60 * 60;

export const loginDeviceCookie = (role: LoginRole) => `wedora_device_${role}`;

function digest(role: LoginRole, email: string, expiry: string) {
    return hashLoginRateLimitKey(`known-device:${role}:${email}:${expiry}`, getLoginRateLimitSecret());
}

export function createLoginDevice(role: LoginRole, email: string) {
    const expiry = String(Math.floor(Date.now() / 1000) + KNOWN_DEVICE_SECONDS);
    return { value: `${expiry}.${digest(role, email, expiry)}`, maxAge: KNOWN_DEVICE_SECONDS };
}

export function isKnownLoginDevice(role: LoginRole, email: string, value?: string) {
    const match = /^(\d{10})\.([0-9a-f]{64})$/.exec(value ?? "");
    if (!match || Number(match[1]) <= Date.now() / 1000) return false;
    return timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(digest(role, email, match[1]), "hex"));
}
