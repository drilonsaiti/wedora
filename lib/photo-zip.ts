import "server-only";

import { Zip, ZipPassThrough } from "fflate";
import { hasCanonicalPhotoPaths } from "@/lib/photo-paths";
import type { createServiceClient } from "@/lib/supabase/server";

export const exportPhotoFields = "id, event_id, original_path, thumbnail_path, guest_name, file_size";
const DOWNLOADS_AT_ONCE = 6;

type Service = ReturnType<typeof createServiceClient>;
export type ExportPhoto = {
    id: string;
    event_id: string;
    original_path: string;
    thumbnail_path: string;
    guest_name: string | null;
    file_size: number;
};

function filename(photo: ExportPhoto, index: number) {
    const label = photo.guest_name?.normalize("NFKD").replace(/[^a-z0-9]+/gi, "_")
        .replace(/^_+|_+$/g, "").slice(0, 30);
    return `${String(index + 1).padStart(3, "0")}${label ? "-" + label : ""}.webp`;
}

export function exportPhotoQuery(service: Service, weddingId: string, filter: "all" | "favourites", count = false) {
    const query = service.from("photos").select(exportPhotoFields, count ? { count: "exact" } : undefined)
        .eq("wedding_id", weddingId).eq("hidden", false).eq("approved", true).order("id");
    return filter === "favourites" ? query.eq("favourite", true) : query;
}

async function downloadPhoto(service: Service, photo: ExportPhoto) {
    if (!hasCanonicalPhotoPaths(photo)) throw new Error("Invalid photo reference");
    const { data: file, error } = await service.storage.from("photos").download(photo.original_path);
    if (error || !file || file.size > 10 * 1024 * 1024) throw new Error("Unable to read a photo");
    return new Uint8Array(await file.arrayBuffer());
}

/*
 * Streams a ZIP of the given photos in order. A few photos are fetched
 * ahead, so the archive does not wait for one download after the other.
 * `firstIndex` continues the file numbering of an earlier part.
 */
export async function* photoArchive(
    service: Service, photos: ExportPhoto[], maxBytes: number, signal?: AbortSignal, firstIndex = 0,
) {
    if (!photos.length) throw new Error("No photos remain to export");
    let chunks: Uint8Array[] = [];
    let size = 0;
    const zip = new Zip((error, chunk) => {
        if (error) throw error;
        size += chunk.length;
        if (size > maxBytes) throw new Error("ZIP archive exceeds its byte limit");
        chunks.push(chunk);
    });

    const pending: Promise<Uint8Array>[] = [];
    let requested = 0;
    try {
        for (const [index, photo] of photos.entries()) {
            while (requested < photos.length && pending.length < DOWNLOADS_AT_ONCE) {
                signal?.throwIfAborted();
                const download = downloadPhoto(service, photos[requested++]);
                // A failure is reported when its turn comes; until then it is not unhandled.
                download.catch(() => {});
                pending.push(download);
            }
            const bytes = await pending.shift()!;
            signal?.throwIfAborted();
            const entry = new ZipPassThrough(filename(photo, firstIndex + index));
            zip.add(entry);
            entry.push(bytes, true);
            yield* chunks;
            chunks = [];
        }
        zip.end();
        yield* chunks;
    } finally {
        zip.terminate();
    }
}
