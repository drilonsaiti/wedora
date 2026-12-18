import { z } from "zod";
import { GALLERY_MEDIA_MAX_AGE_SECONDS, resolveGalleryAccess } from "@/lib/gallery-access";
import { hasCanonicalPhotoPaths } from "@/lib/photo-paths";

const inputs = z.object({ photoId: z.string().uuid(), size: z.enum(["thumb", "original"]) });
const mediaHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
// Only the viewer's own browser may keep a copy (never a shared CDN cache), and only briefly.
const cachedMediaHeaders = { ...mediaHeaders, "Cache-Control": `private, max-age=${GALLERY_MEDIA_MAX_AGE_SECONDS}` };

export async function GET(request: Request, { params }: { params: Promise<{ photoId: string }> }) {
    const search = new URL(request.url).searchParams;
    const parsed = inputs.safeParse({ ...await params, size: search.get("size") ?? "original" });
    const missing = () => new Response(null, { status: 404, headers: mediaHeaders });
    if (!parsed.success) return missing();
    const gallery = await resolveGalleryAccess(search.get("token") ?? "");
    if (!gallery.ok) return missing();

    let query = gallery.service.from("photos")
        .select("id, event_id, original_path, thumbnail_path")
        .eq("id", parsed.data.photoId).eq("wedding_id", gallery.share.wedding_id)
        .eq("approved", true).eq("is_public", true).eq("hidden", false);
    if (gallery.share.photo_filter === "favourites") query = query.eq("favourite", true);
    const { data: photo } = await query.maybeSingle();
    if (!photo || !hasCanonicalPhotoPaths(photo)) return missing();

    const thumb = parsed.data.size === "thumb";
    const { data: bytes } = await gallery.service.storage.from(thumb ? "thumbnails" : "photos")
        .download(thumb ? photo.thumbnail_path : photo.original_path);
    if (!bytes) return missing();
    return new Response(bytes.stream(), {
        headers: { ...cachedMediaHeaders, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
}
