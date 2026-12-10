import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/server";
import { getWeddingEntitlements } from "@/lib/plans";
import { consumeRequestBudget, getTrustedClientIp } from "@/lib/request-rate-limit";

const keyPrefix = "wr_live_";
const keyPattern = /^wr_live_[A-Za-z0-9_-]{43}$/;

export function generateRsvpApiKey() {
    const raw = keyPrefix + randomBytes(32).toString("base64url");
    return { raw, prefix: raw.slice(0, 12), hash: hashRsvpApiKey(raw) };
}

export function hashRsvpApiKey(raw: string) {
    return createHash("sha256").update(raw).digest("hex");
}

export class RsvpApiError extends Error {
    constructor(public status: number, public code: string, message: string, public retryAfterSeconds?: number) {
        super(message);
        this.name = "RsvpApiError";
    }
}

function invalidKey() {
    return new RsvpApiError(401, "INVALID_API_KEY", "Invalid or revoked API key");
}

export async function resolveRsvpApiActor(request: Request, weddingSlug: string | null | undefined) {
    const slug = weddingSlug?.trim();
    if (!slug || slug.length > 60) throw new RsvpApiError(400, "MISSING_WEDDING", "A wedding slug is required");
    const authorization = request.headers.get("authorization");
    const raw = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1] ?? request.headers.get("x-api-key")?.trim();
    if (!raw) throw new RsvpApiError(401, "MISSING_API_KEY", "Send an API key in Authorization or X-Api-Key");
    if (!keyPattern.test(raw)) throw invalidKey();

    const service = createServiceClient();
    const source = getTrustedClientIp(request.headers) ?? "shared";
    let retryAfter: number;
    try {
        retryAfter = await consumeRequestBudget(service, `rsvp:pre-auth:${source}`, 150, 60);
    } catch {
        throw new RsvpApiError(503, "RATE_LIMIT_UNAVAILABLE", "Unable to verify rate limit");
    }
    if (retryAfter) throw new RsvpApiError(429, "RATE_LIMITED", "Too many requests", retryAfter);

    const { data: wedding, error: weddingError } = await service.from("weddings")
        .select("id, slug, plan, addons").eq("slug", slug).maybeSingle();
    if (weddingError) throw new RsvpApiError(500, "WEDDING_LOOKUP_FAILED", "Unable to authorize RSVP request");
    if (!wedding) throw invalidKey();

    const provided = hashRsvpApiKey(raw);
    const { data: key, error: keyError } = await service.from("wedding_rsvp_api_keys")
        .select("id, key_hash").eq("wedding_id", wedding.id).eq("key_hash", provided)
        .is("revoked_at", null).maybeSingle();
    if (keyError) throw new RsvpApiError(500, "KEY_LOOKUP_FAILED", "Unable to verify API key");
    if (!key || !/^[0-9a-f]{64}$/.test(key.key_hash) ||
        !timingSafeEqual(Buffer.from(key.key_hash, "hex"), Buffer.from(provided, "hex"))) throw invalidKey();

    if (!getWeddingEntitlements(wedding.plan, wedding.addons).rsvpApiAccess) {
        throw new RsvpApiError(403, "PLAN_DOES_NOT_INCLUDE_API", "RSVP API access is not included in this wedding's plan");
    }
    return { service, wedding, apiKeyId: key.id, apiKeyHash: key.key_hash };
}

export type RsvpApiActor = Awaited<ReturnType<typeof resolveRsvpApiActor>>;

export async function enforceRsvpRateLimit(actor: RsvpApiActor, scope: "lookup" | "list" | "write", limit: number) {
    const { data, error } = await actor.service.rpc("consume_rsvp_rate_bucket", {
        p_wedding_id: actor.wedding.id,
        p_key_hash: hashRsvpApiKey(`${scope}:${actor.apiKeyHash}`),
        p_limit: limit,
        p_window_seconds: 60,
    });
    if (error || typeof data !== "number") throw new RsvpApiError(503, "RATE_LIMIT_UNAVAILABLE", "Unable to verify rate limit");
    if (data > 0) throw new RsvpApiError(429, "RATE_LIMITED", "Too many requests", data);

    const used = new Date();
    const cutoff = new Date(used.getTime() - 60_000).toISOString();
    await actor.service.from("wedding_rsvp_api_keys").update({ last_used_at: used.toISOString() })
        .eq("id", actor.apiKeyId)
        .or(`last_used_at.is.null,last_used_at.lt.${cutoff}`);
}
