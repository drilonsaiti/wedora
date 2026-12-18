import "server-only";

import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { getWeddingEntitlements } from "@/lib/plans";

export const galleryCredential = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

/*
 * How long a browser may reuse a gallery image it already fetched. Hiding a
 * photo or revoking a link still blocks every new request at once; a guest
 * who already has the page open can keep seeing an image for at most this
 * long, which they could have saved anyway.
 */
export const GALLERY_MEDIA_MAX_AGE_SECONDS = 300;

export async function resolveGalleryAccess(token: string) {
    if (!galleryCredential.safeParse(token).success) return { ok: false, reason: "invalid" } as const;

    const service = createServiceClient();
    // One round trip for the link and the wedding's plan: this runs for every gallery image.
    const { data, error } = await service.from("gallery_tokens")
        .select("wedding_id, event_id, show_messages, expires_at, photo_filter, label, weddings(plan, addons)")
        .eq("token", token).maybeSingle();
    if (error || !data) return { ok: false, reason: "invalid" } as const;
    const { weddings: wedding, ...share } = data;
    if (share.expires_at && new Date(share.expires_at).getTime() <= Date.now()) {
        return { ok: false, reason: "expired" } as const;
    }
    if (!wedding || !getWeddingEntitlements(wedding.plan, wedding.addons).publicGallery) {
        return { ok: false, reason: "invalid" } as const;
    }
    return { ok: true, share, service } as const;
}
