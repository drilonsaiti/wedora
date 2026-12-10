import "server-only";

import { Zip, ZipPassThrough } from "fflate";
import { hasCanonicalPhotoPaths } from "@/lib/photo-paths";
import type { createServiceClient } from "@/lib/supabase/server";

export const exportPhotoFields = "id, event_id, original_path, thumbnail_path, guest_name, file_size";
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

export async function* photoArchive(
    service: Service, photos: AsyncIterable<ExportPhoto> | Iterable<ExportPhoto>, maxBytes: number,
    signal?: AbortSignal,
) {
    let chunks: Uint8Array[] = [];
    let size = 0;
    const zip = new Zip((error, chunk) => {
        if (error) throw error;
        size += chunk.length;
        if (size > maxBytes) throw new Error("ZIP archive exceeds its byte limit");
        chunks.push(chunk);
    });

    let index = 0;
    try {
        for await (const photo of photos) {
            signal?.throwIfAborted();
            if (!hasCanonicalPhotoPaths(photo)) throw new Error("Invalid photo reference");
            const { data: file, error } = await service.storage.from("photos").download(photo.original_path);
            if (error || !file || file.size > 10 * 1024 * 1024) throw new Error("Unable to read a photo");
            signal?.throwIfAborted();
            const entry = new ZipPassThrough(filename(photo, index++));
            zip.add(entry);
            entry.push(new Uint8Array(await file.arrayBuffer()), true);
            yield* chunks;
            chunks = [];
        }
        if (index === 0) throw new Error("No photos remain to export");
        zip.end();
        yield* chunks;
    } finally {
        zip.terminate();
    }
}
