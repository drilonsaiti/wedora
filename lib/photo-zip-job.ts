import "server-only";

import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { getWeddingEntitlements } from "@/lib/plans";
import { exportPhotoQuery, photoArchive, type ExportPhoto } from "@/lib/photo-zip";
import type { createServiceClient } from "@/lib/supabase/server";
import type { PhotoZipExportRow } from "@/types/database";

type Service = ReturnType<typeof createServiceClient>;

/*
 * Size of one downloadable file. Supabase Free refuses files over 50 MB, so
 * 45 MB always works. On a paid plan, raise the project's file size limit
 * and set ZIP_PART_SIZE_MB for fewer, larger files; 300 MB is the most that
 * fits a server function's temporary disk.
 */
export function getZipPartBytes() {
    const megabytes = Number(process.env.ZIP_PART_SIZE_MB);
    return (megabytes >= 5 && megabytes <= 300 ? megabytes : 45) * 1024 * 1024;
}

const MAX_PART_PHOTOS = 2000;
const PAGE_SIZE = 500;
/** Name, dates and checksums of one photo inside a ZIP: generous upper bound. */
const ENTRY_OVERHEAD = 400;

/** The next photos, in id order, that fit into one part. */
async function choosePhotos(service: Service, job: PhotoZipExportRow, after: string | undefined, maxBytes: number) {
    const chosen: ExportPhoto[] = [];
    let bytes = 0;
    while (true) {
        let query = exportPhotoQuery(service, job.wedding_id, job.filter).limit(PAGE_SIZE);
        const last = chosen.at(-1)?.id ?? after;
        if (last) query = query.gt("id", last);
        const { data, error } = await query;
        if (error || !data) throw new Error("Unable to load photos for export");
        for (const photo of data) {
            bytes += photo.file_size + ENTRY_OVERHEAD;
            if (chosen.length && (bytes > maxBytes || chosen.length >= MAX_PART_PHOTOS)) return chosen;
            chosen.push(photo);
        }
        if (data.length < PAGE_SIZE) return chosen;
    }
}

/*
 * Builds an export part by part. Finished parts are kept, so a run that
 * reaches `deadline`, or crashes, is continued by the next one instead of
 * starting over. Every write names this run's lease: a run that lost it
 * cannot change the job any more.
 */
export async function processPhotoZipJob(service: Service, job: PhotoZipExportRow, deadline: number, signal: AbortSignal) {
    const lease = job.lease_id;
    if (!lease) throw new Error("Export has no lease");
    const update = async (values: Partial<PhotoZipExportRow>) => {
        const { error } = await service.from("photo_zip_exports").update({ heartbeat_at: null, lease_id: null, ...values })
            .eq("lease_id", lease).eq("status", "processing");
        if (error) throw new Error("Unable to update export");
    };
    const directory = await mkdtemp(join(tmpdir(), "wedora-export-"));

    try {
        const [{ data: wedding }, { data: parts, error }] = await Promise.all([
            service.from("weddings").select("plan, addons").eq("id", job.wedding_id).maybeSingle(),
            service.from("photo_zip_parts").select("photo_count, last_photo_id").eq("export_id", job.id).order("part_number"),
        ]);
        if (error || !parts) throw new Error("Unable to load finished parts");
        if (!wedding || !getWeddingEntitlements(wedding.plan, wedding.addons).bulkPhotoExport) {
            await update({ status: "failed", error_code: "PLAN_DOES_NOT_INCLUDE_EXPORT" });
            return { processed: true, status: "failed" };
        }

        let after = parts.at(-1)?.last_photo_id;
        let done = parts.reduce((sum, part) => sum + part.photo_count, 0);
        const partBytes = getZipPartBytes();

        while (true) {
            const photos = await choosePhotos(service, job, after, partBytes);
            if (!photos.length) break;
            if (Date.now() > deadline) {
                await update({ status: "queued", available_at: new Date().toISOString(), error_code: null });
                return { processed: true, status: "queued", count: done };
            }

            const file = join(directory, "part.zip");
            // One photo may be larger than a part; leave room for it.
            await pipeline(Readable.from(photoArchive(service, photos, Math.max(partBytes, 11 * 1024 * 1024) + 1024 * 1024, signal, done)),
                createWriteStream(file), { signal });
            const { size } = await stat(file);

            // Reserve the name first: if this run dies, the worker deletes the file.
            const path = `${job.wedding_id}/${job.id}/${randomUUID()}.zip`;
            const { error: reserveError } = await service.from("storage_deletions")
                .insert({ bucket: "photo-exports", object_path: path, retry_at: new Date(Date.now() + 3_600_000).toISOString() });
            if (reserveError) throw new Error("Unable to reserve an archive name");
            const { error: uploadError } = await service.storage.from("photo-exports")
                .upload(path, createReadStream(file), { contentType: "application/zip", upsert: false, duplex: "half" });
            if (uploadError) throw new Error("Unable to store ZIP archive");

            const last = photos[photos.length - 1].id;
            const { data: saved, error: saveError } = await service.rpc("save_photo_zip_part", {
                p_lease_id: lease, p_object_path: path, p_photo_count: photos.length, p_byte_size: size, p_last_photo_id: last,
            });
            if (saveError || !saved) throw new Error("Unable to record ZIP archive");
            after = last;
            done += photos.length;
        }

        if (!done) {
            await update({ status: "failed", error_code: "NO_PHOTOS" });
            return { processed: true, status: "failed" };
        }
        await update({
            status: "ready", completed_at: new Date().toISOString(), archive_photo_count: done, error_code: null,
            expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        });
        return { processed: true, status: "ready", count: done };
    } catch (error) {
        console.error("Photo export attempt failed", error instanceof Error ? error.message : "Unknown error");
        // A saved part resets the counter, so only attempts without progress add up.
        const { data: current } = await service.from("photo_zip_exports").select("attempts").eq("id", job.id).maybeSingle();
        const attempts = current?.attempts ?? job.attempts;
        const failed = attempts >= 3;
        await update({
            status: failed ? "failed" : "queued",
            available_at: new Date(Date.now() + 60_000 * 2 ** Math.max(0, attempts - 1)).toISOString(),
            error_code: failed ? "PROCESSING_FAILED" : "RETRY_PENDING",
        });
        return { processed: true, status: failed ? "failed" : "queued" };
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}
