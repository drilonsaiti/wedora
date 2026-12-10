import type { User } from "@supabase/supabase-js";
import type { createServiceClient } from "@/lib/supabase/server";

export async function hasCoupleAccess(
    service: ReturnType<typeof createServiceClient>,
    user: Pick<User, "email" | "app_metadata">,
    weddingId: string,
    allowPasswordSetup = false,
) {
    if (!allowPasswordSetup && user.app_metadata.must_change_password === true) return false;
    if (user.app_metadata.role !== "couple" || user.app_metadata.wedding_id !== weddingId || !user.email) {
        return false;
    }

    const { data } = await service.from("weddings")
        .select("groom_email, bride_email, wedding_settings(enable_couple_login)")
        .eq("id", weddingId)
        .maybeSingle();
    if (!data?.wedding_settings?.enable_couple_login) return false;

    const email = user.email.toLowerCase();
    return [data.groom_email, data.bride_email].some((address) => address?.toLowerCase() === email);
}

