import "server-only";

import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { getWeddingEntitlements } from "@/lib/plans";

export const galleryCredential = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

export async function resolveGalleryAccess(token: string) {
    if (!galleryCredential.safeParse(token).success) return { ok: false, reason: "invalid" } as const;

    const service = createServiceClient();
    const { data: share, error } = await service.from("gallery_tokens")
        .select("wedding_id, event_id, show_messages, expires_at, photo_filter, label")
        .eq("token", token).maybeSingle();
    if (error || !share) return { ok: false, reason: "invalid" } as const;
    if (share.expires_at && new Date(share.expires_at).getTime() <= Date.now()) {
        return { ok: false, reason: "expired" } as const;
    }
    const { data: wedding } = await service.from("weddings")
        .select("plan, addons").eq("id", share.wedding_id).maybeSingle();
    if (!wedding || !getWeddingEntitlements(wedding.plan, wedding.addons).publicGallery) {
        return { ok: false, reason: "invalid" } as const;
    }
    return { ok: true, share, service } as const;
}
