"use server";

import { z } from "zod";
import { randomBytes } from "node:crypto";
import { hasCanonicalPhotoPaths } from "@/lib/photo-paths";
import { drainStorageDeletions } from "@/lib/storage-deletions";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { User } from "@supabase/supabase-js";

import { hasCoupleAccess } from "@/lib/couple-access";
import { photoUpdateSchema } from "@/schemas";
import type { ListedPhoto, PhotoPageCursor, PhotoUpdate } from "@/types/database";
import { getWeddingEntitlements, type WeddingEntitlements } from "@/lib/plans";

type PhotoActorRole = "admin" | "owner" | "couple";

type PhotoActor = {
    user: User;
    supabase: ReturnType<typeof createServiceClient>;
    isAdmin: boolean;
};

/*
 * ============================================
 * AUTH / ACCESS HELPERS
 * ============================================
 */
async function getPhotoActor(): Promise<PhotoActor> {
    const authClient = await createClient();

    const {
        data: { user },
        error: authError,
    } = await authClient.auth.getUser();

    if (authError || !user) {
        throw new Error("Unauthorized");
    }

    const supabase = createServiceClient();

    const { data: admin, error: adminError } = await supabase
        .from("admins")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();

    if (adminError) {
        console.error("Admin lookup failed:", adminError);

        throw new Error("Failed to verify access");
    }

    return {
        user,
        supabase,
        isAdmin: Boolean(admin),
    };
}

async function requireWeddingPhotoAccess(
    weddingId: string,
    actor?: PhotoActor,
): Promise<
    PhotoActor & {
    weddingId: string;
    role: PhotoActorRole;
    entitlements: WeddingEntitlements;
}
> {
    z.string().uuid().parse(weddingId);
    const context = actor ?? (await getPhotoActor());

    const { user, supabase } = context;

    const { data: wedding, error: weddingError } = await supabase
        .from("weddings")
        .select("id, owner_user_id, plan, addons")
        .eq("id", weddingId)
        .maybeSingle();

    if (weddingError) {
        console.error("Wedding access lookup failed:", weddingError);

        throw new Error("Failed to verify wedding access");
    }

    if (!wedding) {
        throw new Error("Wedding not found");
    }

    const entitlements = getWeddingEntitlements(wedding.plan, wedding.addons);

    /* Global admin */
    if (context.isAdmin) {
        return {
            ...context,
            weddingId,
            role: "admin",
            entitlements,
        };
    }

    if (await hasCoupleAccess(supabase, user, weddingId)) {
        return { ...context, weddingId, role: "couple", entitlements };
    }

    /* Wedding owner */
    if (wedding.owner_user_id === user.id) {
        return {
            ...context,
            weddingId,
            role: "owner",
            entitlements,
        };
    }

    throw new Error("Forbidden");
}

async function requirePhotoAccess(
    photoId: string,
    expectedWeddingId?: string,
    actor?: PhotoActor,
) {
    z.string().uuid().parse(photoId);
    const context = actor ?? (await getPhotoActor());

    const { data: photo, error: photoError } = await context.supabase
        .from("photos")
        .select(
            `
                id,
                wedding_id,
                event_id,
                original_path,
                thumbnail_path
            `,
        )
        .eq("id", photoId)
        .maybeSingle();

    if (photoError) {
        console.error("Photo lookup failed:", photoError);

        throw new Error("Failed to load photo");
    }

    if (!photo || !hasCanonicalPhotoPaths(photo)) {
        throw new Error("Photo not found");
    }

    if (expectedWeddingId && photo.wedding_id !== expectedWeddingId) {
        throw new Error("Photo does not belong to this wedding");
    }

    const access = await requireWeddingPhotoAccess(photo.wedding_id, context);

    return {
        ...access,
        photo,
    };
}

async function requirePhotoPathAccess(
    path: string,
    bucket: "photos" | "thumbnails",
) {
    const actor = await getPhotoActor();

    let query = actor.supabase.from("photos").select(`
                id,
                wedding_id,
                event_id,
                original_path,
                thumbnail_path
            `);

    query =
        bucket === "thumbnails"
            ? query.eq("thumbnail_path", path)
            : query.eq("original_path", path);

    const { data: photo, error: photoError } = await query.maybeSingle();

    if (photoError) {
        console.error("Photo path lookup failed:", photoError);

        throw new Error("Failed to load photo");
    }

    if (!photo || !hasCanonicalPhotoPaths(photo)) {
        throw new Error("Photo not found");
    }

    const access = await requireWeddingPhotoAccess(photo.wedding_id, actor);

    return {
        ...access,
        photo,
    };
}

function revalidateWeddingPhotos(weddingId: string) {
    /*
     * Gallery pages read photos uncached (their access check runs on every
     * request), so only the dashboard routes need revalidating.
     */
    revalidatePath(`/admin/weddings/${weddingId}/photos`);

    revalidatePath(`/couple/weddings/${weddingId}/photos`);

    revalidatePath("/admin/photos");
}

/*
 * ============================================
 * PHOTO MUTATIONS
 * ============================================
 */
export async function updatePhotoAction(
    id: string,
    weddingId: string,
    update: Partial<PhotoUpdate>,
): Promise<{
    success: boolean;
    error?: string;
}> {
    try {
        const parsed = photoUpdateSchema.safeParse({
            id,
            ...update,
        });

        if (!parsed.success) {
            return {
                success: false,
                error: "Invalid input",
            };
        }

        const { supabase } = await requirePhotoAccess(id, weddingId);

        const { approved, hidden, favourite } = parsed.data;

        const payload: PhotoUpdate = {};

        if (approved !== undefined) {
            payload.approved = approved;
        }

        if (hidden !== undefined) {
            payload.hidden = hidden;
        }

        if (favourite !== undefined) {
            payload.favourite = favourite;
        }

        const { data: updatedPhoto, error } = await supabase
            .from("photos")
            .update(payload)
            .eq("id", id)
            .eq("wedding_id", weddingId)
            .select("id")
            .maybeSingle();

        if (error) {
            console.error("Photo update failed:", error);

            return {
                success: false,
                error: "Failed to update photo",
            };
        }

        if (!updatedPhoto) {
            return {
                success: false,
                error: "Photo not found",
            };
        }

        revalidateWeddingPhotos(weddingId);

        return {
            success: true,
        };
    } catch (error) {
        console.error("Update photo action failed:", error);

        return {
            success: false,
            error: "Unable to complete photo request",
        };
    }
}

export async function deletePhotoAction(
    id: string,
    weddingId: string,
): Promise<{
    success: boolean;
    error?: string;
}> {
    try {
        const { supabase } = await requirePhotoAccess(id, weddingId);

        /*
         * Delete the DB row first.
         *
         * If Storage cleanup later fails, we only leave
         * private orphan objects. We never leave a live DB
         * row pointing at files that have already vanished.
         */
        const { data: deletedPhoto, error: dbError } = await supabase
            .from("photos")
            .delete()
            .eq("id", id)
            .eq("wedding_id", weddingId)
            .select("id")
            .maybeSingle();

        if (dbError) {
            console.error("Photo DB delete failed:", dbError);

            return {
                success: false,
                error: "Failed to delete photo",
            };
        }

        if (!deletedPhoto) {
            return {
                success: false,
                error: "Photo not found",
            };
        }

        // The row deletion transaction enqueues both object keys.
        try { await drainStorageDeletions(supabase); }
        catch { console.error("Photo deletion will retry via the storage queue"); }

        revalidateWeddingPhotos(weddingId);

        return {
            success: true,
        };
    } catch (error) {
        console.error("Delete photo action failed:", error);

        return {
            success: false,
            error: "Unable to complete photo request",
        };
    }
}

/*
 * ============================================
 * SIGNED URLS
 * ============================================
 */
export async function getSignedUrlAction(
    path: string,
    bucket: "photos" | "thumbnails",
): Promise<{
    url?: string;
    error?: string;
}> {
    try {
        if (!z.enum(["photos", "thumbnails"]).safeParse(bucket).success || typeof path !== "string" || path.length > 128) {
            return { error: "Invalid photo reference" };
        }
        const { supabase } = await requirePhotoPathAccess(path, bucket);

        const { data, error } = await supabase.storage
            .from(bucket)
            .createSignedUrl(path, 3600);

        if (error) {
            console.error("Signed URL creation failed:", error);

            return {
                error: "Failed to generate URL",
            };
        }

        return {
            url: data.signedUrl,
        };
    } catch (error) {
        console.error("Signed URL action failed:", error);

        return {
            error: "Failed to generate URL",
        };
    }
}

export async function getPhotoSignedUrlsAction(photoId: string): Promise<{
    urls?: {
        thumb: string;
        original: string;
    };
    error?: string;
}> {
    try {
        const { supabase, photo } = await requirePhotoAccess(photoId);

        const [thumbResult, originalResult] = await Promise.all([
            supabase.storage
                .from("thumbnails")
                .createSignedUrl(photo.thumbnail_path, 3600),

            supabase.storage
                .from("photos")
                .createSignedUrl(photo.original_path, 3600),
        ]);

        if (thumbResult.error || originalResult.error) {
            console.error("Photo signed URL creation failed:", {
                thumbnail: thumbResult.error,
                original: originalResult.error,
                photoId,
            });

            return {
                error: "Failed to generate URLs",
            };
        }

        return {
            urls: {
                thumb: thumbResult.data.signedUrl,
                original: originalResult.data.signedUrl,
            },
        };
    } catch (error) {
        console.error("Photo signed URLs action failed:", error);

        return {
            error: "Failed to generate URLs",
        };
    }
}

/*
 * Retained for compatibility with any existing caller.
 * Every requested photo is now authorized before URLs are
 * signed, so this is no longer an admin-only shortcut.
 */
export async function getBatchSignedUrlsAction(photoIds: string[]): Promise<{
    urls: Record<
        string,
        {
            thumb: string;
            original: string;
        }
    >;
    error?: string;
}> {
    try {
        const uniqueIds = [...new Set(z.array(z.string().uuid()).max(100).parse(photoIds))];

        if (uniqueIds.length === 0) {
            return {
                urls: {},
            };
        }

        if (uniqueIds.length > 100) {
            return {
                urls: {},
                error: "Too many photos requested",
            };
        }

        const actor = await getPhotoActor();

        const { data: photos, error: photoError } = await actor.supabase
            .from("photos")
            .select(
                `
                    id,
                    wedding_id,
                    event_id,
                    original_path,
                    thumbnail_path
                `,
            )
            .in("id", uniqueIds);

        if (photoError) {
            console.error("Batch photo lookup failed:", photoError);

            return {
                urls: {},
                error: "Failed to load photos",
            };
        }

        if (!photos || photos.length !== uniqueIds.length) {
            return {
                urls: {},
                error: "One or more photos were not found",
            };
        }

        if (!photos.every(hasCanonicalPhotoPaths)) return { urls: {}, error: "Invalid photo reference" };

        const weddingIds = Array.from(
            new Set(photos.map((photo) => photo.wedding_id)),
        );

        await Promise.all(
            weddingIds.map((weddingId) =>
                requireWeddingPhotoAccess(weddingId, actor),
            ),
        );

        const thumbPaths = photos.map((photo) => photo.thumbnail_path);

        const originalPaths = photos.map((photo) => photo.original_path);

        const [thumbResult, originalResult] = await Promise.all([
            actor.supabase.storage
                .from("thumbnails")
                .createSignedUrls(thumbPaths, 3600),

            actor.supabase.storage
                .from("photos")
                .createSignedUrls(originalPaths, 3600),
        ]);

        if (thumbResult.error || originalResult.error) {
            console.error("Batch signed URL creation failed:", {
                thumbnails: thumbResult.error,
                originals: originalResult.error,
            });

            return {
                urls: {},
                error: "Failed to generate URLs",
            };
        }

        const thumbByPath = new Map(
            (thumbResult.data ?? []).map((item) => [item.path, item.signedUrl]),
        );

        const originalByPath = new Map(
            (originalResult.data ?? []).map((item) => [item.path, item.signedUrl]),
        );

        const urls: Record<
            string,
            {
                thumb: string;
                original: string;
            }
        > = {};

        for (const photo of photos) {
            const thumb = thumbByPath.get(photo.thumbnail_path);

            const original = originalByPath.get(photo.original_path);

            if (thumb && original) {
                urls[photo.id] = {
                    thumb,
                    original,
                };
            }
        }

        return {
            urls,
        };
    } catch (error) {
        console.error("Batch signed URL action failed:", error);

        return {
            urls: {},
            error: "Unable to complete photo request",
        };
    }
}

/*
 * ============================================
 * PHOTO LISTING
 * ============================================
 */
const photoCursorSchema = z.object({ createdAt: z.iso.datetime({ offset: true }), id: z.string().uuid() });

/*
 * Lists one page of a wedding's photos, newest first.
 *
 * Pages continue from the last photo's (created_at, id) rather than an
 * offset, so approving, hiding or deleting photos between pages never
 * skips or repeats one. The total is counted on the first page only.
 * Every thumbnail on the page is signed in one Storage call, so the grid
 * needs no further request per photo.
 */
export async function getPhotosAction(
    weddingId: string | null,
    filters?: {
        favourite?: boolean;
        hidden?: boolean;
        approved?: boolean;
    },
    limit?: number,
    after?: PhotoPageCursor,
): Promise<{ photos: ListedPhoto[]; total?: number; error?: string }> {
    try {
        if (!weddingId) {
            return {
                photos: [],
                total: 0,
                error: undefined,
            };
        }

        const cursor = photoCursorSchema.optional().parse(after);
        const pageSize = z.number().int().min(1).max(100).parse(limit ?? 50);
        filters = z.object({ favourite: z.boolean().optional(), hidden: z.boolean().optional(),
            approved: z.boolean().optional() }).optional().parse(filters);

        const { supabase } = await requireWeddingPhotoAccess(weddingId);

        let query = supabase
            .from("photos")
            .select("*", cursor ? undefined : { count: "exact" })
            .eq("wedding_id", weddingId)
            .order("created_at", { ascending: false }).order("id", { ascending: false })
            .limit(pageSize);

        if (cursor) {
            query = query.or(
                `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
            );
        }

        if (filters?.favourite !== undefined) {
            query = query.eq("favourite", filters.favourite);
        }

        if (filters?.hidden !== undefined) {
            query = query.eq("hidden", filters.hidden);
        }

        if (filters?.approved !== undefined) {
            query = query.eq("approved", filters.approved);
        }

        const { data, error, count } = await query;

        if (error) {
            console.error("Photo listing failed:", error);

            return {
                photos: [],
                total: 0,
                error: "Failed to load photos",
            };
        }

        const rows = data ?? [];
        const signable = rows.filter(hasCanonicalPhotoPaths);
        const thumbs = new Map<string, string>();

        if (signable.length > 0) {
            const { data: signed, error: signError } = await supabase.storage
                .from("thumbnails")
                .createSignedUrls(signable.map((photo) => photo.thumbnail_path), 3600);

            if (signError) {
                // The grid falls back to signing thumbnails one by one.
                console.error("Thumbnail signing failed:", signError);
            }

            for (const item of signed ?? []) {
                if (item.path && item.signedUrl) thumbs.set(item.path, item.signedUrl);
            }
        }

        return {
            photos: rows.map((photo) => ({ ...photo, thumbUrl: thumbs.get(photo.thumbnail_path) ?? null })),
            total: cursor ? undefined : count ?? 0,
        };
    } catch (error) {
        console.error("Get photos action failed:", error);

        return {
            photos: [],
            total: 0,
            error: "Unable to complete photo request",
        };
    }
}

/*
 * ============================================
 * GALLERY TOKENS
 * ============================================
 */
export interface GalleryTokenOptions {
    weddingId: string;
    eventId?: string;
    label?: string;
    showMessages?: boolean;
    expiresInDays?: number;
    photoFilter?: "all" | "favourites";
}

export async function createGalleryTokenAction(
    opts: GalleryTokenOptions,
): Promise<{
    token?: string;
    url?: string;
    error?: string;
}> {
    try {
        opts = z.object({ weddingId: z.string().uuid(), eventId: z.string().uuid().optional(),
            label: z.string().trim().max(80).optional(), showMessages: z.boolean().optional(),
            expiresInDays: z.number().int().min(1).max(365).optional(),
            photoFilter: z.enum(["all", "favourites"]).optional() }).parse(opts);
        const { user, supabase, weddingId, entitlements } =
            await requireWeddingPhotoAccess(opts.weddingId);

        if (!entitlements.publicGallery) {
            return {
                error: "Your plan does not include public gallery sharing",
            };
        }

        let eventId = opts.eventId;

        if (eventId) {
            const { data: event, error: eventError } = await supabase
                .from("events")
                .select("id")
                .eq("id", eventId)
                .eq("wedding_id", weddingId)
                .maybeSingle();

            if (eventError || !event) {
                return {
                    error: "Invalid event",
                };
            }
        } else {
            const { data: event, error: eventError } = await supabase
                .from("events")
                .select("id")
                .eq("wedding_id", weddingId)
                .order("created_at", {
                    ascending: true,
                })
                .limit(1)
                .maybeSingle();

            if (eventError || !event) {
                return {
                    error: "No event found for this wedding",
                };
            }

            eventId = event.id;
        }

        const days = z.number().int().min(1).max(365).parse(opts.expiresInDays ?? 30);
        const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();

        const { data, error } = await supabase
            .from("gallery_tokens")
            .insert({
                token: randomBytes(24).toString("base64url"),
                event_id: eventId,
                label: opts.label ?? null,
                show_messages: opts.showMessages ?? true,
                expires_at: expiresAt,
                created_by: user.id,
                photo_filter: opts.photoFilter ?? "all",
                wedding_id: weddingId,
            })
            .select("token")
            .single();

        if (error || !data) {
            console.error("Gallery token creation failed:", error);

            return {
                error: "Failed to create gallery link",
            };
        }

        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

        return {
            token: data.token,
            url: `${appUrl}/gallery/${data.token}`,
        };
    } catch (error) {
        console.error("Create gallery token action failed:", error);

        return {
            error: "Unable to complete photo request",
        };
    }
}

export async function listGalleryTokensAction(weddingId: string): Promise<{
    tokens: Array<{
        id: string;
        token: string;
        label: string | null;
        expires_at: string | null;
        created_at: string;
        photo_filter: string;
    }>;
    error?: string;
}> {
    try {
        const { supabase } = await requireWeddingPhotoAccess(weddingId);

        const { data, error } = await supabase
            .from("gallery_tokens")
            .select(
                `
                    id,
                    token,
                    label,
                    expires_at,
                    created_at,
                    photo_filter
                `,
            )
            .eq("wedding_id", weddingId)
            .order("created_at", {
                ascending: false,
            });

        if (error) {
            console.error("Gallery token listing failed:", error);

            return {
                tokens: [],
                error: "Failed to load gallery links",
            };
        }

        return {
            tokens: data ?? [],
        };
    } catch (error) {
        console.error("List gallery tokens action failed:", error);

        return {
            tokens: [],
            error: "Unable to complete photo request",
        };
    }
}

export async function deleteGalleryTokenAction(
    id: string,
    weddingId: string,
): Promise<{
    success: boolean;
    error?: string;
}> {
    try {
        const { supabase } = await requireWeddingPhotoAccess(weddingId);

        const { data: tokenRecord, error: tokenLookupError } = await supabase
            .from("gallery_tokens")
            .select("id, token")
            .eq("id", id)
            .eq("wedding_id", weddingId)
            .maybeSingle();

        if (tokenLookupError) {
            console.error("Gallery token lookup failed:", tokenLookupError);

            return {
                success: false,
                error: "Failed to delete gallery link",
            };
        }

        if (!tokenRecord) {
            return {
                success: false,
                error: "Gallery link not found",
            };
        }

        const { data: deletedToken, error } = await supabase
            .from("gallery_tokens")
            .delete()
            .eq("id", id)
            .eq("wedding_id", weddingId)
            .select("id")
            .maybeSingle();

        if (error) {
            console.error("Gallery token delete failed:", error);

            return {
                success: false,
                error: "Failed to delete gallery link",
            };
        }

        if (!deletedToken) {
            return {
                success: false,
                error: "Gallery link not found",
            };
        }

        revalidateWeddingPhotos(weddingId);

        return {
            success: true,
        };
    } catch (error) {
        console.error("Delete gallery token action failed:", error);

        return {
            success: false,
            error: "Unable to complete photo request",
        };
    }
}

/*
 * ============================================
 * SESSION
 * ============================================
 */
export async function signOutAction(destination: "admin" | "couple" = "admin") {
    const supabase = await createClient();

    await supabase.auth.signOut();

    redirect(destination === "couple" ? "/couple/login" : "/admin/login");
}

/*
 * ============================================
 * ADMIN DASHBOARD STATS
 * ============================================
 *
 * Kept separate from the photo-management access layer.
 * Existing RLS continues to determine which weddings a
 * non-global-admin account can see here.
 */
export async function getAdminDashboardStats() {
    const supabase = await createClient();

    const {
        data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
        return null;
    }

    const { data: weddings } = await supabase.from("weddings").select(`
                id,
                groom_name,
                bride_name,
                slug,
                created_at
            `);

    if (!weddings || weddings.length === 0) {
        return {
            weddings: [],
            totalGuests: 0,
            totalPhotos: 0,
            pendingPhotos: 0,
        };
    }

    const weddingIds = weddings.map((wedding) => wedding.id);

    const [
        { count: totalGuests },
        { count: totalPhotos },
        { count: pendingPhotos },
    ] = await Promise.all([
        supabase
            .from("guests")
            .select("id", {
                count: "exact",
                head: true,
            })
            .in("wedding_id", weddingIds),

        supabase
            .from("photos")
            .select("id", {
                count: "exact",
                head: true,
            })
            .in("wedding_id", weddingIds),

        supabase
            .from("photos")
            .select("id", {
                count: "exact",
                head: true,
            })
            .in("wedding_id", weddingIds)
            .eq("approved", false),
    ]);

    return {
        weddings,
        totalGuests: totalGuests ?? 0,
        totalPhotos: totalPhotos ?? 0,
        pendingPhotos: pendingPhotos ?? 0,
    };
}
