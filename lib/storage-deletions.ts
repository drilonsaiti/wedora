import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";

type Service = ReturnType<typeof createServiceClient>;
type Deletion = { bucket: string; object_path: string; attempts: number };

const QUEUE_LIMIT = 500;
const CHUNK_SIZE = 50;

/*
 * Removes files of one bucket and clears their queue entries: two requests
 * per chunk instead of two per file. A failed chunk stays queued.
 */
async function removeChunk(service: Service, bucket: string, jobs: Deletion[]) {
    const paths = jobs.map((job) => job.object_path);
    const rows = () => service.from("storage_deletions");

    const { error: storageError } = await service.storage.from(bucket).remove(paths);
    if (storageError) {
        const attempts = Math.max(...jobs.map((job) => job.attempts));
        const retryAt = new Date(Date.now() + Math.min(3600, 30 * 2 ** Math.min(attempts, 7)) * 1000);
        const { error } = await rows().update({ attempts: attempts + 1, retry_at: retryAt.toISOString() })
            .eq("bucket", bucket).in("object_path", paths);
        if (error) console.error("Unable to reschedule storage deletion", error.code);
        return 0;
    }

    const { error } = await rows().delete().eq("bucket", bucket).in("object_path", paths);
    return error ? 0 : paths.length;
}

export async function drainStorageDeletions(service: Service) {
    const { data, error } = await service.from("storage_deletions").select("bucket, object_path, attempts")
        .lte("retry_at", new Date().toISOString()).order("retry_at").limit(QUEUE_LIMIT);
    if (error) throw new Error("Unable to read storage deletion queue");

    const removed = await Promise.all(["photos", "thumbnails", "photo-exports"].map(async (bucket) => {
        const jobs = (data ?? []).filter((job) => job.bucket === bucket);
        let count = 0;
        for (let start = 0; start < jobs.length; start += CHUNK_SIZE) {
            count += await removeChunk(service, bucket, jobs.slice(start, start + CHUNK_SIZE));
        }
        return count;
    }));
    return removed.reduce((sum, count) => sum + count, 0);
}

/*
 * Removes the files of one photo that was just deleted. Everything else in
 * the queue is left to the minute worker, so nobody waits for it.
 */
export async function removePhotoFiles(service: Service, photo: { original_path: string; thumbnail_path: string }) {
    await Promise.all([
        removeChunk(service, "photos", [{ bucket: "photos", object_path: photo.original_path, attempts: 0 }]),
        removeChunk(service, "thumbnails", [{ bucket: "thumbnails", object_path: photo.thumbnail_path, attempts: 0 }]),
    ]);
}

export async function drainAbandonedUploads(service: Service) {
    const { data, error } = await service.rpc("get_stale_photo_upload_cleanup_jobs", { p_limit: 20, p_older_than_seconds: 600 });
    if (error) throw new Error("Unable to load abandoned uploads");
    for (const job of data ?? []) {
        const results = await Promise.all([
            service.storage.from("photos").remove([job.original_path]),
            service.storage.from("thumbnails").remove([job.thumbnail_path]),
        ]);
        if (results.some((result) => result.error)) {
            await service.rpc("mark_photo_upload_cleanup_failed", { p_photo_id: job.photo_id, p_error: "Storage cleanup failed" });
        } else {
            await service.rpc("complete_photo_upload_cleanup_job", { p_photo_id: job.photo_id });
        }
    }
}
