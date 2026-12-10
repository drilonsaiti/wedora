import { NextResponse } from "next/server";
import { z } from "zod";
import { enforceRsvpRateLimit, resolveRsvpApiActor, RsvpApiError } from "@/lib/rsvp-auth";
import { rsvpGuestFields, serializeGuest } from "@/lib/guest-rsvp";

export const dynamic = "force-dynamic";

const params = z.object({
    weddingSlug: z.string().trim().min(1).max(60),
    status: z.enum(["pending", "confirmed", "declined"]).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
    after: z.string().uuid().optional(),
});

export async function GET(request: Request) {
    const headers = { "Cache-Control": "no-store" };
    try {
        const parsed = params.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) throw new RsvpApiError(400, "VALIDATION_ERROR", "Invalid wedding or pagination");
        const { weddingSlug, status, limit, offset, after } = parsed.data;
        if (after && offset) throw new RsvpApiError(400, "VALIDATION_ERROR", "Use either after or offset");

        const actor = await resolveRsvpApiActor(request, weddingSlug);
        await enforceRsvpRateLimit(actor, "list", 30);

        let query = actor.service.from("guests").select(rsvpGuestFields, { count: "exact" })
            .eq("wedding_id", actor.wedding.id);
        if (status) query = query.eq("rsvp_status", status);
        if (after) query = query.gt("id", after);
        const { data, error, count } = await query.order("id").range(offset, offset + limit - 1);
        if (error) throw new RsvpApiError(500, "LIST_FAILED", "Unable to load guests");

        return NextResponse.json({
            guests: (data ?? []).map(serializeGuest), total: count ?? 0, limit, offset,
            nextCursor: data?.length === limit ? data.at(-1)?.id : null,
        }, { headers });
    } catch (error) {
        if (error instanceof RsvpApiError) return NextResponse.json({ error: error.message, code: error.code }, {
            status: error.status, headers: error.retryAfterSeconds
                ? { ...headers, "Retry-After": String(error.retryAfterSeconds) }
                : headers,
        });
        console.error("Unexpected RSVP list failure");
        return NextResponse.json({ error: "Unexpected error", code: "UNEXPECTED_ERROR" }, { status: 500, headers });
    }
}
