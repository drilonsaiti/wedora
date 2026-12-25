import "server-only";

import { redirect } from "next/navigation";
import { z } from "zod";

import { isCoupleOf } from "@/lib/couple-access";
import { getSession } from "@/lib/operator";
import { createServiceClient } from "@/lib/supabase/server";

/** For the couple's pages: returns their account and plan, or sends the visitor to the login. */
export async function requireCouplePage(weddingId: string) {
    if (!z.string().uuid().safeParse(weddingId).success) redirect("/couple/login");

    const service = createServiceClient();
    const [session, { data: wedding }] = await Promise.all([
        getSession(),
        service.from("weddings")
            .select("plan, addons, groom_email, bride_email, wedding_settings(enable_couple_login)")
            .eq("id", weddingId).maybeSingle(),
    ]);
    if (!session || !wedding || !isCoupleOf(session.user, weddingId, wedding)) redirect("/couple/login");
    return { user: session.user, service, plan: wedding.plan, addons: wedding.addons };
}
