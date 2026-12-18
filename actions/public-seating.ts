"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { lookupPublicSeat } from "@/lib/public-seating";
import { consumeRequestBudget, getTrustedClientIp } from "@/lib/request-rate-limit";
import { readUploadSession, uploadCookie } from "@/lib/upload-session";
import { createServiceClient } from "@/lib/supabase/server";
import type { PublicSeatLookup } from "@/types/seating";

const lookupSchema = z.object({
    weddingId: z.string().uuid(),
    fullName: z.string().trim().min(3).max(150).regex(/\S\s+\S/u),
});

/*
 * Guests usually search from the venue, where many phones share one Wi-Fi
 * or carrier-grade NAT address. The per-browser bucket is therefore the
 * tight one; the source-address bucket only stops one machine from
 * sweeping names, and the per-wedding bucket caps total lookups against
 * one guest list when neither identity is available.
 */
const SESSION_LIMIT = 20;
const SOURCE_LIMIT = 120;
const WEDDING_LIMIT = 600;
const WINDOW_SECONDS = 60;

export async function findPublicSeat(weddingId: string, fullName: string): Promise<PublicSeatLookup> {
    const parsed = lookupSchema.safeParse({ weddingId, fullName });
    if (!parsed.success) return { status: "not_found" };

    const ip = getTrustedClientIp(await headers());
    const session = readUploadSession((await cookies()).get(uploadCookie)?.value);
    const service = createServiceClient();
    try {
        // Narrowest bucket first, so one busy browser cannot drain the shared ones.
        const budgets: [string, number][] = [];
        if (session) budgets.push([`seat:session:${session}`, SESSION_LIMIT]);
        if (ip) budgets.push([`seat:source:${ip}`, SOURCE_LIMIT]);
        budgets.push([`seat:wedding:${parsed.data.weddingId}`, WEDDING_LIMIT]);

        for (const [scope, limit] of budgets) {
            const retryAfterSeconds = await consumeRequestBudget(service, scope, limit, WINDOW_SECONDS);
            if (retryAfterSeconds) return { status: "rate_limited", retryAfterSeconds };
        }

        const result = await lookupPublicSeat(parsed.data.weddingId, parsed.data.fullName);
        return result ? { status: "found", ...result } : { status: "not_found" };
    } catch {
        return { status: "error" };
    }
}
