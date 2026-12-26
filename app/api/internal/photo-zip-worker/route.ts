import { NextResponse } from "next/server";

import { expireDueWeddingAlbums } from "@/lib/photo-retention";
import { hasCronSecret } from "@/lib/cron-auth";
import { processPhotoZipJob } from "@/lib/photo-zip-job";
import { drainRsvpNotifications } from "@/lib/rsvp-notifications";
import { drainWeddingReminders } from "@/lib/wedding-reminders";
import { drainPhotoUploadNotifications } from "@/lib/photo-notifications";
import { drainRemovedCoupleAccounts } from "@/lib/account-deletions";
import { drainAbandonedUploads, drainStorageDeletions } from "@/lib/storage-deletions";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// No new ZIP part is started after this long, and everything stops before the platform limit.
const START_PARTS_FOR_MS = 200_000;
const STOP_AFTER_MS = 280_000;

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

async function handle(request: Request) {
    if (!hasCronSecret(request, "ZIP_WORKER_SECRET", "CRON_SECRET")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const service = createServiceClient();
    const startedAt = Date.now();
    const signal = AbortSignal.timeout(STOP_AFTER_MS);
    try {
        const tasks = await Promise.allSettled([collectExpiredJobs(service), drainStorageDeletions(service), drainRsvpNotifications(service),
            drainWeddingReminders(service), drainPhotoUploadNotifications(service), drainRemovedCoupleAccounts(service), drainAbandonedUploads(service), expireDueWeddingAlbums(service, Date.now() + 4000)]);
        if (tasks.some(({ status }) => status === "rejected")) console.error("One or more maintenance batches need retry");

        const { data, error } = await service.rpc("claim_photo_zip_export");
        if (error) throw new Error("Unable to claim ZIP job");
        const response = data?.[0]
            ? await processPhotoZipJob(service, data[0], startedAt + START_PARTS_FOR_MS, signal)
            : { processed: false };
        return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("ZIP worker failed", error instanceof Error ? error.message : "Unknown error");
        return NextResponse.json({ error: "Worker failed" }, { status: 500 });
    }
}

export const GET = handle;
export const POST = handle;
