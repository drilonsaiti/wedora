import { NextResponse } from "next/server";
import { expireDueWeddingAlbums } from "@/lib/photo-retention";
import { hasCronSecret } from "@/lib/cron-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { drainAbandonedUploads, drainStorageDeletions } from "@/lib/storage-deletions";

export const maxDuration = 60;

export async function GET(request: Request) {
    if (!hasCronSecret(request, process.env.CRON_SECRET)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const service = createServiceClient();
    const deadline = Date.now() + 35_000;
    try {
        const deleted = await expireDueWeddingAlbums(service, deadline);
        const { error: pruneError } = await service.rpc("prune_wedora_rate_limits");
        if (pruneError) console.error("Unable to prune rate limits", pruneError.code);
        const storageObjectsRemoved = await drainStorageDeletions(service);
        await drainAbandonedUploads(service);
        return NextResponse.json({ deleted, storageObjectsRemoved }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("Photo retention did not complete", error instanceof Error ? error.message : "Unknown error");
        return NextResponse.json({ error: "Photo retention failed" }, { status: 500 });
    }
}
