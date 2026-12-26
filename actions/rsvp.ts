"use server";

import { revalidatePath } from "next/cache";

import { logFailure } from "@/lib/log";
import { getOperator } from "@/lib/operator";
import { createServiceClient } from "@/lib/supabase/server";
import { generateRsvpApiKey, RsvpApiError } from "@/lib/rsvp-auth";
import { getGuestByToken } from "@/lib/public-seating";
import { getWeddingEntitlements } from "@/lib/plans";
import { headers } from "next/headers";
import { recordRsvp } from "@/lib/guest-rsvp";
import { consumeRequestBudget, getClientNetwork } from "@/lib/request-rate-limit";
import {
    rsvpApiKeyLabelSchema,
    rsvpManualUpdateSchema,
    rsvpTokenUpdateSchema,
    type RsvpManualUpdateInput,
    type RsvpTokenUpdateInput,
} from "@/schemas";

/*
 * ============================================
 * ACCESS
 * ============================================
 *
 * RSVP administration is for operators only. Throws instead of redirecting:
 * these actions catch errors and answer with a message, and a redirect
 * thrown inside a try block would be swallowed.
 */
async function requireWedding(weddingId: string) {
    const [operator, { data: wedding }] = await Promise.all([
        getOperator(),
        createServiceClient().from("weddings").select("id, plan, addons").eq("id", weddingId).maybeSingle(),
    ]);
    if (!operator || !wedding) throw new Error("Access denied");
    return {
        user: operator.user, supabase: operator.service, weddingId: wedding.id,
        entitlements: getWeddingEntitlements(wedding.plan, wedding.addons),
    };
}

/*
 * ============================================
 * API KEYS
 *
 * One (or a small handful of) long-lived, revocable key(s) per wedding
 * that an external RSVP form/site can present to
 * POST/GET /api/public/rsvp. The raw key is generated here and returned
 * exactly once; only its hash is ever persisted.
 * ============================================
 */
export async function createRsvpApiKeyAction(
    weddingId: string,
    label?: string,
): Promise<{
    success: boolean;
    apiKey?: string;
    key?: {
        id: string;
        keyPrefix: string;
        label: string | null;
        createdAt: string;
    };
    error?: string;
}> {
    try {
        const parsed = rsvpApiKeyLabelSchema.safeParse({ label });

        if (!parsed.success) {
            return { success: false, error: "Invalid input" };
        }

        const { supabase, user, weddingId: id, entitlements } = await requireWedding(weddingId);

        if (!entitlements.rsvpApiAccess) {
            return {
                success: false,
                error: "RSVP API access is not included in this wedding's plan",
            };
        }

        const { raw, prefix, hash } = generateRsvpApiKey();

        const { data, error } = await supabase
            .from("wedding_rsvp_api_keys")
            .insert({
                wedding_id: id,
                key_prefix: prefix,
                key_hash: hash,
                label: parsed.data.label ? parsed.data.label : null,
                created_by: user.id,
            })
            .select("id, key_prefix, label, created_at")
            .single();

        if (error || !data) {
            logFailure("RSVP API key creation failed:", error);

            return { success: false, error: "Failed to create API key" };
        }

        return {
            success: true,
            apiKey: raw,
            key: {
                id: data.id,
                keyPrefix: data.key_prefix,
                label: data.label,
                createdAt: data.created_at,
            },
        };
    } catch (error) {
        logFailure("Create RSVP API key action failed:", error);

        return {
            success: false,
            error: "Unable to complete RSVP request",
        };
    }
}

export async function listRsvpApiKeysAction(weddingId: string): Promise<{
    keys: Array<{
        id: string;
        keyPrefix: string;
        label: string | null;
        createdAt: string;
        lastUsedAt: string | null;
        revokedAt: string | null;
    }>;
    error?: string;
}> {
    try {
        const { supabase, weddingId: id } = await requireWedding(weddingId);

        const { data, error } = await supabase
            .from("wedding_rsvp_api_keys")
            .select("id, key_prefix, label, created_at, last_used_at, revoked_at")
            .eq("wedding_id", id)
            .order("created_at", { ascending: false });

        if (error) {
            logFailure("RSVP API key listing failed:", error);

            return { keys: [], error: "Failed to load API keys" };
        }

        return {
            keys: (data ?? []).map((row) => ({
                id: row.id,
                keyPrefix: row.key_prefix,
                label: row.label,
                createdAt: row.created_at,
                lastUsedAt: row.last_used_at,
                revokedAt: row.revoked_at,
            })),
        };
    } catch (error) {
        logFailure("List RSVP API keys action failed:", error);

        return {
            keys: [],
            error: "Unable to complete RSVP request",
        };
    }
}

export async function revokeRsvpApiKeyAction(
    weddingId: string,
    keyId: string,
): Promise<{ success: boolean; error?: string }> {
    try {
        const { supabase, weddingId: id } = await requireWedding(weddingId);

        const { data, error } = await supabase
            .from("wedding_rsvp_api_keys")
            .update({ revoked_at: new Date().toISOString() })
            .eq("id", keyId)
            .eq("wedding_id", id)
            .select("id")
            .maybeSingle();

        if (error) {
            logFailure("RSVP API key revoke failed:", error);

            return { success: false, error: "Failed to revoke API key" };
        }

        if (!data) {
            return { success: false, error: "API key not found" };
        }

        return { success: true };
    } catch (error) {
        logFailure("Revoke RSVP API key action failed:", error);

        return {
            success: false,
            error: "Unable to complete RSVP request",
        };
    }
}

type RsvpResult = { success: boolean; error?: string; closed?: boolean; version?: number; respondedAt?: string | null };

export async function updateGuestRsvpAction(weddingId: string, input: RsvpManualUpdateInput): Promise<RsvpResult> {
    const parsed = rsvpManualUpdateSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Invalid RSVP data" };

    try {
        const { supabase, weddingId: id, user } = await requireWedding(weddingId);
        const result = await recordRsvp(supabase, {
            p_wedding_id: id, p_guest_id: parsed.data.guestId, p_status: parsed.data.status,
            p_party_size: parsed.data.partySize ?? null, p_note: parsed.data.note ?? null,
            p_source: "admin", p_actor_user_id: user.id, p_actor_key_id: null, p_token: null,
            p_expected_version: parsed.data.expectedVersion ?? null,
        });
        revalidatePath("/[locale]/admin/weddings/[weddingId]", "page");
        return { success: true, version: result.rsvp_version, respondedAt: result.rsvp_responded_at };
    } catch (error) {
        return { success: false, error: error instanceof RsvpApiError ? error.message : "Unable to update RSVP" };
    }
}

export async function submitGuestRsvpByTokenAction(input: RsvpTokenUpdateInput): Promise<RsvpResult> {
    const parsed = rsvpTokenUpdateSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Invalid RSVP data" };
    const { token, weddingSlug, status, partySize, note, expectedVersion } = parsed.data;
    const service = createServiceClient();
    const source = getClientNetwork(await headers()) ?? "shared";
    try {
        if (await consumeRequestBudget(service, `rsvp:personal-source:${source}`, 30, 60)) {
            return { success: false, error: "Please wait before submitting again" };
        }
        const resolved = await getGuestByToken(weddingSlug, token);
        if (!resolved) return { success: false, error: "Guest not found" };
        if (await consumeRequestBudget(service, `rsvp:personal-guest:${resolved.guest.id}`, 6, 60)) {
            return { success: false, error: "Please wait before submitting again" };
        }
        const result = await recordRsvp(service, {
            p_wedding_id: resolved.weddingId, p_guest_id: resolved.guest.id, p_status: status,
            p_party_size: partySize ?? null, p_note: note ?? null, p_source: "find_seat",
            p_actor_user_id: null, p_actor_key_id: null, p_token: token,
            p_expected_version: expectedVersion ?? resolved.guest.rsvp_version,
        });
        return { success: true, version: result.rsvp_version, respondedAt: result.rsvp_responded_at };
    } catch (error) {
        if (error instanceof RsvpApiError) {
            return { success: false, error: error.message, closed: error.code === "RSVP_CLOSED" };
        }
        return { success: false, error: "Unable to update RSVP" };
    }
}
