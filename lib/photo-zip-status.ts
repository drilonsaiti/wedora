import "server-only";

import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePhotoZipWedding, getPhotoZipActor, PhotoZipHttpError } from "@/lib/photo-zip-auth";

const id = z.string().uuid();
const headers = { "Cache-Control": "private, no-store" };

export async function getZipStatus(weddingId: string | null, exportId: string) {
    const target = id.safeParse(weddingId);
    if (!target.success || !id.safeParse(exportId).success) {
        return NextResponse.json({ code: "INVALID_EXPORT", error: "Invalid export" }, { status: 400, headers });
    }
    try {
        const { service, user } = await authorizePhotoZipWedding(await getPhotoZipActor(), target.data);
        const { data: job, error } = await service.from("photo_zip_exports").select("*")
            .eq("id", exportId).eq("wedding_id", target.data).eq("requested_by", user.id).maybeSingle();
        if (error) throw new PhotoZipHttpError(500, "EXPORT_LOOKUP_FAILED", "Unable to load export");
        if (!job) throw new PhotoZipHttpError(404, "EXPORT_NOT_FOUND", "Export not found");

        const ttl = Math.min(300, Math.floor((Date.parse(job.expires_at) - Date.now()) / 1_000));
        if (ttl <= 0) return NextResponse.json({ status: "failed", errorCode: "EXPORT_EXPIRED" }, { status: 410, headers });
        if (job.status === "failed") return NextResponse.json({ status: "failed", errorCode: job.error_code }, { headers });
        if (job.status !== "ready") return NextResponse.json({
            status: job.status, photoCount: job.requested_photo_count, retryAfterSeconds: 2,
        }, { headers: { ...headers, "Retry-After": "2" } });

        const oldPath = `${target.data}/${exportId}.zip`;
        const attemptPath = `${target.data}/${exportId}/${job.attempts}.zip`;
        if (job.storage_path !== attemptPath && job.storage_path !== oldPath) {
            throw new PhotoZipHttpError(500, "ARCHIVE_MISSING", "Unable to locate the archive");
        }
        const date = (job.completed_at ?? new Date().toISOString()).slice(0, 10);
        const filename = `wedding-photos-${job.filter}-${date}.zip`;
        const { data, error: signingError } = await service.storage.from("photo-exports")
            .createSignedUrl(job.storage_path, ttl, { download: filename });
        if (signingError || !data) throw new PhotoZipHttpError(500, "EXPORT_SIGN_FAILED", "Unable to prepare export download");
        return NextResponse.json({
            status: "ready", downloadUrl: data.signedUrl, filename,
            photoCount: job.archive_photo_count ?? job.requested_photo_count, expiresInSeconds: ttl,
        }, { headers });
    } catch (error) {
        if (error instanceof PhotoZipHttpError) {
            return NextResponse.json({ code: error.code, error: error.message }, { status: error.status, headers });
        }
        return NextResponse.json({ code: "EXPORT_FAILED", error: "Unable to load export" }, { status: 500, headers });
    }
}
