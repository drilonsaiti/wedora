"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { hasCoupleAccess } from "@/lib/couple-access";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { consumeRequestBudget, getTrustedClientIp } from "@/lib/request-rate-limit";
import {
    LOGIN_ACCOUNT_RATE_LIMIT_MAX,
    LOGIN_EMAIL_RATE_LIMIT_MAX,
    LOGIN_IP_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    normalizeLoginEmail,
    type LoginRole,
} from "@/lib/login-rate-limit";

export type LoginErrorCode = "RATE_LIMITED" | "INVALID_CREDENTIALS" | "ACCESS_DENIED" | "UNKNOWN";
type LoginFailure = { success: false; code: LoginErrorCode; retryAfterSeconds?: number };
export type AdminLoginResult = { success: true } | LoginFailure;
export type CoupleLoginResult = { success: true; weddingId: string; needsPasswordChange?: true } | LoginFailure;

const credentialsSchema = z.object({
    email: z.string().trim().max(254).email(),
    password: z.string().min(1).max(1024),
});

async function checkLoginRateLimit(role: LoginRole, email: string) {
    const ip = getTrustedClientIp(await headers());
    const service = createServiceClient();
    if (!ip) {
        // No trusted source address (self-hosted without TRUSTED_CLIENT_IP_HEADER):
        // still cap guesses per account instead of relying on Supabase Auth alone.
        return consumeRequestBudget(
            service, `login:${role}:account:${email}`, LOGIN_ACCOUNT_RATE_LIMIT_MAX, LOGIN_RATE_LIMIT_WINDOW_SECONDS,
        );
    }

    const ipRetry = await consumeRequestBudget(
        service, `login:${role}:source:${ip}`, LOGIN_IP_RATE_LIMIT_MAX, LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    );
    if (ipRetry) return ipRetry;
    return consumeRequestBudget(
        service, `login:${role}:source-account:${ip}:${email}`, LOGIN_EMAIL_RATE_LIMIT_MAX, LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    );
}

async function attemptLogin(role: LoginRole, email: string, password: string) {
    const parsed = credentialsSchema.safeParse({ email, password });
    if (!parsed.success) return { success: false, code: "INVALID_CREDENTIALS" } as const;

    const normalizedEmail = normalizeLoginEmail(parsed.data.email);
    try {
        const retryAfterSeconds = await checkLoginRateLimit(role, normalizedEmail);
        if (retryAfterSeconds) return { success: false, code: "RATE_LIMITED", retryAfterSeconds } as const;
    } catch {
        return { success: false, code: "UNKNOWN" } as const;
    }

    const auth = await createClient();
    const { data, error } = await auth.auth.signInWithPassword({ email: normalizedEmail, password: parsed.data.password });
    return error || !data.user
        ? { success: false, code: "INVALID_CREDENTIALS" } as const
        : { success: true, user: data.user, auth } as const;
}

export async function loginAdmin(email: string, password: string): Promise<AdminLoginResult> {
    const attempt = await attemptLogin("admin", email, password);
    if (!attempt.success) return attempt;

    const { data: admin } = await createServiceClient().from("admins").select("id").eq("id", attempt.user.id).single();
    if (admin) return { success: true };

    await attempt.auth.auth.signOut();
    return { success: false, code: "ACCESS_DENIED" };
}

export async function loginCouple(email: string, password: string): Promise<CoupleLoginResult> {
    const attempt = await attemptLogin("couple", email, password);
    if (!attempt.success) return attempt;

    const weddingId: unknown = attempt.user.app_metadata.wedding_id;
    if (typeof weddingId === "string" && await hasCoupleAccess(createServiceClient(), attempt.user, weddingId, true)) {
        if (attempt.user.app_metadata.must_change_password === true) {
            return { success: true, weddingId, needsPasswordChange: true };
        }
        return { success: true, weddingId };
    }

    await attempt.auth.auth.signOut();
    return { success: false, code: "ACCESS_DENIED" };
}

export async function changeCouplePassword(password: string) {
    if (!z.string().min(8).max(1024).safeParse(password).success) return { success: false };
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user || user.app_metadata.role !== "couple") return { success: false };
    const { error } = await auth.auth.updateUser({ password });
    if (error) return { success: false };
    if (user.app_metadata.must_change_password === true) {
        const { error } = await createServiceClient().auth.admin.updateUserById(user.id, {
            app_metadata: { ...user.app_metadata, must_change_password: false },
        });
        if (error) return { success: false };
    }
    await auth.auth.signOut();
    return { success: true };
}
