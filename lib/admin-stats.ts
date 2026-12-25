import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";

/*
 * Totals for the operator dashboard. Call it with an operator's service
 * client. A failed count throws: showing 0 photos would look like data loss.
 */
export async function loadAdminStats(service: ReturnType<typeof createServiceClient>) {
    const head = { count: "exact", head: true } as const;
    const [recent, guests, photos, pending] = await Promise.all([
        service.from("weddings").select("id, groom_name, bride_name, slug, created_at", { count: "exact" })
            .order("created_at", { ascending: false }).limit(5),
        service.from("guests").select("id", head),
        service.from("photos").select("id", head),
        service.from("photos").select("id", head).eq("approved", false),
    ]);
    if (recent.error || guests.error || photos.error || pending.error) throw new Error("Unable to load dashboard totals");

    return {
        recentWeddings: recent.data,
        totalWeddings: recent.count ?? 0,
        totalGuests: guests.count ?? 0,
        totalPhotos: photos.count ?? 0,
        pendingPhotos: pending.count ?? 0,
    };
}
