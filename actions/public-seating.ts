"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { lookupPublicSeat } from "@/lib/public-seating";
import { consumeRequestBudget, getTrustedClientIp } from "@/lib/request-rate-limit";
import { createServiceClient } from "@/lib/supabase/server";

const lookupSchema = z.object({
    weddingId: z.string().uuid(),
    fullName: z.string().trim().min(3).max(150).regex(/\S\s+\S/u),
});

export async function findPublicSeat(weddingId: string, fullName: string) {
    const parsed = lookupSchema.safeParse({ weddingId, fullName });
    if (!parsed.success) return null;

    const source = getTrustedClientIp(await headers()) ?? "shared";
    const service = createServiceClient();
    try {
        const retryAfter = await consumeRequestBudget(service, `seat:${source}`, 30, 60);
        if (retryAfter) return null;
        return await lookupPublicSeat(parsed.data.weddingId, parsed.data.fullName);
    } catch {
        return null;
    }
}

