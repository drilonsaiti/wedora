import "server-only";

import type { createServiceClient } from "@/lib/supabase/server";

export async function drainRemovedCoupleAccounts(service: ReturnType<typeof createServiceClient>) {
    const { data, error } = await service.from("couple_account_deletions")
        .select("user_id, wedding_id").order("user_id").limit(20);
    if (error) throw new Error("Unable to load couple account erasure queue");
    for (const job of data ?? []) {
        const { data: userResult, error: lookupError } = await service.auth.admin.getUserById(job.user_id);
        if (lookupError && lookupError.status !== 404) continue;
        const user = userResult?.user;
        if (user?.app_metadata.role === "couple" && user.app_metadata.wedding_id === job.wedding_id) {
            const [admin, owned] = await Promise.all([
                service.from("admins").select("id").eq("id", user.id).maybeSingle(),
                service.from("weddings").select("id").eq("owner_user_id", user.id).limit(1),
            ]);
            if (admin.error || owned.error) continue;
            if (!admin.data && !owned.data?.length) {
                const { error } = await service.auth.admin.deleteUser(user.id);
                if (error) continue;
            }
        }
        await service.from("couple_account_deletions").delete().eq("user_id", job.user_id);
    }
}
