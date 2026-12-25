"use server";

import { z } from "zod";
import { randomBytes } from "node:crypto";
import { logFailure } from "@/lib/log";
import { hasCanonicalPhotoPaths } from "@/lib/photo-paths";
import { removePhotoFiles } from "@/lib/storage-deletions";

import { redirect } from "next/navigation";

import { createClient, createServiceClient } from "@/lib/supabase/server";

import { isCoupleOf } from "@/lib/couple-access";
import { getSession } from "@/lib/operator";
import { photoUpdateSchema } from "@/schemas";
import type { ListedPhoto, PhotoPageCursor, PhotoUpdate } from "@/types/database";
import { getWeddingEntitlements } from "@/lib/plans";

/*
 * ============================================
 * ACCESS
 * ============================================
 *
 * Photos of a wedding are managed by operators and by its own couple. Who is
 * asking and what they ask for are looked up together, and nothing is
 * returned or changed before both have been compared.
 */
type WeddingAccessRow = Exclude<Parameters<typeof isCoupleOf>[2], null> & { plan: string | null; addons: string[] | null };

function assertPhotoAccess(session: Awaited<ReturnType<typeof getSession>>, weddingId: string, wedding: WeddingAccessRow) {
    if (!session || (!session.isOperator && !isCoupleOf(session.user, weddingId, wedding))) throw new Error("Forbidden");
    return { user: session.user, entitlements: getWeddingEntitlements(wedding.plan, wedding.addons) };
}

async function requireWeddingPhotoAccess(weddingId: string) {
    z.string().uuid().parse(weddingId);
    const supabase = createServiceClient();
    const [session, { data: wedding, error }] = await Promise.all([
        getSession(),
        supabase.from("weddings")
            .select("plan, addons, groom_email, bride_email, wedding_settings(enable_couple_login)")
            .eq("id", weddingId).maybeSingle(),
    ]);
    if (error || !wedding) throw new Error("Wedding not found");
    return { supabase, weddingId, ...assertPhotoAccess(session, weddingId, wedding) };
}

async function requirePhotoAccess(photoId: string, expectedWeddingId?: string) {
    z.string().uuid().parse(photoId);
    const supabase = createServiceClient();
    const [session, { data: photo, error }] = await Promise.all([
        getSession(),
        supabase.from("photos")
            .select(`id, wedding_id, event_id, original_path, thumbnail_path,
                weddings(plan, addons, groom_email, bride_email, wedding_settings(enable_couple_login))`)
            .eq("id", photoId).maybeSingle(),
    ]);
    if (error || !photo?.weddings || !hasCanonicalPhotoPaths(photo)) throw new Error("Photo not found");
    if (expectedWeddingId && photo.wedding_id !== expectedWeddingId) {
        throw new Error("Photo does not belong to this wedding");
    }
    assertPhotoAccess(session, photo.wedding_id, photo.weddings);
    return { supabase, photo };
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
            logFailure("Photo update failed:", error);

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

        return {
            success: true,
        };
    } catch (error) {
        logFailure("Update photo action failed:", error);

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
        const { supabase, photo } = await requirePhotoAccess(id, weddingId);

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
            logFailure("Photo DB delete failed:", dbError);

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

        // Deleting the row queued both files; if this fails, the worker removes them.
        await removePhotoFiles(supabase, photo);

        return {
            success: true,
        };
    } catch (error) {
        logFailure("Delete photo action failed:", error);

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
            logFailure("Photo signed URL creation failed:", thumbResult.error ?? originalResult.error);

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
        logFailure("Photo signed URLs action failed:", error);

        return {
            error: "Failed to generate URLs",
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
            logFailure("Photo listing failed:", error);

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
                logFailure("Thumbnail signing failed:", signError);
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
        logFailure("Get photos action failed:", error);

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
            logFailure("Gallery token creation failed:", error);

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
        logFailure("Create gallery token action failed:", error);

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
            logFailure("Gallery token listing failed:", error);

            return {
                tokens: [],
                error: "Failed to load gallery links",
            };
        }

        return {
            tokens: data ?? [],
        };
    } catch (error) {
        logFailure("List gallery tokens action failed:", error);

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
            logFailure("Gallery token lookup failed:", tokenLookupError);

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
            logFailure("Gallery token delete failed:", error);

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

        return {
            success: true,
        };
    } catch (error) {
        logFailure("Delete gallery token action failed:", error);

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
