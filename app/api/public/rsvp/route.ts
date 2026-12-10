import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { enforceRsvpRateLimit, resolveRsvpApiActor, RsvpApiError } from "@/lib/rsvp-auth";
import { recordRsvp, resolveRsvpGuest, serializeGuest } from "@/lib/guest-rsvp";
import { rsvpLookupSchema, rsvpUpdateSchema } from "@/schemas";

export const dynamic = "force-dynamic";
const baseHeaders = { "Cache-Control": "no-store" };

function handleError(error: unknown) {
    if (error instanceof RsvpApiError) {
        return NextResponse.json({ error: error.message, code: error.code }, {
            status: error.status,
            headers: error.retryAfterSeconds
                ? { ...baseHeaders, "Retry-After": String(error.retryAfterSeconds) }
                : baseHeaders,
        });
    }
    console.error("Unexpected RSVP request failure");
    return NextResponse.json({ error: "Unexpected error", code: "UNEXPECTED_ERROR" }, { status: 500, headers: baseHeaders });
}

async function readJson(request: Request) {
    const reader = request.body?.getReader();
    if (!reader) throw new RsvpApiError(400, "INVALID_JSON", "Request body must be JSON");
    const decoder = new TextDecoder();
    let text = "";
    let length = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > 8192) throw new RsvpApiError(413, "PAYLOAD_TOO_LARGE", "RSVP request body is too large");
            text += decoder.decode(value, { stream: true });
        }
        return JSON.parse(text + decoder.decode()) as unknown;
    } catch (error) {
        await reader.cancel().catch(() => {});
        if (error instanceof RsvpApiError) throw error;
        throw new RsvpApiError(400, "INVALID_JSON", "Request body must be JSON");
    } finally {
        reader.releaseLock();
    }
}

export async function GET(request: Request) {
    try {
        const parsed = rsvpLookupSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) throw new RsvpApiError(400, "VALIDATION_ERROR", "Provide a wedding and guest ID or full name");
        const actor = await resolveRsvpApiActor(request, parsed.data.weddingSlug);
        await enforceRsvpRateLimit(actor, "lookup", 60);
        const guest = await resolveRsvpGuest(actor.service, actor.wedding.id, parsed.data);
        return NextResponse.json({ guest: serializeGuest(guest) }, { headers: baseHeaders });
    } catch (error) {
        return handleError(error);
    }
}

export async function POST(request: Request) {
    try {
        const parsed = rsvpUpdateSchema.safeParse(await readJson(request));
        if (!parsed.success) throw new RsvpApiError(400, "VALIDATION_ERROR", "Invalid RSVP data");
        const input = parsed.data;
        const actor = await resolveRsvpApiActor(request, input.weddingSlug);
        await enforceRsvpRateLimit(actor, "write", 20);
        const guest = await resolveRsvpGuest(actor.service, actor.wedding.id, input);
        const result = await recordRsvp(actor.service, {
            p_wedding_id: actor.wedding.id, p_guest_id: guest.id,
            p_status: input.status, p_party_size: input.partySize ?? null, p_note: input.note ?? null,
            p_source: "api", p_actor_key_id: actor.apiKeyId, p_actor_user_id: null, p_token: null,
            p_expected_version: input.expectedVersion ?? guest.rsvp_version,
        });
        revalidateTag(`guests-${actor.wedding.id}`, { expire: 0 });
        return NextResponse.json({ guest: serializeGuest(result) }, { headers: baseHeaders });
    } catch (error) {
        return handleError(error);
    }
}
