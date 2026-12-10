import "server-only";

import { createClient, createServiceClient } from "@/lib/supabase/server";

export async function getOperator() {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return null;

    const service = createServiceClient();
    const { data: admin } = await service.from("admins").select("id").eq("id", user.id).maybeSingle();
    return admin ? { user, service } : null;
}
