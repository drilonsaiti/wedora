import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NextResponse } from "next/server";

import { expireDueWeddingAlbums } from "@/lib/photo-retention";
import { getWeddingEntitlements } from "@/lib/plans";
import { hasCronSecret } from "@/lib/cron-auth";
import { exportPhotoQuery, photoArchive } from "@/lib/photo-zip";
import { drainRsvpNotifications } from "@/lib/rsvp-notifications";
import { drainPhotoUploadNotifications } from "@/lib/photo-notifications";
import { drainRemovedCoupleAccounts } from "@/lib/account-deletions";
import { drainAbandonedUploads, drainStorageDeletions } from "@/lib/storage-deletions";
import { createServiceClient } from "@/lib/supabase/server";
import type { PhotoZipExportRow } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const archiveBytes = 350 * 1024 * 1024;
type Service = ReturnType<typeof createServiceClient>;

async function collectExpiredJobs(service: Service) {
    const now = new Date().toISOString();
    const { data, error } = await service.from("photo_zip_exports")
        .select("id").lt("expires_at", now).order("expires_at").limit(20);
    if (error) throw new Error("Unable to list expired exports");
    if (data?.length) {
        const result = await service.from("photo_zip_exports").delete()
            .in("id", data.map(({ id }) => id)).lt("expires_at", now);
        if (result.error) throw new Error("Unable to expire exports");
    }
}

async function processJob(service: Service, job: PhotoZipExportRow) {
    const path = job.storage_path;
    if (!path) throw new Error("Export has no reserved object key");

    const lease = () => service.from("photo_zip_exports");
    const update = (values: Partial<PhotoZipExportRow>) => lease().update(values)
        .eq("id", job.id).eq("status", "processing").eq("attempts", job.attempts).select("id").maybeSingle();
    const directory = await mkdtemp(join(tmpdir(), "wedora-export-"));
    const filePath = join(directory, "album.zip");
    const signal = AbortSignal.timeout(230_000);
    let fileCount = 0;

    async function* photos() {
        let since: string | undefined;
        while (true) {
            signal.throwIfAborted();
            const heartbeat = await update({ heartbeat_at: new Date().toISOString() });
            if (heartbeat.error || !heartbeat.data) throw new Error("Export lease expired");
            let query = exportPhotoQuery(service, job.wedding_id, job.filter).limit(125);
            if (since) query = query.gt("id", since);
            const { data, error } = await query;
            if (error || !data) throw new Error("Unable to load photos for export");
            for (const photo of data) {
                fileCount++;
                yield photo;
            }
            if (data.length < 125) break;
            since = data.at(-1)?.id;
        }
    }

    try {
        const { data: wedding } = await service.from("weddings").select("plan, addons").eq("id", job.wedding_id).maybeSingle();
        if (!wedding || !getWeddingEntitlements(wedding.plan, wedding.addons).bulkPhotoExport) {
            await update({ status: "failed", error_code: "PLAN_DOES_NOT_INCLUDE_EXPORT", heartbeat_at: null, storage_path: null });
            return { processed: true, status: "failed" };
        }
        await pipeline(Readable.from(photoArchive(service, photos(), archiveBytes, signal)),
            createWriteStream(filePath), { signal });
        const heartbeat = await update({ heartbeat_at: new Date().toISOString() });
        if (heartbeat.error || !heartbeat.data) throw new Error("Export lease expired");

        const { error: uploadError } = await service.storage.from("photo-exports")
            .upload(path, createReadStream(filePath), { contentType: "application/zip", upsert: false, duplex: "half" });
        if (uploadError) throw new Error("Unable to store ZIP archive");

        const ready = await update({
            status: "ready", completed_at: new Date().toISOString(), heartbeat_at: null,
            expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), archive_photo_count: fileCount,
        });
        if (ready.error || !ready.data) throw new Error("Unable to confirm completed archive");
        return { processed: true, status: "ready", count: fileCount };
    } catch {
        // An interrupted response can still mean the ready update committed.
        const { data: current, error } = await lease().select("status, storage_path").eq("id", job.id).maybeSingle();
        if (error) throw new Error("Unable to reconcile ZIP job");
        if (current?.status === "ready" && current.storage_path === path) return { processed: true, status: "ready" };

        const failed = job.attempts >= 3;
        const next = await update({
            status: failed ? "failed" : "queued", heartbeat_at: null, storage_path: null,
            available_at: new Date(Date.now() + 60_000 * (2 ** (job.attempts - 1))).toISOString(),
            error_code: failed ? "PROCESSING_FAILED" : "RETRY_PENDING",
        });
        if (next.error) throw new Error("Unable to reschedule ZIP job");
        if (!next.data) {
            await service.from("storage_deletions")
                .upsert({ bucket: "photo-exports", object_path: path }, { ignoreDuplicates: true });
        }
        return { processed: true, status: failed ? "failed" : "queued" };
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

async function handle(request: Request) {
    if (!hasCronSecret(request, "ZIP_WORKER_SECRET", "CRON_SECRET")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const service = createServiceClient();
    try {
        const tasks = await Promise.allSettled([collectExpiredJobs(service), drainStorageDeletions(service), drainRsvpNotifications(service),
            drainPhotoUploadNotifications(service), drainRemovedCoupleAccounts(service), drainAbandonedUploads(service), expireDueWeddingAlbums(service, Date.now() + 4000)]);
        if (tasks.some(({ status }) => status === "rejected")) console.error("One or more maintenance batches need retry");

        const { data, error } = await service.rpc("claim_photo_zip_export");
        if (error) throw new Error("Unable to claim ZIP job");
        const response = data?.[0] ? await processJob(service, data[0]) : { processed: false };
        return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("ZIP worker failed", error instanceof Error ? error.message : "Unknown error");
        return NextResponse.json({ error: "Worker failed" }, { status: 500 });
    }
}

export const GET = handle;
export const POST = handle;
