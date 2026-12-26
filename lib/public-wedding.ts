import "server-only";

import { unstable_cache } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";

export async function getWeddingBySlug(slug: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60) return null;

    return unstable_cache(
        async (weddingSlug: string) => {
            const { data, error } = await createServiceClient()
                .from("weddings")
                .select(`
                    id, bride_name, groom_name, wedding_date,
                    wedding_settings(
                        theme_hue, enable_find_seat, enable_photo_upload, max_photos_per_guest,
                        venue_name, venue_address, event_time, program, rsvp_deadline
                    )
                `)
                .eq("slug", weddingSlug)
                .maybeSingle();
            if (error) throw new Error("Unable to load wedding");
            return data;
        },
        ["public-wedding", slug],
        { tags: [`wedding-${slug}`], revalidate: 300 },
    )(slug);
}

