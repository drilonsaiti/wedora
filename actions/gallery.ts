"use server";

import { z } from "zod";
import { resolveGalleryAccess } from "@/lib/gallery-access";
import { GALLERY_PAGE_SIZE } from "@/types/seating";

const cursorSchema = z.object({ id: z.string().uuid(), createdAt: z.iso.datetime({ offset: true }) });

export async function getGalleryPhotosAction(token: string, cursor?: { id: string; createdAt: string }) {
    const parsed = cursorSchema.optional().safeParse(cursor);
    const access = await resolveGalleryAccess(token);
    if (!parsed.success || !access.ok) return { ok: false, reason: access.ok ? "invalid" : access.reason } as const;
    const { service, share } = access;
    let query = service.from("photos").select(
        "id, guest_name, message, created_at, width, height",
        cursor ? undefined : { count: "exact" },
    ).eq("wedding_id", share.wedding_id)
        .eq("approved", true).eq("is_public", true).eq("hidden", false)
        .order("created_at").order("id").limit(GALLERY_PAGE_SIZE + 1);
    if (share.photo_filter === "favourites") query = query.eq("favourite", true);
    if (parsed.data) {
        const { createdAt, id } = parsed.data;
        query = query.or(`created_at.gt.${createdAt},and(created_at.eq.${createdAt},id.gt.${id})`);
    }
    const { data, error, count } = await query;
    if (error || !data) return { ok: false, reason: "error" } as const;
    const photos = data.slice(0, GALLERY_PAGE_SIZE);
    const last = photos.at(-1);
    return {
        ok: true, label: share.label, eventId: share.event_id,
        showMessages: share.show_messages, totalCount: count,
        nextCursor: last && data.length > GALLERY_PAGE_SIZE ? { id: last.id, createdAt: last.created_at } : null,
        photos: photos.map((photo) => {
            const media = `/api/gallery/photo/${photo.id}?token=${encodeURIComponent(token)}`;
            return {
                id: photo.id, created_at: photo.created_at, width: photo.width, height: photo.height,
                guest_name: share.show_messages ? photo.guest_name : null,
                message: share.show_messages ? photo.message : null,
                thumbUrl: media + "&size=thumb", originalUrl: media,
            };
        }),
    } as const;
}
