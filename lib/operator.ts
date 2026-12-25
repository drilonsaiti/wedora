import "server-only";

import { cache } from "react";
import { logFailure } from "@/lib/log";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/*
 * Who is signed in and whether they are an operator, or null.
 *
 * An operator is an account listed in public.admins. Having created a
 * wedding (weddings.owner_user_id) grants nothing by itself, so removing the
 * admins row ends all access at once.
 *
 * cache() shares the answer within one page render, so a layout, its page
 * and their helpers do not each ask Supabase Auth again.
 */
export const getSession = cache(async () => {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return null;

    const service = createServiceClient();
    const { data: admin, error } = await service.from("admins").select("id").eq("id", user.id).maybeSingle();
    if (error) {
        logFailure("Operator lookup failed", error);
        throw new Error("Unable to verify access");
    }
    return { user, service, isOperator: Boolean(admin) };
});

export async function getOperator() {
    const session = await getSession();
    return session?.isOperator ? session : null;
}
