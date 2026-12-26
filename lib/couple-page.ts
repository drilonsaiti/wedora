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
            .select(`slug, plan, addons, groom_name, bride_name, wedding_date, groom_email, bride_email,
                wedding_settings(
                    enable_couple_login, enable_find_seat, rsvp_deadline, venue_name, venue_address, event_time, program
                )`)
            .eq("id", weddingId).maybeSingle(),
    ]);
    if (!session || !wedding?.wedding_settings || !isCoupleOf(session.user, weddingId, wedding)) redirect("/couple/login");
    return {
        user: session.user, service, slug: wedding.slug, plan: wedding.plan, addons: wedding.addons,
        name: [wedding.groom_name, wedding.bride_name].filter(Boolean).join(" & "), date: wedding.wedding_date,
        settings: wedding.wedding_settings,
    };
}
