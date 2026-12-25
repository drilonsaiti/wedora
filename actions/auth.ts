"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";

import { hasCoupleAccess } from "@/lib/couple-access";
import { createLoginDevice, isKnownLoginDevice, loginDeviceCookie } from "@/lib/login-device";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { consumeRequestBudget, getClientNetwork } from "@/lib/request-rate-limit";
import {
    LOGIN_ACCOUNT_ONLY_RATE_LIMIT_MAX,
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
    const network = getClientNetwork(await headers());
    const known = isKnownLoginDevice(role, email, (await cookies()).get(loginDeviceCookie(role))?.value);

    const budgets: [scope: string, limit: number][] = [];
    if (network) {
        budgets.push([`login:${role}:source:${network}`, LOGIN_IP_RATE_LIMIT_MAX]);
        budgets.push([`login:${role}:source-account:${network}:${email}`, LOGIN_EMAIL_RATE_LIMIT_MAX]);
    }
    budgets.push(known
        ? [`login:${role}:known-device:${email}`, LOGIN_ACCOUNT_ONLY_RATE_LIMIT_MAX]
        : [`login:${role}:account:${email}`, network ? LOGIN_ACCOUNT_RATE_LIMIT_MAX : LOGIN_ACCOUNT_ONLY_RATE_LIMIT_MAX]);

    const service = createServiceClient();
    for (const [scope, limit] of budgets) {
        const retryAfterSeconds = await consumeRequestBudget(service, scope, limit, LOGIN_RATE_LIMIT_WINDOW_SECONDS);
        if (retryAfterSeconds) return retryAfterSeconds;
    }
    return 0;
}

async function rememberDevice(role: LoginRole, email: string) {
    const { value, maxAge } = createLoginDevice(role, email);
    (await cookies()).set(loginDeviceCookie(role), value, {
        httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge,
    });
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
        : { success: true, user: data.user, email: normalizedEmail, auth } as const;
}

export async function loginAdmin(email: string, password: string): Promise<AdminLoginResult> {
    const attempt = await attemptLogin("admin", email, password);
    if (!attempt.success) return attempt;

    const { data: admin } = await createServiceClient().from("admins").select("id").eq("id", attempt.user.id).single();
    if (admin) {
        await rememberDevice("admin", attempt.email);
        return { success: true };
    }

    await attempt.auth.auth.signOut();
    return { success: false, code: "ACCESS_DENIED" };
}

export async function loginCouple(email: string, password: string): Promise<CoupleLoginResult> {
    const attempt = await attemptLogin("couple", email, password);
    if (!attempt.success) return attempt;

    const weddingId: unknown = attempt.user.app_metadata.wedding_id;
    if (typeof weddingId === "string" && await hasCoupleAccess(createServiceClient(), attempt.user, weddingId, true)) {
        await rememberDevice("couple", attempt.email);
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
