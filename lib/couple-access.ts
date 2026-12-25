import type { User } from "@supabase/supabase-js";
import type { createServiceClient } from "@/lib/supabase/server";

type CoupleUser = Pick<User, "email" | "app_metadata">;

/** Whether this account belongs to the couple of the given wedding row. */
export function isCoupleOf(
    user: CoupleUser,
    weddingId: string,
    wedding: { groom_email: string | null; bride_email?: string | null; wedding_settings: { enable_couple_login: boolean } | null } | null,
    allowPasswordSetup = false,
) {
    if (!allowPasswordSetup && user.app_metadata.must_change_password === true) return false;
    if (user.app_metadata.role !== "couple" || user.app_metadata.wedding_id !== weddingId || !user.email) {
        return false;
    }
    if (!wedding?.wedding_settings?.enable_couple_login) return false;

    const email = user.email.toLowerCase();
    return [wedding.groom_email, wedding.bride_email].some((address) => address?.toLowerCase() === email);
}

export async function hasCoupleAccess(
    service: ReturnType<typeof createServiceClient>,
    user: CoupleUser,
    weddingId: string,
    allowPasswordSetup = false,
) {
    if (user.app_metadata.role !== "couple" || user.app_metadata.wedding_id !== weddingId) return false;

    const { data } = await service.from("weddings")
        .select("groom_email, bride_email, wedding_settings(enable_couple_login)")
        .eq("id", weddingId)
        .maybeSingle();
    return isCoupleOf(user, weddingId, data, allowPasswordSetup);
}
