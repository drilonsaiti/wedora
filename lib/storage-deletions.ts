import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";

type Service = ReturnType<typeof createServiceClient>;

export async function drainStorageDeletions(service: Service) {
    const { data, error } = await service.from("storage_deletions").select("*")
        .lte("retry_at", new Date().toISOString()).order("retry_at").limit(80);
    if (error) throw new Error("Unable to read storage deletion queue");
    let removed = 0;
    for (const job of data ?? []) {
        const { error: storageError } = await service.storage.from(job.bucket).remove([job.object_path]);
        const row = () => service.from("storage_deletions");
        if (storageError) {
            const retryAt = new Date(Date.now() + Math.min(3600, 30 * 2 ** Math.min(job.attempts, 7)) * 1000);
            const { error: retryError } = await row()
                .update({ attempts: job.attempts + 1, retry_at: retryAt.toISOString() })
                .eq("bucket", job.bucket).eq("object_path", job.object_path);
            if (retryError) console.error("Unable to reschedule storage deletion", retryError.code);
            continue;
        }
        const { error: deleteError } = await row().delete().eq("bucket", job.bucket).eq("object_path", job.object_path);
        if (!deleteError) removed++;
    }
    return removed;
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
