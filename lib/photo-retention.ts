import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";

export async function expireDueWeddingAlbums(service: ReturnType<typeof createServiceClient>, deadline: number) {
    const { data: due, error } = await service.rpc("list_due_photo_retention");
    if (error) throw new Error("Unable to list expired weddings");
    let deleted = 0;
    for (const { id } of due ?? []) {
        if (Date.now() > deadline) break;
        const { data, error } = await service.rpc("expire_wedding_photos", { p_wedding_id: id, p_batch: 500 });
        if (error) throw new Error("Unable to expire a wedding album");
        deleted += data ?? 0;
    }
    return deleted;
}
