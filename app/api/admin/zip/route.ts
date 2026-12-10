import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { authorizePhotoZipWedding, getPhotoZipActor, PhotoZipHttpError } from "@/lib/photo-zip-auth";
import { exportPhotoQuery, photoArchive } from "@/lib/photo-zip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const maxSyncPhotos = 120;
const maxSyncBytes = 32 * 1024 * 1024;
const inputSchema = z.object({ weddingId: z.string().uuid(), filter: z.enum(["all", "favourites"]).default("all") });
const noStore = { "Cache-Control": "private, no-store" };

async function handle(request: NextRequest) {
    const parsed = inputSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return NextResponse.json({ code: "INVALID_EXPORT", error: "Invalid wedding or filter" }, { status: 400 });
    if (request.method === "POST" && request.headers.get("origin") !== request.nextUrl.origin) {
        return NextResponse.json({ code: "INVALID_ORIGIN", error: "Invalid request origin" }, { status: 403 });
    }

    try {
        const { weddingId, filter } = parsed.data;
        const { service, user } = await authorizePhotoZipWedding(await getPhotoZipActor(), weddingId);
        const { data, error, count } = await exportPhotoQuery(service, weddingId, filter, true).limit(maxSyncPhotos + 1);
        if (error || !data) throw new PhotoZipHttpError(500, "PHOTO_QUERY_FAILED", "Unable to load photos");
        if (!data.length) throw new PhotoZipHttpError(404, "NO_PHOTOS", "No photos found");

        if (data.length > maxSyncPhotos || data.reduce((sum, photo) => sum + photo.file_size, 0) > maxSyncBytes * 0.9) {
            if (request.method !== "POST") {
                throw new PhotoZipHttpError(413, "EXPORT_REQUIRES_QUEUE", "Request a queued export from the photo dashboard");
            }
            const { data: exportId, error } = await service.rpc("enqueue_photo_zip_export", {
                p_wedding_id: weddingId, p_requested_by: user.id, p_filter: filter, p_count: count ?? data.length,
            });
            if (error || !exportId) throw new PhotoZipHttpError(503, "EXPORT_QUEUE_UNAVAILABLE", "Unable to queue export");
            return NextResponse.json({
                exportId, statusUrl: `/api/admin/zip/exports/${exportId}?weddingId=${weddingId}`,
                photoCount: count ?? data.length,
            }, { status: 202, headers: noStore });
        }

        const archive = Readable.from(photoArchive(service, data, maxSyncBytes, request.signal), {
            objectMode: false, highWaterMark: 64 * 1024,
        });
        const date = new Date().toISOString().slice(0, 10);
        return new NextResponse(Readable.toWeb(archive) as ReadableStream<Uint8Array>, {
            headers: { ...noStore, "Content-Type": "application/zip",
                "Content-Disposition": `attachment; filename="wedding-photos-${filter}-${date}.zip"` },
        });
    } catch (error) {
        if (error instanceof PhotoZipHttpError) {
            return NextResponse.json({ code: error.code, error: error.message }, { status: error.status, headers: noStore });
        }
        console.error("Unexpected ZIP request failure");
        return NextResponse.json({ code: "EXPORT_FAILED", error: "Unable to export photos" }, { status: 500, headers: noStore });
    }
}

export const GET = handle;
export const POST = handle;
